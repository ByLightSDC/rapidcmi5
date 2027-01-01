import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import {
  MoveOnCriteriaEnum,
  QuestionGrading,
  QuestionResponse,
  type ActivityScore,
  type GetActivityCacheHandler,
  type QuizContent,
  type QuizQuestion,
  type QuizState,
  type SetActivityCacheHandler,
} from '@rapid-cmi5/cmi5-build-common';
import { AuQuiz } from './Quiz';
import Matching from './QuestionTypes/Matching/QuestionMatching';

// The shared setup has no Markdown component. Plain question texts need none.
jest.mock('react-markdown', () => ({
  __esModule: true,
  Cell: jest.fn(),
  Action: jest.fn(),
  Signal: jest.fn(),
  default: ({ children }: { children: string }) => <p>{children}</p>,
}));

const question = (
  text: string,
  type: QuestionResponse,
  attributes: Partial<QuizQuestion['typeAttributes']> = {},
): QuizQuestion => ({
  question: text,
  type,
  cmi5QuestionId: text,
  typeAttributes: {
    correctAnswer: 'Como',
    grading: QuestionGrading.Exact,
    ...attributes,
  },
});

const plain = (text: string) => question(text, QuestionResponse.FreeResponse);

const options = [
  { text: 'Lake Como', correct: true },
  { text: 'Lake Geneva', correct: false },
];

const matching = [
  { option: 'Italy', response: 'Lake Garda' },
  { option: 'Hungary', response: 'Lake Balaton' },
];

/** Keeps the progress of one learner between two launches, as the player does. */
class Learner {
  saves: Partial<QuizState>[] = [];
  scores: ActivityScore[] = [];
  private close: (() => void) | null = null;

  constructor(
    private readonly content: QuizContent,
    private saved: Partial<QuizState> | null = null,
  ) {}

  private readonly save: SetActivityCacheHandler = async (_type, state) => {
    const progress: Partial<QuizState> = JSON.parse(JSON.stringify(state));
    this.saves.push(progress);
    this.saved = { ...this.saved, ...progress };
  };

  private readonly load: GetActivityCacheHandler = async () =>
    JSON.parse(JSON.stringify(this.saved));

  async launch(result = false) {
    this.close?.();
    const latest = this.scores.at(-1)?.scoreData;
    this.close = render(
      <AuQuiz
        auProps={{
          activeTab: 1,
          isAuthenticated: true,
          getActivityCache: this.load,
          setActivityCache: this.save,
          submitScore: (score) => this.scores.push(score),
        }}
        submittedAnswers={
          latest && 'allAnswers' in latest ? latest.allAnswers : undefined
        }
        content={this.content}
      />,
    ).unmount;
    // The choices are drawn a moment after the heading of their question.
    if (result) await screen.findByRole('group', { name: 'Quiz result' });
    else await waitFor(() => expectWholeQuestion(this.content.questions));
  }

  leave() {
    this.close?.();
    this.close = null;
  }
}

const quizOf = (questions: QuizQuestion[]): QuizContent => ({
  cmi5QuizId: 'lakes',
  passingScore: 80,
  moveOnCriteria: MoveOnCriteriaEnum.Completed,
  questions,
});

const learnerWith = (...questions: QuizQuestion[]) =>
  new Learner(quizOf(questions));

const type = (value: string) =>
  fireEvent.change(screen.getByPlaceholderText('Your Answer...'), {
    target: { value },
  });
const pick = (text: string) => fireEvent.click(screen.getByText(text));
const match = (row: number, response: string) => {
  fireEvent.mouseDown(screen.getAllByRole('combobox')[row]);
  fireEvent.click(
    within(screen.getByRole('listbox')).getByText(response, { exact: true }),
  );
};
const next = () =>
  fireEvent.click(screen.getByRole('button', { name: 'Next Question' }));

const place = () => screen.getByText(/^Question \d+ of \d+$/).textContent;
const left = () =>
  screen.queryByText(/left to answer$/)?.textContent ?? 'none left';
const canSubmit = () =>
  !screen.getByRole('button', { name: 'Submit' }).hasAttribute('disabled');
const press = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }));

