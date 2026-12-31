/**
 * @jest-environment jsdom
 */
import { configureStore } from '@reduxjs/toolkit';
import { ThemeProvider } from '@mui/material';
import {
  RC5ActivityTypeEnum,
  type AnswerType,
  type CTFContent,
  type QuizContent,
  type QuizVarations,
} from '@rapid-cmi5/cmi5-build-common';
import {
  AuCTF,
  AuQuiz,
  commonAppReducer,
  ctfReducer,
  FormCrudType,
  lightTheme,
} from '@rapid-cmi5/ui';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import type { ReactElement } from 'react';
import { Provider } from 'react-redux';
import { QuizForm } from './QuizForm';

jest.mock('@rapid-cmi5/ui', () => ({
  ...jest.requireActual('@rapid-cmi5/ui'),
  useQuizBankApi: () => ({ isQuizBankEnabled: false }),
}));

// The shared setup puts an empty module in the place of the Markdown library.
jest.mock('react-markdown', () => ({
  __esModule: true,
  Cell: jest.fn(),
  Action: jest.fn(),
  Signal: jest.fn(),
  default: ({ children }: { children: string }) => <p>{children}</p>,
}));

const question = (text: string, type: string, attributes: object) => ({
  question: text,
  type,
  typeAttributes: { correctAnswer: '', grading: 'exact', ...attributes },
  cmi5QuestionId: text,
});
const lake = question('lake', 'freeResponse', { correctAnswer: 'como' });
const other = question('other', 'freeResponse', { correctAnswer: 'x' });
const choice = question('choice', 'multipleChoice', {
  options: [
    { text: 'a', correct: false },
    { text: 'b', correct: true },
    { text: 'c', correct: false },
  ],
});
/** The quiz as the slide holds it, whose JSON can be anything. */
const quiz = (questions: unknown[]): QuizContent =>
  JSON.parse(
    JSON.stringify({
      cmi5QuizId: 'lakes',
      title: 'Lakes',
      passingScore: 80,
      moveOnCriteria: 'completed',
      questions,
    }),
  );

const show = (element: ReactElement) => {
  const store = configureStore({
    reducer: { commonApp: commonAppReducer, auCTF: ctfReducer },
  });
  return act(async () => {
    render(
      <Provider store={store}>
        <ThemeProvider theme={lightTheme}>{element}</ThemeProvider>
      </Provider>,
    );
  });
};
const press = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
  });

const type = (name: string, value: string) =>
  act(async () => {
    fireEvent.change(screen.getByTestId(`field-${name}`), {
      target: { value },
    });
  });

/** Changes the quiz in its form and returns the content that it saved. */
async function edit(
  content: QuizContent,
  change: () => Promise<void>,
  activityType: QuizVarations = RC5ActivityTypeEnum.quiz,
) {
  const onSave = jest.fn();
  await show(
    <QuizForm
      activityType={activityType}
      crudType={FormCrudType.edit}
      defaultFormData={content}
      onSave={onSave}
    />,
  );
  await change();
  await waitFor(() => expect(onSave).toHaveBeenCalled(), { timeout: 3000 });
  cleanup();
  return JSON.parse(JSON.stringify(onSave.mock.lastCall?.[1]));
}

/** Opens the quiz with a stored attempt and submits it when that is possible. */
async function resume(content: QuizContent, answers: AnswerType[]) {
  await show(
    <AuQuiz
      content={content}
      auProps={{
        activeTab: 1,
        isAuthenticated: true,
        getActivityCache: async () => ({
          quizId: 'lakes',
          slideNumber: 1,
          currentQuestion: 0,
          answers,
        }),
        setActivityCache: async () => undefined,
        submitScore: () => undefined,
      }}
    />,
  );
  await screen.findByText(/^Question 1 of \d+$/);
  const left = screen.queryByText(/left to answer$/);
  if (left) return left.textContent;
  await press('Submit');
  return screen.getByText(/Your score/).textContent;
}

// The results are those of the version before the card for the same edits.
it.each([
  ['added question', [lake, other], 'Add question', '3 left to answer'],
  ['removed question', [lake, other], 'Delete question 1', '1 left to answer'],
  ['moved question', [lake, other], 'Move question 1 later', 'score: 0%'],
  ['added option', [choice, other], 'Add option', 'score: 100%'],
  ['removed first option', [choice, other], 'Remove option 1', 'score: 50%'],
  ['removed last option', [choice, other], 'Remove option 3', 'score: 100%'],
])(
  'a stored attempt meets the same questions as before after one %s',
  async (_name, questions, button, result) => {
    const answers = [questions[0] === lake ? 'como' : 1, 'x'];
    expect(await resume(quiz(questions), answers)).toContain('score: 100%');
    cleanup();

    const edited = await edit(quiz(questions), () => press(button));

    expect(await resume(edited, answers)).toContain(result);
  },
);

