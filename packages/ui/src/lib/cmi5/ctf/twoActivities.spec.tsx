import type { DirectiveEditorProps } from '@mdxeditor/editor';
import { ThemeProvider } from '@mui/material/styles';
import {
  AuContextProps,
  CTFContent,
  CTFContentSchema,
  CTFState,
} from '@rapid-cmi5/cmi5-build-common';
import { configureStore } from '@reduxjs/toolkit';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type ComponentProps, type ReactNode, StrictMode } from 'react';
import { Provider } from 'react-redux';
import { lightTheme } from '../../styles/muiTheme';
import { TabContentEditor } from '../mdx/plugins/tabs/TabContentEditor';
import { TabsEditor } from '../mdx/plugins/tabs/TabsEditor';
import { AuCTF } from './CTF';
import { ctfReducer } from './ctfReducer';

// The effect draws on a canvas, which jsdom does not have.
jest.mock('./FlagEffect', () => ({
  FlagEffect: ({ isSuccess = true }: { isSuccess?: boolean }) =>
    isSuccess ? 'Right' : 'Wrong',
}));

// Only the frame of the app has a place for notifications.
jest.mock('../../utility/useToaster', () => ({ useToaster: () => jest.fn() }));

// The nested editors of the tabs show what a test puts here instead of Markdown.
let mockTabPanels: ReactNode = null;
let mockTabBodies: Record<string, ReactNode> = {};
jest.mock('@mdxeditor/editor', () => ({
  Cell: () => null,
  Signal: () => null,
  realmPlugin: () => () => null,
  useCellValues: () => [true, true, []],
  useMdastNodeUpdater: () => jest.fn(),
  useRealm: jest.fn(),
}));
jest.mock('../mdx/plugins/shared/RC5NestedLexicalEditor', () => ({
  RC5NestedLexicalEditor: ({
    contentEditableProps,
    ownsBlock,
  }: {
    contentEditableProps: { 'aria-label': string };
    ownsBlock?: boolean;
  }) =>
    ownsBlock
      ? mockTabPanels
      : mockTabBodies[contentEditableProps['aria-label']],
}));
jest.mock('../mdx/plugins/shared/BlockAppearanceForm', () => ({
  BlockAppearanceForm: () => null,
}));
jest.mock('../../colors/ColorSelectionPopover', () => ({
  ColorSelectionPopover: () => null,
}));

const ctf = (
  title: string,
  correctAnswers: string[],
  cmi5QuizId = title.toLowerCase(),
): CTFContent =>
  CTFContentSchema.parse({
    cmi5QuizId,
    title,
    completionRequired: 'attempted',
    moveOnCriteria: 'completed-and-passed',
    passingScore: 100,
    questions: correctAnswers.map((correctAnswer, index) => ({
      cmi5QuestionId: `${title}-${index}`,
      question: `${title} question ${index + 1}`,
      type: 'freeResponse',
      typeAttributes: { grading: 'exact', correctAnswer },
    })),
  });

const first = ctf('First', ['alpha']);
const second = ctf('Second', ['bravo', 'charlie']);

const tabContent = (title: string) => ({
  type: 'containerDirective' as const,
  name: 'tabContent',
  attributes: { title },
  children: [],
});

/** Two tabs with one body each. Both stay on the page and one is shown. */
function Tabs({ bodies }: { bodies: [ReactNode, ReactNode] }) {
  const titles = ['One', 'Two'];
  mockTabBodies = {
    'One tab content': bodies[0],
    'Two tab content': bodies[1],
  };
  mockTabPanels = titles.map((title) => {
    const props = {
      mdastNode: tabContent(title),
      lexicalNode: {
        getKey: () => title,
        getParent: () => ({ getChildrenKeys: () => titles }),
      },
      parentEditor: { update: (change: () => void) => change() },
    } as unknown as ComponentProps<typeof TabContentEditor>;
    return <TabContentEditor key={title} {...props} />;
  });
  const props = {
    mdastNode: {
      type: 'containerDirective',
      name: 'tabs',
      attributes: {},
      children: titles.map(tabContent),
    },
    lexicalNode: { getKey: () => 'tabs' },
    parentEditor: {},
  } as unknown as DirectiveEditorProps<never>;
  return <TabsEditor {...props} />;
}