/** The choices that the learner sees as picked. */
const chosen = (choices = options) =>
  choices
    .map(({ text }) => text)
    .filter((text) => screen.getByLabelText<HTMLInputElement>(text).checked);

/** Fails until the question on the page has what a learner answers it with. */
const expectWholeQuestion = (questions: QuizQuestion[]) => {
  const number = Number(place()?.split(' ')[1]);
  const { type: kind, typeAttributes } = questions[number - 1];
  switch (kind) {
    case QuestionResponse.MultipleChoice:
    case QuestionResponse.SelectAll:
      typeAttributes?.options?.forEach(({ text }) => screen.getByText(text));
      break;
    case QuestionResponse.TrueFalse:
      screen.getByText('True');
      screen.getByText('False');
      break;
    case QuestionResponse.Matching:
      expect(screen.getAllByRole('combobox')).toHaveLength(
        typeAttributes?.matching?.length ?? 0,
      );
      break;
    default:
      screen.getByPlaceholderText('Your Answer...');
  }
};

describe('a quiz that is opened again partway through', () => {
  it('counts the answers given before and can be submitted after the last one', async () => {
    const learner = learnerWith(plain('First lake?'), plain('Second lake?'));
    await learner.launch();
    expect(left()).toBe('2 left to answer');
    type('Como');
    next();
    expect(left()).toBe('1 left to answer');

    await learner.launch();
    expect(place()).toBe('Question 2 of 2');
    expect(left()).toBe('1 left to answer');
    expect(canSubmit()).toBe(false);

    type('Como');
    expect(left()).toBe('none left');
    expect(canSubmit()).toBe(true);
  });

  it.each<[string, QuizQuestion, () => void]>([
    ['a free response', plain('Lake?'), () => type('Como')],
    [
      'a number of zero',
      question('Lakes?', QuestionResponse.Number),
      () => type('0'),
    ],
    [
      'the first choice',
      question('Lake?', QuestionResponse.MultipleChoice, { options }),
      () => pick('Lake Como'),
    ],
    [
      'the first choice of a shuffled question',
      question('Lake?', QuestionResponse.MultipleChoice, {
        options,
        shuffleAnswers: true,
      }),
      () => pick('Lake Como'),
    ],
    [
      'false',
      question('Lake?', QuestionResponse.TrueFalse),
      () => pick('False'),
    ],
    [
      'one of several choices',
      question('Lakes?', QuestionResponse.SelectAll, { options }),
      () => pick('Lake Como'),
    ],
    [
      'a full match',
      question('Match', QuestionResponse.Matching, { matching }),
      () => {
        match(0, 'Lake Garda');
        match(1, 'Lake Balaton');
      },
    ],
  ])('counts %s as it did before', async (_name, first, answer) => {
    const learner = learnerWith(first, plain('Second lake?'));
    await learner.launch();
    answer();
    next();
    expect(left()).toBe('1 left to answer');

    await learner.launch();
    expect(place()).toBe('Question 2 of 2');
    expect(left()).toBe('1 left to answer');
    type('Como');
    expect(left()).toBe('none left');
    expect(canSubmit()).toBe(true);
  });

  it('counts a partial match as not answered', async () => {
    const learner = learnerWith(
      question('Match', QuestionResponse.Matching, { matching }),
      plain('Second lake?'),
    );
    await learner.launch();
    match(1, 'Lake Balaton');
    next();
    expect(left()).toBe('2 left to answer');

    await learner.launch();
    expect(place()).toBe('Question 2 of 2');
    expect(left()).toBe('2 left to answer');
    type('Como');
    expect(left()).toBe('1 left to answer');
    expect(canSubmit()).toBe(false);
  });

  it('still counts and names the questions without an answer', async () => {
    const learner = learnerWith(
      plain('First lake?'),
      question('Lakes?', QuestionResponse.SelectAll, { options }),
      plain('Third lake?'),
      plain('Fourth lake?'),
    );
    await learner.launch();
    type('Como');
    next();
    pick('Lake Como');
    pick('Lake Como');
    next();
    next();

    await learner.launch();
    expect(left()).toBe('3 left to answer');
    type('Como');
    expect(left()).toBe('2 left to answer');
    expect(canSubmit()).toBe(false);

    press('find unanswered');
    expect(screen.getByText('2 Questions Unanswered...')).toBeTruthy();
    expect(
      screen.getAllByRole('button', { name: /, not answered$/ }),
    ).toHaveLength(2);
  });

  it('marks a cleared number as unanswered and waits for it before submission', async () => {
    const learner = learnerWith(
      plain('Lake?'),
      question('Count?', QuestionResponse.Number),
    );
    await learner.launch();
    type('Como');
    next();
    type('12abc');
    expect(screen.getByText('Enter a number only.')).toBeTruthy();
    type('0');
    expect(canSubmit()).toBe(true);
    type('');
    expect(canSubmit()).toBe(false);
    expect(left()).toBe('1 left to answer');
    press('find unanswered');
    expect(screen.getByLabelText('Edit question 2, not answered')).toBeTruthy();
    expect(
      screen.getAllByRole('button', { name: /, not answered$/ }),
    ).toHaveLength(1);
  });

  it('counts an answer that is taken away again', async () => {
    const learner = learnerWith(plain('First lake?'), plain('Second lake?'));
    await learner.launch();
    type('Como');
    next();
    await learner.launch();
    type('Como');
    expect(canSubmit()).toBe(true);
    type('');
    expect(left()).toBe('1 left to answer');
    expect(canSubmit()).toBe(false);
  });
});

