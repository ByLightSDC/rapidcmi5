import type { AxiosPromise } from 'axios';
import XAPI from '@xapi/xapi';
import type { InteractionComponent, LanguageMap } from '@xapi/xapi';
import { v4 as uuidv4 } from 'uuid';

import {
  gradeQuestion,
  QuestionGrading,
  QuestionResponse,
  SlideActivityType,
} from '@rapid-cmi5/cmi5-build-common';
import type {
  AnswerType,
  CTFQuestion,
  CTFState,
  CTFStateKey,
  QuizQuestion,
  QuizState,
  SlideActivityScore,
} from '@rapid-cmi5/cmi5-build-common';
import { logger } from '../debug';
import { keepWhenHidden } from '../delivery/keepAlive';
import { cmi5Instance } from '../session/cmi5';
import {
  stateQuizCurrentAnswers,
  stateQuizCurrentQuestion,
  stateViewedSlides,
} from '../types/SlideState';
import type { State } from '../types/SlideState';
import { httpStatus } from './httpStatus';
import { checkForDevMode } from './DevMode';
import { isMissingDocument } from './isMissingDocument';

type ActivityQuestion = QuizQuestion | CTFQuestion;
type InteractionContent = {
  cmi5QuizId: string;
  questions: ActivityQuestion[];
};
type InteractionScoreData = { allAnswers: AnswerType[] };
type Cmi5Statement = Parameters<
  NonNullable<typeof cmi5Instance.xapi>['sendStatement']
>[0]['statement'];

const AUTO_GRADER_STATE_ID = 'rangeos.autograder.completed';
const CTF_PROGRESS_STATE_PATH = '/states/ctfProgress';