type Layout = 'one slide' | 'two tabs';

function renderBoth(
  layout: Layout,
  auProps: Partial<AuContextProps> = {},
  contents = [first, second],
) {
  const [one, two] = contents.map((content) => (
    <AuCTF
      key={content.title}
      auProps={{ activeTab: 0, ...auProps }}
      content={content}
    />
  ));
  const bodies: [ReactNode, ReactNode] = [one, two];
  const view = render(
    <Provider store={configureStore({ reducer: { auCTF: ctfReducer } })}>
      <ThemeProvider theme={lightTheme}>
        {layout === 'two tabs' ? <Tabs bodies={bodies} /> : bodies}
      </ThemeProvider>
    </Provider>,
  );
  if (layout === 'two tabs') openTab('Two');
  return view;
}

const openTab = (name: string) =>
  fireEvent.click(screen.getByRole('tab', { name }));

/** The queries and steps of one activity, found by its title. */
function activity(title: string) {
  const box = screen
    .getByText(title, { exact: true })
    .closest<HTMLElement>('.paper-activity');
  if (!box) throw new Error(`The activity ${title} is not on the page.`);
  const queries = within(box);
  const field = () =>
    queries.getByPlaceholderText<HTMLTextAreaElement>('Your answer');
  const press = (name: string) =>
    fireEvent.click(queries.getByText(name, { selector: 'button, button *' }));
  return {
    ...queries,
    field,
    press,
    type: (value: string) => fireEvent.change(field(), { target: { value } }),
  };
}

const steps = {
  'Check answer': (title: string) => activity(title).press('Check answer'),
  Enter: (title: string) => {
    const field = activity(title).field();
    act(() => field.focus());
    fireEvent.keyDown(field, { key: 'Enter', keyCode: 13 });
  },
};

function expectUntouched(title: string, attempted: string) {
  const box = activity(title);
  expect(box.queryByText(attempted)).not.toBeNull();
  expect(box.queryByText('In Progress')).not.toBeNull();
  expect(box.queryByText('Right')).toBeNull();
  expect(box.queryByText('Wrong')).toBeNull();
  expect(box.field().value).toBe('');
}

/** Saves progress and scores as the player does, one of each for an id. */
function learningRecord() {
  const progress: Record<string, CTFState> = {};
  const answers: Record<string, unknown> = {};
  const auProps = {
    getActivityCache: async (_type, { ctfId }: { ctfId: string }) =>
      progress[ctfId] ?? null,
    setActivityCache: (_type, state: CTFState) => {
      progress[state.ctfId] = state;
    },
    submitScore: ({ activityContent, scoreData }) => {
      answers[(activityContent as CTFContent).cmi5QuizId] = scoreData;
    },
  } as Partial<AuContextProps>;
  return { progress, answers, auProps };
}

/** Lets the saved progress load. */
const settle = () => act(async () => undefined);