describe('a shuffled question that is opened again', () => {
  // The two values of Math.random keep and turn the order of two options.
  it.each([0, 0.99])(
    'shows the option that was chosen in any order (%s)',
    async (random) => {
      const learner = learnerWith(
        question('Lake?', QuestionResponse.MultipleChoice, {
          options,
          shuffleAnswers: true,
        }),
      );
      const order = jest.spyOn(Math, 'random').mockReturnValue(0.99);
      try {
        await learner.launch();
        pick('Lake Como');
        order.mockReturnValue(random);
        await learner.launch();
        expect(chosen()).toEqual(['Lake Como']);
        expect(learner.saves.at(-1)?.answers).toEqual([0]);
      } finally {
        order.mockRestore();
      }
    },
  );
});

describe('the first question after its answer is cleared', () => {
  const kinds = [QuestionResponse.MultipleChoice, QuestionResponse.SelectAll];

  it.each(
    kinds.flatMap((kind) =>
      [false, true].map((shuffleAnswers) => ({ kind, shuffleAnswers })),
    ),
  )(
    'shows no choice of $kind after Reset (shuffled: $shuffleAnswers)',
    async ({ kind, shuffleAnswers }) => {
      const learner = learnerWith(
        question('Lake?', kind, { options, shuffleAnswers }),
      );
      await learner.launch();
      pick('Lake Geneva');
      expect(chosen()).toEqual(['Lake Geneva']);
      press('Reset');
      expect(left()).toBe('1 left to answer');
      expect(chosen()).toEqual([]);
    },
  );

  it.each(kinds)('shows no choice of %s after trying again', async (kind) => {
    const learner = learnerWith(question('Lake?', kind, { options }));
    await learner.launch();
    pick('Lake Geneva');
    press('Submit');
    press('Review Answers');
    press('Try again');
    expect(left()).toBe('1 left to answer');
    expect(chosen()).toEqual([]);
  });

  it('sends and scores the choices that the learner sees', async () => {
    const lakes = [...options, { text: 'Lake Garda', correct: true }];
    const learner = learnerWith(
      question('Lakes?', QuestionResponse.SelectAll, { options: lakes }),
    );
    await learner.launch();
    pick('Lake Geneva');
    press('Reset');
    // The learner clicks until exactly the right choices are shown as picked.
    lakes
      .filter(({ text, correct }) => chosen(lakes).includes(text) !== correct)
      .forEach(({ text }) => pick(text));
    expect(chosen(lakes)).toEqual(['Lake Como', 'Lake Garda']);

    press('Submit');
    expect(learner.scores.at(-1)).toMatchObject({
      scoreData: { allAnswers: [[0, 2]] },
    });
    expect(screen.getByText('Your score: 100%')).toBeTruthy();
  });
});

