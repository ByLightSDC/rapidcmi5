import { fireEvent, render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { REHYDRATE } from 'redux-persist';
import { NotificationsProvider } from '@toolpad/core';
import {
  type AuContextProps,
  type CTFContent,
  CTFContentSchema,
  type CTFState,
  type CTFStateKey,
  MoveOnCriteriaEnum,
  QuestionGrading,
  QuestionResponse,
  type QuizContent,
  type QuizState,
  RC5ActivityTypeEnum,
} from '@rapid-cmi5/cmi5-build-common';
import { AuCTF, AuQuiz } from '@rapid-cmi5/ui';

import { refreshLoggingConfig } from '../debug';
import { installFakeClock } from '../delivery/testSupport/fakeClock';
import { createStoreClient } from '../delivery/testSupport/fakeStore';
import { store } from '../redux/store';
import { cmi5Instance } from '../session/cmi5';
import { useActivitySession } from './useActivitySession';

// The package entry loads every editor plugin, which Jest cannot parse.
jest.mock('@rapid-cmi5/ui', () => {
  const actual = (path: string) =>
    jest.requireActual(`../../../../../packages/ui/src/lib/cmi5/${path}`);
  return {
    AuQuiz: actual('quiz/Quiz').AuQuiz,
    AuCTF: actual('ctf/CTF').AuCTF,
    ctfReducer: actual('ctf/ctfReducer').ctfReducer,
    config: {},
    commonAppReducer: (state = {}) => state,
  };
});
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
// The effect draws on a canvas, which jsdom does not have.
jest.mock('../../../../../packages/ui/src/lib/cmi5/ctf/FlagEffect', () => ({
  FlagEffect: () => null,
}));

const unit = 'https://example.com/lakes';
const quizDocument = `${unit}/states/quizProgress/currentAnswers/1/quiz`;
const flagDocument = `${unit}/states/ctfProgress/1/flags`;

const questions = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    cmi5QuestionId: `question-${index + 1}`,
    question: `Lake ${index + 1}?`,
    type: QuestionResponse.FreeResponse,
    typeAttributes: { correctAnswer: 'Como', grading: QuestionGrading.Exact },
  }));

const quiz: QuizContent = {
  cmi5QuizId: 'quiz',
  passingScore: 80,
  moveOnCriteria: MoveOnCriteriaEnum.Completed,
  questions: questions(2),
};

const flags: CTFContent = CTFContentSchema.parse({
  cmi5QuizId: 'flags',
  completionRequired: 'attempted',
  moveOnCriteria: MoveOnCriteriaEnum.Completed,
  passingScore: 80,
  questions: questions(2),
});

const flagState = (state: Partial<CTFState>): CTFState => ({
  ctfId: 'flags',
  slideNumber: 1,
  currentQuestion: 0,
  answers: {},
  grades: {},
  score: 0,
  submitted: false,
  ...state,
});
const blankFlags = flagState({});
const storedFlags = flagState({ answers: { 0: 'Garda' }, grades: { 0: 0 } });
/** The author has taken out the questions where the learner was. */
const longerFlags = flagState({
  currentQuestion: 3,
  answers: { 0: 'Garda', 3: 'Iseo' },
  grades: { 0: 0, 3: 0 },
});

interface Reply {
  status: number;
  body?: unknown;
}
const refused: Reply = { status: 503 };
const missing: Reply = { status: 404 };
/** Every answer that leaves open what is stored. */
const failures: [string, Reply][] = [
  ['with an error', refused],
  ['because of the session', { status: 404, body: 'Session not found' }],
  ['by a page', { status: 200, body: '<html></html>' }],
  ['by an empty answer', { status: 200 }],
];

