import {
  averageScore,
  type CourseAUProgress,
  type SlideActivityScore,
} from '@rapid-cmi5/cmi5-build-common';
import type { ResultScore } from '@xapi/xapi';

import { logger } from '../debug';
import { findStatement, provesAcceptance } from '../delivery/acceptedStatement';
import { cmi5Instance } from '../session/cmi5';
import { type UnitVerb, unitStatementId } from '../session/unitStatementId';
import {
  acceptedResult,
  isOwed,
  isOwedFromBefore,
  type KnownResult,
  noteOwed,
  rememberResult,
  withdrawOwed,
} from './AcceptedResult';
import {
  saveCourseAUProgressToLRS,
  trackProgressLoad,
} from './CourseAUProgressHelpers';
import { checkForDevMode } from './DevMode';
import { httpStatus, retryable } from './httpStatus';

type UnitScore = SlideActivityScore | null;
type LaunchData = ReturnType<typeof cmi5Instance.getLaunchData>;

/** The result of the unit in the record that the player holds. */
export interface UnitGrade {
  isPassed: boolean;
  score: UnitScore;
}

/** Tells if a result of an earlier visit may still be sent again. */
export type MayRepeat = () => boolean;

/** Reads the grade of this moment, or null while there is no record. */
type ReadGrade = () => Promise<UnitGrade | null>;

/** The request of one attempt, or null when nothing may be sent any more. */
type PrepareAttempt = (
  attempt: number,
) => Promise<(() => PromiseLike<unknown>) | null>;

/**
 * What the LMS was told about the unit since it was loaded. This is the one
 * owner of the unit result, however many events finish the unit. Each entry
 * tells whether the LMS accepted the statement, and is missing while none is on
 * its way.
 */
interface UnitReport {
  isCurrentLoad: () => boolean;
  lost: Set<UnitVerb>;
  completed?: Promise<boolean>;
  passed?: Promise<boolean>;
  /** The entries that only repeat a result of an earlier visit. */
  isRepeat: Partial<Record<UnitVerb, boolean>>;
  /** Settles with the reports of the unit that are on their way. */
  open?: Promise<void>;
}

/**
 * What became of a statement, or what the LMS was shown to have. One that is only
 * `sent` got an answer that looks like a success but does not show that the LMS
 * has the statement. It is not repeated in this visit, and nothing is stored
 * about it.
 */
type Delivery = 'failed' | 'sent' | KnownResult;

/** The waits before the second and the third attempt. */
const RETRY_DELAYS_MS = [1000, 3000];
/** How long the first question of a visit waits for the LMS. */
const QUESTION_LIMIT_MS = 5000;

let unitReport: UnitReport | undefined;

function getUnitReport(): UnitReport {
  if (!unitReport?.isCurrentLoad()) {
    unitReport = {
      isCurrentLoad: trackProgressLoad(),
      isRepeat: {},
      lost: new Set(),
    };
  }
  return unitReport;
}

/** Reads what the LMS allows this session to say about the unit. */
function getLaunchRules(): { isNormal: boolean; masteryScore?: number } {
  // A test launch has no launch data, and neither has one that did not sign in.
  const { launchMode, masteryScore }: Partial<LaunchData> =
    cmi5Instance.getLaunchData() ?? {};
  // The cmi5 client also accepts a mastery score that is written as text.
  const mastery = masteryScore === undefined ? NaN : Number(masteryScore);
  return {
    isNormal: launchMode === 'Normal',
    ...(!Number.isNaN(mastery) && { masteryScore: mastery }),
  };
}

function isNormalLaunch(): boolean {
  const { isNormal } = getLaunchRules();
  if (!isNormal) {
    logger.info(
      'The unit result is not sent because this is not a normal launch',
      undefined,
      'lms',
    );
  }
  return isNormal;
}

export const delay = (ms: number) =>
  new Promise<undefined>((resolve) => setTimeout(resolve, ms, undefined));

/**
 * Asks the LMS for the statement of an earlier attempt, whose answer can have
 * been lost. Resolves to nothing unless the LMS shows it.
 */
async function askForResult(verb: UnitVerb): Promise<KnownResult | undefined> {
  try {
    const parameters = cmi5Instance.getLaunchParameters();
    const statementId = unitStatementId(parameters, verb);
    const answer = await cmi5Instance.xapi?.getStatement({ statementId });
    const found = findStatement(
      answer?.data,
      statementId,
      `http://adlnet.gov/expapi/verbs/${verb}`,
    );
    const scaled = found?.result?.score?.scaled;
    const isScore = Number.isFinite(scaled) && Math.abs(Number(scaled)) <= 1;
    return found && { [verb]: true, score: isScore ? scaled : undefined };
  } catch (error) {
    logger.info(
      `The LMS did not show the ${verb} statement`,
      { status: httpStatus(error) },
      'lms',
    );
    return undefined;
  }
}