describe('a quiz that was submitted', () => {
  const submitted = async () => {
    const learner = learnerWith(plain('First lake?'), plain('Second lake?'));
    await learner.launch();
    type('Como');
    next();
    type('Como');
    press('Submit');
    return learner;
  };

  it.each(['result', 'review'])(
    'starts with no answers after "%s", also when it is opened again',
    async (view) => {
      const learner = await submitted();
      if (view === 'review') press('Review Answers');
      press('Try again');
      expect(place()).toBe('Question 1 of 2');
      expect(left()).toBe('2 left to answer');
      expect(canSubmit()).toBe(false);

      await learner.launch();
      expect(place()).toBe('Question 1 of 2');
      expect(left()).toBe('2 left to answer');
      expect(canSubmit()).toBe(false);
    },
  );

  it('opens at the result and reviews from the first question without submitting again', async () => {
    const learner = await submitted();
    await learner.launch(true);
    expect(screen.getByText('Your score: 100%')).toBeTruthy();
    press('Review Answers');
    expect(place()).toBe('Question 1 of 2');
    expect(screen.getByDisplayValue('Como')).toBeTruthy();
    expect(learner.scores).toHaveLength(1);
  });
});

describe('what is sent for a quiz that is opened again', () => {
  const at = { quizId: 'lakes', slideNumber: 1 };
  const partway = async () => {
    const learner = learnerWith(plain('First lake?'), plain('Second lake?'));
    await learner.launch();
    type('Como');
    next();
    await learner.launch();
    return learner;
  };

  it('is the place and the answers as they were', async () => {
    const learner = await partway();
    const place = { ...at, currentQuestion: 1, answers: ['Como', null] };
    // Going on and closing each save the same progress. Opening it saves nothing.
    expect(learner.saves).toEqual([place, place]);
  });

  it('is every answer once the quiz is submitted', async () => {
    const learner = await partway();
    type(' Garda ');
    press('Submit');
    expect(learner.saves).toHaveLength(3);
    expect(learner.saves[2]).toMatchObject({ answers: ['Como', ' Garda '] });
    expect(learner.scores.map((score) => score.scoreData)).toEqual([
      { allAnswers: ['Como', 'Garda'] },
    ]);
  });
});

describe('a second submission of a quiz that is opened again', () => {
  const reopened = async () => {
    const learner = learnerWith(plain('First lake?'), plain('Second lake?'));
    await learner.launch();
    type('Como');
    next();
    type('Como');
    press('Submit');
    await learner.launch(true);
    return learner;
  };

  it('can be sent again with the same answers after Try again', async () => {
    const learner = await reopened();
    press('Try again');
    type('Como');
    next();
    type('Como');
    expect(left()).toBe('none left');
    expect(canSubmit()).toBe(true);
    press('Submit');
    expect(learner.scores).toHaveLength(2);
    expect(learner.scores[1]).toEqual(learner.scores[0]);
  });

  it('shows the score and the marks, and starts empty on Try again', async () => {
    await reopened();
    expect(screen.getByText(/Your score/).textContent).toContain('100');
    press('Review Answers');
    const review = within(screen.getByRole('group', { name: /lake/i }));
    expect(review.getByText('Correct')).toBeTruthy();
    expect(review.queryByText('Your Answer is Correct')).toBeNull();
    press('Try again');
    expect(place()).toBe('Question 1 of 2');
    expect(left()).toBe('2 left to answer');
    expect(screen.queryByDisplayValue('Como')).toBeNull();
  });
});

