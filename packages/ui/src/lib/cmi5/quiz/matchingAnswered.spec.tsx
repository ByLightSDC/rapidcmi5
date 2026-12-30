import { fireEvent, render, screen, within } from '@testing-library/react';
import {
  MoveOnCriteriaEnum,
  QuestionGrading,
  QuestionResponse,
  type ActivityScore,
  type AnswerType,
  type MatchingOption,
  type QuizQuestion,
} from '@rapid-cmi5/cmi5-build-common';
import { AuQuiz } from './Quiz';

// The shared setup has no Markdown component. Plain question texts need none.
jest.mock('react-markdown', () => ({
  __esModule: true,
  Cell: jest.fn(),
  Action: jest.fn(),
  Signal: jest.fn(),
  default: ({ children }: { children: string }) => <p>{children}</p>,
}));

const italy = { option: 'Italy', response: 'Lake Garda' };
const hungary = { option: 'Hungary', response: 'Lake Balaton' };
const peru = { option: 'Peru', response: 'Lake Titicaca' };

const matchingQuestion = (
  matching: MatchingOption[],
  grading = QuestionGrading.Exact,
): QuizQuestion => ({
  question: 'Match the lakes',
  type: QuestionResponse.Matching,
  cmi5QuestionId: 'lakes',
  typeAttributes: { correctAnswer: '', grading, matching },
});

/** Opens a quiz with one question, with the answer that an earlier visit stored. */
async function open(question: QuizQuestion, stored?: AnswerType) {
  const scores: ActivityScore[] = [];
  render(
    <AuQuiz
      auProps={{
        activeTab: 1,
        isAuthenticated: true,
        getActivityCache: async () => ({
          quizId: 'quiz',
          slideNumber: 1,
          currentQuestion: 0,
          answers: stored === undefined ? [] : [stored],
        }),
        setActivityCache: async () => undefined,
        submitScore: (score) => scores.push(score),
      }}
      content={{
        cmi5QuizId: 'quiz',
        passingScore: 80,
        moveOnCriteria: MoveOnCriteriaEnum.Completed,
        questions: [question],
      }}
    />,
  );
  await screen.findByText('Question 1 of 1');
  return scores;
}

const match = (row: number, response: string) => {
  fireEvent.mouseDown(screen.getAllByRole('combobox')[row]);
  fireEvent.click(
    within(screen.getByRole('listbox')).getByText(response, { exact: true }),
  );
};
const press = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }));

const expectUnanswered = () => {
  expect(screen.queryByText('1 left to answer')).not.toBeNull();
  expect(
    screen.getByRole('button', { name: 'Submit' }).hasAttribute('disabled'),
  ).toBe(true);
};
const expectAnswered = () => {
  expect(screen.queryByText(/left to answer$/)).toBeNull();
  expect(
    screen.getByRole('button', { name: 'Submit' }).hasAttribute('disabled'),
  ).toBe(false);
};
const shownScore = () => screen.getByText(/Your score/).textContent;

describe('a matching question', () => {
  it.each([
    ['first', 0, 'Lake Garda'],
    ['second', 1, 'Lake Balaton'],
  ])(
    'is unanswered with only the %s of two rows filled',
    async (_name, row, response) => {
      await open(matchingQuestion([italy, hungary]));
      match(row, response);
      expectUnanswered();

      press('find unanswered');
      expect(screen.queryByText('1 Question Unanswered...')).not.toBeNull();
      expect(
        screen.getAllByRole('button', { name: /, not answered$/ }),
      ).toHaveLength(1);
    },
  );

  it('is answered with both rows filled, and is graded', async () => {
    const scores = await open(matchingQuestion([italy, hungary]));
    match(0, 'Lake Garda');
    match(1, 'Lake Balaton');
    expectAnswered();
    press('Submit');
    expect(shownScore()).toContain('100');
    expect(scores.map(({ scoreData }) => scoreData)).toEqual([
      { allAnswers: [['Lake Garda', 'Lake Balaton']] },
    ]);
  });

  it('is answered with every row filled wrongly', async () => {
    await open(matchingQuestion([italy, hungary]));
    match(0, 'Lake Balaton');
    match(1, 'Lake Garda');
    expectAnswered();
    press('Submit');
    expect(shownScore()).toMatch(/\b0\b/);
  });

  it('is unanswered until the last of three rows is filled', async () => {
    await open(matchingQuestion([italy, hungary, peru]));
    match(0, 'Lake Garda');
    match(2, 'Lake Titicaca');
    expectUnanswered();
    match(1, 'Lake Balaton');
    expectAnswered();
  });

  it('asks for every row when it is not graded', async () => {
    await open(matchingQuestion([italy, hungary], QuestionGrading.None));
    match(0, 'Lake Garda');
    expectUnanswered();
    match(1, 'Lake Balaton');
    expectAnswered();
  });

  it('can be answered with the same response in two rows', async () => {
    await open(
      matchingQuestion([italy, { option: 'Verona', response: 'Lake Garda' }]),
    );
    for (const row of [0, 1]) {
      expectUnanswered();
      fireEvent.mouseDown(screen.getAllByRole('combobox')[row]);
      fireEvent.click(screen.getAllByRole('option')[0]);
    }
    expectAnswered();
    press('Submit');
    expect(shownScore()).toContain('100');
  });

  it('asks for a row without a label, which is graded as well', async () => {
    await open(matchingQuestion([italy, { ...hungary, option: '' }]));
    match(0, 'Lake Garda');
    expectUnanswered();
    match(1, 'Lake Balaton');
    expectAnswered();
  });

  it('is right with the row left empty that has an empty right answer', async () => {
    await open(
      matchingQuestion([italy, { option: 'Monaco', response: '' }, hungary]),
    );
    match(0, 'Lake Garda');
    expectUnanswered();
    match(2, 'Lake Balaton');
    expectAnswered();
    press('Submit');
    expect(shownScore()).toContain('100');
  });
});

describe('a stored match', () => {
  it.each<[string, AnswerType]>([
    ['with an empty last row', ['Lake Garda', '']],
    ['with an empty first row', ['', 'Lake Balaton']],
    ['that is too short', ['Lake Garda']],
    ['with a response that is gone', ['Lake Garda', 'Lake Iseo']],
  ])('%s is unanswered until it is completed', async (_name, stored) => {
    await open(matchingQuestion([italy, hungary]), stored);
    expectUnanswered();
    match(0, 'Lake Garda');
    match(1, 'Lake Balaton');
    expectAnswered();
  });

  it('with every row filled is answered', async () => {
    await open(matchingQuestion([italy, hungary]), [
      'Lake Garda',
      'Lake Balaton',
    ]);
    expectAnswered();
  });
});