async function sendWithRetry(
  verb: UnitVerb,
  prepare: PrepareAttempt,
  readResult: () => KnownResult,
  mayGoOn: () => boolean,
): Promise<Delivery> {
  const report = getUnitReport();
  report.lost.delete(verb);
  for (let attempt = 0; ; attempt++) {
    // Another question or another window can have shown the result meanwhile.
    if (attempt > 0 && acceptedResult()[verb]) return 'sent';
    if (!mayGoOn()) return 'failed';
    const send = await prepare(attempt);
    if (!send) return 'failed';

    let response: PromiseLike<unknown>;
    try {
      response = send();
    } catch (error) {
      // The client throws for a statement that cmi5 forbids, and it would do so
      // again.
      logger.error(
        `The cmi5 client refused the ${verb} statement`,
        { reason: error instanceof Error ? error.message : String(error) },
        'lms',
      );
      return 'failed';
    }

    // The player can move to another address before the answer comes.
    const { baseURI } = document;
    try {
      const answer = await response;
      if (provesAcceptance(answer, baseURI)) return readResult();
      logger.warn(
        `The answer does not show that the LMS has the ${verb} statement`,
        { status: httpStatus(answer) },
        'lms',
      );
      return 'sent';
    } catch (error) {
      const details = { status: httpStatus(error), attempt: attempt + 1 };
      if (attempt >= RETRY_DELAYS_MS.length) {
        if (retryable(details.status)) report.lost.add(verb);
        logger.error(`Failed to send the ${verb} statement`, details, 'lms');
        return 'failed';
      }
      logger.warn(`Retrying the ${verb} statement`, details, 'lms');
    }
    // The question has only the time until the next attempt, so it delays nothing.
    const wait = delay(RETRY_DELAYS_MS[attempt]);
    const found = await Promise.race([askForResult(verb), wait]);
    if (found) return found;
    await wait;
  }
}

async function saveUnitRecord(isCurrentLoad: () => boolean): Promise<void> {
  // The store imports modules that import this one, so it is loaded on demand.
  const { store } = await import('../redux/store');
  const { courseAUProgress } = store.getState().au;
  if (!courseAUProgress || !isCurrentLoad()) return;
  await saveCourseAUProgressToLRS(courseAUProgress);
  // This save can reach the LMS after a later one and put older answers back.
  if (store.getState().au.courseAUProgress !== courseAUProgress) {
    await saveUnitRecord(isCurrentLoad);
  }
}

/** Saves a new result of the unit with the progress, for the next launch. */
function recordResult({ isCurrentLoad }: UnitReport, result: KnownResult) {
  // After another load the result belongs to a record that is no longer held.
  if (!isCurrentLoad() || !rememberResult(result)) return;
  saveUnitRecord(isCurrentLoad).catch((error) =>
    // The next save of the progress holds the result as well.
    logger.warn(
      'The unit result was not saved with the progress',
      { status: httpStatus(error) },
      'lms',
    ),
  );
}

/**
 * Sends the statement unless the LMS has it or it is on its way. One that the
 * LMS never accepted does not count, so a later event can send it again. A repeat
 * of an earlier visit has `mayRepeat`, which tells if it may still go on. It gives
 * way to a result of this visit, because its own answer can prove nothing or
 * never come.
 */
function sendOnce(
  verb: UnitVerb,
  prepare: PrepareAttempt,
  readResult: () => KnownResult,
  mayRepeat?: MayRepeat,
): Promise<boolean> {
  const report = getUnitReport();
  const open = report[verb];
  if (open && (mayRepeat || !report.isRepeat[verb])) return open;

  let isReplaced = (): boolean => false;
  const sending = sendWithRetry(
    verb,
    prepare,
    readResult,
    () => !mayRepeat || (mayRepeat() && !isReplaced()),
  ).then((delivery) => {
    if (delivery === 'failed') {
      // The report that took the place of this one also owns what follows.
      if (isReplaced()) return true;
      report[verb] = undefined;
    } else if (delivery !== 'sent') recordResult(report, delivery);
    return delivery !== 'failed';
  });
  isReplaced = () => report[verb] !== sending;
  report[verb] = sending;
  report.isRepeat[verb] = !!mayRepeat;
  return sending;
}

export function unitScore(unit: CourseAUProgress): UnitScore {
  return averageScore(unit, getLaunchRules().masteryScore);
}

/** Tells if the mastery score of the LMS allows a pass with this score. */
export function isHighEnough(score: UnitScore): boolean {
  const { masteryScore } = getLaunchRules();
  if (masteryScore === undefined) return true;
  return score?.scaled !== undefined && score.scaled >= masteryScore;
}

/**
 * The mastery score of the LMS has the last word about a pass. A lower score is
 * not sent as failed, because that would be final for the session while the
 * learner can still try again.
 */