export type AutoGraderState = {
  autoGraders: string[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function getInteractionData(
  activityContent: unknown,
  scoreData: unknown,
): { content: InteractionContent; score: InteractionScoreData } | null {
  if (!isRecord(activityContent) || !isRecord(scoreData)) return null;
  if (
    typeof activityContent.cmi5QuizId !== 'string' ||
    !Array.isArray(activityContent.questions) ||
    !Array.isArray(scoreData.allAnswers)
  ) {
    return null;
  }

  return {
    content: activityContent as InteractionContent,
    score: scoreData as InteractionScoreData,
  };
}

function answerSuccess(
  question: ActivityQuestion,
  answer: AnswerType | undefined,
  activityType: SlideActivityType,
): boolean | undefined {
  if (!isGradedQuestion(question)) return undefined;
  if (activityType === SlideActivityType.CTF) {
    return answer === question.typeAttributes.correctAnswer;
  }
  return gradeQuestion(question as QuizQuestion, answer);
}

function isGradedQuestion(question: ActivityQuestion): boolean {
  return question.typeAttributes.grading !== QuestionGrading.None;
}

export function calculateQuizScore(
  activityContent: unknown,
  scoreData: unknown,
  activityType = SlideActivityType.QUIZ,
): SlideActivityScore {
  const data = getInteractionData(activityContent, scoreData);
  if (!data) return { raw: 0, min: 0, max: 100 };

  try {
    const gradedQuestions = data.content.questions.filter(isGradedQuestion);
    if (gradedQuestions.length === 0) {
      return { raw: 100, min: 0, max: 100 };
    }

    const correctAnswers = data.content.questions.reduce(
      (total, question, index) =>
        answerSuccess(question, data.score.allAnswers[index], activityType)
          ? total + 1
          : total,
      0,
    );

    return {
      raw: Math.round((correctAnswers / gradedQuestions.length) * 100),
      min: 0,
      max: 100,
    };
  } catch (error) {
    logger.error(
      'Error calculating quiz score, returning default score',
      { error },
      'auManager',
    );
    return { raw: 0, min: 0, max: 100 };
  }
}

function choiceAnswerIds(
  question: QuizQuestion,
  answer: AnswerType | undefined,
): string[] {
  if (Array.isArray(answer)) return answer.map((index) => `q-${index}`);
  if (answer === null || answer === undefined) return [];
  if (question.type === QuestionResponse.TrueFalse) {
    return [`q-${String(answer).toLowerCase()}`];
  }
  return [`q-${answer}`];
}

function correctChoiceIds(question: QuizQuestion): string[] {
  if (question.type === QuestionResponse.TrueFalse) {
    return [`q-${String(question.typeAttributes.correctAnswer).toLowerCase()}`];
  }
  return (question.typeAttributes.options ?? []).flatMap((option, index) =>
    option.correct ? [`q-${index}`] : [],
  );
}

function interactionChoices(question: QuizQuestion): InteractionComponent[] {
  if (question.type === QuestionResponse.TrueFalse) {
    return ['true', 'false'].map((value) => ({
      id: `q-${value}`,
      description: { 'en-US': value },
    }));
  }
  return (question.typeAttributes.options ?? []).map((option, index) => ({
    id: `q-${index}`,
    description: { 'en-US': option.text },
  }));
}

function questionLanguageMap(question: ActivityQuestion): LanguageMap {
  return { 'en-US': question.question };
}

export async function nextQuizAttempt(
  quizId: string,
): Promise<number | undefined> {
  if (checkForDevMode()) return undefined;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(undefined);
    }, 4000);
  });
  try {
    return await Promise.race([
      persistQuizAttempt(quizId, controller.signal),
      timeout,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function persistQuizAttempt(
  quizId: string,
  signal: AbortSignal,
): Promise<number | undefined> {
  const xapi = cmi5Instance.xapi;
  if (!xapi) return undefined;
  const { actor, activityId, registration } =
    cmi5Instance.getLaunchParameters();
  const stateParams = {
    agent: actor,
    activityId,
    registration,
    stateId: `rangeos.quiz.attempt/${encodeURIComponent(quizId)}`,
  };
  const maxRetries = 2;
  let unconfirmedAttempt: number | undefined;
  for (let retry = 0; !signal.aborted; retry++) {
    let attempt = 1;
    let etag: string | undefined = '*';
    try {
      const response = await (xapi.getState(stateParams) as AxiosPromise<{
        attempt: number;
      }>);
      const previous = response.data?.attempt;
      if (!Number.isSafeInteger(previous) || previous < 0) {
        logger.error(
          'Invalid quiz attempt state',
          { status: response.status },
          'lms',
        );
        return undefined;
      }
      // A lost response allows one confirmation read and no further writes.
      if (unconfirmedAttempt !== undefined) {
        return previous === unconfirmedAttempt ? previous : undefined;
      }
      const currentTag = response.headers?.etag;
      attempt = previous + 1;
      etag =
        typeof currentTag === 'string' && currentTag && currentTag !== '*'
          ? currentTag
          : undefined;
    } catch (error) {
      const status = httpStatus(error);
      if (status !== 404) {
        logger.error('Could not read quiz attempt', { status }, 'lms');
        return undefined;
      }
    }

    if (signal.aborted || unconfirmedAttempt !== undefined) return undefined;
    try {
      await xapi.createState({
        ...stateParams,
        state: { attempt },
        ...(etag !== undefined
          ? { etag, matchHeader: etag === '*' ? 'If-None-Match' : 'If-Match' }
          : {}),
      });
      return attempt;
    } catch (error) {
      const status = httpStatus(error);
      if (
        etag !== undefined &&
        (status === 412 || status === 409) &&
        retry < maxRetries
      ) {
        continue;
      }
      if (status === undefined) {
        unconfirmedAttempt = attempt;
        continue;
      }
      logger.error('Could not persist quiz attempt', { status }, 'lms');
      return undefined;
    }
  }
  return undefined;
}

function interactionClient(
  activityType: SlideActivityType,
  attempt?: number,
): typeof cmi5Instance {
  const isCtf = activityType === SlideActivityType.CTF;
  if (!isCtf && attempt === undefined) return cmi5Instance;
  // Scope the send override to this batch so concurrent statements keep their own results.
  const client = Object.create(cmi5Instance) as typeof cmi5Instance;
  client.sendXapiStatement = (
    statement: Parameters<typeof cmi5Instance.sendXapiStatement>[0],
  ) => {
    if (isCtf) {
      const { object } = statement;
      if (object.objectType === 'Activity') {
        const id = object.id.replace(
          /\/test\/([^/]*\/question\/[^/]*)$/,
          '/ctf/$1',
        );
        return cmi5Instance.sendXapiStatement({
          ...statement,
          object: { ...object, id },
        });
      }
      return cmi5Instance.sendXapiStatement(statement);
    }
    return cmi5Instance.sendXapiStatement({
      ...statement,
      result: {
        ...statement.result,
        extensions: {
          ...statement.result?.extensions,
          'https://rangeos/extensions/answered/attempt': attempt,
        },
      },
    });
  };
  return client;
}

async function sendChoiceInteraction(
  question: QuizQuestion,
  answer: AnswerType | undefined,
  testId: string,
  success: boolean | undefined,
  client: typeof cmi5Instance,
): Promise<void> {
  if (
    question.type !== QuestionResponse.TrueFalse &&
    !question.typeAttributes.options
  ) {
    logger.warn(
      'Cannot submit choice question without options',
      { questionId: question.cmi5QuestionId },
      'auManager',
    );
    return;
  }

  const language = questionLanguageMap(question);
  await client.interactionChoice(
    testId,
    encodeURIComponent(question.cmi5QuestionId),
    choiceAnswerIds(question, answer),
    correctChoiceIds(question),
    interactionChoices(question),
    language,
    language,
    success,
  );
}

async function sendFillInInteraction(
  question: ActivityQuestion,
  answer: AnswerType | undefined,
  testId: string,
  success: boolean | undefined,
  client: typeof cmi5Instance,
): Promise<void> {
  const language = questionLanguageMap(question);
  await client.interactionFillIn(
    testId,
    encodeURIComponent(question.cmi5QuestionId),
    [answer === null || answer === undefined ? '' : String(answer)],
    [String(question.typeAttributes.correctAnswer)],
    language,
    language,
    success,
  );
}

async function sendQuestionInteraction(
  question: ActivityQuestion,
  answer: AnswerType | undefined,
  testId: string,
  activityType: SlideActivityType,
  client: typeof cmi5Instance,
): Promise<void> {
  const success = answerSuccess(question, answer, activityType);
  switch (question.type) {
    case QuestionResponse.MultipleChoice:
    case QuestionResponse.SelectAll:
    case QuestionResponse.TrueFalse:
      return sendChoiceInteraction(
        question as QuizQuestion,
        answer,
        testId,
        success,
        client,
      );
    case QuestionResponse.FreeResponse:
    case QuestionResponse.Number:
      return sendFillInInteraction(question, answer, testId, success, client);
    case QuestionResponse.Matching: {
      const pairs = question.typeAttributes.matching ?? [];
      const responses = [...new Set(pairs.map((pair) => pair.response))];
      const selected: Record<string, string> = {};
      const correct: Record<string, string> = {};
      const source = pairs.map(({ option, response }, index) => {
        const id = `s-${index}`;
        correct[id] = `t-${responses.indexOf(response)}`;
        const value = Array.isArray(answer) ? answer[index] : undefined;
        const choice =
          typeof value === 'string' ? responses.indexOf(value) : -1;
        if (choice >= 0) selected[id] = `t-${choice}`;
        return { id, description: { 'en-US': option } };
      });
      const target = responses.map((response, index) => ({
        id: `t-${index}`,
        description: { 'en-US': response },
      }));
      const language = questionLanguageMap(question);
      await client.interactionMatching(
        testId,
        encodeURIComponent(question.cmi5QuestionId),
        selected,
        correct,
        source,
        target,
        language,
        language,
        success,
      );
      return;
    }
    default:
      logger.warn(
        'Unsupported question type; interaction statement skipped',
        { questionId: question.cmi5QuestionId, type: question.type },
        'auManager',
      );
      return;
  }
}

async function sendInteractions(
  activityContent: unknown,
  scoreData: unknown,
  attempt?: number,
  activityType = SlideActivityType.QUIZ,
): Promise<void> {
  const data = getInteractionData(activityContent, scoreData);
  if (!data) return;

  const client = interactionClient(activityType, attempt);
  const testId = encodeURIComponent(data.content.cmi5QuizId);
  const results = await Promise.allSettled(
    data.content.questions.map((question, index) =>
      sendQuestionInteraction(
        question,
        data.score.allAnswers[index],
        testId,
        activityType,
        client,
      ),
    ),
  );

  results.forEach((result) => {
    if (result.status === 'rejected') {
      logger.error(
        'Error sending interaction statement',
        { status: httpStatus(result.reason) },
        'auManager',
      );
    }
  });
}

export function sendDetailedInteractionStatements(
  activityContent: unknown,
  scoreData: unknown,
  attempt?: number,
  activityType = SlideActivityType.QUIZ,
): Promise<void> {
  return sendInteractions(activityContent, scoreData, attempt, activityType);
}

function responseStatus(error: unknown) {
  return isRecord(error) && isRecord(error.response)
    ? error.response.status
    : undefined;
}

async function readAutoGraderState(
  xapi: NonNullable<typeof cmi5Instance.xapi>,
  params: Parameters<typeof xapi.getState>[0],
) {
  try {
    const response = await xapi.getState(params);
    const ids = isRecord(response.data) ? response.data.autoGraders : undefined;
    if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string')) {
      throw new Error('Invalid autograder progress document');
    }
    return {
      completed: new Set(ids),
      etag: response.headers?.etag as string | undefined,
    };
  } catch (error) {
    if (responseStatus(error) === 404) return null;
    throw error;
  }
}

export async function getAutoGradersProgress(): Promise<Set<string>> {
  const xapi = cmi5Instance.xapi;
  if (!xapi) throw new Error('Cannot load AutoGrader progress without XAPI');
  const { actor, activityId } = cmi5Instance.getLaunchParameters();
  const snapshot = await readAutoGraderState(xapi, {
    agent: actor,
    activityId,
    stateId: AUTO_GRADER_STATE_ID,
  });
  return snapshot?.completed ?? new Set<string>();
}

function createAutoGraderStatement(
  uuid: string,
  actor: ReturnType<typeof cmi5Instance.getLaunchParameters>['actor'],
  activityId: string,
  registration: string,
  name?: string,
  scenarioActivityId?: string,
): Cmi5Statement {
  const contextTemplate = cmi5Instance.getLaunchData().contextTemplate;
  return {
    id: uuidv4(),
    actor,
    verb: XAPI.Verbs.ANSWERED,
    object: {
      objectType: 'Activity',
      id: `${activityId}/autograder/${uuid}`,
      definition: {
        name: { 'en-US': name || 'AutoGrader Task Completed' },
        description: { 'en-US': `AutoGrader task with UUID ${uuid}` },
        type: 'http://adlnet.gov/expapi/activities/assessment',
      },
    },
    context: {
      registration,
      extensions: contextTemplate.extensions,
      contextActivities: contextTemplate.contextActivities,
    },
    result: {
      success: true,
      ...(scenarioActivityId && {
        extensions: {
          'https://rangeos/extensions/activityId': scenarioActivityId,
        },
      }),
    },
    timestamp: new Date().toISOString(),
  };
}

export async function setAutoGradersProgress(
  uuid: string,
  name?: string,
  scenarioActivityId?: string,
): Promise<Set<string>> {
  const xapi = cmi5Instance.xapi;
  if (!xapi) throw new Error('XAPI is null');

  const { actor, activityId, registration } =
    cmi5Instance.getLaunchParameters();
  const params = { agent: actor, activityId, stateId: AUTO_GRADER_STATE_ID };
  let completed: Set<string>;
  for (let attempt = 1; ; attempt++) {
    const snapshot = await readAutoGraderState(xapi, params);
    completed = snapshot?.completed ?? new Set<string>();
    if (completed.has(uuid)) return completed;
    if (snapshot && !snapshot.etag) {
      throw new Error('Missing ETag on autograder progress document');
    }
    completed.add(uuid);
    try {
      await xapi.createState({
        ...params,
        matchHeader: snapshot ? 'If-Match' : 'If-None-Match',
        etag: snapshot?.etag ?? '*',
        state: { autoGraders: [...completed] } satisfies AutoGraderState,
      });
      break;
    } catch (error) {
      if (responseStatus(error) !== 412 || attempt >= 5) throw error;
    }
  }

  try {
    await xapi.sendStatement({
      statement: createAutoGraderStatement(
        uuid,
        actor,
        activityId,
        registration,
        name,
        scenarioActivityId,
      ),
    });
  } catch (error) {
    logger.error(
      'Failed to send AutoGrader completion statement',
      { status: httpStatus(error) },
      'lms',
    );
  }
  return completed;
}

export async function getSlideState(): Promise<State> {
  const xapi = cmi5Instance.xapi;
  if (!xapi) {
    logger.error(
      'Cannot load slide state without XAPI',
      undefined,
      'auManager',
    );
    throw new Error('An error occurred, XAPI null after authentication');
  }

  const { actor, activityId } = cmi5Instance.getLaunchParameters();
  const initialState: State = { currentSlide: 0, slides: [] };

  try {
    const result = await (xapi.getState({
      agent: actor,
      activityId,
      stateId: activityId + stateViewedSlides,
    }) as AxiosPromise<State>);
    return result?.data ?? initialState;
  } catch (error) {
    logger.error(
      'Could not get AU state',
      { status: httpStatus(error) },
      'auManager',
    );
    return initialState;
  }
}

function quizProgressStateIds(activityId: string, state: QuizState) {
  const suffix = `/${state.slideNumber}/${state.quizId}`;
  return {
    currentQuestionId: activityId + stateQuizCurrentQuestion + suffix,
    currentAnswersId: activityId + stateQuizCurrentAnswers + suffix,
  };
}

function ctfProgressStateId(activityId: string, state: CTFStateKey): string {
  return `${activityId}${CTF_PROGRESS_STATE_PATH}/${state.slideNumber}/${encodeURIComponent(state.ctfId)}`;
}

interface ReadOptions {
  /**
   * Rejects when it is unknown what is stored. Without it, such a read looks like
   * an activity that was never answered.
   */
  rejectFailure?: boolean;
}

export async function getCTFProgress(
  state: CTFStateKey,
  { rejectFailure = false }: ReadOptions = {},
): Promise<CTFState> {
  const xapi = cmi5Instance.xapi;
  if (!xapi) {
    logger.error(
      'Cannot load CTF progress without XAPI',
      undefined,
      'auManager',
    );
    throw new Error('An error occurred, XAPI null after authentication');
  }

  const { actor, activityId } = cmi5Instance.getLaunchParameters();
  const initialState: CTFState = {
    ...state,
    currentQuestion: 0,
    answers: {},
    grades: {},
    score: 0,
    submitted: false,
  };

  try {
    const result = await (xapi.getState({
      agent: actor,
      activityId,
      stateId: ctfProgressStateId(activityId, state),
    }) as AxiosPromise<CTFState>);
    if (rejectFailure && !isRecord(result?.data)) {
      throw new Error('Invalid CTF progress document');
    }
    return result?.data ?? initialState;
  } catch (error) {
    logger.warn(
      'CTF progress state was unavailable',
      { status: httpStatus(error) },
      'auManager',
    );
    if (rejectFailure && !isMissingDocument(error)) throw error;
    return initialState;
  }
}

/** The newest save on its way to each document. It ends after the older ones. */
const openSaves = new Map<
  string,
  {
    content: string;
    isCrossed: boolean;
    hasExtra: boolean;
    ended: Promise<unknown>;
  }
>();

export const hasOpenAnswers = () => openSaves.size > 0;

/**
 * Sends the newest save again when an extra one, as of a hidden page, was on its way with
 * others that differ. Their replies do not tell which one was stored last. Without a
 * difference another save could only replace what another window has stored since.
 */
async function keepNewest(
  stateId: string,
  content: string,
  send: () => Promise<unknown>,
  isExtra = document.visibilityState === 'hidden',
): Promise<void> {
  const older = openSaves.get(stateId);
  const sent = send();
  const save = {
    content,
    isCrossed: !!older && (older.isCrossed || older.content !== content),
    hasExtra: isExtra || !!older?.hasExtra,
    ended: Promise.allSettled([sent, older?.ended]),
  };
  openSaves.set(stateId, save);
  await save.ended;
  if (openSaves.get(stateId) === save) {
    openSaves.delete(stateId);
    if (save.isCrossed && save.hasExtra)
      await keepNewest(stateId, content, send, true);
  }
  await sent;
}

export async function setCTFProgress(state: CTFState): Promise<void> {
  const xapi = cmi5Instance.xapi;
  if (!xapi) {
    logger.error(
      'Cannot save CTF progress without XAPI',
      undefined,
      'auManager',
    );
    throw new Error('An error occurred, XAPI null after authentication');
  }

  const { actor, activityId } = cmi5Instance.getLaunchParameters();
  const stateId = ctfProgressStateId(activityId, state);
  try {
    await keepNewest(stateId, JSON.stringify(state), () =>
      keepWhenHidden(() =>
        xapi.createState({ agent: actor, activityId, stateId, state }),
      ),
    );
  } catch (error) {
    logger.error(
      'CTF progress could not be saved',
      { status: httpStatus(error) },
      'auManager',
    );
  }
}

// Older matching answers were saved by spreading the selection array into an object. A
// row that is missing there stays missing, and the quiz shows it as not answered.
function restoreAnswer(
  answer: AnswerType | Record<string, string>,
): AnswerType {
  if (!answer || typeof answer !== 'object' || Array.isArray(answer)) {
    return answer;
  }
  return Object.assign([] as string[], answer);
}

export async function getQuizProgress(
  quizState: QuizState,
  { rejectFailure = false }: ReadOptions = {},
): Promise<QuizState> {
  const xapi = cmi5Instance.xapi;
  if (!xapi) {
    logger.error(
      'Cannot load quiz progress without XAPI',
      undefined,
      'auManager',
    );
    throw new Error('An error occurred, XAPI null after authentication');
  }

  const { actor, activityId } = cmi5Instance.getLaunchParameters();
  const { currentQuestionId, currentAnswersId } = quizProgressStateIds(
    activityId,
    quizState,
  );

  // Answers can be stored without a question number, and a question number without
  // answers. The quiz then decides what it can show.
  const place = (
    xapi.getState({
      agent: actor,
      activityId,
      stateId: currentQuestionId,
    }) as AxiosPromise<{ currentQuestion?: number }>
  ).then(
    ({ data }) => data?.currentQuestion,
    () => undefined,
  );

  try {
    const { data } = await (xapi.getState({
      agent: actor,
      activityId,
      stateId: currentAnswersId,
    }) as AxiosPromise<{
      answers: (AnswerType | Record<string, string>)[];
    }>);
    const answers = data.answers.map(restoreAnswer);

    return { ...quizState, currentQuestion: await place, answers };
  } catch (error) {
    logger.warn(
      'Quiz progress state was unavailable',
      { status: httpStatus(error) },
      'auManager',
    );
    if (rejectFailure && !isMissingDocument(error)) throw error;
    return { ...quizState, currentQuestion: (await place) ?? 0, answers: [] };
  }
}

/**
 * What this page wrote for each quiz, by the id of the answers document: the newest
 * answers, the number of writes, and the newest write that was stored.
 */
const quizWrites = new Map<
  string,
  { answers: QuizState['answers']; sent: number; stored: number }
>();

/** Says that the newest answers of this page could not be stored and no save is open. */
export function hasUnsavedQuizAnswers(state: QuizState): boolean {
  const { activityId } = cmi5Instance.getLaunchParameters();
  const { currentAnswersId } = quizProgressStateIds(activityId, state);
  const writes = quizWrites.get(currentAnswersId);
  return (
    !!writes && writes.stored < writes.sent && !openSaves.has(currentAnswersId)
  );
}

export async function setQuizProgress(newState: QuizState): Promise<void> {
  const xapi = cmi5Instance.xapi;
  if (!xapi) {
    logger.error(
      'Cannot save quiz progress without XAPI',
      undefined,
      'auManager',
    );
    throw new Error('An error occurred, XAPI null after authentication');
  }

  const { actor, activityId } = cmi5Instance.getLaunchParameters();
  const { currentQuestionId, currentAnswersId } = quizProgressStateIds(
    activityId,
    newState,
  );

  try {
    const updates: Promise<unknown>[] = [];
    if (newState.currentQuestion !== undefined) {
      updates.push(
        xapi.createState({
          agent: actor,
          activityId,
          stateId: currentQuestionId,
          state: { currentQuestion: newState.currentQuestion },
        }),
      );
    }
    if (newState.answers !== undefined) {
      const params = { agent: actor, activityId, stateId: currentAnswersId };
      const writes = Object.assign(
        quizWrites.get(currentAnswersId) ?? { sent: 0, stored: 0 },
        { answers: newState.answers },
      );
      quizWrites.set(currentAnswersId, writes);
      const send = async (method: 'setState' | 'createState') => {
        const turn = ++writes.sent;
        const { answers } = writes;
        await keepWhenHidden(() =>
          xapi[method]({ ...params, state: { answers } }),
        );
        if (turn > writes.stored) {
          writes.stored = turn;
        } else if (answers !== writes.answers) {
          // A newer write was answered first, and this one can have replaced it.
          await replace();
        }
      };
      // An LMS can merge a POST with the stored answers, which brings back a choice
      // that the learner took away. A PUT replaces them.
      const replace = (): Promise<void> =>
        send('setState').catch((error) => {
          // A refused method has no status when the LMS is on another origin.
          if (![undefined, 403, 405, 501].includes(httpStatus(error)))
            throw error;
          return send('createState');
        });
      updates.push(
        keepNewest(currentAnswersId, JSON.stringify(newState.answers), replace),
      );
    }
    await Promise.all(updates);
  } catch (error) {
    logger.error(
      'Quiz progress could not be saved',
      { status: httpStatus(error) },
      'auManager',
    );
  }
}