describe.each<Layout>(['one slide', 'two tabs'])(
  'two CTF activities on %s',
  (layout) => {
    it.each<[keyof typeof steps, string, string]>([
      ['Check answer', 'bravo', 'Right'],
      ['Check answer', 'alpha', 'Wrong'],
      ['Enter', 'bravo', 'Right'],
      ['Enter', 'alpha', 'Wrong'],
    ])(
      'grade the second by %s with its own answers when it gets %s',
      (step, answer, grade) => {
        renderBoth(layout);

        activity('Second').type(answer);
        steps[step]('Second');

        expect(activity('Second').getAllByText(/^(Right|Wrong)$/)).toHaveLength(
          1,
        );
        expect(activity('Second').queryByText(grade)).not.toBeNull();
        expect(activity('Second').queryByText('1 of 2 checked')).not.toBeNull();
        expectUntouched('First', '0 of 1 checked');
      },
    );

    it('keep the first in place when the second goes to question two', () => {
      renderBoth(layout);

      activity('Second').press('Second question 2');

      expect(
        activity('Second').queryByText(/Now answering:\s*Second question 2/),
      ).not.toBeNull();
      expect(
        activity('First').queryByText(/Now answering:\s*First question 1/),
      ).not.toBeNull();
    });

    it('submit their own answers for the record', () => {
      const submitScore = jest.fn();
      renderBoth(layout, { submitScore });

      activity('Second').type('bravo');
      activity('Second').press('Check answer');
      activity('Second').type('wrong');
      activity('Second').press('Check answer');
      activity('First').type('alpha');
      activity('First').press('Check answer');

      expect(activity('First').queryByText('Passed')).not.toBeNull();
      expect(activity('Second').queryByText('Not passed yet')).not.toBeNull();

      activity('First').press('Hand in');
      activity('Second').press('Hand in');

      expect(submitScore.mock.calls).toEqual([
        [
          expect.objectContaining({
            activityContent: first,
            scoreData: { allAnswers: ['alpha'] },
          }),
        ],
        [
          expect.objectContaining({
            activityContent: second,
            scoreData: { allAnswers: ['bravo', 'wrong'] },
          }),
        ],
      ]);
    });

    it('restore and save their own progress', async () => {
      const saved = (ctfId: string, state: Partial<CTFState>): CTFState => ({
        ctfId,
        slideNumber: 0,
        currentQuestion: 0,
        answers: {},
        grades: {},
        score: 0,
        submitted: false,
        ...state,
      });
      const cache: Record<string, CTFState> = {
        first: saved('first', { answers: { 0: 'draft' } }),
        second: saved('second', {
          currentQuestion: 1,
          answers: { 0: 'bravo', 1: 'other' },
          grades: { 0: 1 },
        }),
      };
      const setActivityCache = jest.fn();
      renderBoth(layout, {
        getActivityCache: async (_type, { ctfId }: { ctfId: string }) =>
          cache[ctfId],
        setActivityCache,
      } as Partial<AuContextProps>);

      await waitFor(() =>
        expect(activity('Second').field().value).toBe('other'),
      );
      expect(activity('First').field().value).toBe('draft');

      await waitFor(() => expect(setActivityCache).toHaveBeenCalled());
      for (const id of ['first', 'second']) {
        const states = setActivityCache.mock.calls
          .map(([, state]) => state)
          .filter((state: CTFState) => state.ctfId === id);
        expect(states[states.length - 1]).toEqual(cache[id]);
      }
    });

    it('put the focus in the activity that was reset or moved on', () => {
      jest.useFakeTimers();
      try {
        renderBoth(layout);
        act(() => jest.runOnlyPendingTimers());

        activity('Second').press('Reset all');
        expect(document.activeElement).toBe(activity('Second').field());

        activity('Second').press('Second question 2');
        expect(document.activeElement).toBe(activity('Second').field());
      } finally {
        jest.useRealTimers();
      }
    });

    it('name each answer field after its own question', () => {
      renderBoth(layout);
      const named = (title: string, name: string) =>
        activity(title).getByRole('textbox', { name, hidden: true });

      const one = named('First', 'Answer: First question 1');
      const two = named('Second', 'Answer: Second question 1');
      expect(one.id).not.toBe(two.id);

      activity('Second').press('Second question 2');
      expect(named('Second', 'Answer: Second question 2')).toBe(two);
    });

    it('tell questions without their own text apart by number', () => {
      const texts = ['Same', 'Same', '', 'Own'];
      const content = ctf(
        'First',
        texts.map(() => 'alpha'),
      );
      content.questions.forEach((question, index) => {
        question.title = `Tile ${index + 1}`;
        question.question = texts[index];
      });
      renderBoth(layout, {}, [content, second]);

      const names = texts.map((_text, index) => {
        activity('First').press(`Tile ${index + 1}`);
        return activity('First').field().getAttribute('aria-label');
      });

      expect(names).toEqual([
        'Answer #1: Same',
        'Answer #2: Same',
        'Answer #3',
        'Answer: Own',
      ]);
    });

    it('put the focus in the field whose label was clicked', async () => {
      renderBoth(layout);

      for (const title of ['Second', 'First']) {
        if (layout === 'two tabs') {
          openTab(title === 'First' ? 'One' : 'Two');
        }
        await userEvent.click(
          activity(title).getByText(`${title} question 1`, {
            selector: 'label',
          }),
        );
        expect(document.activeElement).toBe(activity(title).field());
      }
    });

    it.each([
      ['repeat an id', 'first'],
      ['both have an empty id', ''],
    ])('keep one attempt and one score when they %s', async (_case, id) => {
      const { progress, answers, auProps } = learningRecord();
      const contents = [
        ctf('First', ['alpha'], id),
        ctf('Second', ['bravo'], id),
      ];
      const attempt = {
        answers: { 0: 'alpha' },
        grades: { 0: 1 },
        score: 100,
        submitted: true,
      };
      const slide = renderBoth(layout, auProps, contents);
      await settle();

      activity('First').type('alpha');
      activity('First').press('Check answer');
      activity('First').press('Hand in');

      const button = (name: string) =>
        activity('Second').getByRole<HTMLButtonElement>('button', {
          name,
          hidden: true,
        });
      expect(button('Check answer').disabled).toBe(true);
      expect(button('Hand in').disabled).toBe(true);

      slide.unmount();
      expect(progress[id]).toMatchObject(attempt);

      renderBoth(layout, auProps, contents);
      await settle();

      expect(activity('First').field().value).toBe('alpha');
      expect(activity('First').queryByText('Passed')).not.toBeNull();
      expect(button('Hand in').disabled).toBe(true);
      expect(progress[id]).toMatchObject(attempt);
      expect(answers).toEqual({ [id]: { allAnswers: ['alpha'] } });
    });

    it.each<[string, string[]]>([
      ['First', ['alpha']],
      ['Second', ['bravo', 'charlie']],
    ])(
      'keep the attempt in the %s when they repeat an id with different question counts',
      async (title, given) => {
        const { progress, answers, auProps } = learningRecord();
        const contents = [first, ctf('Second', ['bravo', 'charlie'], 'first')];
        const attempt = {
          answers: { ...given },
          grades: { ...given.map(() => 1) },
          score: 100,
          submitted: true,
        };
        const slide = renderBoth(layout, auProps, contents);
        await settle();

        for (const answer of given) {
          activity(title).type(answer);
          activity(title).press('Check answer');
        }
        activity(title).press('Hand in');
        slide.unmount();
        expect(progress['first']).toMatchObject(attempt);

        renderBoth(layout, auProps, contents);
        await settle();

        expect(activity(title).queryByText('Passed')).not.toBeNull();
        expect(activity(title).field().value).toBe(given[given.length - 1]);
        expect(progress['first']).toMatchObject(attempt);
        expect(answers).toEqual({ first: { allAnswers: given } });

        activity('Second').press('Reset all');
        expectUntouched('First', '0 of 1 checked');
        expectUntouched('Second', '0 of 2 checked');
      },
    );
  },
);