function meetsMasteryScore(score: UnitScore): boolean {
  if (isHighEnough(score)) return true;

  const { masteryScore } = getLaunchRules();
  logger.info(
    score?.scaled === undefined
      ? 'Passed is not sent because the unit has no score for the mastery score'
      : 'Passed is not sent because the score is below the mastery score',
    { scaled: score?.scaled, masteryScore },
    'lms',
  );
  return false;
}

const mayReport = () => !checkForDevMode() && getLaunchRules().isNormal;

/**
 * Notes the results that are about to be sent, before the progress is saved. When
 * they do not arrive, the next launch still knows that the LMS needs them.
 */
export function noteOwedResults(verbs: UnitVerb[]): void {
  if (mayReport()) verbs.forEach(noteOwed);
}

/** Leaves the pass to the next one, because the latest attempt is a lower one. */
export function withdrawOwedPass(): void {
  withdrawOwed('passed');
}

/**
 * Tells if a missing result may be sent with this score. One that this visit has
 * sent without a proof is not repeated.
 */
export function isResultOwed(verb: UnitVerb, score: UnitScore): boolean {
  if (getUnitReport()[verb] || !isOwed(verb)) return false;
  return verb !== 'passed' || isHighEnough(score);
}

/** Lets a later attempt wait for this report. */
export function trackReport(sending: Promise<void>): Promise<void> {
  const report = getUnitReport();
  const open = Promise.allSettled([report.open, sending]).then(() => {
    if (report.open === open) report.open = undefined;
  });
  report.open = open;
  return sending;
}

export const hasLostResult = () => [...getUnitReport().lost].some(isOwed);

export const hasOpenResult = () =>
  !!unitReport?.open && unitReport.isCurrentLoad();

/** Waits for the open reports. Resolves to false after another load. */
export async function waitForReports(): Promise<boolean> {
  const report = getUnitReport();
  while (report.open) await report.open;
  return report.isCurrentLoad();
}

/**
 * Asks the LMS once for those of the results that an earlier visit noted, and
 * stores the ones that it has. Resolves to false when there was nothing to ask.
 */
export async function askForOwedResults(
  results: readonly UnitVerb[],
): Promise<boolean> {
  const verbs = results.filter(
    (verb) =>
      isOwedFromBefore(verb) ||
      (getUnitReport().lost.has(verb) && isOwed(verb)),
  );
  if (!verbs.length) return false;
  const report = getUnitReport();
  const limit = delay(QUESTION_LIMIT_MS);
  await Promise.all(
    verbs.map(async (verb) => {
      const found = await Promise.race([askForResult(verb), limit]);
      if (found) recordResult(report, found);
    }),
  );
  return true;
}

/** Resolves to whether the LMS accepted the statement. */
export async function sendUnitCompleted(
  mayRepeat?: MayRepeat,
): Promise<boolean> {
  if (!isNormalLaunch()) return false;
  if (acceptedResult().completed) return true;
  return sendOnce(
    'completed',
    async () => () => cmi5Instance.complete(),
    () => ({ completed: true }),
    mayRepeat,
  );
}

/**
 * Sends passed if the score allows it. Another attempt after a failure takes the
 * grade of that moment from `readGrade`, because the learner can have tried the
 * activities again. Resolves to whether the LMS accepted the statement.
 */
export async function sendUnitPassed(
  score: UnitScore,
  readGrade: ReadGrade,
  mayRepeat?: MayRepeat,
): Promise<boolean> {
  if (!isNormalLaunch()) return false;
  if (acceptedResult().passed) return true;
  const report = getUnitReport();
  if (report.passed && (mayRepeat || !report.isRepeat.passed)) {
    if (await report.passed) return true;
    // The report that failed can have started before the grade of this moment.
    const latest = report.isCurrentLoad() ? await readGrade() : null;
    return (
      !!latest?.isPassed && sendUnitPassed(latest.score, readGrade, mayRepeat)
    );
  }
  if (!meetsMasteryScore(score)) {
    recordResult(report, { heldBack: true });
    return false;
  }

  let grade: UnitGrade = { isPassed: true, score };
  return sendOnce(
    'passed',
    async (attempt) => {
      if (attempt > 0) {
        // After another load the store holds the record of that load.
        if (report.isCurrentLoad()) grade = (await readGrade()) ?? grade;
        if (!grade.isPassed) {
          logger.info(
            'Passed is not sent again because the unit is no longer passed',
            undefined,
            'lms',
          );
          return null;
        }
        if (!meetsMasteryScore(grade.score)) {
          recordResult(report, { heldBack: true });
          return null;
        }
      }
      const result = grade.score as ResultScore | null;
      return () => (result ? cmi5Instance.pass(result) : cmi5Instance.pass());
    },
    () => ({ passed: true, score: grade.score?.scaled }),
    mayRepeat,
  );
}
