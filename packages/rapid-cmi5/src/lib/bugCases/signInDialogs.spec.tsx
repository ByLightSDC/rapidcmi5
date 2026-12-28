import '@testing-library/jest-dom';
import { ThemeProvider } from '@mui/material';
import { configureStore } from '@reduxjs/toolkit';
import { RC5ActivityTypeEnum } from '@rapid-cmi5/cmi5-build-common';
import {
  ApiProviders,
  commonAppReducer,
  commonAppTransReducer,
  lightTheme,
  setModal,
} from '@rapid-cmi5/ui';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { NotificationsProvider } from '@toolpad/core';
import { ComponentProps } from 'react';
import { Provider } from 'react-redux';
import SelectGitDialogs from '../design-tools/course-builder/modals/git/SelectGitDialogs';
import { QuizBankSearchForm } from '../features/quizBank/components/SearchQuizBankModal';
import { ScenarioSelectionModal } from '../features/scenarios/components/modals/ScenarioSelectionModal';
import { testInPlayerModalId } from '../state/dialogs/constants';
import courseBuilder from '../state/store/courseBuilderReducer';
import repoManager from '../state/store/repoManagerReducer';

// The dialogs, the providers and the clients are real. Only the network is
// replaced, so each case reads what a service would receive and answers it.

type SignIn = Omit<ComponentProps<typeof ApiProviders>, 'children'>;

const encode = (part: object) =>
  Buffer.from(JSON.stringify(part)).toString('base64url');

/** Makes an unsigned token of a made-up person. */
const tokenOf = (sub: string, issue: number) =>
  `${encode({ alg: 'none' })}.${encode({ iss: 'https://sign-in.example.com', sub, issue })}.`;

const addresses = {
  rangeUrl: 'https://range.example.com',
  quizBankUrl: 'https://questions.example.com',
};
const signedIn: SignIn = { ...addresses, token: tokenOf('ada', 1) };
const renewed: SignIn = { ...addresses, token: tokenOf('ada', 2) };
const changes: [string, SignIn][] = [
  ['another person signs in', { ...addresses, token: tokenOf('ben', 1) }],
  ['the person signs out', { ...addresses, token: undefined }],
  [
    'the addresses change',
    {
      rangeUrl: 'https://range-2.example.com',
      quizBankUrl: 'https://questions-2.example.com',
      token: tokenOf('ada', 2),
    },
  ],
];

type Request = {
  search: string | null;
  offset: string | null;
  answer: (names: string[], totalPages?: number) => Promise<void>;
};
let requests: Request[];

const windowFetch = window.fetch;
const { scrollTo } = Element.prototype;

beforeEach(() => {
  requests = [];
  // jsdom lays nothing out, so it has no scrolling. A list scrolls up on each page.
  Element.prototype.scrollTo = () => undefined;
  const answerRequest = async (address: string) => {
    const { searchParams } = new URL(address);
    const body = await new Promise<object>((resolve) => {
      requests.push({
        search: searchParams.get('search'),
        offset: searchParams.get('offset'),
        answer: (names, totalPages = 1) =>
          act(async () =>
            resolve({
              data: names.map((name) => ({ uuid: name, name, question: name })),
              totalCount: names.length,
              totalPages,
            }),
          ),
      });
    });
    return {
      status: 200,
      headers: { get: () => 'application/json' },
      json: async () => body,
    };
  };
  Object.assign(window, { fetch: answerRequest });
});

afterEach(() => {
  window.fetch = windowFetch;
  Element.prototype.scrollTo = scrollTo;
});

function mount(children: JSX.Element, modalId = '') {
  const store = configureStore({
    reducer: {
      commonApp: commonAppReducer,
      commonAppTrans: commonAppTransReducer,
      courseBuilder,
      repoManager,
    },
    middleware: (getDefault) => getDefault({ serializableCheck: false }),
  });
  store.dispatch(setModal({ type: modalId, id: null, name: null }));
  const tree = (signIn: SignIn) => (
    <Provider store={store}>
      <ThemeProvider theme={lightTheme}>
        <NotificationsProvider>
          <ApiProviders {...signIn}>{children}</ApiProviders>
        </NotificationsProvider>
      </ThemeProvider>
    </Provider>
  );
  const { rerender } = render(tree(signedIn));
  return (next: SignIn) => rerender(tree(next));
}

/** Waits for a request and returns it. The first one has the number one. */
async function request(number: number) {
  await waitFor(() => expect(requests).toHaveLength(number));
  return requests[number - 1];
}