describe('one CTF activity in a lesson', () => {
  const open = async (
    content: CTFContent,
    auProps: Partial<AuContextProps>,
  ) => {
    const lesson = renderBoth('one slide', auProps, [content]);
    await settle();
    return lesson;
  };

  const answerBy = (step: keyof typeof steps, title: string, value: string) => {
    activity(title).type(value);
    steps[step](title);
  };

  it('keeps its attempt when another lesson on the page has the same id', async () => {
    const one = learningRecord();
    const other = learningRecord();

    const lesson = await open(
      ctf('Lesson one', ['alpha'], 'flag'),
      one.auProps,
    );
    answerBy('Enter', 'Lesson one', 'alpha');
    activity('Lesson one').press('Hand in');
    const attempt = one.progress['flag'];
    expect(attempt).toMatchObject({ answers: { 0: 'alpha' }, score: 100 });

    const otherLesson = await open(
      ctf('Lesson two', ['bravo'], 'flag'),
      other.auProps,
    );
    expectUntouched('Lesson two', '0 of 1 checked');
    answerBy('Enter', 'Lesson two', 'wrong');
    activity('Lesson two').press('Hand in');

    expect(activity('Lesson one').field().value).toBe('alpha');
    expect(activity('Lesson one').queryByText('Passed')).not.toBeNull();
    otherLesson.unmount();
    lesson.unmount();
    expect(one.progress['flag']).toEqual(attempt);
    expect(other.progress['flag']).toMatchObject({
      answers: { 0: 'wrong' },
      score: 0,
      submitted: true,
    });
  });

  it('opens blank with an empty id after another lesson was closed', async () => {
    const lesson = await open(
      ctf('Lesson one', ['alpha'], ''),
      learningRecord().auProps,
    );
    answerBy('Enter', 'Lesson one', 'alpha');
    activity('Lesson one').press('Hand in');
    lesson.unmount();

    await open(ctf('Lesson two', ['bravo'], ''), learningRecord().auProps);

    expectUntouched('Lesson two', '0 of 1 checked');
  });

  it.each<keyof typeof steps>(['Enter', 'Check answer'])(
    'goes to question two by %s when a finished attempt is tried again',
    async (step) => {
      const { progress, auProps } = learningRecord();
      const content = ctf('Again', ['alpha', 'bravo'], `again by ${step}`);
      const slide = await open(content, auProps);
      activity('Again').press('Again question 2');
      answerBy(step, 'Again', 'bravo');
      answerBy(step, 'Again', 'alpha');
      activity('Again').press('Hand in');
      slide.unmount();

      await open(content, auProps);
      expect(activity('Again').queryByText('Passed')).not.toBeNull();
      activity('Again').press('Reset all');
      answerBy(step, 'Again', 'alpha');

      expect(
        activity('Again').queryByText(/Now answering:\s*Again question 2/),
      ).not.toBeNull();
      expect(activity('Again').field().value).toBe('');
      expect(progress[content.cmi5QuizId].currentQuestion).toBe(1);
    },
  );

  it('skips a question that was right in the saved attempt', async () => {
    const { progress, auProps } = learningRecord();
    progress['resumed'] = {
      ctfId: 'resumed',
      slideNumber: 0,
      currentQuestion: 0,
      answers: { 1: 'bravo' },
      grades: { 1: 1 },
      score: 0,
      submitted: false,
    };
    await open(ctf('Resumed', ['alpha', 'bravo', 'charlie']), auProps);

    answerBy('Enter', 'Resumed', 'alpha');

    expect(
      activity('Resumed').queryByText(/Now answering:\s*Resumed question 3/),
    ).not.toBeNull();
  });
});