describe('a stored CTF attempt', () => {
  const ctf = ['A', 'B', 'C'].map((name) =>
    question(name, 'freeResponse', { correctAnswer: name.toLowerCase() }),
  );
  // The page of these tests cannot draw, and no result needs the picture.
  const pen: CanvasRenderingContext2D = new Proxy(Object.create(null), {
    get: () => () => pen,
  });
  const drawing = jest.spyOn(HTMLCanvasElement.prototype, 'getContext');
  beforeEach(() => {
    drawing.mockReturnValue(pen);
  });
  afterAll(() => drawing.mockRestore());

  type Attempt = {
    answers: Record<string, string>;
    grades: Record<string, 0 | 1>;
  };

  /** The attempt that the release stored: A is right and B is wrong. */
  const attempt: Attempt = {
    answers: { 0: 'a', 1: 'x' },
    grades: { 0: 1, 1: 0 },
  };

  /**
   * Opens the CTF with a stored attempt whose learner stands at the given
   * place, and returns what the learner sees there.
   */
  async function play(
    content: QuizContent,
    currentQuestion: number,
    stored = attempt,
  ) {
    const shown: CTFContent = JSON.parse(JSON.stringify(content));
    await show(
      <AuCTF
        content={shown}
        auProps={{
          activeTab: 1,
          isAuthenticated: true,
          getActivityCache: async () => ({
            ctfId: 'lakes',
            slideNumber: 1,
            currentQuestion,
            score: 0,
            submitted: false,
            ...stored,
          }),
          setActivityCache: async () => undefined,
          submitScore: () => undefined,
        }}
      />,
    );
    const text = document.querySelector('#ctf-activity')?.textContent ?? '';
    const answer = screen.getByRole<HTMLTextAreaElement>('textbox');
    return {
      totals: /\d+ of \d+ checked · \d+ flags? · [\d.]+%/.exec(text)?.[0],
      prompt: /Now answering:(\w)/.exec(text)?.[1],
      answer: answer.value,
      // A right answer cannot be written again.
      isRight: answer.disabled,
    };
  }

  // The results are those of the version before the card for the same edits,
  // also where a moved question meets the answer to another one.
  it.each([
    ['Add question', 2, '2 of 4 checked · 1 flag · 25%', 'C', '', false],
    ['Add question', 0, '2 of 4 checked · 1 flag · 25%', 'A', 'a', true],
    ['Delete question 1', 2, '0 of 2 checked · 0 flags · 0%', 'B', '', false],
    ['Delete question 1', 0, '2 of 2 checked · 1 flag · 50%', 'B', 'a', true],
    [
      'Move question 1 later',
      0,
      '2 of 3 checked · 1 flag · 33.3%',
      'B',
      'a',
      true,
    ],
    [
      'Move question 1 later',
      1,
      '2 of 3 checked · 1 flag · 33.3%',
      'A',
      'x',
      false,
    ],
  ])(
    'meets the same questions as before after %s with the learner at %s',
    async (button, place, totals, prompt, answer, isRight) => {
      expect(await play(quiz(ctf), 1)).toEqual({
        totals: '2 of 3 checked · 1 flag · 33.3%',
        prompt: 'B',
        answer: 'x',
        isRight: false,
      });
      cleanup();

      const edited = await edit(
        quiz(ctf),
        () => press(button),
        RC5ActivityTypeEnum.ctf,
      );

      expect(await play(edited, place)).toEqual({
        totals,
        prompt,
        answer,
        isRight,
      });
    },
  );

  it('keeps its place behind a stored row that is no question', async () => {
    const [a, b, c] = ctf;
    const content = quiz([a, ['bad', 'row'], b, c]);
    const stored: Attempt = {
      answers: { 0: 'a', 2: 'b' },
      grades: { 0: 1, 2: 1 },
    };
    const before = await play(content, 2, stored);
    expect(before).toEqual({
      totals: '2 of 4 checked · 2 flags · 50%',
      prompt: 'B',
      answer: 'b',
      isRight: true,
    });
    cleanup();

    const edited = await edit(
      content,
      () => type('questions[0].question', 'New?'),
      RC5ActivityTypeEnum.ctf,
    );

    expect(await play(edited, 2, stored)).toEqual(before);
  });

  it('keeps its place behind an empty row when other questions move', async () => {
    const [a, b, c] = ctf;
    const content = quiz([a, '', b, c]);
    const stored: Attempt = {
      answers: { 0: 'a', 2: 'b', 3: 'x' },
      grades: { 0: 1, 2: 1, 3: 0 },
    };
    const before = await play(content, 3, stored);
    expect(before).toMatchObject({ prompt: 'C', answer: 'x', isRight: false });
    cleanup();

    const edited = await edit(
      content,
      () => press('Move question 1 later'),
      RC5ActivityTypeEnum.ctf,
    );

    const saved: unknown[] = edited.questions;
    expect(saved).toEqual([
      '',
      expect.objectContaining({ question: 'B' }),
      expect.objectContaining({ question: 'A' }),
      expect.objectContaining({ question: 'C' }),
    ]);
    expect(await play(edited, 3, stored)).toMatchObject({
      prompt: 'C',
      answer: 'x',
      isRight: false,
    });
  });

  it('is not found under a new activity id', async () => {
    const renamed = await edit(
      quiz(ctf),
      () => type('cmi5QuizId', 'seas'),
      RC5ActivityTypeEnum.ctf,
    );

    expect(renamed.cmi5QuizId).toBe('seas');
    expect(await play(renamed, 1)).toEqual({
      totals: '0 of 3 checked · 0 flags · 0%',
      prompt: 'A',
      answer: '',
      isRight: false,
    });
  });
});
