/**
 * @jest-environment jsdom
 */
import { configureStore } from '@reduxjs/toolkit';
import { ThemeProvider } from '@mui/material';
import {
  QuestionGrading,
  QuestionResponse,
  QuizContent,
  RC5ActivityTypeEnum,
} from '@rapid-cmi5/cmi5-build-common';
import {
  commonAppReducer,
  defaultQuestion,
  defaultQuizContent,
  FormCrudType,
  lightTheme,
  setExpanded,
} from '@rapid-cmi5/ui';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { Provider } from 'react-redux';
import { QuizForm } from './QuizForm';

jest.mock('@rapid-cmi5/ui', () => ({
  ...jest.requireActual('@rapid-cmi5/ui'),
  useQuizBankApi: () => ({ isQuizBankEnabled: false }),
}));

const noCorrectOption = 'Mark at least one option as correct';

const optionsQuestion = (correct: boolean, overrides = {}, text = 'Two') => ({
  question: 'Pick one',
  type: QuestionResponse.MultipleChoice,
  typeAttributes: {
    correctAnswer: '',
    grading: QuestionGrading.Exact,
    options: [
      { text: 'One', correct: false },
      { text, correct },
    ],
    ...overrides,
  },
  cmi5QuestionId: 'quiz_q1',
});

const openQuiz = async (content: QuizContent) => {
  const onSave = jest.fn();
  const store = configureStore({ reducer: { commonApp: commonAppReducer } });
  // The question list starts collapsed, so it is expanded for the tests.
  store.dispatch(setExpanded({ key: 'questions', value: true }));
  await act(async () => {
    render(
      <Provider store={store}>
        <ThemeProvider theme={lightTheme}>
          <QuizForm
            activityType={RC5ActivityTypeEnum.quiz}
            crudType={FormCrudType.edit}
            defaultFormData={content}
            onSave={onSave}
          />
        </ThemeProvider>
      </Provider>,
    );
  });
  return onSave;
};

const renderQuiz = (overrides: object) =>
  openQuiz({ ...defaultQuizContent, ...overrides });

const typeInto = async (field: string, value: string) =>
  act(async () => {
    fireEvent.change(screen.getByTestId(`field-${field}`), {
      target: { value },
    });
  });

/** Edits the title, which makes the form dirty, and waits for the autosave. */
const editTitleAndAutoSave = async (onSave: jest.Mock, title = 'New title') => {
  onSave.mockClear();
  await typeInto('title', title);
  await waitFor(() => expect(onSave).toHaveBeenCalled(), { timeout: 3000 });
};

const lastSaved = (onSave: jest.Mock) => onSave.mock.lastCall?.[1];

/** Returns the saved quiz as the course file stores it. */
const lastStored = (onSave: jest.Mock) =>
  JSON.parse(JSON.stringify(lastSaved(onSave)));

const optionField = (index: number, field: string) =>
  document.getElementById(
    `questions[0].typeAttributes.options[${index}].${field}`,
  ) as HTMLElement;

describe('QuizForm saved passing score', () => {
  it.each([[-5], [101], [0], [80], [undefined]])(
    'leaves a stored %s alone when only the title changes',
    async (passingScore) => {
      const onSave = await renderQuiz({ passingScore });

      await editTitleAndAutoSave(onSave);

      expect(lastSaved(onSave).title).toBe('New title');
      expect(lastSaved(onSave).passingScore).toBe(passingScore);
    },
  );

  it.each([
    [80, '101', 80],
    [80, '-1', 80],
    [-5, '101', -5],
    [80, '0', 0],
    [80, '100', 100],
    [-5, '60', 60],
  ])('with %s stored and %s typed, saves %s', async (stored, typed, saved) => {
    const onSave = await renderQuiz({ passingScore: stored });

    await typeInto('passingScore', typed);
    await editTitleAndAutoSave(onSave);

    expect(lastSaved(onSave).passingScore).toBe(saved);
  });

  it('falls back to the last score that was saved', async () => {
    const onSave = await renderQuiz({ passingScore: 80 });

    await typeInto('passingScore', '60');
    await editTitleAndAutoSave(onSave, 'First');
    expect(lastStored(onSave).passingScore).toBe(60);

    await typeInto('passingScore', '101');
    await editTitleAndAutoSave(onSave, 'Second');
    expect(lastStored(onSave).passingScore).toBe(60);
  });

  it('does not bring back a score that was cleared and saved', async () => {
    const onSave = await renderQuiz({ passingScore: 80 });

    await typeInto('passingScore', '60');
    await editTitleAndAutoSave(onSave, 'First');
    expect(lastStored(onSave).passingScore).toBe(60);

    await typeInto('passingScore', '');
    await editTitleAndAutoSave(onSave, 'Second');
    const cleared = lastStored(onSave);
    expect(cleared).not.toHaveProperty('passingScore');

    await typeInto('passingScore', '101');
    await editTitleAndAutoSave(onSave, 'Third');
    const edited = lastStored(onSave);
    expect(edited).not.toHaveProperty('passingScore');

    // The same edit must give the same result after the quiz is reopened.
    cleanup();
    const onSaveReopened = await openQuiz(cleared);
    await typeInto('passingScore', '101');
    await editTitleAndAutoSave(onSaveReopened, 'Third');
    expect(lastStored(onSaveReopened)).toEqual(edited);
  });

  it('keeps showing the error after the form saves', async () => {
    const onSave = await renderQuiz({ passingScore: 80 });

    await typeInto('passingScore', '101');
    expect(screen.getByText('There is a maximum value of 100')).toBeTruthy();
    await editTitleAndAutoSave(onSave);

    expect(screen.getByText('There is a maximum value of 100')).toBeTruthy();
  });
});

