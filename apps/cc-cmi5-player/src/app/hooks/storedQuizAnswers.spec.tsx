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
    /** Refuses the writes of these documents, which then store nothing. */
    refusesWrites: (_id: string): boolean => false,
    /** Keeps each write back until the test lets it go on. */
    holdsWrites: false,
    held: [] as (() => void)[],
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
        if (lms.refusesWrites(id)) return respond(503);
        if (lms.holdsWrites) {
          await new Promise<void>((resolve) => {
            lms.held.push(resolve);
          });
        }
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

  it.each<[string, unknown[], number | undefined]>([
    ['there are fewer of them', ['Garda', 'Iseo'], 1],
    ['one does not fit its question', ['Garda', [1], null], undefined],
  ])(
    'are replaced as soon as the learner answers and goes on when %s',
    async (_name, answers, place) => {
      keep(answers, place, 'three');
      await show([three]);
      await type('Como');
      await step('on');
      await type('Orta');
      await step('on');
      expect(stored('three')).toEqual({ answers: ['Como', 'Orta', null] });
      expect(lms.documents.get(placeOf('three'))).toEqual({
        currentQuestion: 2,
      });
    },
  );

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
    await clock.advance(1_000);
    expect(fields()).toEqual(['Iseo']);
    await show(null);
    expect(lms.writes).toEqual([]);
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
    for (const goOn of lms.held) goOn();
    await clock.settle();
    expect(stored('three')).toEqual({ answers: ['Orta', null, null] });
    expect(lms.documents.get(placeOf('three'))).toEqual({ currentQuestion: 1 });
  });

  it.each([1, 2])(
    'are saved again when the learner leaves the quiz after %s refused saves, and then no more',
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
      const sent = lms.writes.length;
      await show([three]);
      await show(null);
      expect(lms.writes).toHaveLength(sent);
    },
  );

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

  it('are saved again at the next visit when an older save ended last', async () => {
    await show([three]);
    await type('Como');
    lms.holdsWrites = true;
    await show(null);
    lms.holdsWrites = false;
    await show([three]);
    await type('Orta');
    await show(null);
    for (const goOn of lms.held) goOn();
    await clock.settle();

    await show([three]);
    expect(fields()).toEqual(['Orta']);
    await show(null);
    expect(stored('three')).toEqual({ answers: ['Orta', null, null] });
  });

  it('get no question number when only the new answers are refused, and the quiz opens again', async () => {
    keep([[2]], undefined, 'choices');
    const isChosen = (text: string) =>
      screen.getByText(text).className.includes('bg-blue-600');
    await show([choices]);
    fireEvent.click(screen.getByText('Como'));
    lms.refusesWrites = (id) => id === answersOf('choices');
    await show(null);
    await show([choices]);
    await show(null);
    expect(stored('choices')).toEqual({ answers: [[2]] });
    expect(lms.documents.has(placeOf('choices'))).toBe(false);

    lms.refusesWrites = () => false;
    forgetPage();
    await show([choices]);
    expect(isChosen('Como')).toBe(false);
    fireEvent.click(screen.getByText('Como'));
    await show(null);
    expect(stored('choices')).toEqual({ answers: [[0]] });
    expect(lms.documents.get(placeOf('choices'))).toEqual({
      currentQuestion: 0,
    });
  });

  it.each([false, true])(
    'without a question number come back after the learner only moved (save refused: %s)',
    async (isRefused) => {
      keep(['Garda', 'Iseo', null], undefined, 'three');
      lms.refusesWrites = (id) => isRefused && id === answersOf('three');
      await show([three]);
      await step('on');
      await show(null);
      expect(lms.documents.has(placeOf('three'))).toBe(!isRefused);

      forgetPage();
      await show([three]);
      expect(fields()).toEqual([isRefused ? 'Garda' : 'Iseo']);
      expect(stored('three')).toEqual({ answers: ['Garda', 'Iseo', null] });
    },
  );

  it('are not needed to come back to the question where the learner was', async () => {
    const place = () => screen.getByText(/^Q \d+ \/ \d+$/).textContent;
    await show([three]);
    await step('on');
    await step('on');
    await show(null);
    await show([three]);
    expect(place()).toBe('Q 3 / 3');

    await show(null);
    forgetPage();
    await show([three]);
    expect(place()).toBe('Q 3 / 3');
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
