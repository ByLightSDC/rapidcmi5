import { fireEvent, render, screen } from '@testing-library/react';
import { Provider, useSelector } from 'react-redux';
import { REHYDRATE } from 'redux-persist';
import {
  type AuContextProps,
  MoveOnCriteriaEnum,
  QuestionGrading,
  QuestionResponse,
  type QuizContent,
  type QuizState,
} from '@rapid-cmi5/cmi5-build-common';
import { AuQuiz } from '@rapid-cmi5/ui';

import { refreshLoggingConfig } from '../debug';
import { installFakeClock } from '../delivery/testSupport/fakeClock';
import { createStoreClient } from '../delivery/testSupport/fakeStore';
import { setAllAutoGraderUUIDs } from '../redux/activitySessionReducer';
import { setActiveTab } from '../redux/navigationReducer';
import { store } from '../redux/store';
import { cmi5Instance } from '../session/cmi5';
import { useActivitySession } from './useActivitySession';

// The package entry loads every editor plugin, which Jest cannot parse.
jest.mock('@rapid-cmi5/ui', () => ({
  AuQuiz: jest.requireActual(
    '../../../../../packages/ui/src/lib/cmi5/quiz/Quiz',
  ).AuQuiz,
  config: {},
  commonAppReducer: (state = {}) => state,
}));
// The look of a lesson and the Markdown of a question load the same plugins.
jest.mock(
  '../../../../../packages/ui/src/lib/cmi5/hooks/useLessonThemeStyles',
  () => ({ maxFormWidths: {}, useLessonThemeStyles: () => ({}) }),
);
jest.mock(
  '../../../../../packages/ui/src/lib/cmi5/markdown/MarkdownConvertor',
  () => ({
    MarkdownConvertorQuiz: ({ markdown }: { markdown: string }) => markdown,
  }),
);

const unit = 'https://example.com/lakes';
const answersOf = (quizId: string) =>
  `${unit}/states/quizProgress/currentAnswers/1/${quizId}`;
const placeOf = (quizId: string) =>
  `${unit}/states/quizProgress/currentQuesion/1/${quizId}`;

const quizWith = (quizId: string, questionCount: number): QuizContent => ({
  cmi5QuizId: quizId,
  passingScore: 80,
  moveOnCriteria: MoveOnCriteriaEnum.Completed,
  questions: Array.from({ length: questionCount }, (_, index) => ({
    cmi5QuestionId: `question-${index + 1}`,
    question: `Lake ${index + 1}?`,
    type: QuestionResponse.FreeResponse,
    typeAttributes: { correctAnswer: 'Como', grading: QuestionGrading.Exact },
  })),
});

/** One shuffled question with two choices, of which several can be right. */
const choices: QuizContent = {
  ...quizWith('choices', 0),
  questions: [
    {
      cmi5QuestionId: 'question-1',
      question: 'Lakes?',
      type: QuestionResponse.SelectAll,
      typeAttributes: {
        correctAnswer: '',
        options: ['Como', 'Garda'].map((text) => ({ text, correct: true })),
        shuffleAnswers: true,
        grading: QuestionGrading.Exact,
      },
    },
  ],
};

/** A question with a text and one with four rows to match. */
const lakeAndMatch: QuizContent = {
  ...quizWith('match', 2),
  questions: quizWith('match', 2).questions.map((question, index) =>
    index === 1
      ? {
          ...question,
          type: QuestionResponse.Matching,
          typeAttributes: {
            ...question.typeAttributes,
            matching: ['Como', 'Garda', 'Iseo', 'Orta'].map((response) => ({
              option: `Near ${response}`,
              response,
            })),
          },
        }
      : question,
  ),
};

/** A question with a text and one with a number. */
const lakeAndHeight: QuizContent = {
  ...quizWith('heights', 2),
  questions: quizWith('heights', 2).questions.map((question, index) =>
    index === 1
      ? {
          ...question,
          type: QuestionResponse.Number,
          typeAttributes: { ...question.typeAttributes, correctAnswer: 199 },
        }
      : question,
  ),
};

type Reply = 'at once' | 'never' | 'refused' | number;

const isTree = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

/** Some stores merge what they get with what they have, also inside a list. */
function mergeEveryLevel(stored: unknown, sent: unknown): unknown {
  if (!isTree(stored) || !isTree(sent)) return sent;
  const merged = Object.entries(sent).map(([name, value]) => [
    name,
    mergeEveryLevel(stored[name], value),
  ]);
  return Object.assign(
    Array.isArray(stored) ? [...stored] : { ...stored },
    Object.fromEntries(merged),
  );
}