describe('stored answers with a question number that belong to other questions', () => {
  it.each([true, false])(
    'leave a question with several choices to be answered (shuffled: %s)',
    async (shuffleAnswers) => {
      const lakes = question('Lakes?', QuestionResponse.SelectAll, {
        options,
        shuffleAnswers,
      });
      for (const answer of [[2], 1, 'Como']) {
        const learner = new Learner(quizOf([lakes]), {
          currentQuestion: 0,
          answers: [answer],
        });
        await learner.launch();
        expect(left()).toBe('1 left to answer');
        pick('Lake Como');
        press('Submit');
        expect(screen.getByText(/Your score/).textContent).toContain('100');
        learner.leave();
        expect(learner.saves.at(-1)?.answers).toEqual([[0]]);
      }
    },
  );

  it('leave a match to be answered', async () => {
    const learner = new Learner(
      quizOf([question('Match', QuestionResponse.Matching, { matching })]),
      { currentQuestion: 0, answers: [1] },
    );
    await learner.launch();
    match(0, 'Lake Garda');
    learner.leave();
    expect(learner.saves.at(-1)?.answers).toEqual([['Lake Garda', '']]);
  });

  it('keep the choices that are still there', async () => {
    const learner = new Learner(
      quizOf([question('Lakes?', QuestionResponse.SelectAll, { options })]),
      { currentQuestion: 0, answers: [[0, 2]] },
    );
    await learner.launch();
    expect(screen.getByLabelText<HTMLInputElement>('Lake Como').checked).toBe(
      true,
    );
    expect(left()).toBe('none left');
  });
});

describe('answers that were stored without a question number', () => {
  const choices = (text: string, ...names: string[]) =>
    question(text, QuestionResponse.SelectAll, {
      options: names.map((name) => ({ text: name, correct: true })),
      shuffleAnswers: true,
    });
  const lakes = question('Lake?', QuestionResponse.MultipleChoice, { options });

  it('stay with their question when the next one has more choices', async () => {
    const learner = new Learner(
      quizOf([
        choices('North?', 'Como', 'Garda'),
        choices('South?', 'Bolsena', 'Bracciano', 'Vico'),
      ]),
      { answers: [[0], [2]] },
    );
    await learner.launch();
    next();
    expect(place()).toBe('Question 2 of 2');
    expect(screen.getByLabelText<HTMLInputElement>('Vico').checked).toBe(true);
    expect(screen.getByLabelText<HTMLInputElement>('Bolsena').checked).toBe(
      false,
    );
  });

  it('show the number zero', async () => {
    const learner = new Learner(
      quizOf([question('Lakes?', QuestionResponse.Number)]),
      { answers: [0] },
    );
    await learner.launch();
    expect(screen.getByDisplayValue('0')).toBeTruthy();
    expect(left()).toBe('none left');
  });

  it('are saved with a question number when the quiz is left unchanged', async () => {
    const learner = new Learner(quizOf([lakes, plain('Second lake?')]), {
      answers: [1, null],
    });
    await learner.launch();
    learner.leave();
    expect(learner.saves.at(-1)).toEqual({
      quizId: 'lakes',
      slideNumber: 1,
      currentQuestion: 0,
      answers: [1, null],
    });
  });
});

describe('a number that is empty or half typed', () => {
  const height = question('Height?', QuestionResponse.Number);

  it.each(['', ' ', '-', '1e'])(
    'is stored as not answered and stays on the page (%j)',
    async (text) => {
      const learner = learnerWith(plain('First lake?'), height);
      await learner.launch();
      type('Como');
      next();
      type('19');
      type(text);
      fireEvent.click(
        screen.getByRole('button', { name: 'Previous Question' }),
      );
      expect(learner.saves.at(-1)?.answers).toEqual(['Como', null]);
      next();
      expect(
        screen.getByPlaceholderText<HTMLTextAreaElement>('Your Answer...')
          .value,
      ).toBe(text);

      await learner.launch();
      expect(left()).toBe('1 left to answer');
      type('198');
      learner.leave();
      expect(learner.saves.at(-1)?.answers).toEqual(['Como', '198']);
    },
  );
});

