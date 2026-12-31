/**
 * @jest-environment jsdom
 */
import { configureStore } from '@reduxjs/toolkit';
import { ThemeProvider } from '@mui/material';
import {
  MoveOnCriteriaEnum,
  QuestionGrading,
  QuestionResponse,
  QuizContent,
  QuizVarations,
  RC5ActivityTypeEnum,
} from '@rapid-cmi5/cmi5-build-common';
import {
  commonAppReducer,
  defaultQuestion,
  defaultQuizContent,
  FormCrudType,
  showActivityErrors,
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

const openQuiz = async (
  content: QuizContent,
  {
    activityType = RC5ActivityTypeEnum.quiz,
    crudType = FormCrudType.edit,
  }: { activityType?: QuizVarations; crudType?: FormCrudType } = {},
) => {
  const onSave = jest.fn();
  const store = configureStore({ reducer: { commonApp: commonAppReducer } });
  await act(async () => {
    render(
      <Provider store={store}>
        <ThemeProvider theme={lightTheme}>
          <QuizForm
            activityType={activityType}
            crudType={crudType}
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
  document.getElementsByName(
    `questions[0].typeAttributes.options[${index}].${field}`,
  )[0];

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

    await act(async () => showActivityErrors());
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

  it('applies to select all questions too', async () => {
    await renderQuiz({
      questions: [
        { ...optionsQuestion(false), type: QuestionResponse.SelectAll },
      ],
    });

    expect(optionField(1, 'correct')).toBeTruthy();
    await act(async () => showActivityErrors());
    expect(screen.getByText(noCorrectOption)).toBeTruthy();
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
    expect(screen.queryByText(noCorrectOption)).toBeNull();
    fireEvent.blur(optionField(1, 'correct'));
    expect(screen.getByText(noCorrectOption)).toBeTruthy();
  });

  it('still marks an option that has no text', async () => {
    await renderQuiz({ questions: [optionsQuestion(false, {}, '')] });

    fireEvent.blur(optionField(1, 'text'));
    expect(optionField(1, 'text').getAttribute('aria-invalid')).toBe('true');
  });
});

describe('QuizForm malformed option list', () => {
  it.each([
    ['an empty string', '', 'Add an option'],
    ['null', null, 'Add an option'],
    ['text', 'One', 'Add an option'],
    ['a number', 5, 'Add an option'],
  ])(
    'opens a question whose options are %s and shows an error',
    async (_name, options, error) => {
      await renderQuiz({ questions: [optionsQuestion(true, { options })] });

      await act(async () => showActivityErrors());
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

    await act(async () => showActivityErrors());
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

    await act(async () => showActivityErrors());
    expect(optionField(0, 'text').getAttribute('aria-invalid')).toBe('true');
    expect(optionField(1, 'text').getAttribute('aria-invalid')).toBe('false');
  });
});

describe('QuizForm question list', () => {
  const noQuestions = 'Add a question to get started.';
  const addQuestion = () =>
    screen.getByRole<HTMLButtonElement>('button', { name: 'Add question' });

  it.each([
    ['empty', []],
    ['null', null],
  ])('asks for a question when the list is %s', async (_name, questions) => {
    await renderQuiz({ questions });

    expect(screen.getByText(noQuestions)).toBeTruthy();
  });

  it('shows an empty quiz as a hint until the author submits it', async () => {
    await renderQuiz({ questions: [] });
    expect(screen.queryByText('You must specify at least one')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    await act(async () => {
      fireEvent.submit(screen.getByTestId('form'));
    });
    expect(screen.getByRole('alert').textContent).toContain('Add a question');
  });

  it('stops asking once a question is added', async () => {
    await renderQuiz({ questions: [] });
    expect(screen.getByText(noQuestions)).toBeTruthy();

    await act(async () => {
      fireEvent.click(addQuestion());
    });

    expect(screen.getByTestId('field-questions[0].question')).toBeTruthy();
    expect(screen.queryByText(noQuestions)).toBeNull();
  });

  it('can add a question while another one has an error', async () => {
    await renderQuiz({ questions: [defaultQuestion] });
    await act(async () => showActivityErrors());
    expect(screen.getByText('Field is required')).toBeTruthy();

    expect(addQuestion().disabled).toBe(false);
  });
});

describe.each<[QuizVarations, string]>([
  [RC5ActivityTypeEnum.quiz, 'Quiz settings'],
  [RC5ActivityTypeEnum.ctf, 'CTF settings'],
])('the settings of a %s', (activityType, name) => {
  const openStored = (overrides = {}, crudType = FormCrudType.edit) =>
    openQuiz(
      {
        ...defaultQuizContent,
        cmi5QuizId: 'lakes',
        moveOnCriteria: MoveOnCriteriaEnum.Passed,
        questions: [optionsQuestion(true)],
        ...overrides,
      },
      { activityType, crudType },
    );
  const toggle = () => screen.getByRole('button', { name });
  const isOpen = () => toggle().getAttribute('aria-expanded') === 'true';
  /** Hidden fields have no role, so nobody can reach them. */
  const reachable = () =>
    [
      ...screen.queryAllByRole('textbox'),
      ...screen.queryAllByRole('spinbutton'),
    ]
      .map((element) => element.getAttribute('name'))
      .filter((field) => !field?.startsWith('questions'));
  const press = (element: HTMLElement) =>
    act(async () => {
      fireEvent.click(element);
    });

  it('are closed at first and hold the fields and the help', async () => {
    await openStored();
    const help = { name: /LRS Statements/ };
    expect(isOpen()).toBe(false);
    expect(reachable()).toEqual(['title']);
    expect(screen.queryByRole('button', help)).toBeNull();

    await press(toggle());
    expect(isOpen()).toBe(true);
    expect(reachable()).toEqual(
      activityType === RC5ActivityTypeEnum.ctf
        ? ['cmi5QuizId', 'title', 'passingScore']
        : ['title', 'cmi5QuizId', 'passingScore'],
    );
    expect(
      screen.getByRole('combobox', { name: /Move On Criteria/ }),
    ).toBeTruthy();
    expect(
      screen.getByText("Changing this id starts learners' attempts again."),
    ).toBeTruthy();
    const region = document.getElementById(
      toggle().getAttribute('aria-controls') ?? '',
    );
    expect(region?.contains(screen.getByRole('button', help))).toBe(true);
  });

  it.each([
    ['cmi5QuizId', 'seas', { cmi5QuizId: 'seas' }],
    ['cmi5QuizId', '', { cmi5QuizId: '' }],
    ['passingScore', '70', { passingScore: 70 }],
    ['title', 'Rivers', { title: 'Rivers' }],
    ['title', '', { title: '' }],
  ])('write %s as "%s" as before', async (field, value, change) => {
    const onSave = await openStored({ title: 'Lakes', passingScore: 80 });

    await press(toggle());
    await typeInto(field, value);
    await waitFor(() => expect(onSave).toHaveBeenCalled(), { timeout: 3000 });

    expect(lastStored(onSave)).toMatchObject({
      cmi5QuizId: 'lakes',
      title: 'Lakes',
      passingScore: 80,
      questions: [{ cmi5QuestionId: 'quiz_q1' }],
      ...change,
    });
  });

  it('write the criteria together with what completes the activity', async () => {
    const onSave = await openStored();
    await press(toggle());
    await act(async () => {
      fireEvent.mouseDown(
        screen.getByRole('combobox', { name: /Move On Criteria/ }),
      );
    });
    await press(screen.getByRole('option', { name: 'Completed And Passed' }));
    await waitFor(() => expect(onSave).toHaveBeenCalled(), { timeout: 3000 });

    expect(lastStored(onSave)).toMatchObject({
      moveOnCriteria: 'completed-and-passed',
      completionRequired: 'completed-and-passed',
    });
  });

  it('open by themselves for a refused score and stay open with it', async () => {
    const onSave = await openStored({ passingScore: 80 });
    await press(toggle());
    await typeInto('passingScore', '101');
    await press(toggle());
    expect(isOpen()).toBe(true);
    expect(toggle().getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByText('There is a maximum value of 100')).toBeTruthy();
    await editTitleAndAutoSave(onSave);
    expect(isOpen()).toBe(true);
    expect(lastStored(onSave).passingScore).toBe(80);

    // The author can still be in the field when the score is right again.
    await typeInto('passingScore', '70');
    expect(isOpen()).toBe(true);
    await press(toggle());
    expect(isOpen()).toBe(false);

    // The fields stay in the form, so an error in a closed one is noticed.
    await typeInto('passingScore', '-1');
    expect(isOpen()).toBe(true);
  });

  it.each([{ passingScore: 101 }, { moveOnCriteria: 'sometimes' }])(
    'open when a save checks a slide that holds %j',
    async (refused) => {
      await openStored(refused);
      await act(async () => showActivityErrors());

      expect(isOpen()).toBe(true);
      expect(reachable()).toContain('passingScore');
    },
  );

  it('can be read but not changed in a read only form', async () => {
    await openStored({}, FormCrudType.view);
    await press(toggle());

    expect(reachable()).toHaveLength(4);
    for (const name of reachable()) {
      expect(screen.getByTestId(`field-${name}`)).toHaveProperty(
        'disabled',
        true,
      );
    }
  });
});

it('lets Escape close the tip of a button but keeps it in a field', async () => {
  await renderQuiz({ questions: [optionsQuestion(true)] });
  // The tip listens on the page, outside of the form.
  const onKey = jest.fn();
  document.addEventListener('keydown', onKey);
  try {
    fireEvent.keyDown(screen.getByTestId('field-title'), { key: 'Escape' });
    expect(onKey).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Add question' }), {
      key: 'Escape',
    });
    expect(onKey).toHaveBeenCalledTimes(1);
  } finally {
    document.removeEventListener('keydown', onKey);
  }
});

it('closes the open tip of a button with Escape', async () => {
  await renderQuiz({ questions: [optionsQuestion(true)] });
  fireEvent.click(screen.getByRole('button', { name: 'Quiz settings' }));
  const details = screen.getByRole('button', { name: 'Toggle LRS details' });
  fireEvent.mouseOver(details);
  expect(await screen.findByRole('tooltip')).toBeTruthy();

  fireEvent.keyDown(details, { key: 'Escape' });

  await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
});