/** Stands where `fetch` is, and answers each read after the time that a test sets. */
function createLms() {
  const documents = new Map<string, unknown>();
  const writes: string[] = [];
  const asked: string[] = [];
  const replies = new Map<string, Reply>();
  const lms = {
    documents,
    /** The documents that were written, in order. */
    writes,
    /** The method and the document of every write that arrived, in order. */
    asked,
    /** The documents whose write goes on after the page has closed. */
    outliving: [] as string[],
    /** Merges a POST with the stored document, which a PUT always replaces. */
    mergesPosts: false,
    /**
     * Answers each PUT with this status, or ends its connection, and stores nothing.
     * Only a PUT with a lost reply is stored before its connection ends.
     */
    refusesPut: undefined as
      | number
      | 'disconnected'
      | 'a lost reply'
      | undefined,
    /** Ends the connection of every write, which then stores nothing. */
    isOffline: false,
    reply: 'at once' as Reply,
    /** Refuses the writes of these documents, which then store nothing. */
    refusesWrites: (_id: string): boolean => false,
    /** Keeps each write back until the test lets it go on. */
    holdsWrites: false,
    /** Refuses, a moment after it was sent, each write that outlives the page. */
    hasNoRoom: false,
    /** Stores each write, and answers it when the test lets it go on again. */
    holdsReplies: false,
    /** Stores each write and never answers it. */
    losesReplies: false,
    /** Stores the next write but reports a gateway timeout. */
    timeoutAfterWrite: false,
    held: [] as { id: string; body: string; goOn: () => void }[],
    /** Answers the reads of one document in another way than the rest. */
    replies,
    fetch: async (input: unknown, init: RequestInit = {}) => {
      const id = new URL(String(input)).searchParams.get('stateId') ?? '';
      const respond = (status: number, body?: unknown) =>
        ({
          ok: status < 300,
          status,
          url: String(input),
          text: async () => (body === undefined ? '' : JSON.stringify(body)),
        }) as Response;
      // The browser also takes the name of a method in lower case.
      const method = init.method?.toUpperCase();
      if (method === 'POST' || method === 'PUT') {
        asked.push(`${method} ${id}`);
        if (init.keepalive) lms.outliving.push(id);
        if (init.keepalive && lms.hasNoRoom) {
          await new Promise((resolve) => {
            setTimeout(resolve, 0);
          });
          throw new TypeError('Failed to fetch');
        }
        if (lms.refusesWrites(id)) return respond(503);
        if (lms.holdsWrites) {
          await new Promise<void>((resolve) => {
            lms.held.push({ id, body: String(init.body), goOn: resolve });
          });
        }
        const refusal = method === 'PUT' ? lms.refusesPut : undefined;
        if (lms.isOffline || refusal === 'disconnected')
          throw new TypeError('Failed to fetch');
        if (typeof refusal === 'number') return respond(refusal);
        writes.push(id);
        const sent = JSON.parse(String(init.body));
        documents.set(
          id,
          method === 'POST' && lms.mergesPosts
            ? mergeEveryLevel(documents.get(id), sent)
            : sent,
        );
        if (lms.timeoutAfterWrite) {
          lms.timeoutAfterWrite = false;
          return respond(504);
        }
        if (refusal === 'a lost reply') throw new TypeError('Failed to fetch');
        if (lms.losesReplies) return new Promise<Response>(() => undefined);
        if (lms.holdsReplies) {
          await new Promise<void>((resolve) => {
            lms.held.push({ id, body: String(init.body), goOn: resolve });
          });
        }
        return respond(204);
      }
      const reply = replies.get(id) ?? lms.reply;
      if (reply === 'refused') return respond(503);
      if (reply === 'never') return new Promise<Response>(() => undefined);
      const stored = documents.get(id);
      if (typeof reply === 'number') {
        await new Promise<void>((resolve) => {
          setTimeout(resolve, reply);
        });
      }
      return stored === undefined ? respond(404) : respond(200, stored);
    },
  };
  return lms;
}

/** The lesson stays on the page, also on a slide without a quiz. */
function Slide({ quizzes }: { quizzes: QuizContent[] | null }) {
  const session = useActivitySession(false);
  const auProps: Partial<AuContextProps> = {
    activeTab: 1,
    isAuthenticated: true,
    submitScore: () => undefined,
    getActivityCache: async (_type, state) =>
      await session.handleGetQuizProgress(state as QuizState),
    setActivityCache: (_type, state) => {
      session.handleSetQuizProgress(state as QuizState);
    },
  };
  return quizzes?.map((content) => (
    <AuQuiz key={content.cmi5QuizId} auProps={auProps} content={content} />
  ));
}

/** A lesson that draws its slide again at every change of its state. */
function LiveSlide({ quizzes }: { quizzes: QuizContent[] | null }) {
  useSelector((state) => state);
  return <Slide quizzes={quizzes} />;
}