/** Stands where `fetch` is. A test can hold the reads and answer them later. */
function createLms() {
  const documents = new Map<string, unknown>();
  const lms = {
    documents,
    /** What the page has stored, in order. */
    writes: [] as { id: string; state: unknown }[],
    /** The documents whose write goes on after the page has closed. */
    outliving: [] as string[],
    readCount: 0,
    /** Keeps the next write back until the test stores and then answers it. */
    holdsWrite: false,
    /** Lets the write that is held go on by one step. */
    goOn: () => undefined as void,
    /** Answers the reads instead of the stored document. */
    reply: undefined as Reply | undefined,
    holdsReads: false,
    held: [] as ((reply?: Reply) => void)[],
    fetch: async (input: unknown, init: RequestInit = {}) => {
      const id = new URL(String(input)).searchParams.get('stateId') ?? '';
      const respond = ({ status, body }: Reply) =>
        ({
          ok: status < 300,
          status,
          url: String(input),
          text: async () =>
            typeof body === 'string' ? body : (JSON.stringify(body) ?? ''),
        }) as Response;
      if ((init.method ?? 'GET') !== 'GET') {
        const state = JSON.parse(String(init.body));
        lms.writes.push({ id, state });
        if (init.keepalive) lms.outliving.push(id);
        const isHeld = lms.holdsWrite;
        lms.holdsWrite = false;
        const wait = () =>
          new Promise<void>((resolve) => {
            lms.goOn = resolve;
          });
        if (isHeld) await wait();
        documents.set(id, state);
        return respond({ status: 204 });
      }
      lms.readCount++;
      const body = documents.get(id);
      const usual = body ? { status: 200, body } : missing;
      if (!lms.holdsReads) return respond(lms.reply ?? usual);
      return new Promise<Response>((resolve) => {
        lms.held.push((reply = usual) => resolve(respond(reply)));
      });
    },
  };
  return lms;
}

type Activity = QuizContent | CTFContent;
interface SlideProps {
  contents: Activity[];
  isConnected: boolean;
  isTestMode: boolean;
}

/** Passes new handlers each time it is drawn, as the lesson does. */
function Slide({ contents, isConnected, isTestMode }: SlideProps) {
  const session = useActivitySession(isTestMode);
  const auProps: Partial<AuContextProps> = {
    activeTab: 1,
    isAuthenticated: true,
    isTestMode,
    submitScore: () => undefined,
    ...(isConnected && {
      getActivityCache: async (type, state) =>
        type === RC5ActivityTypeEnum.ctf
          ? await session.handleGetCTFProgress(state as CTFStateKey)
          : await session.handleGetQuizProgress(state as QuizState),
      setActivityCache: (type, state) => {
        if (type === RC5ActivityTypeEnum.ctf) {
          session.handleSetCTFProgress(state as CTFState);
        } else {
          session.handleSetQuizProgress(state as QuizState);
        }
      },
    }),
  };
  return contents.map((content, index) =>
    content.cmi5QuizId === 'flags' ? (
      <AuCTF key={index} auProps={auProps} content={content as CTFContent} />
    ) : (
      <AuQuiz key={index} auProps={auProps} content={content as QuizContent} />
    ),
  );
}

