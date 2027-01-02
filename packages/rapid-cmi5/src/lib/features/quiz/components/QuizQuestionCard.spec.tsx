/**
 * @jest-environment jsdom
 */
import { configureStore } from '@reduxjs/toolkit';
import { ThemeProvider } from '@mui/material';
import {
  MoveOnCriteriaEnum,
  QuestionResponse,
  QuizVarations,
  RC5ActivityTypeEnum,
} from '@rapid-cmi5/cmi5-build-common';
import {
  commonAppReducer,
  defaultQuizContent,
  FormCrudType,
  lightTheme,
} from '@rapid-cmi5/ui';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { Provider } from 'react-redux';
import { QuizForm } from './QuizForm';

let mockIsBankEnabled = false;
const mockAddToBank = jest.fn();
const mockBankAnswer = jest.fn();
jest.mock('@rapid-cmi5/ui', () => ({
  ...jest.requireActual('@rapid-cmi5/ui'),
  useQuizBankApi: () => ({ isQuizBankEnabled: mockIsBankEnabled }),
}));
jest.mock('../../quizBank/components/AddToQuizBankModal', () => ({
  __esModule: true,
  default: ({ question }: { question: unknown }) => {
    mockAddToBank(question);
    return null;
  },
}));
jest.mock('../../quizBank/components/SearchQuizBankModal', () => ({
  __esModule: true,
  default: ({ submitForm }: { submitForm: (chosen: unknown) => void }) => (
    <button onClick={() => submitForm(mockBankAnswer())}>Use the chosen</button>
  ),
}));

const question = (text: string, type = 'freeResponse', attributes = {}) => ({
  question: text,
  type,
  typeAttributes: {
    correctAnswer: text.toLowerCase(),
    grading: 'exact',
    ...attributes,
  },
  cmi5QuestionId: `own-${text}`,
  note: text,
});
const options = (...marks: boolean[]) =>
  marks.map((correct, index) => ({ text: `o${index}`, correct }));
const abc = ['A', 'B', 'C'].map((name, index) => ({
  ...question(name),
  cmi5QuestionId: `lakes_q${index + 1}`,
}));
const quiz = (questions: unknown) => ({
  cmi5QuizId: 'lakes',
  title: 'Lakes',
  passingScore: 80,
  completionRequired: 'passed',
  moveOnCriteria: 'passed',
  questions,
  rc5id: 'fixed',
});

const onSave = jest.fn();

const open = async (
  content: object,
  crudType = FormCrudType.edit,
  activityType: QuizVarations = RC5ActivityTypeEnum.quiz,
) => {
  const store = configureStore({ reducer: { commonApp: commonAppReducer } });
  const show = (shown: object) => (
    <Provider store={store}>
      <ThemeProvider theme={lightTheme}>
        <QuizForm
          activityType={activityType}
          crudType={crudType}
          defaultFormData={{
            ...defaultQuizContent,
            title: undefined,
            cmi5QuizId: '',
            passingScore: 0,
            moveOnCriteria: MoveOnCriteriaEnum.Passed,
            ...shown,
          }}
          onSave={onSave}
        />
      </ThemeProvider>
    </Provider>
  );
  const view = await act(async () => render(show(content)));
  // The block gives its form the older content again, as Undo does.
  return (older: object) =>
    act(async () => {
      view.rerender(show(older));
    });
};

const openQuestions = (...questions: unknown[]) => open(quiz(questions));

/** The questions of the next save, as the text that the slide would hold. */
const savedQuestions = async () => {
  await waitFor(() => expect(onSave).toHaveBeenCalled(), { timeout: 3000 });
  return JSON.stringify(onSave.mock.lastCall?.[1].questions);
};
const button = (name: string) =>
  screen.getByRole<HTMLButtonElement>('button', { name });
const press = (name: string) =>
  act(async () => {
    const element = button(name);
    element.focus();
    fireEvent.click(element);
  });
const field = (name: string) =>
  screen.getByTestId<HTMLInputElement>(`field-${name}`);
const type = (name: string, value: string) =>
  act(async () => {
    fireEvent.change(field(name), { target: { value } });
  });
const mark = (role: 'checkbox' | 'radio', name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole(role, { name }));
  });
const choose = async (label: string, option: string) => {
  await act(async () => {
    fireEvent.mouseDown(screen.getByRole('combobox', { name: label }));
  });
  await act(async () => {
    fireEvent.click(screen.getByRole('option', { name: option }));
  });
};
const jumpTo = async (position: string, text: string) => {
  await press(position);
  await act(async () => {
    fireEvent.click(screen.getByRole('menuitem', { name: text }));
  });
};
const focused = () => document.activeElement?.getAttribute('name');

beforeEach(() => {
  mockIsBankEnabled = false;
  jest.clearAllMocks();
});