describe('QuizForm correct option rule', () => {
  it('shows an error for a graded question with no correct option', async () => {
    await renderQuiz({ questions: [optionsQuestion(false)] });

    expect(screen.getByText(noCorrectOption)).toBeTruthy();
  });

  it('accepts a graded question with a correct option', async () => {
    await renderQuiz({ questions: [optionsQuestion(true)] });

    expect(optionField(1, 'correct')).toBeTruthy();
    expect(screen.queryByText(noCorrectOption)).toBeNull();
  });

  it('accepts an ungraded question with no correct option', async () => {
    await renderQuiz({
      questions: [optionsQuestion(false, { grading: QuestionGrading.None })],
    });

    expect(optionField(1, 'correct')).toBeTruthy();
    expect(screen.queryByText(noCorrectOption)).toBeNull();
  });

  it('does not apply to select all questions', async () => {
    await renderQuiz({
      questions: [
        { ...optionsQuestion(false), type: QuestionResponse.SelectAll },
      ],
    });

    expect(optionField(1, 'correct')).toBeTruthy();
    expect(screen.queryByText(noCorrectOption)).toBeNull();
  });

  it('updates the error as the author changes the correct option', async () => {
    await renderQuiz({ questions: [optionsQuestion(false)] });
    const clickSecondOption = () =>
      act(async () => {
        fireEvent.click(optionField(1, 'correct'));
      });

    await clickSecondOption();
    expect(screen.queryByText(noCorrectOption)).toBeNull();

    await clickSecondOption();
    expect(screen.getByText(noCorrectOption)).toBeTruthy();
  });

  it('still marks an option that has no text', async () => {
    await renderQuiz({ questions: [optionsQuestion(false, {}, '')] });

    expect(optionField(1, 'text').getAttribute('aria-invalid')).toBe('true');
  });
});

describe('QuizForm malformed option list', () => {
  it.each([
    ['an empty string', '', 'You must specify at least one'],
    ['null', null, 'You must specify at least one'],
    ['text', 'One', 'Field is required'],
    ['a number', 5, 'Field is required'],
  ])(
    'opens a question whose options are %s and shows an error',
    async (_name, options, error) => {
      await renderQuiz({ questions: [optionsQuestion(true, { options })] });

      expect(screen.getByText(/^Options \*/)).toBeTruthy();
      expect(screen.getByText(error)).toBeTruthy();
    },
  );

  it('opens a question with an option whose text is null and asks for it', async () => {
    await renderQuiz({
      questions: [
        optionsQuestion(true, {
          options: [
            { text: null, correct: false },
            { text: 'One', correct: true },
          ],
        }),
      ],
    });

    expect(optionField(0, 'text').getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('Field is required')).toBeTruthy();
  });

  it('opens a question with an empty entry and marks that entry', async () => {
    await renderQuiz({
      questions: [
        optionsQuestion(true, {
          options: [null, { text: 'One', correct: true }],
        }),
      ],
    });

    expect(optionField(0, 'text').getAttribute('aria-invalid')).toBe('true');
    expect(optionField(1, 'text').getAttribute('aria-invalid')).toBe('false');
  });
});

describe('QuizForm question list', () => {
  const noQuestions = 'You must specify at least one';
  const addQuestion = () =>
    screen.getByRole<HTMLButtonElement>('button', { name: 'Add' });

  it.each([
    ['empty', []],
    ['null', null],
  ])('asks for a question when the list is %s', async (_name, questions) => {
    await renderQuiz({ questions });

    expect(screen.getByText(noQuestions)).toBeTruthy();
  });

  it('stops asking once a question is added', async () => {
    await renderQuiz({ questions: [] });
    expect(screen.getByText(noQuestions)).toBeTruthy();

    await act(async () => {
      fireEvent.click(addQuestion());
    });

    expect(document.getElementById('questions[0].question')).toBeTruthy();
    expect(screen.queryByText(noQuestions)).toBeNull();
  });

  it('can add a question while another one has an error', async () => {
    await renderQuiz({ questions: [defaultQuestion] });
    expect(screen.getByText('Field is required')).toBeTruthy();

    expect(addQuestion().disabled).toBe(false);
  });
});