describe('an answer typed before the quiz is connected', () => {
  it('leaves the stored answers as they are', async () => {
    const content = quizOf([plain('Name the lake.'), plain('Name another.')]);
    const stored: QuizState = {
      quizId: 'lakes',
      slideNumber: 1,
      answers: ['Garda', 'Iseo'],
      currentQuestion: 0,
    };
    const saved: QuizState['answers'][] = [];
    const early = { activeTab: 1, isAuthenticated: true };
    const view = render(<AuQuiz auProps={early} content={content} />);
    type('Como');

    view.rerender(
      <AuQuiz
        auProps={{
          ...early,
          getActivityCache: async () => stored,
          setActivityCache: async (_type, state) => {
            saved.push((state as QuizState).answers);
          },
        }}
        content={content}
      />,
    );
    await screen.findByDisplayValue('Garda');
    view.unmount();

    expect(saved).toEqual([['Garda', 'Iseo']]);
  });

  describe('when the stored ones cannot be shown', () => {
    const lakes = quizOf([plain('Name the lake.'), plain('Name another.')]);
    const refused = async () => {
      throw new Error('offline');
    };
    const longer = async (): Promise<QuizState> => ({
      quizId: 'lakes',
      slideNumber: 1,
      answers: ['Garda', 'Iseo', 'Orta'],
      currentQuestion: 0,
    });
    let saved: Partial<QuizState>[];
    const draw = (load?: GetActivityCacheHandler, tab = 1, content = lakes) => (
      <AuQuiz
        auProps={{
          activeTab: tab,
          isAuthenticated: true,
          ...(load && {
            getActivityCache: load,
            setActivityCache: (_type, state) => {
              saved.push(state as QuizState);
            },
          }),
        }}
        content={content}
      />
    );
    const wait = (time: number) =>
      act(async () => {
        jest.advanceTimersByTime(time);
      });

    beforeEach(() => {
      saved = [];
      jest.useFakeTimers();
    });
    afterEach(() => {
      jest.useRealTimers();
    });

    it.each<[string, string, GetActivityCacheHandler]>([
      ['before the quiz is connected', 'is refused', refused],
      ['after the read', 'is refused', refused],
      ['before the quiz is connected', 'brings a longer record', longer],
      ['after the read', 'brings a longer record', longer],
    ])(
      'is saved after five seconds and on leaving, typed %s that %s',
      async (order, _name, load) => {
        const isEarly = order !== 'after the read';
        const view = render(draw());
        if (isEarly) type('Como');
        view.rerender(draw(load));
        await wait(0);
        if (!isEarly) type('Como');
        await wait(4_999);
        expect(saved).toEqual([]);

        const answers = ['Como', null];
        const state = { quizId: 'lakes', slideNumber: 1, answers };
        await wait(1);
        await wait(20_000);
        expect(saved).toEqual([state]);
        view.unmount();
        expect(saved).toEqual([state, { ...state, currentQuestion: 0 }]);
      },
    );

    it.each<[string, number, QuizContent]>([
      ['another slide', 2, lakes],
      ['other questions', 1, quizOf([plain('Name a third lake.')])],
    ])('is not saved for %s', async (_name, tab, content) => {
      const view = render(draw());
      type('Como');
      view.rerender(draw(refused, tab, content));
      await wait(10_000);
      view.unmount();
      expect(saved).toEqual([]);
    });
  });
});