describe('a page that changes while it is open', () => {
  const newStore = () => configureStore({ reducer: { auCTF: ctfReducer } });

  const page = (
    store: ReturnType<typeof newStore>,
    auProps: Partial<AuContextProps>,
    contents: CTFContent[],
  ) => (
    <Provider store={store}>
      <ThemeProvider theme={lightTheme}>
        {contents.map((content, index) => (
          <AuCTF
            key={index}
            auProps={{ activeTab: 0, ...auProps }}
            content={content}
          />
        ))}
      </ThemeProvider>
    </Provider>
  );

  /** Records every call, and answers a read when the test says so. */
  const watchedRecord = () => {
    const reads: ((state: CTFState | null) => void)[] = [];
    const writes: CTFState[] = [];
    const submitScore = jest.fn();
    const setProgress = jest.fn();
    const auProps = {
      getActivityCache: () =>
        new Promise<CTFState | null>((resolve) => reads.push(resolve)),
      setActivityCache: (_type, state: CTFState) => {
        writes.push(state);
      },
      submitScore,
      setProgress,
    } as Partial<AuContextProps>;
    const answerReads = (state: CTFState | null) =>
      act(async () => reads.splice(0).forEach((resolve) => resolve(state)));
    return { writes, submitScore, setProgress, auProps, answerReads };
  };

  const solve = (title: string) => {
    activity(title).type('alpha');
    activity(title).press('Check answer');
  };

  const blank = {
    ctfId: 'flag',
    slideNumber: 0,
    currentQuestion: 0,
    answers: {},
    grades: {},
    score: 0,
    submitted: false,
  };
  const draft = { ...blank, answers: { 0: 'draft' } };

  it.each<[string, string, CTFState | null]>([
    ['a graded answer', 'nothing saved', null],
    ['a graded answer', 'a saved draft', draft],
    ['a submitted answer', 'nothing saved', null],
    ['a submitted answer', 'a saved draft', draft],
  ])(
    'keeps %s out of the next lesson that has %s',
    async (given, _saved, saved) => {
      const one = watchedRecord();
      const two = watchedRecord();
      const view = render(
        page(newStore(), one.auProps, [ctf('Lesson one', ['alpha'], 'flag')]),
      );
      await one.answerReads(null);
      solve('Lesson one');
      if (given === 'a submitted answer') {
        activity('Lesson one').press('Hand in');
      }

      view.rerender(
        page(newStore(), two.auProps, [ctf('Lesson two', ['bravo'], 'flag')]),
      );
      await settle();
      expectUntouched('Lesson two', '0 of 1 checked');
      expect(two.writes).toEqual([]);

      await two.answerReads(saved);
      const submit = activity('Lesson two').getByRole<HTMLButtonElement>(
        'button',
        { name: 'Hand in' },
      );
      expect(submit.disabled).toBe(true);
      expect(activity('Lesson two').field().value).toBe(saved ? 'draft' : '');
      view.unmount();

      expect(two.writes.length).toBeGreaterThan(0);
      for (const state of two.writes) expect(state).toEqual(saved ?? blank);
      expect(two.submitScore).not.toHaveBeenCalled();
      expect(two.setProgress).not.toHaveBeenCalled();
      expect(one.writes[one.writes.length - 1]).toMatchObject({
        answers: { 0: 'alpha' },
        grades: { 0: 1 },
        submitted: given === 'a submitted answer',
      });
    },
  );

  describe('and gets a saved answer late', () => {
    const later = {
      ...blank,
      currentQuestion: 1,
      answers: { 0: 'bravo', 1: 'other' },
      grades: { 0: 1 as const },
    };

    beforeEach(() => {
      jest.useFakeTimers();
      // Chromium also moves the focus to a field that is selected, which jsdom does not do.
      jest
        .spyOn(HTMLTextAreaElement.prototype, 'select')
        .mockImplementation(function (this: HTMLTextAreaElement) {
          this.focus();
        });
    });

    afterEach(() => {
      jest.restoreAllMocks();
      jest.useRealTimers();
    });

    const open = (id = 'second') => {
      const record = watchedRecord();
      const contents = [
        ctf('First', ['alpha', 'delta'], 'first'),
        ctf('Second', ['bravo', 'charlie'], id),
      ];
      render(
        <StrictMode>
          <input aria-label="Notes" />
          <button>Next slide</button>
          {page(newStore(), record.auProps, contents)}
        </StrictMode>,
      );
      act(() => jest.runOnlyPendingTimers());
      const answerLate = async () => {
        await record.answerReads({ ...later, ctfId: id });
        act(() => jest.runOnlyPendingTimers());
        expect(activity('Second').field().value).toBe('other');
      };
      return { answerLate };
    };

    it.each<[string, () => HTMLElement]>([
      ['the other activity', () => activity('First').field()],
      ['a field beside it', () => screen.getByLabelText('Notes')],
    ])('leaves the focus in %s', async (_place, find) => {
      const { answerLate } = open();
      act(() => find().focus());

      await answerLate();

      expect(document.activeElement).toBe(find());
    });

    it.each<[string, () => void]>([
      ['nothing', () => (document.activeElement as HTMLElement).blur()],
      ['a button', () => screen.getByText('Next slide').focus()],
      ['its own field', () => activity('Second').field().focus()],
    ])(
      'puts the focus in its answer when %s has it',
      async (_place, prepare) => {
        const { answerLate } = open();
        act(prepare);

        await answerLate();

        expect(document.activeElement).toBe(activity('Second').field());
      },
    );

    it('still opens with the focus in its answer', () => {
      open();
      expect(document.activeElement).toBe(activity('Second').field());
    });

    describe.each(['First', 'Second'])('and shares its id', (used) => {
      /** A click takes the focus out of the field before it does anything else. */
      const click = (name: string) => {
        // Only a detour takes it out of a closed field in jsdom.
        const detour = screen.getByText('Next slide');
        act(() => detour.focus());
        act(() => detour.blur());
        activity(used).press(name);
        act(() => jest.runOnlyPendingTimers());
      };

      it.each([`${used} question 2`, 'Check answer'])(
        `keeps the focus in the ${used} after a click on %s`,
        (name) => {
          open('first');
          if (name === 'Check answer') activity(used).type('wrong');

          click(name);

          expect(document.activeElement).toBe(activity(used).field());
        },
      );

      it.each([`${used} question 1`, 'Reset all'])(
        `keeps the focus in the ${used} when %s leaves a right answer`,
        (name) => {
          open('first');
          click(`${used} question 2`);
          activity(used).type(used === 'First' ? 'delta' : 'charlie');
          click('Check answer');
          click(`${used} question 2`);
          // A right answer is closed, so it cannot take the focus.
          expect(activity(used).field().disabled).toBe(true);

          click(name);

          expect(document.activeElement).toBe(activity(used).field());
        },
      );
    });

    it('leaves the focus in the copy that goes to the next question', () => {
      open('first');
      activity('First').type('wrong');
      act(() => activity('First').field().focus());

      fireEvent.keyDown(activity('First').field(), {
        key: 'Enter',
        keyCode: 13,
      });
      act(() => jest.runOnlyPendingTimers());

      expect(
        activity('Second').queryByText(/Now answering:\s*Second question 2/),
      ).not.toBeNull();
      expect(document.activeElement).toBe(activity('First').field());
    });
  });

  describe.each([
    ['the same id', 'flag'],
    ['an empty id', ''],
  ])('and gets a second activity with %s', (_case, id) => {
    const contents = [
      ctf('First', ['alpha'], id),
      ctf('Joined', ['alpha'], id),
    ];
    const attempt = {
      ctfId: id,
      answers: { 0: 'alpha' },
      grades: { 0: 1 },
      score: 100,
      submitted: true,
    };

    const openWithSubmission = async (
      record: ReturnType<typeof watchedRecord>,
      auProps = record.auProps,
    ) => {
      const store = newStore();
      const view = render(page(store, auProps, [contents[0]]));
      await record.answerReads(null);
      solve('First');
      activity('First').press('Hand in');
      record.writes.length = 0;
      const show = (count: number) =>
        view.rerender(page(store, auProps, contents.slice(0, count)));
      return { view, show };
    };

    it.each(['can be read', 'cannot be read'])(
      'keeps the submitted attempt in both when saved progress %s',
      async (reading) => {
        const record = watchedRecord();
        const { view, show } = await openWithSubmission(record, {
          ...record.auProps,
          ...(reading === 'cannot be read' && { getActivityCache: null }),
        });

        show(2);
        await settle();
        for (const title of ['First', 'Joined']) {
          expect(activity(title).field().value).toBe('alpha');
          expect(activity(title).queryByText('Passed')).not.toBeNull();
        }

        await record.answerReads(null);
        view.unmount();
        expect(record.writes.length).toBeGreaterThan(0);
        for (const state of record.writes) expect(state).toMatchObject(attempt);
        expect(record.submitScore).toHaveBeenCalledTimes(1);
        expect(record.setProgress).toHaveBeenCalledTimes(1);
      },
    );

    it('keeps the submitted attempt when the second leaves before saved progress loads', async () => {
      const record = watchedRecord();
      const { view, show } = await openWithSubmission(record);

      show(2);
      show(1);
      await record.answerReads(null);

      expect(activity('First').queryByText('Passed')).not.toBeNull();
      view.unmount();
      expect(record.writes.length).toBeGreaterThan(0);
      for (const state of record.writes) expect(state).toMatchObject(attempt);
    });
  });
});