describe('stored answers', () => {
  let lms: ReturnType<typeof createLms>;
  let clock: ReturnType<typeof installFakeClock>;
  let show: (
    contents: Activity[] | null,
    props?: Partial<SlideProps>,
  ) => Promise<void>;
  let endTest: () => Promise<void>;

  /** A page that loads again knows nothing of what the last one had read. */
  const forgetPage = () =>
    store.dispatch({
      type: REHYDRATE,
      key: 'root',
      payload: {
        activitySession: { quizCache: {}, ctfCache: {}, autoGraderCache: null },
      },
    });

  beforeEach(async () => {
    localStorage.setItem(
      'cmi5-player-logging-config',
      JSON.stringify({ enabled: false }),
    );
    refreshLoggingConfig();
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
    // The shared test setup replaces this search, and the activity moves the focus.
    const search = Object.getOwnPropertyDescriptor(document, 'getElementById');
    Reflect.deleteProperty(document, 'getElementById');
    const setActEnvironment = (isOn: boolean) =>
      Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: isOn });
    setActEnvironment(false);
    forgetPage();

    const page = render(null);
    show = async (contents, props = {}) => {
      page.rerender(
        <Provider store={store}>
          <NotificationsProvider>
            {contents && (
              <Slide
                contents={contents}
                isConnected
                isTestMode={false}
                {...props}
              />
            )}
          </NotificationsProvider>
        </Provider>,
      );
      await clock.settle();
    };
    // The flag activity remembers a failed read for as long as the page is loaded. A
    // read that ends well makes it forget.
    await show([flags]);
    await show(null);
    forgetPage();
    lms.documents.clear();
    lms.writes.length = 0;
    lms.readCount = 0;
    endTest = async () => {
      page.unmount();
      Reflect.deleteProperty(document, 'visibilityState');
      await clock.settle();
      forgetPage();
      globalThis.fetch = realFetch;
      clock.restore();
      setActEnvironment(true);
      if (search) Object.defineProperty(document, 'getElementById', search);
    };
  });

  afterEach(() => endTest());

  const notices = () =>
    screen.queryAllByText(
      /^We could not show any answers you saved earlier\. If there are some, they stay saved until you answer or reset, and are then replaced\.$/,
    ).length;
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
      .queryAllByPlaceholderText(/^(Your Answer\.\.\.|Type Here)$/)
      .map((field) => (field as HTMLInputElement).value);
  const type = async (value: string) => {
    fireEvent.change(
      screen.getAllByPlaceholderText(/^(Your Answer\.\.\.|Type Here)$/)[0],
      { target: { value } },
    );
    await clock.settle();
  };
  const press = async (name: string) => {
    fireEvent.click(screen.getAllByRole('button', { name })[0]);
    await clock.settle();
  };
  const endReads = async (reply?: Reply) => {
    lms.held.splice(0).forEach((end) => end(reply));
    await clock.settle();
  };
  const nextQuestion = async () => {
    const flagButton = screen.queryByLabelText('next-question');
    fireEvent.click(flagButton ?? screen.getAllByTestId('minor-button')[1]);
    await clock.settle();
  };

  const quizAnswers = { answers: ['Garda', 'Iseo'] };
  const kinds = {
    quiz: {
      content: quiz as Activity,
      id: quizDocument,
      stored: quizAnswers as unknown,
      unfit: { answers: ['Garda', 'Iseo', 'Orta'] } as unknown,
      typed: { answers: ['Como', null] } as unknown,
      empty: { answers: [null, null] } as unknown,
      reset: 'Reset',
    },
    flags: {
      content: flags as Activity,
      id: flagDocument,
      stored: storedFlags as unknown,
      unfit: longerFlags as unknown,
      typed: flagState({ answers: { 0: 'Como' } }) as unknown,
      empty: blankFlags as unknown,
      reset: 'Reset All',
    },
  };

  describe.each(['quiz', 'flags'] as const)('of a %s activity', (kind) => {
    const { content, id, stored, unfit, typed, empty, reset } = kinds[kind];

    it.each<[string, unknown, Reply | undefined]>([
      ...failures.map(([name, reply]): [string, unknown, Reply] => [
        `the read fails ${name}`,
        stored,
        reply,
      ]),
      ['they do not fit the questions', unfit, undefined],
    ])(
      'stay stored under a notice while the learner only looks when %s',
      async (_name, document, reply) => {
        lms.documents.set(id, document);
        lms.reply = reply;
        await show([content]);
        expect(notices()).toBe(1);
        expect(fields()).toEqual(['']);

        const { readCount } = lms;
        await nextQuestion();
        await clock.advance(10_000);
        await show([content]);
        expect(notices()).toBe(1);
        expect(lms.readCount).toBe(readCount);
        await show(null);
        await show([content]);
        expect(notices()).toBe(1);
        await show(null);
        expect(lms.writes).toEqual([]);
      },
    );

    it.each<[string, unknown, Reply | undefined]>([
      ['a refused read', stored, refused],
      ['a record that does not fit', unfit, undefined],
    ])(
      'are replaced five seconds after an answer that follows %s',
      async (_name, document, reply) => {
        lms.documents.set(id, document);
        lms.reply = reply;
        await show([content]);
        await type('Como');
        expect(notices()).toBe(0);
        await clock.advance(4_999);
        expect(lms.writes).toEqual([]);
        await clock.advance(1);
        expect(lms.documents.get(id)).toEqual(typed);

        lms.reply = undefined;
        await show([content]);
        expect(fields()).toEqual(['Como']);
        expect(notices()).toBe(0);
      },
    );

    it('are replaced when the learner answers after a refused read and leaves', async () => {
      lms.documents.set(id, stored);
      lms.reply = refused;
      await show([content]);
      await type('Como');
      lms.reply = undefined;
      await show(null);
      expect(lms.documents.get(id)).toEqual(typed);
      await show([content]);
      expect(fields()).toEqual(['Como']);
      expect(notices()).toBe(0);
    });

    it('are emptied when the learner resets after a refused read', async () => {
      lms.documents.set(id, stored);
      lms.reply = refused;
      await show([content]);
      await press(reset);
      expect(notices()).toBe(0);
      await show(null);
      expect(lms.documents.get(id)).toEqual(empty);
    });

    it('come back without a notice when the slide is opened again after a refused read', async () => {
      lms.documents.set(id, stored);
      lms.reply = refused;
      await show([content]);
      await show(null);
      lms.reply = undefined;
      await show([content]);
      expect(fields()).toEqual(['Garda']);
      expect(notices()).toBe(0);
      await show(null);
      expect(lms.documents.get(id)).toEqual(stored);
    });

    it('are neither written nor announced while the read is open', async () => {
      lms.documents.set(id, stored);
      lms.holdsReads = true;
      await show([content]);
      await clock.advance(60_000);
      expect(notices()).toBe(0);
      expect(lms.writes).toEqual([]);

      await endReads();
      expect(fields()).toEqual(['Garda']);
      expect(notices()).toBe(0);
    });

    it('stay stored when the learner leaves during the read', async () => {
      lms.documents.set(id, stored);
      lms.holdsReads = true;
      await show([content]);
      await show(null);
      await endReads(refused);
      expect(lms.writes).toEqual([]);
    });

    it.each<[string, unknown, Reply | undefined]>([
      ['is refused', stored, refused],
      ['brings a record that does not fit', unfit, undefined],
    ])(
      'are replaced without a notice by an answer given before the read %s',
      async (_name, document, reply) => {
        lms.documents.set(id, document);
        lms.holdsReads = true;
        // An activity that is drawn before it is connected can always be answered.
        await show([content], { isConnected: false });
        await show([content]);
        await type('Como');
        await endReads(reply);
        expect(notices()).toBe(0);
        expect(fields()).toEqual(['Como']);
        await clock.advance(5_000);
        expect(lms.documents.get(id)).toEqual(typed);
      },
    );

    it('stay stored when the activity is drawn before it is connected', async () => {
      lms.documents.set(id, stored);
      lms.holdsReads = true;
      await show([content], { isConnected: false });
      await show([content]);
      expect(lms.writes).toEqual([]);
      await endReads(refused);
      expect(notices()).toBe(1);
      await show(null);
      expect(lms.writes).toEqual([]);
    });

    it('are not missed when a late answer says that there are none', async () => {
      lms.holdsReads = true;
      await show([content]);
      await clock.advance(20_000);
      expect(lms.writes).toEqual([]);
      await endReads();
      expect(notices()).toBe(0);
      await show(null);
      expect(lms.documents.get(id)).toEqual(empty);
    });

    it('are not missed in a test launch', async () => {
      Object.assign(cmi5Instance, { xapi: null });
      await show([content], { isTestMode: true });
      expect(notices()).toBe(0);
      await type('Como');
      await show(null);
      await show([content], { isTestMode: true });
      expect(fields()).toEqual(['Como']);
      expect(notices()).toBe(0);
    });
  });

  it.each<[string, unknown, Reply | undefined]>([
    ...failures.map(([name, reply]): [string, unknown, Reply] => [
      `a read that fails ${name}`,
      quizAnswers,
      reply,
    ]),
    [
      'a record that does not fit',
      { answers: ['Garda', 'Iseo', 'Orta'] },
      undefined,
    ],
  ])(
    'of a quiz are replaced by an answer typed before it is connected, five seconds after %s',
    async (_name, document, reply) => {
      lms.documents.set(quizDocument, document);
      lms.holdsReads = true;
      await show([quiz], { isConnected: false });
      await type('Como');
      await show([quiz]);
      await clock.advance(10_000);
      await endReads(reply);
      expect(notices()).toBe(0);
      expect(fields()).toEqual(['Como']);
      await clock.advance(4_999);
      expect(lms.writes).toEqual([]);
      await clock.advance(1);
      expect(lms.documents.get(quizDocument)).toEqual(kinds.quiz.typed);
    },
  );

  describe('of a quiz that is answered while they are read', () => {
    /** Draws the quiz before it is connected, so that it can be answered at once. */
    const answerEarly = async () => {
      lms.holdsReads = true;
      await show([quiz], { isConnected: false });
      await show([quiz]);
      await type('Como');
    };

    it('stay stored until the read ends, and are then shown', async () => {
      lms.documents.set(quizDocument, quizAnswers);
      await answerEarly();
      await nextQuestion();
      await show([quiz]);
      await clock.advance(10_000);
      expect(lms.writes).toEqual([]);

      await endReads();
      await clock.advance(10_000);
      expect(fields()).toEqual(['Garda']);
      expect(lms.writes).toEqual([]);
    });

    it('stay stored when the learner leaves before the read ends', async () => {
      lms.documents.set(quizDocument, quizAnswers);
      await answerEarly();
      await setVisibility('hidden');
      await show(null);
      await endReads();
      expect(lms.writes).toEqual([]);
    });

    it('stay stored when the learner resets before the read ends', async () => {
      lms.documents.set(quizDocument, quizAnswers);
      await answerEarly();
      await press('Reset');
      await clock.advance(10_000);
      expect(lms.writes).toEqual([]);
      await endReads();
      expect(fields()).toEqual(['Garda']);
    });

    it.each(['before', 'during'])(
      'do not exist, and an answer given %s the read is written five seconds after it',
      async (time) => {
        lms.holdsReads = true;
        await show([quiz], { isConnected: false });
        if (time === 'before') await type('Como');
        await show([quiz]);
        if (time === 'during') await type('Como');
        await endReads();
        expect(fields()).toEqual(['Como']);
        await clock.advance(4_999);
        expect(lms.writes).toEqual([]);
        await clock.advance(1);
        expect(lms.writes).toEqual([
          { id: quizDocument, state: { answers: ['Como', null] } },
        ]);
      },
    );

    it('do not exist, and an answer given before is written when the page is hidden', async () => {
      await show([quiz], { isConnected: false });
      await type('Como');
      await show([quiz]);
      await setVisibility('hidden');
      expect(lms.documents.get(quizDocument)).toEqual({
        answers: ['Como', null],
      });
    });
  });

  describe('of a flag activity', () => {
    const flagWrites = () => lms.writes.map(({ state }) => state);
    const oneRight = flagState({
      currentQuestion: 1,
      answers: { 0: 'Como' },
      grades: { 0: 1 },
    });

    it.each<[string, unknown, Reply | undefined]>([
      ['is refused', storedFlags, refused],
      ['brings a record that does not fit', longerFlags, undefined],
    ])(
      'are replaced by a flag scored during the read as soon as that %s',
      async (_name, document, reply) => {
        lms.documents.set(flagDocument, document);
        lms.holdsReads = true;
        await show([flags]);
        await type('Como');
        await press('Score Answer');
        await clock.advance(10_000);
        expect(lms.writes).toEqual([]);

        await endReads(reply);
        expect(flagWrites()).toEqual([oneRight]);
        expect(screen.getByText('1/2')).toBeTruthy();
        expect(notices()).toBe(0);
      },
    );

    it('are replaced by a score submitted during a read that is refused', async () => {
      lms.documents.set(flagDocument, storedFlags);
      lms.holdsReads = true;
      await show([flags]);
      for (let flag = 0; flag < 2; flag++) {
        await type('Como');
        await press('Score Answer');
      }
      await press('Submit Score');
      await show([flags]);
      await endReads(refused);
      expect(lms.documents.get(flagDocument)).toMatchObject({
        answers: { 0: 'Como', 1: 'Como' },
        grades: { 0: 1, 1: 1 },
        score: 100,
        submitted: true,
      });
      const submit = screen.getByRole('button', { name: 'Submit Score' });
      expect((submit as HTMLButtonElement).disabled).toBe(true);
    });

    it.each<[string, () => Promise<void>, CTFState]>([
      [
        'scores an answer',
        async () => {
          await type('Como');
          await press('Score Answer');
        },
        oneRight,
      ],
      ['resets', () => press('Reset All'), blankFlags],
    ])(
      'are replaced at once when the learner %s after a refused read',
      async (_name, act, expected) => {
        lms.documents.set(flagDocument, storedFlags);
        lms.reply = refused;
        await show([flags]);
        await act();
        expect(notices()).toBe(0);
        expect(lms.documents.get(flagDocument)).toEqual(expected);
      },
    );

    describe('that is opened again after a refused read', () => {
      const typed = flagState({ answers: { 0: 'Como' } });
      const score = async () => {
        await type('Como');
        await press('Score Answer');
      };
      const submit = async () => {
        await score();
        await score();
        await press('Submit Score');
      };
      const allRight = flagState({
        currentQuestion: 1,
        answers: { 0: 'Como', 1: 'Como' },
        grades: { 0: 1, 1: 1 },
        score: 100,
        submitted: true,
      });

      beforeEach(async () => {
        lms.documents.set(flagDocument, storedFlags);
        lms.reply = refused;
        await show([flags]);
        await show(null);
        lms.holdsReads = true;
        await show([flags]);
      });

      it.each<[string, () => Promise<void>, CTFState]>([
        ['typed', () => type('Como'), typed],
        ['scored', score, oneRight],
        ['submitted', submit, allRight],
        ['reset', () => press('Reset All'), blankFlags],
      ])(
        'are replaced once when flags are %s during the next read and the learner leaves',
        async (_name, act, expected) => {
          await act();
          expect(lms.writes).toEqual([]);
          await show(null);
          expect(flagWrites()).toEqual([expected]);
          await endReads(refused);
          expect(flagWrites()).toEqual([expected]);
          await show([flags]);
          expect(notices()).toBe(0);
          expect(lms.held).toEqual([]);
        },
      );

      describe('and drawn once before it is connected', () => {
        beforeEach(async () => {
          await show(null);
          await show([flags], { isConnected: false });
          await show([flags]);
        });

        it.each<[string, () => Promise<void>, CTFState]>([
          ['typed', () => type('Como'), typed],
          ['submitted', submit, allRight],
        ])(
          'are replaced when flags are %s during the next read and the learner leaves',
          async (_name, act, expected) => {
            await act();
            expect(lms.writes).toEqual([]);
            await show(null);
            expect(flagWrites()).toEqual([expected]);
          },
        );

        it.each<[string, () => Promise<void>, CTFState]>([
          ['typed', () => type('Como'), typed],
          ['submitted', submit, allRight],
        ])(
          'are replaced when flags are %s during the next read that brings them',
          async (_name, act, expected) => {
            await act();
            await endReads();
            await clock.advance(5_000);
            expect(flagWrites()).toEqual([expected]);
          },
        );
      });

      it('are replaced once when the next read fails just before the learner leaves', async () => {
        await type('Como');
        await clock.advance(1_000);
        await endReads(refused);
        expect(notices()).toBe(0);
        await clock.advance(1_000);
        await show(null);
        expect(flagWrites()).toEqual([typed]);
      });

      it('are replaced five seconds after a flag is typed when the next read has failed by then', async () => {
        await type('Como');
        await clock.advance(1_000);
        await endReads(refused);
        await clock.advance(3_999);
        expect(lms.writes).toEqual([]);
        await clock.advance(1);
        expect(flagWrites()).toEqual([typed]);
      });

      it.each<[string, () => Promise<void>, CTFState]>([
        [
          'typed more than five seconds before',
          async () => {
            await type('Como');
            await clock.advance(10_000);
          },
          typed,
        ],
        ['scored', score, oneRight],
      ])(
        'are replaced as soon as the next read fails when a flag was %s',
        async (_name, act, expected) => {
          await act();
          expect(lms.writes).toEqual([]);
          await endReads(refused);
          expect(flagWrites()).toEqual([expected]);
        },
      );

      it('are replaced by a flag typed during the next read that brings them', async () => {
        await type('Como');
        await clock.advance(1_000);
        await endReads();
        expect(fields()).toEqual(['Como']);
        expect(notices()).toBe(0);
        await clock.advance(3_999);
        expect(lms.writes).toEqual([]);
        await clock.advance(1);
        expect(flagWrites()).toEqual([typed]);
        await show(null);
        await show([flags]);
        expect(fields()).toEqual(['Como']);
      });

      it('are replaced by a score submitted during the next read that brings them', async () => {
        await submit();
        expect(lms.writes).toEqual([]);
        await endReads();
        expect(flagWrites()).toEqual([allRight]);
        expect(screen.getByText('2/2')).toBeTruthy();
        const button = screen.getByRole('button', { name: 'Submit Score' });
        expect((button as HTMLButtonElement).disabled).toBe(true);
        await show(null);
        expect(lms.documents.get(flagDocument)).toEqual(allRight);
      });

      it('do not come back when the lesson is drawn again before a typed flag is saved', async () => {
        await type('Como');
        await endReads();
        lms.holdsReads = false;
        await show([flags]);
        expect(fields()).toEqual(['Como']);
        await show(null);
        expect(lms.documents.get(flagDocument)).toEqual(typed);
      });

      it('are shown when the learner only changes question during the next read', async () => {
        await nextQuestion();
        await endReads();
        expect(fields()).toEqual(['Garda']);
        await show(null);
        expect(lms.documents.get(flagDocument)).toEqual(storedFlags);
      });
    });

    it('stay stored when the learner scores a flag during the first read and leaves', async () => {
      lms.documents.set(flagDocument, storedFlags);
      lms.holdsReads = true;
      await show([flags]);
      await type('Como');
      await press('Score Answer');
      await show(null);
      await endReads(refused);
      expect(lms.writes).toEqual([]);
    });

    it.each([true, false])(
      'do not exist, and a flag scored during the read is kept (drawn before it is connected: %s)',
      async (isEarly) => {
        lms.holdsReads = true;
        if (isEarly) await show([flags], { isConnected: false });
        await show([flags]);
        await show([flags]);
        await type('Como');
        await press('Score Answer');
        await endReads();
        expect(screen.getByText('1/2')).toBeTruthy();
        expect(flagWrites()).toEqual([oneRight]);
      },
    );

    it('are read again when the lesson is drawn again during a read', async () => {
      lms.documents.set(flagDocument, storedFlags);
      lms.holdsReads = true;
      await show([flags]);
      await show([flags]);
      expect(lms.held).toHaveLength(2);
      lms.held[1]();
      await clock.settle();
      expect(fields()).toEqual(['Garda']);
    });

    it('take the place of a flag scored before the read brought them', async () => {
      lms.documents.set(flagDocument, storedFlags);
      lms.holdsReads = true;
      await show([flags]);
      await type('Como');
      await press('Score Answer');
      await endReads();
      expect(fields()).toEqual(['Garda']);
      expect(lms.documents.get(flagDocument)).toEqual(storedFlags);
    });

    it('do not replace newer ones on the page when the read of an earlier visit ends', async () => {
      lms.documents.set(flagDocument, storedFlags);
      lms.holdsReads = true;
      await show([flags]);
      await show(null);
      lms.holdsReads = false;
      await show([flags]);
      await type('Como');
      await show(null);
      await endReads({ status: 200, body: storedFlags });
      await show([flags]);
      expect(fields()).toEqual(['Como']);
    });

    it('are replaced for both when the slide has the activity twice and one is answered', async () => {
      lms.documents.set(flagDocument, storedFlags);
      lms.reply = refused;
      await show([flags, flags]);
      expect(notices()).toBe(2);
      await type('Como');
      expect(notices()).toBe(0);
      await show([flags]);
      await show(null);
      expect(lms.documents.get(flagDocument)).toEqual(
        flagState({ answers: { 0: 'Como' } }),
      );
    });

    it('are written as soon as the page is hidden, by a request that outlives it', async () => {
      await show([flags]);
      await type('Como');
      expect(lms.documents.get(flagDocument)).toEqual(blankFlags);
      await setVisibility('hidden');
      expect(lms.documents.get(flagDocument)).toEqual(
        flagState({ answers: { 0: 'Como' } }),
      );
      expect(lms.outliving).toEqual([flagDocument]);
    });

    it('are written only when they wait to be saved when the page is hidden', async () => {
      await show([flags]);
      await type('Como');
      await clock.advance(5_000);
      const count = lms.writes.length;
      await setVisibility('hidden');
      expect(lms.writes).toHaveLength(count);
    });

    it.each(['visible', 'hidden'])(
      'keep the grade of a flag when an earlier save lands last (%s)',
      async (visibility) => {
        await show([flags]);
        await type('Como');
        lms.holdsWrite = true;
        if (visibility === 'visible') await clock.advance(5_000);
        else {
          await setVisibility('hidden');
          await setVisibility('visible');
        }
        await press('Score Answer');
        const scored = lms.documents.get(flagDocument);
        expect(scored).toEqual(oneRight);
        lms.goOn();
        await clock.settle();
        expect(lms.documents.get(flagDocument)).toEqual(scored);
      },
    );

    it('are the newest ones when the save that repeats them is stored after newer ones', async () => {
      await show([flags]);
      await type('Como');
      lms.holdsWrite = true;
      await setVisibility('hidden');
      await setVisibility('visible');
      await press('Score Answer');
      const endLeave = lms.goOn;
      lms.holdsWrite = true;
      endLeave();
      // The repeated save is on its way when the learner goes on.
      for (let i = 0; lms.holdsWrite && i < 20; i++) await clock.settle();
      expect(lms.holdsWrite).toBe(false);
      await type('Iseo');
      await press('Score Answer');
      const newest = lms.documents.get(flagDocument);
      expect(newest).toMatchObject({ answers: { 0: 'Como', 1: 'Iseo' } });
      lms.goOn();
      await clock.settle();
      expect(lms.documents.get(flagDocument)).toEqual(newest);
    });

    it('that hold no answer are not announced when their question is gone', async () => {
      lms.documents.set(flagDocument, flagState({ currentQuestion: 3 }));
      await show([flags]);
      expect(notices()).toBe(0);
      expect(lms.documents.get(flagDocument)).toEqual(blankFlags);
    });
  });
});
