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
import type { ComponentProps, ReactNode } from 'react';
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
  NestedLexicalEditor: () => mockTabPanels,
  useCellValues: () => [true, true, []],
  useMdastNodeUpdater: () => jest.fn(),
}));
jest.mock('../mdx/plugins/shared/RC5NestedLexicalEditor', () => ({
  RC5NestedLexicalEditor: ({
    contentEditableProps,
  }: {
    contentEditableProps: { 'aria-label': string };
  }) => mockTabBodies[contentEditableProps['aria-label']],
}));
jest.mock('../mdx/plugins/shared/BlockAppearanceForm', () => ({
  BlockAppearanceForm: () => null,
}));
jest.mock('../../colors/ColorSelectionPopover', () => ({
  ColorSelectionPopover: () => null,
}));

const ctf = (title: string, correctAnswers: string[]): CTFContent =>
  CTFContentSchema.parse({
    cmi5QuizId: title.toLowerCase(),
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
    lexicalNode: {},
    parentEditor: {},
  } as unknown as DirectiveEditorProps<never>;
  return <TabsEditor {...props} />;
}

type Layout = 'one slide' | 'two tabs';

function renderBoth(layout: Layout, auProps: Partial<AuContextProps> = {}) {
  const bodies: [ReactNode, ReactNode] = [
    <AuCTF key="1" auProps={{ activeTab: 0, ...auProps }} content={first} />,
    <AuCTF key="2" auProps={{ activeTab: 0, ...auProps }} content={second} />,
  ];
  render(
    <Provider store={configureStore({ reducer: { auCTF: ctfReducer } })}>
      <ThemeProvider theme={lightTheme}>
        {layout === 'two tabs' ? <Tabs bodies={bodies} /> : bodies}
      </ThemeProvider>
    </Provider>,
  );
  if (layout === 'two tabs') openTab('Two');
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
    queries.getByPlaceholderText<HTMLTextAreaElement>('Type Here');
  const press = (name: string) => fireEvent.click(queries.getByText(name));
  return {
    ...queries,
    field,
    press,
    type: (value: string) => fireEvent.change(field(), { target: { value } }),
  };
}

const steps = {
  'Score Answer': (title: string) => activity(title).press('Score Answer'),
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

describe.each<Layout>(['one slide', 'two tabs'])(
  'two CTF activities on %s',
  (layout) => {
    it.each<[keyof typeof steps, string, string]>([
      ['Score Answer', 'bravo', 'Right'],
      ['Score Answer', 'alpha', 'Wrong'],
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
        expect(activity('Second').queryByText('1/2')).not.toBeNull();
        expectUntouched('First', '0/1');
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
      activity('Second').press('Score Answer');
      activity('Second').type('wrong');
      activity('Second').press('Score Answer');
      activity('First').type('alpha');
      activity('First').press('Score Answer');

      expect(activity('First').queryByText('Pass')).not.toBeNull();
      expect(activity('Second').queryByText('Fail')).not.toBeNull();

      activity('First').press('Submit Score');
      activity('Second').press('Submit Score');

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

        activity('Second').press('Reset All');
        expect(document.activeElement).toBe(activity('Second').field());

        activity('Second').press('Second question 2');
        expect(document.activeElement).toBe(activity('Second').field());
      } finally {
        jest.useRealTimers();
      }
    });

    it('put the focus in the field whose label was clicked', async () => {
      renderBoth(layout);

      for (const title of ['Second', 'First']) {
        if (layout === 'two tabs') {
          openTab(title === 'First' ? 'One' : 'Two');
        }
        await userEvent.click(
          activity(title).getByText('Answer', { selector: 'label' }),
        );
        expect(document.activeElement).toBe(activity(title).field());
      }
    });
  },
);