describe('the stored answers of a quiz', () => {
  let lms: ReturnType<typeof createLms>;
  let clock: ReturnType<typeof installFakeClock>;
  let endTest: () => Promise<void>;
  let show: (quizzes: QuizContent[] | null) => Promise<void>;
  /** Draws the lesson again, which gives the quiz new handlers. */
  let redraw: () => Promise<void>;
  let isLive: boolean;

  const lake = quizWith('lake', 1);
  const three = quizWith('three', 3);

  /** A page that loads again knows nothing of what the last one had read. */
  const forgetPage = () =>
    store.dispatch({
      type: REHYDRATE,
      key: 'root',
      payload: {
        activitySession: { quizCache: {}, ctfCache: {}, autoGraderCache: null },
      },
    });

  beforeEach(() => {
    localStorage.setItem(
      'cmi5-player-logging-config',
      JSON.stringify({ enabled: false }),
    );
    refreshLoggingConfig();
    isLive = true;
    clock = installFakeClock();
    lms = createLms();
    const realFetch = globalThis.fetch;
    globalThis.fetch = lms.fetch as typeof fetch;
    Object.assign(cmi5Instance, {
      xapi: createStoreClient(),
      getLaunchParameters: () => ({
        actor: { objectType: 'Agent', mbox: 'mailto:learner@example.com' },
        activityId: unit,
      }),
    });
    const setActEnvironment = (isOn: boolean) =>
      Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: isOn });
    setActEnvironment(false);
    forgetPage();

    const page = render(<Provider store={store}>{null}</Provider>);
    let onPage: QuizContent[] | null = null;
    redraw = () => show(onPage);
    show = async (quizzes) => {
      onPage = quizzes;
      // The quizzes are on the second slide.
      store.dispatch(setActiveTab(quizzes ? 1 : 0));
      page.rerender(
        <Provider store={store}>
          {isLive ? (
            <LiveSlide quizzes={quizzes} />
          ) : (
            <Slide quizzes={quizzes} />
          )}
        </Provider>,
      );
      await clock.settle();
    };
    endTest = async () => {
      page.unmount();
      Reflect.deleteProperty(document, 'visibilityState');
      await clock.settle();
      forgetPage();
      globalThis.fetch = realFetch;
      clock.restore();
      setActEnvironment(true);
    };
  });

  afterEach(() => endTest());

  const keep = (answers: unknown[], place?: number, quizId = 'lake') => {
    lms.documents.set(answersOf(quizId), { answers });
    if (place !== undefined)
      lms.documents.set(placeOf(quizId), { currentQuestion: place });
  };
  const stored = (quizId = 'lake') => lms.documents.get(answersOf(quizId));
  const setVisibility = async (state: DocumentVisibilityState) => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: state,
    });
    fireEvent(document, new Event('visibilitychange'));
    await clock.settle();
  };
  const fields = () =>
    screen
      .queryAllByPlaceholderText('Your Answer...')
      .map((field) => (field as HTMLInputElement).value);
  const type = async (value: string, field = 0) => {
    fireEvent.change(screen.getAllByPlaceholderText('Your Answer...')[field], {
      target: { value },
    });
    await clock.settle();
  };
  const step = async (direction: 'back' | 'on') => {
    fireEvent.click(
      screen.getAllByTestId('minor-button')[direction === 'back' ? 0 : 1],
    );
    await clock.settle();
  };

  it.each<Reply>(['at once', 50, 500])(
    'come back and stay the same when the unit is only looked at, with a reply %s',
    async (reply) => {
      keep(['Garda'], 0);
      lms.reply = reply;
      await show([lake]);
      await clock.advance(1_000);
      expect(fields()).toEqual(['Garda']);
      await redraw();
      await clock.advance(10_000);
      await show(null);
      expect(stored()).toEqual({ answers: ['Garda'] });
      expect(lms.documents.get(placeOf('lake'))).toEqual({
        currentQuestion: 0,
      });
    },
  );

  /** Changes the state of the lesson many times before the page can be drawn again. */
  const changeLesson = async () => {
    for (let step = 0; step < 30; step++) {
      await Promise.resolve();
      store.dispatch(setAllAutoGraderUUIDs([`grader-${step}`]));
    }
  };

  it.each([undefined, 0, 1])(
    'are not written when the lesson is drawn between the read and the quiz (question number: %s)',
    async (place) => {
      keep(['Garda', 'Iseo'], place, 'two');
      const isRead = () =>
        Boolean(
          store.getState().activitySession.quizCache['1/two']?.answers?.length,
        );
      let changes: Promise<void> | undefined;
      const stop = store.subscribe(() => {
        if (!changes && isRead()) changes = changeLesson();
      });
      await show([quizWith('two', 2)]);
      stop();
      await changes;
      expect(changes).toBeDefined();
      expect(fields()).toEqual([place ? 'Iseo' : 'Garda']);
      await clock.advance(10_000);
      expect(lms.writes).toEqual([]);

      await step(place ? 'back' : 'on');
      expect(stored('two')).toEqual({ answers: ['Garda', 'Iseo'] });
      expect(lms.documents.get(placeOf('two'))).toEqual({
        currentQuestion: place ? 0 : 1,
      });
    },
  );

  it('are not written when the lesson is drawn again and nothing has changed', async () => {
    keep(['Garda', 'Iseo'], 1, 'two');
    await show([quizWith('two', 2)]);
    await clock.advance(10_000);
    await redraw();
    await changeLesson();
    await clock.advance(10_000);
    expect(fields()).toEqual(['Iseo']);
    expect(lms.writes).toEqual([]);
  });

  it('come back in a quiz with one question when no question number is stored', async () => {
    keep(['Garda']);
    await show([lake]);
    expect(fields()).toEqual(['Garda']);
    await clock.advance(10_000);
    await show(null);
    expect(stored()).toEqual({ answers: ['Garda'] });
  });

  it('come back by their place in a quiz with several questions', async () => {
    keep(['Garda', 'Iseo', null], undefined, 'three');
    await show([three]);
    expect(fields()).toEqual(['Garda']);
    await clock.advance(10_000);

    await step('on');
    expect(fields()).toEqual(['Iseo']);
    expect(lms.documents.get(placeOf('three'))).toEqual({ currentQuestion: 1 });
    expect(stored('three')).toEqual({ answers: ['Garda', 'Iseo', null] });
  });

  it.each([undefined, 1])(
    'come back without the one that cannot be understood (question number: %s)',
    async (place) => {
      keep(['Garda', [1], 'Iseo'], place, 'three');
      await show([three]);
      expect(fields()).toEqual([place ? '' : 'Garda']);
      if (!place) await step('on');
      await type('Orta');
      await show(null);
      expect(stored('three')).toEqual({ answers: ['Garda', 'Orta', 'Iseo'] });
    },
  );

  it('are replaced as soon as the learner answers and goes on when there are fewer of them', async () => {
    keep(['Garda', 'Iseo'], 1, 'three');
    await show([three]);
    await type('Como');
    await step('on');
    await type('Orta');
    await step('on');
    expect(stored('three')).toEqual({ answers: ['Como', 'Orta', null] });
    expect(lms.documents.get(placeOf('three'))).toEqual({ currentQuestion: 2 });
  });

  it('stay as they are when they do not fit the questions, until the learner answers', async () => {
    keep(['Garda', 'Iseo'], 1, 'three');
    await show([three]);
    await step('on');
    await redraw();
    await clock.advance(10_000);
    await show(null);
    expect(stored('three')).toEqual({ answers: ['Garda', 'Iseo'] });
    expect(lms.writes).toEqual([]);
    await show([three]);
    await show(null);
    expect(lms.writes).toEqual([]);
    await show([three]);
    await type('Como');
    await show(null);
    expect(stored('three')).toEqual({ answers: ['Como', null, null] });
  });

  it('stay as they are when the read is refused, until the learner answers', async () => {
    keep(['Garda', 'Iseo', null], 1, 'three');
    lms.reply = 'refused';
    await show([three]);
    expect(fields()).toEqual(['']);
    await step('on');
    await clock.advance(10_000);
    await redraw();
    expect(stored('three')).toEqual({ answers: ['Garda', 'Iseo', null] });
    await type('Orta');
    await clock.advance(5_000);
    expect(stored('three')).toEqual({ answers: [null, 'Orta', null] });
  });

  it('get no question number after a refused read, and are read again on return', async () => {
    keep(['Garda', [1]], undefined, 'two');
    lms.reply = 'refused';
    await show([quizWith('two', 2)]);
    await step('on');
    await show(null);
    expect(lms.writes).toEqual([]);

    keep(['Garda', 'Iseo'], undefined, 'two');
    lms.reply = 'at once';
    await show([quizWith('two', 2)]);
    expect(fields()).toEqual(['Garda']);
  });

  it('keep the quiz closed until a slow read ends', async () => {
    keep(['Garda', 'Iseo'], 1, 'two');
    lms.reply = 60_000;
    await show([quizWith('two', 2)]);
    await clock.advance(59_000);
    expect(fields()).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Submit' })).toBeNull();
    expect(lms.writes).toEqual([]);
    await clock.advance(1_000);
    expect(fields()).toEqual(['Iseo']);
    await show(null);
    expect(stored('two')).toEqual({ answers: ['Garda', 'Iseo'] });
    expect(lms.documents.get(placeOf('two'))).toEqual({ currentQuestion: 1 });
  });

  it.each<Reply>(['never', 20_000])(
    'stay as they are when the slide is left during a read with the reply %s',
    async (reply) => {
      keep(['Garda', 'Iseo'], 1, 'two');
      lms.reply = reply;
      await show([quizWith('two', 2)]);
      await clock.advance(11_000);
      expect(fields()).toEqual([]);
      await show(null);
      await clock.advance(20_000);
      expect(stored('two')).toEqual({ answers: ['Garda', 'Iseo'] });
      expect(lms.documents.get(placeOf('two'))).toEqual({ currentQuestion: 1 });
      expect(lms.writes).toEqual([]);
    },
  );

  it('come back at the end of a slow read when the lesson is drawn again meanwhile', async () => {
    isLive = false;
    keep(['Garda'], 0);
    lms.reply = 12_000;
    await show([lake]);
    await clock.advance(8_000);
    await redraw();
    await clock.advance(4_000);
    expect(fields()).toEqual(['Garda']);
  });

  it('are replaced five seconds after an answer when the lesson is drawn again meanwhile', async () => {
    isLive = false;
    keep(['Garda'], 0);
    lms.reply = 'refused';
    await show([lake]);
    await type('Orta');
    await clock.advance(4_000);
    await redraw();
    await clock.advance(1_000);
    expect(stored()).toEqual({ answers: ['Orta'] });
  });

  it('do not replace newer ones on the page when the read of an earlier visit ends', async () => {
    keep(['Garda'], 0);
    lms.reply = 20_000;
    await show([lake]);
    await show(null);
    lms.reply = 'at once';
    await show([lake]);
    await type('Como');
    await show(null);
    await clock.advance(20_000);
    await show([lake]);
    expect(fields()).toEqual(['Como']);
    expect(stored()).toEqual({ answers: ['Como'] });
  });

  it('are the newest ones after a refused save, other slides and a late write', async () => {
    await show([three]);
    await type('Como');
    lms.refusesWrites = () => true;
    await show(null);
    lms.refusesWrites = () => false;
    lms.holdsWrites = true;
    store.dispatch(setActiveTab(2));
    await clock.settle();
    lms.holdsWrites = false;

    await show([three]);
    await type('Orta');
    await step('on');
    for (const { goOn } of lms.held) goOn();
    await clock.settle();
    expect(stored('three')).toEqual({ answers: ['Orta', null, null] });
    expect(lms.documents.get(placeOf('three'))).toEqual({ currentQuestion: 1 });
  });

  it.each([1, 2])(
    'are saved again when the learner leaves the quiz after %s refused saves',
    async (refusals) => {
      await show([three]);
      await type('Como');
      lms.refusesWrites = () => true;
      for (let visit = 0; visit < refusals; visit += 1) {
        await show([three]);
        await show(null);
      }
      lms.refusesWrites = () => false;
      store.dispatch(setActiveTab(2));
      await clock.settle();
      expect(lms.writes).toEqual([]);

      await show([three]);
      expect(fields()).toEqual(['Como']);
      await show(null);
      expect(stored('three')).toEqual({ answers: ['Como', null, null] });
      expect(lms.documents.get(placeOf('three'))).toEqual({
        currentQuestion: 0,
      });
    },
  );

  /** Answers the first question and leaves the quiz while every write is refused. */
  const leaveWithRefusedSave = async () => {
    await show([three]);
    await type('Como');
    lms.refusesWrites = () => true;
    await show(null);
    lms.refusesWrites = () => false;
    expect(lms.writes).toEqual([]);
  };

  it('are saved again when the learner only opens the quiz after a refused save', async () => {
    await leaveWithRefusedSave();
    await show([three]);
    expect(fields()).toEqual(['Como']);
    await clock.advance(5_000);
    expect(stored('three')).toEqual({ answers: ['Como', null, null] });
    expect(lms.documents.get(placeOf('three'))).toEqual({ currentQuestion: 0 });
  });

  it('are sent once when the learner opens the quiz after a refused save', async () => {
    await leaveWithRefusedSave();
    await show([three]);
    await clock.advance(10_000);
    expect([...lms.writes].sort()).toEqual(
      [answersOf('three'), placeOf('three')].sort(),
    );

    await show(null);
    lms.writes.length = 0;
    await show([three]);
    await clock.advance(10_000);
    expect(lms.writes).toEqual([]);
  });

  it('are saved as they are on the page when the learner changes them after a refused save', async () => {
    await show([three]);
    await type('Como');
    lms.refusesWrites = () => true;
    await show(null);
    lms.refusesWrites = () => false;
    await show([three]);
    await type('Orta');
    await show(null);
    expect(stored('three')).toEqual({ answers: ['Orta', null, null] });
  });

  it('are saved again with the question number when only that was refused', async () => {
    await show([three]);
    await type('Como');
    lms.refusesWrites = (id) => id === placeOf('three');
    await step('on');
    await show(null);
    expect(lms.documents.has(placeOf('three'))).toBe(false);
    lms.refusesWrites = () => false;
    await show([three]);
    await show(null);
    expect(lms.documents.get(placeOf('three'))).toEqual({ currentQuestion: 1 });
  });

  /** Lets the last write go on that is held for this document and has this text. */
  const letGo = async (id: string, text = '') => {
    const last = lms.held
      .filter((write) => write.id === id && write.body.includes(text))
      .at(-1);
    lms.held = lms.held.filter((write) => write !== last);
    last?.goOn();
    await clock.settle();
  };

  /**
   * The quiz saves an answer after five seconds, then the learner changes it and
   * leaves. The older answer is stored last, and the newer save ends last.
   */
  const crossSaves = async () => {
    lms.holdsWrites = true;
    await type('Como');
    await clock.advance(5_000);
    await type('Orta');
    await show(null);
    await letGo(answersOf('three'), 'Orta');
    await letGo(answersOf('three'), 'Como');
    await letGo(placeOf('three'));
    await letGo(placeOf('three'));
    lms.holdsWrites = false;
    expect(stored('three')).toEqual({ answers: ['Como', null, null] });
  };

  it.each<[string, () => void]>([
    ['nothing was stored', () => undefined],
    ['the stored ones did not fit', () => keep(['Garda', 'Iseo'], 1, 'three')],
    [
      'the stored ones could not be read',
      () => {
        keep(['Garda', 'Iseo', null], 1, 'three');
        lms.reply = 'refused';
      },
    ],
  ])(
    'are saved again by an unchanged quiz after two saves crossed when %s',
    async (_name, prepare) => {
      prepare();
      await show([three]);
      await crossSaves();

      await show([three]);
      expect(fields()).toEqual(['Orta']);
      await show(null);
      expect(stored('three')).toEqual({ answers: ['Orta', null, null] });
      expect(lms.documents.get(placeOf('three'))).toEqual({
        currentQuestion: 0,
      });
    },
  );

  it('open again when only the question number of a new answer was stored', async () => {
    keep([[2]], undefined, 'choices');
    const isChosen = (text: string) =>
      screen.getByLabelText<HTMLInputElement>(text).checked;
    lms.refusesWrites = (id) => id === answersOf('choices');
    await show([choices]);
    fireEvent.click(screen.getByText('Como'));
    await show(null);
    expect(stored('choices')).toEqual({ answers: [[2]] });
    expect(lms.documents.has(placeOf('choices'))).toBe(true);

    lms.refusesWrites = () => false;
    forgetPage();
    await show([choices]);
    expect(isChosen('Como')).toBe(false);
    fireEvent.click(screen.getByText('Como'));
    await show(null);
    expect(stored('choices')).toEqual({ answers: [[0]] });
  });

  it('are stored with their question number when the page closes before the first reply', async () => {
    await show([lakeAndHeight]);
    lms.losesReplies = true;
    await type('Como');
    await step('on');
    await type('199');
    await type('');
    await show(null);
    expect(stored('heights')).toEqual({ answers: ['Como', null] });
    expect(lms.documents.get(placeOf('heights'))).toEqual({
      currentQuestion: 1,
    });

    lms.losesReplies = false;
    forgetPage();
    await show([lakeAndHeight]);
    await type('199');
    await show(null);
    expect(stored('heights')).toEqual({ answers: ['Como', '199'] });
  });

  it.each([undefined, 1])(
    'open with the others when a number was stored empty (question number: %s)',
    async (place) => {
      keep(['Como', ''], place, 'heights');
      await show([lakeAndHeight]);
      expect(fields()).toEqual([place ? '' : 'Como']);
      expect(screen.getByText('1 left to answer')).toBeTruthy();
      await show(null);
      expect(stored('heights')).toEqual({ answers: ['Como', null] });
    },
  );

  it.each([false, true])(
    'without a question number come back after the learner only moved (save refused: %s)',
    async (isRefused) => {
      keep(['Garda', 'Iseo', null], undefined, 'three');
      lms.refusesWrites = (id) => isRefused && id === answersOf('three');
      await show([three]);
      await step('on');
      await show(null);

      forgetPage();
      await show([three]);
      expect(fields()).toEqual(['Iseo']);
      expect(stored('three')).toEqual({ answers: ['Garda', 'Iseo', null] });
    },
  );

  it.each<[string, unknown]>([
    ['a list', ['', '', null, 'Orta']],
    ['rows by number', { 0: '', 1: '', 3: 'Orta' }],
  ])(
    'keep every row of a match that was stored with a gap as %s',
    async (_name, record) => {
      keep(['Como', record], 0, 'match');
      await show([lakeAndMatch]);
      expect(screen.getByText('1 left to answer')).toBeTruthy();
      await show(null);
      expect(stored('match')).toEqual({
        answers: ['Como', ['', '', '', 'Orta']],
      });
    },
  );

  it('are not needed to come back to the question where the learner was', async () => {
    const place = () => screen.getByText(/^Question \d+ of \d+$/).textContent;
    await show([three]);
    await step('on');
    await step('on');
    await show(null);
    await show([three]);
    expect(place()).toBe('Question 3 of 3');

    await show(null);
    forgetPage();
    await show([three]);
    expect(place()).toBe('Question 3 of 3');
    expect(stored('three')).toEqual({ answers: [null, null, null] });
  });

  it('are kept apart for two quizzes on one slide', async () => {
    keep(['Garda'], 0);
    keep(['Iseo'], 0, 'second');
    await show([lake, quizWith('second', 1)]);
    expect(fields()).toEqual(['Garda', 'Iseo']);
    await type('Orta', 1);
    await clock.advance(5_000);
    await show(null);
    expect(stored('second')).toEqual({ answers: ['Orta'] });
    expect(stored()).toEqual({ answers: ['Garda'] });
  });

  it('are empty when a quiz that was never answered is left', async () => {
    await show([lake]);
    await show(null);
    expect(stored()).toEqual({ answers: [null] });
    forgetPage();
    await show([lake]);
    expect(fields()).toEqual(['']);
  });

  it('are written alone after five seconds, and with the question number when the quiz is left', async () => {
    isLive = false;
    await show([lake]);
    await type('Garda');
    await clock.advance(5_000);
    expect(stored()).toEqual({ answers: ['Garda'] });
    expect(lms.writes).toEqual([answersOf('lake')]);
    await show(null);
    expect(lms.documents.get(placeOf('lake'))).toEqual({ currentQuestion: 0 });
  });

  it('come back at the newest question when the saves of an unchanged quiz cross', async () => {
    isLive = false;
    keep(['Garda', 'Iseo', null], 0, 'three');
    await show([three]);
    lms.holdsWrites = true;
    await clock.advance(5_000);
    await step('on');
    await show(null);
    const answers = answersOf('three');
    const place = placeOf('three');
    await letGo(answers);
    await letGo(place);
    await letGo(place);
    await letGo(place);
    await letGo(answers);
    await letGo(answers);
    expect(lms.held).toEqual([]);

    lms.holdsWrites = false;
    forgetPage();
    await show([three]);
    expect(fields()).toEqual(['Iseo']);
    expect(lms.documents.get(place)).toEqual({ currentQuestion: 1 });
  });

  it('are emptied when the learner resets the quiz', async () => {
    keep(['Garda'], 0);
    await show([lake]);
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    await clock.settle();
    await clock.advance(5_000);
    expect(stored()).toEqual({ answers: [null] });
  });

  it('are written with the question when the learner answers and goes on', async () => {
    await show([three]);
    await type('Como');
    await step('on');
    expect(stored('three')).toEqual({ answers: ['Como', null, null] });
    expect(lms.documents.get(placeOf('three'))).toEqual({ currentQuestion: 1 });
  });

  it.each<[string, string[], { answers: unknown[] }]>([
    ['one choice', ['Garda'], { answers: [[0]] }],
    ['every choice', ['Como', 'Garda'], { answers: [[]] }],
  ])(
    'leave out %s that the learner took away',
    async (_name, takenAway, expected) => {
      const click = async (text: string) => {
        fireEvent.click(screen.getByText(text));
        await clock.settle();
      };
      lms.mergesPosts = true;
      await show([choices]);
      await click('Como');
      await click('Garda');
      await show(null);
      expect(stored('choices')).toEqual({ answers: [[0, 1]] });

      forgetPage();
      await show([choices]);
      for (const text of takenAway) await click(text);
      await show(null);
      expect(stored('choices')).toEqual(expected);

      forgetPage();
      await show([choices]);
      const chosen = ['Como', 'Garda'].filter(
        (text) => screen.getByLabelText<HTMLInputElement>(text).checked,
      );
      expect(chosen).toEqual(takenAway.length === 1 ? ['Como'] : []);
    },
  );

  /** Opens a quiz, and counts the writes from then on. */
  const openToCount = async (quiz: QuizContent) => {
    isLive = false;
    await show([quiz]);
    lms.asked.length = 0;
  };
  const requestsFor = (id: string) =>
    lms.asked
      .filter((request) => request.endsWith(` ${id}`))
      .map((request) => request.split(' ')[0]);

  it.each([403, 405, 501, 'disconnected'] as const)(
    'are sent once more with POST when the PUT ends with %s',
    async (refusal) => {
      lms.refusesPut = refusal;
      await openToCount(lake);
      await type('Como');
      await clock.advance(5_000);
      expect(requestsFor(answersOf('lake'))).toEqual(['PUT', 'POST']);
      expect(stored()).toEqual({ answers: ['Como'] });
    },
  );

  it('are not sent again at once when the PUT is answered with 503', async () => {
    lms.refusesPut = 503;
    await openToCount(lake);
    await type('Como');
    await clock.advance(5_000);
    expect(requestsFor(answersOf('lake'))).toEqual(['PUT']);

    lms.refusesPut = undefined;
    await show(null);
    expect(stored()).toEqual({ answers: ['Como'] });
  });

  it('are tried once with each method without a connection, and stored with the next answer', async () => {
    await openToCount(three);
    lms.isOffline = true;
    await type('Como');
    await clock.advance(30_000);
    expect(requestsFor(answersOf('three'))).toEqual(['PUT', 'POST']);
    expect(stored('three')).toBeUndefined();
    expect(fields()).toEqual(['Como']);
    await step('on');

    lms.isOffline = false;
    await type('Orta');
    await clock.advance(5_000);
    expect(stored('three')).toEqual({ answers: ['Como', 'Orta', null] });
  });

  it('leave out a choice that was taken away when only the reply to the PUT was lost', async () => {
    keep([[0, 1]], 0, 'choices');
    lms.mergesPosts = true;
    await openToCount(choices);
    lms.refusesPut = 'a lost reply';
    fireEvent.click(screen.getByText('Garda'));
    await clock.settle();
    await clock.advance(5_000);
    expect(requestsFor(answersOf('choices'))).toEqual(['PUT', 'POST']);
    expect(stored('choices')).toEqual({ answers: [[0]] });

    // The connection ends before this PUT is stored, so the POST brings the choice back.
    lms.refusesPut = 'disconnected';
    fireEvent.click(screen.getByText('Como'));
    await clock.settle();
    await clock.advance(5_000);
    expect(stored('choices')).toEqual({ answers: [[0]] });

    lms.refusesPut = undefined;
    await show(null);
    expect(stored('choices')).toEqual({ answers: [[]] });
  });

  it.each([
    ['before', undefined],
    ['after', undefined],
    ['before', 'disconnected'],
    ['after', 'disconnected'],
  ] as const)(
    'are the newest ones when an older POST arrives %s them (their PUT: %s)',
    async (order, refusal) => {
      lms.refusesPut = 'disconnected';
      await openToCount(three);
      lms.holdsWrites = true;
      await type('Como');
      await clock.advance(5_000);
      await letGo(answersOf('three'));
      expect(requestsFor(answersOf('three'))).toEqual(['PUT', 'POST']);

      lms.refusesPut = refusal;
      await type('Orta');
      await show(null);
      lms.holdsWrites = false;
      const arrivals = order === 'before' ? ['Como', 'Orta'] : ['Orta', 'Como'];
      for (const text of arrivals) await letGo(answersOf('three'), text);
      expect(stored('three')).toEqual({ answers: ['Orta', null, null] });
    },
  );

  it('leave out a choice that was taken away while an older POST was on its way', async () => {
    keep([[0, 1]], 0, 'choices');
    lms.mergesPosts = true;
    await openToCount(choices);
    lms.refusesPut = 'a lost reply';
    lms.holdsWrites = true;
    fireEvent.click(screen.getByText('Garda'));
    await clock.settle();
    await clock.advance(5_000);
    await letGo(answersOf('choices'));

    lms.refusesPut = undefined;
    fireEvent.click(screen.getByText('Como'));
    await clock.settle();
    await show(null);
    lms.holdsWrites = false;
    await letGo(answersOf('choices'), '[[]]');
    expect(stored('choices')).toEqual({ answers: [[]] });
    await letGo(answersOf('choices'), '[[0]]');
    expect(stored('choices')).toEqual({ answers: [[]] });
  });

  it.each([
    ['first', ['Como', 'Orta']],
    ['last', ['Orta', 'Como']],
  ])(
    'are the newest ones when the refusal of an older PUT arrives %s',
    async (_name, refusals) => {
      lms.refusesPut = 405;
      await openToCount(three);
      lms.holdsWrites = true;
      await type('Como');
      await clock.advance(5_000);
      await type('Orta');
      await show(null);
      for (const text of refusals) {
        await letGo(answersOf('three'), text);
        // Now the POST that follows this refusal, which is the last write held.
        await letGo(answersOf('three'));
      }
      // The confirmation of the two different PUTs uses the same fallback.
      await letGo(answersOf('three'), 'Orta');
      await letGo(answersOf('three'), 'Orta');
      expect(requestsFor(answersOf('three'))).toEqual([
        'PUT',
        'PUT',
        'POST',
        'POST',
        'PUT',
        'POST',
      ]);
      expect(stored('three')).toEqual({ answers: ['Orta', null, null] });
    },
  );

  const put = (id: string, answers: unknown[]) =>
    lms.fetch(
      `https://lms.example.com/state?stateId=${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        body: JSON.stringify({ answers }),
      },
    );

  it.each([
    ['added', 'replaces', [[0]], '[[0,1]]'],
    ['added', 'merges', [[0]], '[[0,1]]'],
    ['took away', 'replaces', [[0, 1]], '[[0]]'],
    ['took away', 'merges', [[0, 1]], '[[0]]'],
  ])(
    'are the newest ones when the learner %s a choice and the older PUT is stored last (an LMS that %s)',
    async (_change, posts, older, newest) => {
      const answers = answersOf('choices');
      lms.mergesPosts = posts === 'merges';
      await openToCount(choices);
      lms.holdsWrites = true;
      for (const text of older[0].length === 1 ? ['Como'] : ['Como', 'Garda'])
        fireEvent.click(screen.getByText(text));
      await clock.settle();
      await clock.advance(5_000);
      fireEvent.click(screen.getByText('Garda'));
      await clock.settle();
      await show(null);
      await letGo(answers, newest);
      await letGo(answers, JSON.stringify(older));
      expect(stored('choices')).toEqual({ answers: older });
      await letGo(answers, newest);
      expect(stored('choices')).toEqual({ answers: JSON.parse(newest) });
      expect(requestsFor(answers)).toEqual(['PUT', 'PUT', 'PUT']);
    },
  );

  it.each([false, true])(
    'are the newest ones when the write that repeats them is stored after newer ones (an LMS that merges: %s)',
    async (mergesPosts) => {
      const answers = answersOf('three');
      lms.mergesPosts = mergesPosts;
      await openToCount(three);
      lms.refusesPut = 'disconnected';
      lms.holdsWrites = true;
      await type('Como');
      await clock.advance(5_000);
      await letGo(answers, 'Como');
      lms.refusesPut = undefined;
      await type('Orta');
      await clock.advance(5_000);
      await letGo(answers, 'Orta');
      await letGo(answers, 'Como');

      // The repeated write is on its way when the learner answers again.
      await type('Iseo');
      await show(null);
      await letGo(answers, 'Iseo');
      await letGo(answers, 'Orta');
      await letGo(answers, 'Iseo');
      expect(stored('three')).toEqual({ answers: ['Iseo', null, null] });
      expect(requestsFor(answers)).toEqual([
        'PUT',
        'POST',
        'PUT',
        'PUT',
        'PUT',
        'PUT',
      ]);
    },
  );

  it.each([
    ['PUT', undefined, ['PUT', 'PUT', 'PUT']],
    ['POST', 'disconnected', ['PUT', 'POST', 'PUT', 'PUT']],
  ] as const)(
    'are confirmed once after an overlapping %s even when its reply arrives first',
    async (_method, refusal, requests) => {
      const answers = answersOf('three');
      await openToCount(three);
      lms.refusesPut = refusal;
      lms.holdsWrites = true;
      await type('Como');
      await clock.advance(5_000);
      if (refusal) await letGo(answers, 'Como');
      lms.refusesPut = undefined;
      await type('Orta');
      await show(null);
      await letGo(answers, 'Como');
      await letGo(answers, 'Orta');
      // The order of replies cannot prove the order in which the LMS stored them.
      await letGo(answers, 'Orta');
      await clock.advance(60_000);
      expect(requestsFor(answers)).toEqual(requests);
      expect(stored('three')).toEqual({ answers: ['Orta', null, null] });
    },
  );

  it('leave a new launch alone when the previous client receives a late reply', async () => {
    const id = answersOf('three');
    await show([three]);
    lms.holdsReplies = true;
    await type('Como');
    await clock.advance(5_000);
    lms.holdsReplies = false;
    await type('Orta');
    await clock.advance(5_000);
    Object.assign(cmi5Instance, { xapi: createStoreClient() });
    await put(id, ['Garda', null, null]);
    await letGo(id, 'Como');
    expect(stored('three')).toEqual({ answers: ['Garda', null, null] });
  });

  it.each([
    ['this window', ['Orta', null, null]],
    ['the other window', ['Garda', null, null]],
  ])(
    'are not sent again when %s stored its answers last',
    async (last, expected) => {
      const answers = answersOf('three');
      await openToCount(three);
      lms.holdsWrites = true;
      await type('Orta');
      await clock.advance(5_000);
      const otherSave = put(answers, ['Garda', null, null]);
      const isOtherLast = last === 'the other window';
      await letGo(answers, isOtherLast ? 'Orta' : 'Garda');
      await letGo(answers, isOtherLast ? 'Garda' : 'Orta');
      await otherSave;
      await clock.advance(60_000);
      // One request is from each window.
      expect(requestsFor(answers)).toEqual(['PUT', 'PUT']);
      expect(stored('three')).toEqual({ answers: expected });
    },
  );

  const submit = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
    await clock.settle();
  };
  const outlivesPage = (id: string) => lms.outliving.includes(id);

  it.each([
    ['visible', 503],
    ['hidden', 503],
    ['visible', 504],
    ['hidden', 504],
  ] as const)(
    'keep the last answer when overlapping saves fail (%s, %i)',
    async (visibility, status) => {
      await show([three]);
      const id = answersOf('three');
      lms.holdsWrites = true;
      await type('Como');
      await clock.advance(5_000);
      lms.holdsWrites = false;
      lms.refusesWrites = () => status === 503;
      await type('Orta');
      if (visibility === 'hidden') await setVisibility('hidden');
      else await clock.advance(5_000);
      lms.refusesWrites = () => false;
      lms.timeoutAfterWrite = status === 504;
      await letGo(id, 'Como');
      expect(stored('three')).toEqual({ answers: ['Orta', null, null] });
      expect(requestsFor(id)).toEqual(['PUT', 'PUT', 'PUT']);
    },
  );

  it('confirm the position after an older write lands with a lost reply', async () => {
    await show([three]);
    const id = placeOf('three');
    lms.holdsWrites = true;
    await step('on');
    lms.holdsWrites = false;
    await step('on');
    lms.timeoutAfterWrite = true;
    await letGo(id);
    expect(lms.documents.get(id)).toEqual({ currentQuestion: 2 });
    expect(requestsFor(id)).toEqual(['POST', 'POST', 'POST']);
  });

  it.each([false, true])(
    'restore the last answer and question after a fast submission and exit (later replies held: %s)',
    async (holdReplies) => {
      const id = holdReplies ? 'late-replies' : 'late-write';
      const quiz = quizWith(id, 23);
      await show([quiz]);
      const answers = Array.from({ length: 23 }, (_, i) =>
        i < 15 ? 'Como' : `Lake ${i + 1}`,
      );
      for (const [i, answer] of answers.entries()) {
        await type(answer);
        // Hold the save for the move to question 22. Later writes can reach the store first.
        lms.holdsWrites = i === 20;
        if (i === 21) lms.holdsReplies = holdReplies;
        if (i < 22) await step('on');
      }
      await submit();
      await show(null);
      expect(lms.held.some((write) => write.id === placeOf(id))).toBe(true);
      lms.holdsReplies = false;
      for (const write of lms.held.splice(0)) {
        write.goOn();
        await clock.settle();
      }

      forgetPage();
      await show([quiz]);
      expect(stored(id)).toEqual({ answers });
      expect(lms.documents.get(placeOf(id))).toEqual({ currentQuestion: 22 });
      expect(fields()).toEqual(['Lake 23']);
    },
    30000,
  );

  it('are written as soon as the learner submits', async () => {
    await show([lake]);
    await type('Como');
    expect(stored()).toBeUndefined();
    await submit();
    expect(stored()).toEqual({ answers: ['Como'] });
    expect(outlivesPage(answersOf('lake'))).toBe(false);
  });

  it('are written five seconds after an answer when the save at the submit was refused', async () => {
    isLive = false;
    await show([lake]);
    await type('Como');
    lms.refusesWrites = () => true;
    await submit();
    expect(lms.asked).toEqual([`PUT ${answersOf('lake')}`]);
    lms.refusesWrites = () => false;
    await clock.advance(5_000);
    expect(stored()).toEqual({ answers: ['Como'] });
  });

  it('are written as soon as the page is hidden, by a request that outlives it', async () => {
    await show([lake]);
    await type('Como');
    await setVisibility('hidden');
    expect(stored()).toEqual({ answers: ['Como'] });
    expect(outlivesPage(answersOf('lake'))).toBe(true);
  });

  it('are written only when they wait to be saved, however often the page is hidden', async () => {
    isLive = false;
    await show([lake]);
    await type('Como');
    await clock.advance(5_000);
    const requests = [...lms.asked];
    await setVisibility('hidden');
    await setVisibility('visible');
    await setVisibility('hidden');
    expect(lms.asked).toEqual(requests);
  });

  it('stay as another window stored them when the page is hidden after a look', async () => {
    isLive = false;
    keep(['Garda'], 0);
    await show([lake]);
    keep(['Iseo'], 0);
    await setVisibility('hidden');
    expect(stored()).toEqual({ answers: ['Iseo'] });
  });

  it('are written while the page is hidden when they are too long for a request that outlives it', async () => {
    await show([lake]);
    await type('Como');
    lms.hasNoRoom = true;
    await setVisibility('hidden');
    await clock.advance(6_000);
    await setVisibility('visible');
    expect(stored()).toEqual({ answers: ['Como'] });
  });

  it('are the newest ones when the save of a leave is stored after them and answered before', async () => {
    // The saves of the other tests can still be on their way to the quiz they share.
    const answers = answersOf('crossed');
    await openToCount(quizWith('crossed', 3));
    lms.holdsWrites = true;
    lms.holdsReplies = true;
    await type('Como');
    await setVisibility('hidden');
    await setVisibility('visible');
    await type('Orta');
    await step('on');
    // Both are stored, the newer one first, and then answered in the order of sending.
    for (const text of ['Orta', 'Como', 'Como']) await letGo(answers, text);
    // What the page sends after the last reply is stored and answered at once.
    lms.holdsWrites = false;
    lms.holdsReplies = false;
    await letGo(answers, 'Orta');
    await clock.advance(10_000);
    expect(stored('crossed')).toEqual({ answers: ['Orta', null, null] });
    expect(requestsFor(answers)).toEqual(['PUT', 'PUT', 'PUT']);
  });

  it('stay as another window stored them when this one had only saved the same twice', async () => {
    const answers = answersOf('twice');
    await openToCount(quizWith('twice', 1));
    lms.holdsReplies = true;
    await type('Como');
    await setVisibility('hidden');
    await clock.advance(5_100);
    expect(requestsFor(answers)).toEqual(['PUT', 'PUT']);
    keep(['Iseo'], 0, 'twice');
    lms.holdsReplies = false;
    await letGo(answers);
    await letGo(answers);
    await clock.advance(10_000);
    expect(stored('twice')).toEqual({ answers: ['Iseo'] });
    expect(requestsFor(answers)).toEqual(['PUT', 'PUT']);
  });

  it('stay as another window stored them when nothing waits at the submit', async () => {
    isLive = false;
    await show([lake]);
    await type('Como');
    await clock.advance(5_000);
    keep(['Iseo'], 0);
    await submit();
    await clock.advance(10_000);
    expect(stored()).toEqual({ answers: ['Iseo'] });
  });

  it('stay as another window stored them when a resumed quiz is submitted as it was', async () => {
    isLive = false;
    keep(['Garda'], 0);
    await show([lake]);
    keep(['Iseo'], 0);
    await submit();
    expect(stored()).toEqual({ answers: ['Iseo'] });
  });
});