describe('each type of question, partly answered', () => {
  const lakes = ['Como', 'Garda', 'Iseo', 'Orta'];
  /** One question of this type for each number of choices or rows. */
  const quizWith = (kind: QuestionResponse, sizes: number[]) =>
    sizes.map((size, index) =>
      question(`Question ${index + 1}`, kind, {
        options: lakes.slice(0, size).map((text) => ({ text, correct: true })),
        matching: lakes
          .slice(0, size)
          .map((response) => ({ option: `Near ${response}`, response })),
      }),
    );

  /** What the learner sees of the answer of the question on the page. */
  const shownAnswer = () => {
    const field =
      screen.queryByPlaceholderText<HTMLTextAreaElement>('Your Answer...');
    if (field) return field.value;
    const rows = screen.queryAllByRole('combobox');
    if (rows.length > 0) {
      // An empty select holds a space without width.
      return rows
        .map((row) => row.textContent?.replace('\u200b', ''))
        .join('|');
    }
    return [...lakes, 'True', 'False']
      .filter(
        (text) => screen.queryByLabelText<HTMLInputElement>(text)?.checked,
      )
      .join('+');
  };
  const goBack = () =>
    fireEvent.click(screen.getByRole('button', { name: 'Previous Question' }));
  const shownAnswers = () => {
    while (!place()?.startsWith('Question 1')) goBack();
    return [0, 1, 2].map((index) => {
      if (index > 0) next();
      return shownAnswer();
    });
  };

  type Row = [
    name: string,
    kind: QuestionResponse,
    sizes: number[],
    /** What the learner does on each of the three questions. */
    steps: (() => void)[],
    /** How an earlier version of the player stores it. */
    record: unknown[],
    shown: string[],
  ];
  const skip = () => undefined;
  const reset = () => press('Reset');

  const whole: Row[] = (
    [
      [QuestionResponse.FreeResponse, () => type('Como'), 'Como', 'Como'],
      [QuestionResponse.Number, () => type('0'), '0', '0'],
      [QuestionResponse.MultipleChoice, () => pick('Como'), 0, 'Como'],
      [QuestionResponse.TrueFalse, () => pick('False'), 'false', 'False'],
      [QuestionResponse.SelectAll, () => pick('Garda'), [1], 'Garda'],
      [
        QuestionResponse.Matching,
        () => match(1, 'Garda'),
        ['', 'Garda'],
        '|Garda',
      ],
    ] as const
  ).flatMap(([kind, answer, stored, seen]): Row[] => {
    const empty = kind === QuestionResponse.Matching ? '|' : '';
    const middle: Row = [
      'only the second question',
      kind,
      [2, 2, 2],
      [skip, answer, skip],
      [null, stored, null],
      [empty, seen, empty],
    ];
    if (kind !== QuestionResponse.MultipleChoice) return [middle];
    return [
      middle,
      [
        'only the first question',
        kind,
        [2, 2, 2],
        [answer, skip, skip],
        [stored, null, null],
        [seen, empty, empty],
      ],
      [
        'only the last question',
        kind,
        [2, 2, 2],
        [skip, skip, answer],
        [null, null, stored],
        [empty, empty, seen],
      ],
      [
        'every question skipped',
        kind,
        [2, 2, 2],
        [skip, skip, skip],
        [null, null, null],
        [empty, empty, empty],
      ],
      [
        'answered and then reset',
        kind,
        [2, 2, 2],
        [
          () => {
            answer();
            reset();
          },
          skip,
          skip,
        ],
        [null, null, null],
        [empty, empty, empty],
      ],
    ];
  });

  const {
    FreeResponse,
    Number: Numeric,
    SelectAll,
    Matching,
  } = QuestionResponse;
  const typeAndClear = () => {
    type('12');
    type('');
  };
  const parts: Row[] = [
    [
      'a text typed and cleared',
      FreeResponse,
      [2, 2, 2],
      [() => type('Como'), typeAndClear, skip],
      ['Como', '', null],
      ['Como', '', ''],
    ],
    [
      'a number typed and cleared',
      Numeric,
      [2, 2, 2],
      [() => type('7'), typeAndClear, skip],
      ['7', '', null],
      ['7', '', ''],
    ],
    [
      'the first choice',
      SelectAll,
      [2, 4, 2],
      [skip, () => pick('Como'), skip],
      [null, [0], null],
      ['', 'Como', ''],
    ],
    [
      'the last choice',
      SelectAll,
      [2, 4, 2],
      [skip, () => pick('Orta'), skip],
      [null, [3], null],
      ['', 'Orta', ''],
    ],
    [
      'a choice taken and left',
      SelectAll,
      [2, 4, 2],
      [
        skip,
        () => {
          pick('Orta');
          pick('Orta');
        },
        skip,
      ],
      [null, [], null],
      ['', '', ''],
    ],
    [
      'the first row after a shorter match',
      Matching,
      [2, 4, 2],
      [skip, () => match(0, 'Como'), skip],
      [null, ['Como', ''], null],
      ['|', 'Como|||', '|'],
    ],
    [
      'a middle row after a shorter match',
      Matching,
      [2, 4, 2],
      [skip, () => match(2, 'Iseo'), skip],
      [null, ['', '', 'Iseo'], null],
      ['|', '||Iseo|', '|'],
    ],
    [
      'the last row after a shorter match',
      Matching,
      [2, 4, 2],
      [skip, () => match(3, 'Orta'), skip],
      [null, ['', '', null, 'Orta'], null],
      ['|', '|||Orta', '|'],
    ],
    [
      'the first row after a longer match',
      Matching,
      [4, 2, 3],
      [skip, () => match(0, 'Como'), skip],
      [null, ['Como', '', '', ''], null],
      ['|||', 'Como|', '||'],
    ],
    [
      'the last row after a longer match',
      Matching,
      [4, 2, 3],
      [skip, () => match(1, 'Garda'), skip],
      [null, ['', 'Garda', '', ''], null],
      ['|||', '|Garda', '||'],
    ],
    [
      'the last row in place of a taken away one',
      Matching,
      [2, 4, 2],
      [() => match(0, 'Como'), () => match(3, 'Orta'), skip],
      [['Como', ''], ['', '', null, 'Orta'], null],
      ['Como|', '|||Orta', '|'],
    ],
  ];

  it.each([...whole, ...parts])(
    'comes back as it was left with %s of the type %s',
    async (_name, kind, sizes, steps, record, shown) => {
      const content = quizOf(quizWith(kind, sizes));
      const learner = new Learner(content);
      await learner.launch();
      steps.forEach((step, index) => {
        if (index > 0) next();
        step();
      });
      learner.leave();
      await learner.launch();
      expect(shownAnswers()).toEqual(shown);
      learner.leave();

      const earlier = new Learner(content, {
        currentQuestion: 2,
        answers: record as QuizState['answers'],
      });
      // The rows of a match are joined by a bar, and each of them needs an answer.
      const unanswered = shown.filter((text) =>
        text.split('|').includes(''),
      ).length;
      // The second visit reads what the first one stored when it was left unchanged.
      for (let visit = 0; visit < 2; visit += 1) {
        await earlier.launch();
        expect(shownAnswers()).toEqual(shown);
        expect(left()).toBe(`${unanswered} left to answer`);
        earlier.leave();
      }
    },
  );

  it('is right with a full match after a longer one was skipped', async () => {
    const learner = learnerWith(...quizWith(QuestionResponse.Matching, [3, 2]));
    const answer = (size: number) =>
      lakes.slice(0, size).forEach((lake, row) => match(row, lake));
    await learner.launch();
    next();
    answer(2);
    goBack();
    answer(3);
    press('Submit');
    expect(screen.getByText(/Your score/).textContent).toContain('100');
  });
});

