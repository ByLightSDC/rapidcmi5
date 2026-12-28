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

type Reply = 'at once' | 'never' | 'refused' | number;

/** Stands where `fetch` is, and answers each read after the time that a test sets. */
function createLms() {
  const documents = new Map<string, unknown>();
  const writes: string[] = [];
  const replies = new Map<string, Reply>();
  const lms = {
    documents,
    /** The documents that were written, in order. */
    writes,
    reply: 'at once' as Reply,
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
      if (init.method === 'POST') {
        writes.push(id);
        documents.set(id, JSON.parse(String(init.body)));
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

/** The slide gets new handlers whenever the lesson draws it. */
function Slide({ quizzes }: { quizzes: QuizContent[] }) {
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
  return quizzes.map((content) => (
    <AuQuiz key={content.cmi5QuizId} auProps={auProps} content={content} />
  ));
}

/** A lesson that draws its slide again at every change of its state. */
function LiveSlide({ quizzes }: { quizzes: QuizContent[] }) {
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
      page.rerender(
        <Provider store={store}>
          {quizzes &&
            (isLive ? (
              <LiveSlide quizzes={quizzes} />
            ) : (
              <Slide quizzes={quizzes} />
            ))}
        </Provider>,
      );
      await clock.settle();
    };
    endTest = async () => {
      page.unmount();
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
    'come back and are not written when the unit is opened, with a reply %s',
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
      expect(lms.writes).toEqual([]);
    },
  );

  it('come back in a quiz with one question when no question number is stored', async () => {
    keep(['Garda']);
    await show([lake]);
    expect(fields()).toEqual(['Garda']);
    await clock.advance(10_000);
    await show(null);
    expect(stored()).toEqual({ answers: ['Garda'] });
    expect(lms.writes).toEqual([]);
  });

  it('come back by their place in a quiz with several questions', async () => {
    keep(['Garda', 'Iseo', null], undefined, 'three');
    await show([three]);
    expect(fields()).toEqual(['Garda']);
    await clock.advance(10_000);
    expect(lms.writes).toEqual([]);

    await step('on');
    expect(fields()).toEqual(['Iseo']);
    expect(lms.documents.get(placeOf('three'))).toEqual({ currentQuestion: 1 });
    expect(stored('three')).toEqual({ answers: ['Garda', 'Iseo', null] });
  });

  it('stay as they are when one has no question number and does not fit its question', async () => {
    keep(['Garda', [1], null], undefined, 'three');
    await show([three]);
    expect(fields()).toEqual(['']);
    await step('on');
    await clock.advance(10_000);
    await show(null);
    expect(stored('three')).toEqual({ answers: ['Garda', [1], null] });
    expect(lms.writes).toEqual([]);
  });

  it('stay as they are when they do not fit the questions, until the learner answers', async () => {
    keep(['Garda', 'Iseo'], 1, 'three');
    await show([three]);
    await step('on');
    await show(null);
    expect(stored('three')).toEqual({ answers: ['Garda', 'Iseo'] });
    await show([three]);
    await type('Como');
    await show(null);
    expect(stored('three')).toEqual({ answers: ['Como', null, null] });
  });

  it.each<Reply>(['refused', 'never'])(
    'stay as they are when the read is %s, until the learner answers',
    async (reply) => {
      keep(['Garda', 'Iseo', null], 1, 'three');
      lms.reply = reply;
      await show([three]);
      await clock.advance(10_000);
      expect(fields()).toEqual(['']);
      await step('on');
      await clock.advance(10_000);
      await redraw();
      expect(stored('three')).toEqual({ answers: ['Garda', 'Iseo', null] });
      await type('Orta');
      await clock.advance(5_000);
      expect(stored('three')).toEqual({ answers: [null, 'Orta', null] });
    },
  );

  it('come back when a slow read ends and nothing was answered yet', async () => {
    keep(['Garda'], 0);
    lms.reply = 15_000;
    await show([lake]);
    await clock.advance(9_000);
    expect(fields()).toEqual([]);
    await clock.advance(1_000);
    expect(fields()).toEqual(['']);
    await clock.advance(5_000);
    expect(fields()).toEqual(['Garda']);
    await show(null);
    expect(lms.writes).toEqual([]);
  });

  it('fill only the questions that the learner has not answered since', async () => {
    keep(['Garda', 'Iseo', null], 2, 'three');
    lms.reply = 12_000;
    await show([three]);
    await clock.advance(10_000);
    await type('Como');
    await clock.advance(2_000);
    expect(fields()).toEqual(['Como']);
    await clock.advance(5_000);
    expect(stored('three')).toEqual({ answers: ['Como', 'Iseo', null] });
    await step('on');
    expect(fields()).toEqual(['Iseo']);
  });

  it('come back when the lesson is drawn again during a slow read', async () => {
    isLive = false;
    keep(['Garda', 'Iseo'], 0, 'two');
    lms.reply = 12_000;
    await show([quizWith('two', 2)]);
    await clock.advance(10_000);
    await type('Orta');
    await redraw();
    await clock.advance(2_000);
    await clock.advance(5_000);
    expect(stored('two')).toEqual({ answers: ['Orta', 'Iseo'] });
  });

  it('are replaced five seconds after an answer when the lesson is drawn again meanwhile', async () => {
    isLive = false;
    keep(['Garda'], 0);
    lms.reply = 'never';
    await show([lake]);
    await clock.advance(10_000);
    await type('Orta');
    await clock.advance(4_000);
    await redraw();
    await clock.advance(1_000);
    expect(stored()).toEqual({ answers: ['Orta'] });
  });

  it('do not replace newer ones on the page when a slow read ends after the slide was left', async () => {
    keep(['Garda'], 0);
    lms.reply = 20_000;
    await show([lake]);
    await clock.advance(10_000);
    await type('Como');
    await show(null);
    await clock.advance(20_000);
    lms.reply = 'at once';
    await show([lake]);
    expect(fields()).toEqual(['Como']);
    expect(stored()).toEqual({ answers: ['Como'] });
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
    expect(lms.writes).not.toContain(answersOf('lake'));
  });

  it('are not made for a quiz that was never answered', async () => {
    await show([lake]);
    await redraw();
    await clock.advance(10_000);
    await show(null);
    expect(lms.writes).toEqual([]);
  });

  it('are written with the question number when the learner only typed', async () => {
    isLive = false;
    await show([lake]);
    await type('Garda');
    await clock.advance(5_000);
    expect(stored()).toEqual({ answers: ['Garda'] });
    expect(lms.documents.get(placeOf('lake'))).toEqual({ currentQuestion: 0 });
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
});