const pickers = [
  {
    kind: 'scenario',
    picker: (
      <ScenarioSelectionModal
        open
        onClose={() => undefined}
        onSelect={() => undefined}
      />
    ),
    confirm: 'Select Scenario',
    confirmNothing: 'Select Scenario',
  },
  {
    kind: 'question',
    picker: (
      <QuizBankSearchForm
        closeModal={() => undefined}
        submitForm={() => undefined}
        activityType={RC5ActivityTypeEnum.quiz}
      />
    ),
    confirm: 'Add 1 question',
    confirmNothing: 'Add 0 questions',
  },
];

describe.each(pickers)(
  'the open $kind picker',
  ({ picker, confirm, confirmNothing }) => {
    const searchBox = () => screen.getByPlaceholderText(/^Search /);
    const button = (name: string) => screen.getByRole('button', { name });

    /** Searches, goes to the second page and selects the entry on it. */
    async function useThePicker() {
      const change = mount(picker);
      await (await request(1)).answer(['Any entry']);
      fireEvent.change(searchBox(), { target: { value: 'mine' } });
      await (await request(2)).answer(['First entry'], 2);
      expect(requests[1].search).toBe('mine');
      fireEvent.click(await screen.findByLabelText('Show Next Page'));
      await (await request(3)).answer(['Second entry'], 2);
      fireEvent.click(await screen.findByText('Second entry'));
      expect(button(confirm)).toBeEnabled();
      return change;
    }

    it.each(changes)('starts again when %s', async (_name, after) => {
      const change = await useThePicker();

      change(after);

      const next = await request(4);
      expect(next).toMatchObject({ search: requests[0].search, offset: '0' });
      await next.answer(['New entry']);
      expect(await screen.findByText('New entry')).toBeInTheDocument();
      expect(searchBox()).toHaveValue('');
      expect(button(confirmNothing)).toBeDisabled();
      expect(requests).toHaveLength(4);
    });

    it('keeps search, page and selection when the token is renewed', async () => {
      const change = await useThePicker();

      change(renewed);

      expect(searchBox()).toHaveValue('mine');
      expect(screen.getByText('2 / 2')).toBeInTheDocument();
      expect(screen.getByText('Second entry')).toBeInTheDocument();
      expect(button(confirm)).toBeEnabled();
      expect(requests).toHaveLength(3);
    });
  },
);

describe('the open Test In Player form', () => {
  const realLink = () =>
    screen.getByRole('checkbox', { name: /^Use real cmi5 launch link/ });
  const courseId = () => screen.getByLabelText(/^LMS course ID/);

  /** Fills in a course and chooses a scenario. */
  async function fillIn() {
    const change = mount(<SelectGitDialogs />, testInPlayerModalId);
    fireEvent.click(screen.getByText('Advanced'));
    fireEvent.click(realLink());
    const { value: untouched } =
      screen.getByLabelText<HTMLInputElement>(/^LMS course ID/);
    fireEvent.change(courseId(), { target: { value: 'course of Ada' } });
    fireEvent.click(screen.getByRole('button', { name: 'Select Scenario' }));
    await (await request(1)).answer(['Scenario of Ada']);
    fireEvent.click(await screen.findByText('Scenario of Ada'));
    fireEvent.click(screen.getByRole('button', { name: 'Select Scenario' }));
    await waitFor(() =>
      expect(screen.queryByPlaceholderText(/^Search /)).toBeNull(),
    );
    expect(screen.getByText('Scenario of Ada')).toBeInTheDocument();
    return { change, untouched };
  }

  it.each(changes)('starts again when %s', async (_name, after) => {
    const { change, untouched } = await fillIn();

    change(after);

    expect(screen.getByText('Test In Player')).toBeInTheDocument();
    expect(screen.queryByText('Scenario of Ada')).toBeNull();
    fireEvent.click(screen.getByText('Advanced'));
    expect(realLink()).not.toBeChecked();
    fireEvent.click(realLink());
    expect(courseId()).toHaveValue(untouched);
    expect(screen.queryByText('Scenario of Ada')).toBeNull();
  });

  it('keeps what was filled in when the token is renewed', async () => {
    const { change } = await fillIn();

    change(renewed);

    expect(realLink()).toBeChecked();
    expect(courseId()).toHaveValue('course of Ada');
    expect(screen.getByText('Scenario of Ada')).toBeInTheDocument();
  });
});
