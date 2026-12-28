/**
 * @jest-environment jsdom
 */
import { configureStore } from '@reduxjs/toolkit';
import { ThemeProvider } from '@mui/material';
import {
  RC5ActivityTypeEnum,
  type AnswerType,
  type QuizContent,
} from '@rapid-cmi5/cmi5-build-common';
import {
  AuQuiz,
  commonAppReducer,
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
const quiz = (questions: object[]): QuizContent =>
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
  const store = configureStore({ reducer: { commonApp: commonAppReducer } });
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

/** Presses the button in the form of the quiz and returns what it saved. */
async function edit(content: QuizContent, name: string) {
  const onSave = jest.fn();
  await show(
    <QuizForm
      activityType={RC5ActivityTypeEnum.quiz}
      crudType={FormCrudType.edit}
      defaultFormData={content}
      onSave={onSave}
    />,
  );
  await press(name);
  await waitFor(() => expect(onSave).toHaveBeenCalled(), { timeout: 3000 });
  cleanup();
  return quiz(onSave.mock.lastCall?.[1].questions);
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
  await screen.findByText(/^Q 1 \/ \d+$/);
  // The player counts an answer of the attempt once its question was open.
  for (let index = 1; index < content.questions.length; index++) {
    await act(async () => {
      fireEvent.click(screen.getByTestId('ArrowForwardIosIcon'));
    });
  }
  const left = screen.queryByText(/left to answer$/);
  if (left) return left.textContent;
  await press('Submit');
  return screen.getByText(/Your score/).textContent;
}

// The results are those of the version before the card for the same edits.
it.each([
  ['added question', [lake, other], 'Add question', '3 left to answer'],
  ['removed question', [lake, other], 'Remove question 1', '1 left to answer'],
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

    const edited = await edit(quiz(questions), button);

    expect(await resume(edited, answers)).toContain(result);
  },
);