describe('the place in the quiz', () => {
  it('lists the six kinds in authoring order without changing the first question', async () => {
    await openQuestions(question('A'));
    const kind = screen.getByRole('combobox', { name: 'Question type' });
    expect(kind.textContent).toBe('Free response');
    expect(button('Delete question 1').textContent).toContain(
      'Delete question',
    );
    fireEvent.mouseDown(kind);
    expect(
      screen.getAllByRole('option').map((option) => option.textContent),
    ).toEqual([
      'Multiple choice',
      'Select all that apply',
      'True / false',
      'Free response',
      'Number',
      'Matching',
    ]);
  });

  it('shows the first question without a click', async () => {
    await openQuestions(...abc);

    expect(field('questions[0].question').value).toBe('A');
    expect(screen.getByRole('status').textContent).toBe('Question 1 of 3');
  });

  it('goes to the previous and the next question and keeps the focus', async () => {
    await openQuestions(question('A'), question('B'));
    expect(button('Previous question').disabled).toBe(true);

    await press('Next question');
    expect(field('questions[1].question').value).toBe('B');
    expect(screen.getByRole('status').textContent).toBe('Question 2 of 2');
    // Next is off at the end, so its focus goes to the other button.
    expect(button('Next question').disabled).toBe(true);
    expect(focused()).toBe('previous-question');

    await press('Previous question');
    expect(field('questions[0].question').value).toBe('A');
    expect(focused()).toBe('next-question');
  });

  it('names every question in the jump list and marks unfinished ones', async () => {
    await openQuestions(
      question('A'),
      question(''),
      question('C', 'multipleChoice', { options: options(false, false) }),
      question('D', 'trueFalse', { correctAnswer: 'maybe' }),
      question('E', 'trueFalse', { correctAnswer: false }),
    );

    await press('Question 1 of 5');

    expect(
      screen.getAllByRole('menuitem').map((entry) => entry.textContent),
    ).toEqual([
      '1. A',
      '2. No text yetNeeds attention',
      '3. CNeeds attention',
      '4. DNeeds attention',
      '5. E',
      'Move question 1 earlier',
      'Move question 1 later',
    ]);
  });

  it('opens the chosen question with the focus in its text', async () => {
    await openQuestions(...abc);

    await jumpTo('Question 1 of 3', '3. C');

    expect(screen.queryByRole('menu')).toBeNull();
    expect(focused()).toBe('questions[2].question');
  });

  it('does not write anything by looking at every question', async () => {
    jest.useFakeTimers();
    try {
      await openQuestions(
        question('A', 'trueFalse', { correctAnswer: undefined }),
        question('', 'matching'),
        question('C', 'multipleChoice', { options: [null] }),
      );
      await press('Next question');
      await press('Next question');
      await act(async () => {
        jest.advanceTimersByTime(2000);
      });
      expect(onSave).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('the questions written by the card', () => {
  const places = async () =>
    JSON.parse(await savedQuestions()).map(
      (entry: { cmi5QuestionId: string; note: string }) =>
        `${entry.cmi5QuestionId} ${entry.note}`,
    );

  it.each([
    [0, ['later'], ['lakes_q2 B', 'lakes_q1 A', 'lakes_q3 C']],
    [1, ['earlier'], ['lakes_q2 B', 'lakes_q1 A', 'lakes_q3 C']],
    [0, ['later', 'later'], ['lakes_q2 B', 'lakes_q3 C', 'lakes_q1 A']],
    [2, ['earlier', 'earlier'], ['lakes_q3 C', 'lakes_q1 A', 'lakes_q2 B']],
  ])('when question %s is moved %s', async (from, moves, expected) => {
    await openQuestions(...abc);
    for (let index = 0; index < from; index++) await press('Next question');

    let place = from + 1;
    for (const direction of moves) {
      await press(`Move question ${place} ${direction}`);
      place += direction === 'later' ? 1 : -1;
    }

    expect(await places()).toEqual(expected);
    expect(screen.getByRole('status').textContent).toBe(
      `Question ${place} of 3`,
    );
  });

  it.each([1, 2, 3])(
    'keeps the other ids and retires question %i until the form closes',
    async (position) => {
      await openQuestions(...abc);
      for (let i = 1; i < position; i++) await press('Next question');
      await press(`Delete question ${position}`);
      await press('Add question');
      expect(await places()).toEqual([
        ...['lakes_q1 A', 'lakes_q2 B', 'lakes_q3 C'].filter(
          (_, index) => index + 1 !== position,
        ),
        'lakes_q4 undefined',
      ]);
    },
  );

  it('keeps distinct old ids and fills gaps without taking a later id', async () => {
    await openQuestions(
      { ...question('A'), cmi5QuestionId: undefined },
      abc[2],
      { ...abc[2], question: 'Copy' },
      question('D'),
    );
    await type('title', 'New');
    expect(await places()).toEqual([
      'lakes_q4 A',
      'lakes_q3 C',
      'lakes_q5 C',
      'own-D D',
    ]);
    onSave.mockClear();
    await press('Add question');
    expect(await places()).toEqual([
      'lakes_q4 A',
      'lakes_q3 C',
      'lakes_q5 C',
      'own-D D',
      'lakes_q6 undefined',
    ]);
  });

  it('keeps the remaining suffixes when the activity id changes', async () => {
    await openQuestions(abc[2], abc[0]);
    await type('cmi5QuizId', 'ponds');
    expect(await places()).toEqual(['ponds_q3 C', 'ponds_q1 A']);
  });

  it('keeps independent ids through a rename, removal and addition', async () => {
    await openQuestions(
      { ...abc[0], cmi5QuestionId: 'intro' },
      { ...abc[1], cmi5QuestionId: 'depth' },
      { ...abc[2], cmi5QuestionId: 'q3' },
    );
    await type('cmi5QuizId', 'ponds');
    expect(await places()).toEqual(['intro A', 'depth B', 'q3 C']);

    onSave.mockClear();
    await press('Delete question 1');
    expect(await places()).toEqual(['depth B', 'q3 C']);

    onSave.mockClear();
    await press('Add question');
    expect(await places()).toEqual(['depth B', 'q3 C', 'ponds_q1 undefined']);
  });

  it('keeps an existing id that already uses the new quiz name', async () => {
    await openQuestions(abc[0], { ...abc[1], cmi5QuestionId: 'ponds_q1' });
    await type('cmi5QuizId', 'ponds');
    expect(await places()).toEqual(['ponds_q2 A', 'ponds_q1 B']);

    onSave.mockClear();
    await press('Add question');
    expect(await places()).toEqual([
      'ponds_q2 A',
      'ponds_q1 B',
      'ponds_q3 undefined',
    ]);
  });

  it('when a question is removed', async () => {
    await openQuestions(...abc);
    await press('Next question');

    await press('Delete question 2');

    expect(await places()).toEqual(['lakes_q1 A', 'lakes_q3 C']);
    expect(focused()).toBe('questions[1].question');
    expect(field('questions[1].question').value).toBe('C');
  });

  it('when a question is added, which goes to the end and is opened', async () => {
    await openQuestions({ ...abc[0], question: '' }, abc[1]);

    await press('Add question');

    expect(screen.getByRole('status').textContent).toBe('Question 3 of 3');
    expect(focused()).toBe('questions[2].question');
    expect(JSON.stringify(JSON.parse(await savedQuestions())[2])).toBe(
      '{"question":"","type":"freeResponse","typeAttributes":{"correctAnswer":"","grading":"exact"},"cmi5QuestionId":"lakes_q3"}',
    );
  });

  it.each([
    ['missing', undefined],
    ['null', null],
  ])(
    'when the title of a quiz changes whose list is %s',
    async (_name, list) => {
      const { questions: _list, rc5id: _id, ...rest } = quiz([]);
      await open(list === null ? { ...rest, questions: null } : rest);
      await type('title', 'New');

      expect(await savedQuestions()).toBe('[]');
    },
  );

  const choice = {
    ...question('A', 'multipleChoice'),
    typeAttributes: {
      grading: 'exact',
      options: options(true, false, false),
    },
  };
  it('when the type changes, which keeps the fields of the other types', async () => {
    await openQuestions(choice);
    const kept =
      '"options":[{"text":"o0","correct":true},{"text":"o1","correct":false},{"text":"o2","correct":false}],"correctAnswer":"True"';

    for (const [label, name, added] of [
      ['True / false', 'trueFalse', ''],
      ['Free response', 'freeResponse', ''],
      ['Matching', 'matching', ',"matching":[]'],
      ['Multiple choice', 'multipleChoice', ',"matching":[]'],
    ]) {
      onSave.mockClear();
      await choose('Question type', label);
      const [saved] = JSON.parse(await savedQuestions());
      expect(saved.type).toBe(name);
      expect(JSON.stringify(saved.typeAttributes)).toContain(`${kept}${added}`);
    }
  });

  const newQuestion = async (label: string) => {
    await open(quiz([]));
    await press('Add question');
    await type('questions[0].question', 'Q?');
    if (label !== 'Free response') await choose('Question type', label);
  };
  const stored = (name: string, attributes: string) =>
    `[{"question":"Q?","type":"${name}","typeAttributes":{"correctAnswer":${attributes}},"cmi5QuestionId":"lakes_q1"}]`;

  it.each(['Exact', 'None'])(
    'for a new free response and number, response type %s',
    async (grading) => {
      for (const [label, name, answer] of [
        ['Free response', 'freeResponse', 'Como'],
        ['Number', 'number', '42'],
      ]) {
        document.body.innerHTML = '';
        onSave.mockClear();
        await newQuestion(label);
        await type('questions[0].typeAttributes.correctAnswer', answer);
        if (grading === 'None') {
          await press('Quiz settings');
          await choose('Response Type', 'None');
        }
        await waitFor(
          async () =>
            expect(await savedQuestions()).toBe(
              stored(name, `"${answer}","grading":"${grading.toLowerCase()}"`),
            ),
          { timeout: 3000 },
        );
      }
    },
  );

  it.each([
    [
      'Multiple choice',
      'multipleChoice',
      [1],
      '"","grading":"exact","options":[{"text":"o0","correct":false},{"text":"o1","correct":true}],"shuffleAnswers":true',
    ],
    [
      'Select all that apply',
      'selectAll',
      [0],
      '"","grading":"exact","options":[{"text":"o0","correct":true},{"text":"o1","correct":false}],"shuffleAnswers":true',
    ],
  ])('for a new %s', async (label, name, clicked, attributes) => {
    await newQuestion(label);
    for (const index of [0, 1]) {
      await press('Add option');
      const text = `questions[0].typeAttributes.options[${index}].text`;
      expect(focused()).toBe(text);
      // As in the release, one unfinished option at a time.
      expect(button('Add option').disabled).toBe(true);
      await type(text, `o${index}`);
    }
    for (const index of clicked) {
      await mark('checkbox', `Option ${index + 1} is correct`);
    }
    await press('Quiz settings');
    await mark('checkbox', 'Shuffle Answer Order');

    await waitFor(
      async () => expect(await savedQuestions()).toBe(stored(name, attributes)),
      { timeout: 3000 },
    );
  });

  it('for a new matching question, whose response type is fixed', async () => {
    await newQuestion('Matching');
    await press('Quiz settings');
    expect(
      screen
        .getByRole('combobox', { name: 'Response Type' })
        .getAttribute('aria-disabled'),
    ).toBe('true');
    for (const index of [0, 1]) {
      await press('Add pair');
      const pair = `questions[0].typeAttributes.matching[${index}]`;
      expect(focused()).toBe(`${pair}.option`);
      await type(`${pair}.option`, `o${index}`);
      await type(`${pair}.response`, `r${index}`);
    }

    await waitFor(
      async () =>
        expect(await savedQuestions()).toBe(
          stored(
            'matching',
            '"","grading":"exact","matching":[{"option":"o0","response":"r0"},{"option":"o1","response":"r1"}]',
          ),
        ),
      { timeout: 3000 },
    );
  });

  it('for a new true or false question, which starts as True', async () => {
    await newQuestion('True / false');

    expect(
      screen.getByRole<HTMLInputElement>('radio', { name: 'True' }).checked,
    ).toBe(true);
    await waitFor(
      async () =>
        expect(await savedQuestions()).toBe(
          stored('trueFalse', '"True","grading":"exact"'),
        ),
      { timeout: 3000 },
    );
  });
});

describe('the options of a question', () => {
  const several = question('A', 'multipleChoice', {
    options: options(true, true, false),
  });
  const marks = async () =>
    JSON.parse(await savedQuestions())[0].typeAttributes.options.map(
      ({ correct }: { correct: boolean }) => correct,
    );

  it('keeps several stored marks of a multiple choice until one is added', async () => {
    await openQuestions(several);

    await mark('checkbox', 'Option 3 is correct');

    expect(await marks()).toEqual([false, false, true]);
  });

  it('takes off one mark, and asks for one when none is left', async () => {
    await openQuestions(several);

    await mark('checkbox', 'Option 1 is correct');
    expect(await marks()).toEqual([false, true, false]);
    expect(
      screen.queryByText('Mark at least one option as correct'),
    ).toBeNull();

    await mark('checkbox', 'Option 2 is correct');
    fireEvent.blur(
      screen.getByRole('checkbox', { name: 'Option 2 is correct' }),
    );
    expect(
      screen.getByText('Mark at least one option as correct'),
    ).toBeTruthy();
  });

  it('asks for one mark, and keeps both until the author picks one', async () => {
    await openQuestions(
      question('A', 'multipleChoice', { options: options(true, true) }),
    );
    fireEvent.blur(field('questions[0].typeAttributes.options[0].text'));
    expect(screen.getByText('Mark only one option as correct')).toBeTruthy();
    await type('title', 'New');
    expect(await marks()).toEqual([true, true]);

    onSave.mockClear();
    await mark('checkbox', 'Option 2 is correct');
    await mark('checkbox', 'Option 2 is correct');
    expect(screen.queryByText('Mark only one option as correct')).toBeNull();
    expect(await marks()).toEqual([false, true]);
  });

  it('marks several options of a select all question', async () => {
    await openQuestions({ ...several, type: 'selectAll' });

    await mark('checkbox', 'Option 3 is correct');

    expect(await marks()).toEqual([true, true, true]);
  });

  it('only describes a new option with an error after blur', async () => {
    await openQuestions(several);
    await press('Add option');
    const option = field('questions[0].typeAttributes.options[3].text');
    expect(option.hasAttribute('aria-describedby')).toBe(false);
    await act(async () => option.blur());
    expect(option.getAttribute('aria-invalid')).toBe('true');
    expect(option.getAttribute('aria-describedby')).toBeTruthy();
  });

  it('moves the focus to the entry that took the place of a removed one', async () => {
    await openQuestions(several);
    const text = (index: number) =>
      `questions[0].typeAttributes.options[${index}].text`;

    await press('Remove option 1');
    expect(focused()).toBe(text(0));
    expect(field(text(0)).value).toBe('o1');
    await press('Remove option 2');
    expect(focused()).toBe(text(0));
    await press('Remove option 1');
    expect(focused()).toBe('add-option');
    expect(screen.queryByText('You must specify at least one')).toBeNull();
    expect(screen.getByText('Add an option to get started.')).toBeTruthy();
  });

  it('fills an empty entry only when its question is edited', async () => {
    const holed = [null, { text: 'B', correct: true }];
    await openQuestions(question('A', 'multipleChoice', { options: holed }));
    await type('title', 'New');
    expect(
      JSON.parse(await savedQuestions())[0].typeAttributes.options,
    ).toEqual(holed);

    onSave.mockClear();
    await type('questions[0].question', 'Changed');
    expect(
      JSON.parse(await savedQuestions())[0].typeAttributes.options[0],
    ).toEqual({ text: null, correct: null });
  });
});

describe('at most 50 entries', () => {
  const fifty = Array.from({ length: 50 }, (_entry, index) => index);

  it('cannot add the 51st question and says why', async () => {
    await openQuestions(...fifty.map((index) => question(`Q${index}`)));

    expect(button('Add question').disabled).toBe(true);
    expect(
      screen.getByText('A quiz can have at most 50 questions.'),
    ).toBeTruthy();
  });

  it.each([
    [
      'option',
      question('A', 'selectAll', { options: options(...fifty.map(Boolean)) }),
    ],
    [
      'pair',
      question('A', 'matching', {
        matching: fifty.map(() => ({ option: 'a', response: 'b' })),
      }),
    ],
  ])('cannot add the 51st %s and says why', async (name, full) => {
    await openQuestions(full);

    expect(button(`Add ${name}`).disabled).toBe(true);
    expect(
      screen.getByText(`A question can have at most 50 ${name}s.`),
    ).toBeTruthy();
  });
});

describe('a stored true or false answer', () => {
  const answered = (correctAnswer: unknown) =>
    question('A', 'trueFalse', { correctAnswer });
  const checked = () =>
    screen
      .getAllByRole<HTMLInputElement>('radio')
      .filter((circle) => circle.checked)
      .map((circle) => circle.closest('label')?.textContent);
  const savedAnswer = async () =>
    JSON.parse(await savedQuestions())[0].typeAttributes.correctAnswer;

  it.each([[undefined], [''], ['maybe'], [null]])(
    'that is %j has no circle marked and stays until one is picked',
    async (stored) => {
      await openQuestions(answered(stored));
      expect(checked()).toEqual([]);
      expect(screen.getByText('Choose the correct answer')).toBeTruthy();

      await type('title', 'New');
      expect(await savedAnswer()).toEqual(stored);

      onSave.mockClear();
      await type('questions[0].question', 'Changed');
      expect(await savedAnswer()).toEqual(stored);

      onSave.mockClear();
      await mark('radio', 'False');
      expect(await savedAnswer()).toBe('False');
      expect(checked()).toEqual(['False']);
      expect(screen.queryByText('Choose the correct answer')).toBeNull();
    },
  );

  it.each([
    [false, 'False'],
    ['false', 'False'],
    [true, 'True'],
    [' TRUE ', 'True'],
  ])(
    'that is %j shows as the player reads it and stays until its question is edited',
    async (stored, shown) => {
      await openQuestions(answered(stored));
      expect(checked()).toEqual([shown]);
      expect(screen.queryByText('Choose the correct answer')).toBeNull();

      await type('title', 'New');
      expect(await savedAnswer()).toBe(stored);

      onSave.mockClear();
      await type('questions[0].question', 'Changed');
      expect(await savedAnswer()).toBe(shown);
    },
  );
});

describe('other stored values', () => {
  it('stay in the questions that an edit does not touch', async () => {
    const others = [
      question('A', 'trueFalse', { correctAnswer: false }),
      question('', 'matching', { matching: [null] }),
      question('C', 'multipleChoice', { options: [null] }),
    ];
    await openQuestions(...others, question('D'));
    await jumpTo('Question 1 of 4', '4. D');
    await type('questions[3].question', 'Changed');

    const saved = JSON.parse(await savedQuestions());
    expect(saved[3].question).toBe('Changed');
    expect(saved.slice(0, 3)).toEqual(others);
  });

  it.each([
    [
      'Add option',
      'multipleChoice',
      'options',
      { text: 'Keep', correct: true, note: 'n' },
      { text: '', correct: false },
    ],
    [
      'Add pair',
      'matching',
      'matching',
      { option: 'Keep', response: 'Yes', note: 'n' },
      { option: '', response: '' },
    ],
  ])(
    '%s keeps an entry that is not in a list',
    async (add, kind, list, entry, added) => {
      await openQuestions(question('A', kind, { [list]: entry }));
      await press(add);
      expect(
        JSON.parse(await savedQuestions())[0].typeAttributes[list],
      ).toEqual([entry, added]);
    },
  );

  it.each([
    ['multipleChoice', 'options', 'text'],
    ['matching', 'matching', 'option'],
  ])(
    'does not split a text in the list of a %s question',
    async (kind, list, part) => {
      await openQuestions(question('A', kind, { [list]: ['One', 5] }));
      await type(`questions[0].typeAttributes.${list}[0].${part}`, 'Two');

      expect(
        JSON.parse(await savedQuestions())[0].typeAttributes[list],
      ).toEqual([{ [part]: 'Two' }, {}]);
    },
  );

  // The saved text of these cases was recorded from the version before the card.
  it.each([
    ['multipleChoice', 'options', '{"text":"One","correct":true}'],
    ['selectAll', 'options', '{"text":"One","correct":true}'],
    ['matching', 'matching', '{"option":"l","response":"r"}'],
  ])(
    'keeps a list among the entries of a %s question when its text changes',
    async (kind, list, entry) => {
      const entries = `[["Two","Other"],${entry},[],[["Deep"],{"a":1}]]`;
      await openQuestions(question('A', kind, { [list]: JSON.parse(entries) }));
      await type('questions[0].question', 'New?');

      expect(await savedQuestions()).toBe(
        `[{"question":"New?","type":"${kind}","typeAttributes":{"correctAnswer":"a","grading":"exact","${list}":${entries}},"cmi5QuestionId":"own-A","note":"A"}]`,
      );
    },
  );

  it.each(['multipleChoice', 'selectAll', 'matching', 'freeResponse'])(
    'keeps a list in place of the attributes of a %s question',
    async (kind) => {
      await openQuestions({ ...question('A', kind), typeAttributes: ['x'] });
      await type('questions[0].question', 'New?');

      expect(await savedQuestions()).toBe(
        `[{"question":"New?","type":"${kind}","typeAttributes":["x"],"cmi5QuestionId":"own-A","note":"A"}]`,
      );
    },
  );

  it('writes an answer in place of attributes that are a list', async () => {
    await openQuestions({ ...question('A'), typeAttributes: ['x'] });
    await type('questions[0].typeAttributes.correctAnswer', 'como');

    expect(JSON.parse(await savedQuestions())[0].typeAttributes).toEqual({
      correctAnswer: 'como',
    });
  });

  it.each([
    ['multipleChoice', 'options', 'text'],
    ['matching', 'matching', 'option'],
  ])(
    'replaces a list among the entries of a %s question only by a text for it',
    async (kind, list, part) => {
      const nested = ['Two', 'Other'];
      await openQuestions(question('A', kind, { [list]: [nested, nested] }));
      await type(`questions[0].typeAttributes.${list}[1].${part}`, 'New');

      expect(
        JSON.parse(await savedQuestions())[0].typeAttributes[list],
      ).toEqual([nested, { [part]: 'New' }]);
    },
  );

  it('keeps a list among the options when another option is marked', async () => {
    const nested = ['Two', 'Other'];
    await openQuestions(
      question('A', 'multipleChoice', {
        options: [nested, ...options(true, false)],
      }),
    );
    await mark('checkbox', 'Option 3 is correct');

    expect(
      JSON.parse(await savedQuestions())[0].typeAttributes.options,
    ).toEqual([nested, ...options(false, true)]);
  });

  it('replaces a list among the options only by a mark for it', async () => {
    const nested = ['Two', 'Other'];
    await openQuestions(
      question('A', 'selectAll', { options: [nested, nested] }),
    );
    await mark('checkbox', 'Option 2 is correct');

    expect(
      JSON.parse(await savedQuestions())[0].typeAttributes.options,
    ).toEqual([nested, { correct: true }]);
  });

  it.each([
    ['multipleChoice', 'options', () => press('Add option')],
    ['matching', 'matching', () => press('Add pair')],
    [
      'freeResponse',
      'correctAnswer',
      () => choose('Question type', 'True / false'),
    ],
  ])(
    'writes only fields in place of the attributes of a %s question',
    async (kind, written, change) => {
      await openQuestions({ ...question('A', kind), typeAttributes: ['x'] });
      await change();

      expect(
        Object.keys(JSON.parse(await savedQuestions())[0].typeAttributes),
      ).toEqual([written]);
    },
  );

  it('leaves an empty question out, as the release does', async () => {
    await openQuestions(question('A'), null, question('B'));
    expect(button('Question 1 of 2')).toBeTruthy();

    await type('title', 'New');
    expect(JSON.parse(await savedQuestions())[1]).toBeNull();

    onSave.mockClear();
    await press('Add question');
    expect(
      JSON.parse(await savedQuestions()).map(
        (saved: ReturnType<typeof question>) => [
          saved.question,
          saved.cmi5QuestionId,
        ],
      ),
    ).toEqual([
      ['A', 'own-A'],
      ['B', 'own-B'],
      ['', 'lakes_q1'],
    ]);
  });

  it.each([
    question('A', 'number', { correctAnswer: 42 }),
    { ...question('A'), question: 42 },
    question('A', 'multipleChoice', { options: [{ text: 42, correct: true }] }),
    question('A', 'matching', { matching: [{ option: 'a', response: 42 }] }),
  ])(
    'opens with the bank and a number in place of a text %#',
    async (stored) => {
      mockIsBankEnabled = true;
      await openQuestions(stored);
      expect(button('Question 1 of 1')).toBeTruthy();
    },
  );

  it('stores a number as text only once it is typed', async () => {
    await openQuestions(question('A', 'number', { correctAnswer: 42 }));
    const answer = 'questions[0].typeAttributes.correctAnswer';
    expect(field(answer).value).toBe('42');

    await type('questions[0].question', 'Changed');
    expect(
      JSON.parse(await savedQuestions())[0].typeAttributes.correctAnswer,
    ).toBe(42);

    onSave.mockClear();
    await type(answer, '43');
    expect(
      JSON.parse(await savedQuestions())[0].typeAttributes.correctAnswer,
    ).toBe('43');
  });

  it('shows and keeps a type and a response type that it does not know', async () => {
    await openQuestions(question('A', 'essay', { grading: 'any' }));
    expect(
      screen.getByRole('combobox', { name: 'Question type' }).textContent,
    ).toBe('essay');
    await press('Quiz settings');
    expect(
      screen.getByRole('combobox', { name: 'Response Type' }).textContent,
    ).toBe('any');

    await type('questions[0].typeAttributes.correctAnswer', 'x');

    const [saved] = JSON.parse(await savedQuestions());
    expect([saved.type, saved.typeAttributes.grading]).toEqual([
      'essay',
      'any',
    ]);
  });

  it('offers a text for matching and writes it with an edit of that question', async () => {
    await openQuestions(question('', 'matching', { matching: [] }));
    expect(field('questions[0].question').value).toBe('');
    expect(field('questions[0].question').placeholder).toBe(
      'Match the following:',
    );

    await type('title', 'New');
    expect(JSON.parse(await savedQuestions())[0].question).toBe('');

    onSave.mockClear();
    await press('Add pair');
    expect(JSON.parse(await savedQuestions())[0].question).toBe(
      'Match the following:',
    );
  });
});

describe('the menu of the card', () => {
  const removeAll = async (answer: string) => {
    await press('More question actions');
    await act(async () => {
      fireEvent.click(
        screen.getByRole('menuitem', { name: 'Remove all questions' }),
      );
    });
    await act(async () => {
      fireEvent.click(
        within(screen.getByRole('dialog')).getByRole('button', {
          name: answer,
        }),
      );
    });
  };

  it('asks before it removes all questions', async () => {
    await openQuestions(...abc);

    await removeAll('Cancel');
    expect(screen.getByRole('status').textContent).toBe('Question 1 of 3');
    expect(focused()).toBe('more-question-actions');

    await removeAll('Delete');
    expect(await savedQuestions()).toBe('[]');
    expect(screen.getByText('No questions yet')).toBeTruthy();
    expect(focused()).toBe('add-question');
  });

  it('adds only a complete question to the bank', async () => {
    mockIsBankEnabled = true;
    await openQuestions(question('A', 'trueFalse', { correctAnswer: 'maybe' }));
    const bankEntry = () =>
      screen.getByRole('menuitem', { name: /^Add to question bank/ });

    await press('More question actions');
    expect(bankEntry().getAttribute('aria-disabled')).toBe('true');
    fireEvent.keyDown(bankEntry(), { key: 'Escape' });

    await mark('radio', 'True');
    await press('More question actions');
    await act(async () => {
      fireEvent.click(bankEntry());
    });
    expect(mockAddToBank.mock.lastCall?.[0]).toMatchObject({
      question: 'A',
      typeAttributes: { correctAnswer: 'True' },
    });
  });

  it('adds questions of the bank at the end', async () => {
    mockIsBankEnabled = true;
    mockBankAnswer.mockReturnValue([
      {
        uuid: 'made-up',
        question: 'From the bank',
        cmi5QuestionId: 'lakes_q3',
        questionType: QuestionResponse.FreeResponse,
        correctAnswer: 'x',
        grading: 'exact',
      },
    ]);
    await openQuestions(abc[2]);
    await press('Question bank');
    await press('Use the chosen');
    await press('Question bank');
    await press('Use the chosen');

    const saved = JSON.parse(await savedQuestions());
    expect(
      saved.map((entry: { cmi5QuestionId: string }) => entry.cmi5QuestionId),
    ).toEqual(['lakes_q3', 'lakes_q4', 'lakes_q5']);
    expect(saved.map((row: { question: string }) => row.question)).toEqual([
      'C',
      'From the bank',
      'From the bank',
    ]);
  });
});

it('offers no change of a quiz that is read only', async () => {
  await open(
    quiz([
      question('A', 'multipleChoice', { options: options(true) }),
      question('B', 'matching', {
        matching: [{ option: 'a', response: 'b' }],
      }),
    ]),
    FormCrudType.view,
  );
  const offered = () =>
    within(screen.getByRole('group', { name: 'Questions' }))
      .getAllByRole('button')
      .map(
        (element) => element.getAttribute('aria-label') ?? element.textContent,
      );
  const enabledFields = () =>
    Array.from(
      screen
        .getByRole('group', { name: 'Questions' })
        .querySelectorAll('input:not(:disabled), textarea:not(:disabled)'),
    ).filter((element) => element.getAttribute('aria-hidden') !== 'true');

  expect(enabledFields()).toEqual([]);
  expect(offered()).toEqual([
    'Question 1 of 2',
    'Quiz settings',
    'Previous question',
    'Next question',
  ]);
  await jumpTo('Question 1 of 2', '2. B');
  expect(field('questions[1].question').value).toBe('B');
  expect(enabledFields()).toEqual([]);
});

it('moves the focus when Undo turns the button that has it off', async () => {
  const goBack = await open(quiz([question(''), question('A')]));
  act(() => button('Move question 1 later').focus());

  await goBack(quiz([question('A')]));

  // A button that is off gets no keys, so Redo would not reach the slide.
  expect(button('Move question 1 later').disabled).toBe(true);
  expect(focused()).toBe('question-number');
});

// The expected text of these cases was recorded from the version before the
// card, with the same edit.
describe('a CTF', () => {
  const openCtf = (questions: unknown, crudType = FormCrudType.edit) =>
    open(quiz(questions), crudType, RC5ActivityTypeEnum.ctf);
  /** A question of the list abc as the slide holds it after a save. */
  const text = (name: string, place: number, change = '') =>
    `{"question":"${change || name}","type":"freeResponse","typeAttributes":{"correctAnswer":"${name.toLowerCase()}","grading":"exact"},"cmi5QuestionId":"lakes_q${place}","note":"${name}"}`;
  const added = (place: number) =>
    `{"question":"","type":"freeResponse","typeAttributes":{"correctAnswer":"","grading":"exact"},"cmi5QuestionId":"lakes_q${place}"}`;

  it.each([
    ['Add question', [text('A', 1), text('B', 2), text('C', 3), added(4)]],
    ['Delete question 1', [text('B', 2), text('C', 3)]],
    ['Move question 1 later', [text('B', 2), text('A', 1), text('C', 3)]],
  ])('%s keeps the ids with their questions', async (name, expected) => {
    await openCtf(abc);
    await press(name);
    expect(await savedQuestions()).toBe(`[${expected.join()}]`);
  });

  // An attempt finds its answers and grades by the place of the question.
  describe('with a stored row that is no question', () => {
    const row = ['bad', 'row'];
    const kept = JSON.stringify(row);

    it.each([
      [
        'Add question',
        [text('A', 1), kept, text('B', 2), text('C', 3), added(4)],
      ],
      ['Delete question 1', [kept, text('B', 2), text('C', 3)]],
      [
        'Move question 1 later',
        [kept, text('B', 2), text('A', 1), text('C', 3)],
      ],
    ])('%s keeps the ids with their questions', async (name, expected) => {
      await openCtf([abc[0], row, abc[1], abc[2]]);
      await press(name);
      expect(await savedQuestions()).toBe(`[${expected.join()}]`);
    });

    it('moves a question over the row in both directions', async () => {
      await openCtf([abc[0], row, abc[1]]);
      await press('Next question');
      await press('Move question 2 earlier');
      expect(await savedQuestions()).toBe(
        `[${[text('B', 2), text('A', 1), kept].join()}]`,
      );
      expect(field('questions[0].question').value).toBe('B');
    });

    it.each([[row], [[]], ['bad'], [5], [null], ['']])(
      'keeps %j in its place when a text changes',
      async (stored) => {
        await openCtf([abc[0], stored, abc[1], abc[2]]);
        await type('questions[0].question', 'New?');
        const first = text('A', 1, 'New?');
        const written = JSON.stringify(stored);
        expect(await savedQuestions()).toBe(
          `[${[first, written, text('B', 2), text('C', 3)].join()}]`,
        );

        onSave.mockClear();
        await press('Next question');
        await type('questions[1].question', 'Newer?');
        expect(await savedQuestions()).toBe(
          `[${[first, written, text('B', 2, 'Newer?'), text('C', 3)].join()}]`,
        );
      },
    );

    it('removes the question that is open', async () => {
      await openCtf([row, abc[0], abc[1]]);
      await press('Next question');
      await press('Delete question 2');
      expect(await savedQuestions()).toBe(`[${kept},${text('A', 1)}]`);
    });
  });

  it('writes a new text and answer as the release did', async () => {
    await openCtf([abc[0]]);
    await type('questions[0].question', 'New?');
    expect(await savedQuestions()).toBe(`[${text('A', 1, 'New?')}]`);

    onSave.mockClear();
    await type('questions[0].typeAttributes.correctAnswer', '42');
    expect(await savedQuestions()).toBe(
      `[${text('A', 1, 'New?').replace('"a"', '"42"')}]`,
    );
  });

  it.each([[[]], [null], [undefined]])(
    'gets its first question when the list is %j',
    async (questions) => {
      await openCtf(questions);
      await press('Add question');
      expect(await savedQuestions()).toBe(`[${added(1)}]`);
    },
  );

  it('shows no type and a fixed response type', async () => {
    await openCtf([abc[0]]);
    await press('CTF settings');

    expect(
      screen.queryByRole('combobox', { name: 'Question type' }),
    ).toBeNull();
    expect(
      screen
        .getByRole('combobox', { name: 'Response Type' })
        .getAttribute('aria-disabled'),
    ).toBe('true');
  });

  it('keeps a stored choice question and response type', async () => {
    const choice = question('A', 'multipleChoice', {
      options: options(true, false),
    });
    await openCtf([choice, question('B', 'freeResponse', { grading: 'none' })]);
    await type('questions[0].typeAttributes.options[1].text', 'New');
    await press('Next question');
    await type('questions[1].question', 'Changed');

    const expected = [
      {
        ...choice,
        typeAttributes: {
          ...choice.typeAttributes,
          options: [
            { text: 'o0', correct: true },
            { text: 'New', correct: false },
          ],
        },
        cmi5QuestionId: 'own-A',
      },
      {
        ...question('B', 'freeResponse', { grading: 'none' }),
        question: 'Changed',
        cmi5QuestionId: 'own-B',
      },
    ];
    // The option may already have been saved while the prompt still waits.
    await waitFor(
      () => expect(onSave.mock.lastCall?.[1].questions).toEqual(expected),
      { timeout: 3000 },
    );
  });

  it('gets questions of the bank at the end', async () => {
    mockIsBankEnabled = true;
    mockBankAnswer.mockReturnValue([
      {
        uuid: 'made-up',
        question: 'From the bank',
        cmi5QuestionId: 'lakes_q3',
        questionType: QuestionResponse.FreeResponse,
        correctAnswer: 'x',
        grading: 'exact',
      },
    ]);
    await openCtf([abc[0]]);
    await press('CTF settings');
    await press('Question bank');
    await press('Use the chosen');

    expect(JSON.parse(await savedQuestions())).toMatchObject([
      { question: 'A', cmi5QuestionId: 'lakes_q1' },
      { cmi5QuestionId: 'lakes_q2' },
    ]);
  });

  it('names itself when it is full', async () => {
    await openCtf(
      Array.from({ length: 50 }, (_entry, index) => question(`Q${index}`)),
    );

    expect(button('Add question').disabled).toBe(true);
    expect(
      screen.getByText('A CTF can have at most 50 questions.'),
    ).toBeTruthy();
  });

  it('offers no change when it is read only', async () => {
    await openCtf([question('A')], FormCrudType.view);

    expect(field('questions[0].question').disabled).toBe(true);
    expect(field('questions[0].typeAttributes.correctAnswer').disabled).toBe(
      true,
    );
    expect(screen.queryByRole('button', { name: 'Add question' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Remove/ })).toBeNull();
  });
});

it.each([
  [RC5ActivityTypeEnum.quiz, undefined, 'Field is required', 'Quiz settings'],
  [
    RC5ActivityTypeEnum.ctf,
    'unknown',
    'Please select a valid value from dropdown',
    'CTF settings',
  ],
] as const)(
  'explains an invalid response type on a %s with settings closed',
  async (kind, grading, reason, label) => {
    await open(
      quiz([question('A', 'freeResponse', { grading })]),
      FormCrudType.edit,
      kind,
    );
    expect(button(label).getAttribute('aria-expanded')).toBe('false');
    const message = screen.getByRole('alert');
    expect(message.textContent).toContain('Response type');
    expect(message.textContent).toContain(reason);
    await press(label);
    expect(button(label).getAttribute('aria-expanded')).toBe('true');
    await press(label);
    expect(button(label).getAttribute('aria-expanded')).toBe('false');
    expect(onSave).not.toHaveBeenCalled();
  },
);

it('waits for a new prompt to lose focus before asking for text', async () => {
  await openQuestions(question('A'));
  await press('Add question');
  const prompt = field('questions[1].question');
  expect(document.activeElement).toBe(prompt);
  expect(screen.queryByText('Field is required')).toBeNull();
  await act(async () => prompt.blur());
  expect(screen.getByText('Field is required')).toBeTruthy();
});

it('shows the pass mark and marks the selected row as correct', async () => {
  await openQuestions(
    question('A', 'multipleChoice', { options: options(true, false) }),
  );
  expect(screen.getByText('80% to pass')).toBeTruthy();
  expect(screen.getByText('Mark one correct answer.')).toBeTruthy();
  expect(
    screen
      .getByText('Correct')
      .parentElement?.contains(
        field('questions[0].typeAttributes.options[0].text'),
      ),
  ).toBe(true);
  await mark('checkbox', 'Option 2 is correct');
  expect(
    screen
      .getByText('Correct')
      .parentElement?.contains(
        field('questions[0].typeAttributes.options[1].text'),
      ),
  ).toBe(true);
});

it('shows no pass mark while every answer is accepted', async () => {
  await openQuestions(question('A', 'freeResponse', { grading: 'none' }));
  expect(screen.queryByText('80% to pass')).toBeNull();
});

it('shows a single flag in place and restores the strip for two flags', async () => {
  await open(quiz([abc[0]]), FormCrudType.edit, RC5ActivityTypeEnum.ctf);
  expect(screen.getByText('Capture the flag')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Add question' })).toBeNull();
  expect(screen.getByRole('textbox', { name: 'Accepted flag' })).toHaveProperty(
    'value',
    'a',
  );
  await press('CTF settings');
  expect(onSave).not.toHaveBeenCalled();
  await type('questions[0].question', 'A new flag');
  await press('Add question');
  expect(button('Question 2 of 2')).toBeTruthy();
  expect(focused()).toBe('questions[1].question');
  await press('Delete question 2');
  expect(focused()).toBe('questions[0].question');
  expect(await savedQuestions()).toEqual(
    JSON.stringify([{ ...abc[0], question: 'A new flag' }]),
  );
});

it.each([RC5ActivityTypeEnum.quiz, RC5ActivityTypeEnum.ctf] as const)(
  'gives a hint before checking an empty %s',
  async (kind) => {
    await open(quiz([]), FormCrudType.edit, kind);
    expect(screen.queryByText('You must specify at least one')).toBeNull();
    expect(screen.getByText(/Add a question (to|and)/)).toBeTruthy();
  },
);

it('waits for the author to leave an option before asking for a mark', async () => {
  await openQuestions(question('A'));
  await choose('Question type', 'Multiple choice');
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByText('Add an option to get started.')).toBeTruthy();
  await press('Add option');
  const name = 'questions[0].typeAttributes.options[0].text';
  await type(name, 'North');
  expect(screen.queryByRole('alert')).toBeNull();
  await act(async () => field(name).blur());
  expect(screen.getByRole('alert').textContent).toContain(
    'Mark at least one option',
  );
});

it('shows the default flag title once and preserves it through question edits', async () => {
  await open(
    { ...quiz(abc), title: 'Capture The Flag' },
    FormCrudType.edit,
    RC5ActivityTypeEnum.ctf,
  );
  expect(screen.getByText('Capture the flag')).toBeTruthy();
  expect(field('title').value).toBe('');
  await press('Add question');
  await savedQuestions();
  expect(onSave.mock.lastCall?.[1].title).toBe('Capture The Flag');
  await type('title', 'Find the flag');
  expect(field('title').value).toBe('Find the flag');
});

it('keeps an empty prompt warning with its question after navigation', async () => {
  await openQuestions({ ...abc[0], question: '' }, abc[1]);
  const input = field('questions[0].question');
  await act(async () => input.focus());
  await press('Next question');
  expect(screen.queryByText('Field is required')).toBeNull();
  await press('Previous question');
  expect(screen.getByText('Field is required')).toBeTruthy();
});
it('keeps an author typed flag title on blur even when it matches the default', async () => {
  await open(
    { ...quiz(abc), title: 'Capture The Flag' },
    FormCrudType.edit,
    RC5ActivityTypeEnum.ctf,
  );
  await type('title', 'Capture the Flag');
  await act(async () => fireEvent.blur(field('title')));
  expect(field('title').value).toBe('Capture the Flag');
});

it('shows a stored flag title that differs from the default only in case', async () => {
  await open(
    { ...quiz(abc), title: 'Capture the flag' },
    FormCrudType.edit,
    RC5ActivityTypeEnum.ctf,
  );
  expect(field('title').value).toBe('Capture the flag');
});

it('can erase the untouched default title with Backspace', async () => {
  await open(
    { ...quiz(abc), title: 'Capture The Flag' },
    FormCrudType.edit,
    RC5ActivityTypeEnum.ctf,
  );
  expect(field('title').value).toBe('');
  await act(async () =>
    fireEvent.keyDown(field('title'), { key: 'Backspace' }),
  );
  await press('Add question');
  await savedQuestions();
  expect(onSave.mock.lastCall?.[1].title).toBe('');
});

it.each([
  ['freeResponse', { correctAnswer: ' ' }, 'Enter the correct answer'],
  ['number', { correctAnswer: '' }, 'Enter a number as the correct answer'],
  ['matching', { matching: [] }, 'Add a pair'],
  [
    'matching',
    { matching: [{ option: 'One', response: ' ' }] },
    'Complete pair 1',
  ],
])(
  'shows the missing answer in a %s question',
  async (type, attributes, message) => {
    await openQuestions(question('A', type, attributes));
    expect(screen.getByText(message)).toBeTruthy();
  },
);

it('shows the missing accepted flag in the card', async () => {
  await open(
    quiz([question('A', 'freeResponse', { correctAnswer: '' })]),
    FormCrudType.edit,
    RC5ActivityTypeEnum.ctf,
  );
  expect(screen.getByText('Enter an accepted flag')).toBeTruthy();
});

it('accepts a true or false question with no key when any answer counts', async () => {
  await openQuestions(
    question('A', 'trueFalse', { grading: 'none', correctAnswer: '' }),
  );
  expect(screen.queryByText('Choose the correct answer')).toBeNull();
});