it('keeps an ungraded choice in review without marking it right or wrong', async () => {
  const learner = learnerWith(
    question('Which lake?', QuestionResponse.MultipleChoice, {
      options,
      grading: QuestionGrading.None,
    }),
  );
  await learner.launch();
  pick('Lake Geneva');
  press('Submit');
  press('Review Answers');
  const group = screen.getByRole('group', {
    name: 'Question 1 of 1 Which lake?',
  });
  expect(within(group).getByText('Not graded')).toBeTruthy();
  const answer = within(group).getByRole<HTMLInputElement>('radio', {
    name: 'Lake Geneva',
  });
  expect(answer.checked).toBe(true);
  expect(answer.disabled).toBe(true);
  expect(screen.queryByText(/correct|missed|your answer/i)).toBeNull();
  const entry = screen.getByRole('button', {
    name: 'View question 1, not graded',
  });
  expect(entry.closest('li')).toBeTruthy();
});

it.each([{ answers: ['Lake Garda'] }, { answers: ['Lake Garda', ''] }])(
  'names the unanswered match for $answers',
  ({ answers }) => {
    render(
      <Matching
        question={question('Match', QuestionResponse.Matching, { matching })}
        currentQuestion={0}
        currentAnswers={answers}
        handlePickAnswer={jest.fn()}
        isGraded
        isCorrect={false}
      />,
    );
    expect(screen.getByText('No answer')).toBeTruthy();
    expect(screen.getByText('Expected match: Lake Balaton')).toBeTruthy();
  },
);

it('identifies a correct selection by more than colour on partial credit', async () => {
  const learner = learnerWith(
    question('Lakes?', QuestionResponse.SelectAll, {
      options: [...options, { text: 'Lake Garda', correct: true }],
    }),
  );
  await learner.launch();
  pick('Lake Como');
  press('Submit');
  press('Review Answers');
  const choice = screen.getByRole('checkbox', { name: /Lake Como/ });
  expect(choice.closest('label')?.textContent).toContain('Correct');
});
