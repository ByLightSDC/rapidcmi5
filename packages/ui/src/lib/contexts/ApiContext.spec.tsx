import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { QuestionBankApi, ScenarioApi } from '@rapid-cmi5/cmi5-build-common';
import { ComponentProps } from 'react';
import { useCodeRunnerApi } from '../api/codeRunner/useCodeRunnerApi';
import { useQuizBankApi } from '../api/quizBank/useQuizBankApi';
import { useRangeApi } from '../api/scenarios/useRangeApi';
import { DynamicModal } from '../modals/DynamicModal';
import { ApiProviders } from './ApiContext';

// The providers, the clients and the lists are real. Only the network is
// replaced, so each case reads what a service would receive and answers it.

type SignIn = Omit<ComponentProps<typeof ApiProviders>, 'children'>;

const encode = (part: object) =>
  Buffer.from(JSON.stringify(part)).toString('base64url');

/** Makes an unsigned token of a made-up person. */
const tokenOf = (sub: string, issue: number) =>
  [
    encode({ alg: 'none' }),
    encode({
      iss: 'https://sign-in.example.com',
      sub,
      issue,
      name: 'Zoë 名前',
    }),
    '',
  ].join('.');

const ada = tokenOf('ada', 1);
const adaRenewed = tokenOf('ada', 2);
const ben = tokenOf('ben', 1);

const addresses = {
  rangeUrl: 'https://range.example.com',
  quizBankUrl: 'https://questions.example.com',
  codeRunnerUrl: 'https://range.example.com',
};
const otherAddresses = {
  rangeUrl: 'https://range-2.example.com',
  quizBankUrl: 'https://questions-2.example.com',
  codeRunnerUrl: 'https://range-2.example.com',
};

type Request = {
  method: string;
  url: string;
  authorization: string | undefined;
  answer: (status: number, body: unknown) => Promise<void>;
};
let requests: Request[];

/** Records a request and leaves it open until the case answers it. */
function open(
  url: string,
  method: string,
  headers: Record<string, string>,
): Promise<{ status: number; body: unknown }> {
  return new Promise((resolve) => {
    requests.push({
      method,
      url,
      authorization: headers['authorization'],
      answer: (status, body) => act(async () => resolve({ status, body })),
    });
  });
}

const json = 'application/json';
const windowFetch = window.fetch;
const { scrollTo } = Element.prototype;

beforeEach(() => {
  requests = [];
  // jsdom lays nothing out, so it has no scrolling. A list scrolls up on each page.
  Element.prototype.scrollTo = () => undefined;
  const answerRequest = async (
    url: string,
    init: { method: string; headers: Record<string, string> },
  ) => {
    const { status, body } = await open(url, init.method, init.headers);
    return { status, headers: { get: () => json }, json: async () => body };
  };
  Object.assign(window, { fetch: answerRequest });
});

afterEach(() => {
  window.fetch = windowFetch;
  Element.prototype.scrollTo = scrollTo;
});

const page = (names: string[], totalPages = 1) => ({
  data: names.map((name) => ({ uuid: name, name })),
  totalCount: names.length,
  totalPages,
});

/** Stands for the open slide, with text that no store holds. */
function Slide() {
  return <textarea aria-label="slide" />;
}

function ScenarioList() {
  const { searchScenarios } = useRangeApi();
  return (
    <DynamicModal<ScenarioApi>
      open
      title="Scenarios"
      onClose={() => undefined}
      onSelect={() => undefined}
      getItemId={({ uuid }) => uuid}
      renderItem={({ name }) => <span>{name}</span>}
      fetchItems={(search, limit, offset) => {
        const { data, error, isPending } = searchScenarios(
          search,
          limit,
          offset,
        );
        return { body: data?.body, error, isPending };
      }}
    />
  );
}

function QuestionList() {
  const { searchQuestions } = useQuizBankApi();
  return (
    <DynamicModal<QuestionBankApi>
      open
      multiSelect
      title="Questions"
      onClose={() => undefined}
      onSelect={() => undefined}
      getItemId={({ uuid }) => uuid}
      renderItem={({ uuid }) => <span>{uuid}</span>}
      fetchItems={(search, limit, offset) => {
        const { data, error, isPending } = searchQuestions(
          search,
          limit,
          offset,
        );
        return { body: data?.body, error, isPending };
      }}
    />
  );
}

let api: ReturnType<typeof useRangeApi> & ReturnType<typeof useCodeRunnerApi>;

/** Gives the cases the calls that the present screen would make. */
function Calls() {
  api = { ...useRangeApi(), ...useCodeRunnerApi() };
  return null;
}

function mount(first: SignIn, children: JSX.Element) {
  const tree = (signIn: SignIn, shown: JSX.Element) => (
    <ApiProviders {...signIn}>{shown}</ApiProviders>
  );
  const { rerender } = render(tree(first, children));
  return (next: SignIn, shown = children) => rerender(tree(next, shown));
}

const signedIn = { ...addresses, token: ada };
const signedOut = { ...addresses, token: undefined };
const otherPerson = { ...addresses, token: ben };
const last = () => requests[requests.length - 1];

/** Answers the first and the second request of a run, which then ends well. */
async function finish(run: Promise<void>, first: Request) {
  const sent = requests.length;
  await first.answer(200, {});
  await waitFor(() => expect(requests).toHaveLength(sent + 1));
  await last().answer(200, {});
  await expect(run).resolves.toBeUndefined();
}

const changes: [string, SignIn, SignIn][] = [
  ['the token is renewed', signedIn, { ...addresses, token: adaRenewed }],
  ['somebody signs in', signedOut, signedIn],
  ['the person signs out', signedIn, signedOut],
  ['another person signs in', signedIn, otherPerson],
  ['the addresses change', signedIn, { ...otherAddresses, token: ada }],
  ['nothing changes', signedIn, { ...signedIn }],
  [
    'a token that names nobody is replaced',
    { ...addresses, token: 'first' },
    { ...addresses, token: 'second' },
  ],
];

describe('What is open when the sign-in changes', () => {
  it.each(changes)('keeps text and cursor when %s', (_name, before, after) => {
    const change = mount(before, <Slide />);
    const slide = screen.getByLabelText<HTMLTextAreaElement>('slide');
    fireEvent.change(slide, { target: { value: 'Not saved yet' } });
    slide.focus();
    slide.setSelectionRange(4, 9);

    change(after);

    const present = screen.getByLabelText<HTMLTextAreaElement>('slide');
    expect(present.value).toBe('Not saved yet');
    expect(present).toHaveFocus();
    expect([present.selectionStart, present.selectionEnd]).toEqual([4, 9]);
  });
});

describe('The next request after a change', () => {
  const bearer = (token: string) => `Bearer ${token}`;
  it.each<[string, SignIn, SignIn, string, string | undefined]>([
    [
      'a renewal',
      signedIn,
      { ...addresses, token: adaRenewed },
      addresses.rangeUrl,
      bearer(adaRenewed),
    ],
    ['a sign in', signedOut, signedIn, addresses.rangeUrl, bearer(ada)],
    ['a sign out', signedIn, signedOut, addresses.rangeUrl, undefined],
    [
      'a change of person',
      signedIn,
      otherPerson,
      addresses.rangeUrl,
      bearer(ben),
    ],
    [
      'a change of address',
      signedIn,
      { ...otherAddresses, token: ada },
      otherAddresses.rangeUrl,
      bearer(ada),
    ],
    [
      'a renewal in a lesson',
      { ...signedIn, token: 'first', cmi5Enabled: true },
      { ...signedIn, token: 'second', cmi5Enabled: true },
      addresses.rangeUrl,
      'Basic second',
    ],
  ])(
    'uses the new sign-in after %s',
    async (_name, before, after, url, sent) => {
      const change = mount(before, <Calls />);
      // An older request is still open while the sign-in changes.
      const older = api.createAuMapping('unit', 'scenario');
      await waitFor(() => expect(requests).toHaveLength(1));

      change(after);
      const newer = api.createAuMapping('unit', 'scenario');
      await waitFor(() => expect(requests).toHaveLength(2));

      const [first, second] = requests;
      expect(second.url).toBe(`${url}/v1/cmi5/auMapping/unit`);
      expect(second.authorization).toBe(sent);
      await finish(older, first);
      await finish(newer, second);
    },
  );

  it('follows the same rules through the desktop app', async () => {
    Object.assign(window, {
      electronAPI: {
        fetch: async (request: {
          url: string;
          method: string;
          headers: Record<string, string>;
        }) => {
          const { url, method, headers } = request;
          const { status, body } = await open(url, method, headers);
          return {
            status,
            headers: { 'content-type': json },
            body: JSON.stringify(body),
          };
        },
      },
    });
    try {
      const change = mount({ ...signedIn, isElectron: true }, <Calls />);
      const runs = [api.createAuMapping('unit', 'scenario')];
      change({ ...addresses, token: adaRenewed, isElectron: true });
      runs.push(api.createAuMapping('unit', 'scenario'));
      change({ ...signedOut, isElectron: true });
      runs.push(api.createAuMapping('unit', 'scenario'));
      await waitFor(() => expect(requests).toHaveLength(3));
      const firsts = [...requests];
      expect(firsts.map(({ authorization }) => authorization)).toEqual([
        bearer(ada),
        bearer(adaRenewed),
        undefined,
      ]);
      for (const [index, run] of runs.entries()) {
        await finish(run, firsts[index]);
      }
    } finally {
      Reflect.deleteProperty(window, 'electronAPI');
    }
  });
});

describe('A run of several requests', () => {
  /** Starts a run, changes the sign-in and lets the run go on. */
  async function runAcross(steps: SignIn[]) {
    const change = mount(signedIn, <Calls />);
    const run = api.createAuMapping('unit', 'scenario');
    await waitFor(() => expect(requests).toHaveLength(1));
    expect(requests[0].authorization).toBe(`Bearer ${ada}`);
    for (const step of steps) change(step);
    await requests[0].answer(200, {});
    await waitFor(() => expect(requests).toHaveLength(2));
    return { run, second: requests[1] };
  }

  it('uses the renewed token for the rest', async () => {
    const { run, second } = await runAcross([
      { ...addresses, token: adaRenewed },
    ]);
    expect(second.authorization).toBe(`Bearer ${adaRenewed}`);
    await second.answer(200, {});
    await expect(run).resolves.toBeUndefined();
  });

  it.each<[string, SignIn[]]>([
    ['the person signed out', [signedOut]],
    ['another person signed in after that', [signedOut, otherPerson]],
    ['another person took over at once', [otherPerson]],
    ['the same person signed in again', [signedOut, signedIn]],
    [
      'the addresses changed and the person signed out',
      [{ ...otherAddresses, token: ada }, { ...otherAddresses }],
    ],
  ])('sends no token for the rest when %s', async (_name, steps) => {
    const { run, second } = await runAcross(steps);
    expect(second.authorization).toBeUndefined();
    // The run reports the refusal of the service to its caller.
    const refused = expect(run).rejects.toEqual({ message: 'Not signed in' });
    await second.answer(401, { message: 'Not signed in' });
    await refused;
  });

  it('ends at the address and with the token it had there', async () => {
    const { run, second } = await runAcross([
      { ...otherAddresses, token: ada },
      { ...otherAddresses, token: adaRenewed },
    ]);
    expect(second.url).toBe(`${addresses.rangeUrl}/v1/cmi5/auMapping/unit`);
    expect(second.authorization).toBe(`Bearer ${ada}`);
    await second.answer(200, {});
    await expect(run).resolves.toBeUndefined();
  });

  it('sends no token of the next person when it began signed out', async () => {
    const change = mount(signedOut, <Calls />);
    const run = api.createAuMapping('unit', 'scenario');
    await waitFor(() => expect(requests).toHaveLength(1));
    change(signedIn);
    await requests[0].answer(200, {});
    await waitFor(() => expect(requests).toHaveLength(2));
    expect(requests[1].authorization).toBeUndefined();
    const refused = expect(run).rejects.toEqual({ message: 'Not signed in' });
    await requests[1].answer(401, { message: 'Not signed in' });
    await refused;
  });
});

describe('Lists when the sign-in changes', () => {
  const lists: [string, JSX.Element][] = [
    ['scenarios', <ScenarioList />],
    ['questions', <QuestionList />],
  ];
  const strangers: [string, SignIn][] = [
    ['the person signed out', signedOut],
    ['another person signed in', otherPerson],
    ['the addresses changed', { ...otherAddresses, token: ada }],
  ];
  const cases = lists.flatMap(([kind, list]) =>
    strangers.map(([name, after]) => ({ kind, list, name, after })),
  );

  it.each(cases)(
    'hides the $kind that were shown once $name',
    async ({ list, after }) => {
      const change = mount(signedIn, list);
      await requests[0].answer(200, page(['Private entry']));
      expect(await screen.findByText('Private entry')).toBeInTheDocument();

      change(after);

      expect(screen.queryByText('Private entry')).toBeNull();
      await waitFor(() => expect(requests).toHaveLength(2));
      await last().answer(200, page(['New entry']));
      expect(await screen.findByText('New entry')).toBeInTheDocument();
      expect(screen.queryByText('Private entry')).toBeNull();
    },
  );

  it.each(cases)(
    'does not bring the $kind back when the list opens after $name',
    async ({ list, after }) => {
      const change = mount(signedIn, list);
      await requests[0].answer(200, page(['Private entry']));
      expect(await screen.findByText('Private entry')).toBeInTheDocument();
      change(signedIn, <Slide />);
      change(after, <Slide />);
      change(after);

      expect(screen.queryByText('Private entry')).toBeNull();
      await waitFor(() => expect(requests).toHaveLength(2));
      await last().answer(200, page(['New entry']));
      expect(await screen.findByText('New entry')).toBeInTheDocument();
      expect(screen.queryByText('Private entry')).toBeNull();
    },
  );

  it.each(lists)(
    'hides %s that stay while a page loads',
    async (_kind, list) => {
      const change = mount(signedIn, list);
      await requests[0].answer(200, page(['Private entry'], 2));
      fireEvent.click(await screen.findByLabelText('Show Next Page'));
      await waitFor(() => expect(requests).toHaveLength(2));
      // The first page stays on screen until the second one is there.
      expect(screen.getByText('Private entry')).toBeInTheDocument();

      change(otherPerson);

      expect(screen.queryByText('Private entry')).toBeNull();
      await waitFor(() => expect(requests).toHaveLength(3));
      await requests[1].answer(200, page(['Late entry'], 2));
      await requests[2].answer(200, page(['New entry'], 2));
      expect(await screen.findByText('New entry')).toBeInTheDocument();
      expect(screen.queryByText('Late entry')).toBeNull();
    },
  );

  it('ignores a late answer to the last person', async () => {
    const change = mount(signedIn, <ScenarioList />);
    await waitFor(() => expect(requests).toHaveLength(1));
    change(otherPerson);
    await waitFor(() => expect(requests).toHaveLength(2));

    await requests[0].answer(200, page(['Private entry']));
    expect(screen.queryByText('Private entry')).toBeNull();

    await requests[1].answer(200, page(['New entry']));
    expect(await screen.findByText('New entry')).toBeInTheDocument();
  });

  it('stays as it is through a renewal and loads nothing again', async () => {
    const change = mount(signedIn, <ScenarioList />);
    await requests[0].answer(200, page(['First page'], 2));
    fireEvent.click(await screen.findByLabelText('Show Next Page'));
    await waitFor(() => expect(requests).toHaveLength(2));
    await requests[1].answer(200, page(['Second page'], 2));
    expect(await screen.findByText('Second page')).toBeInTheDocument();

    change({ ...addresses, token: adaRenewed });

    expect(screen.getByText('Second page')).toBeInTheDocument();
    expect(screen.getByText('2 / 2')).toBeInTheDocument();
    expect(requests).toHaveLength(2);
  });

  it('loads the questions again after a delete by the new person', async () => {
    let remove: (uuid: string) => Promise<void> = async () => undefined;
    const Delete = () => {
      remove = useQuizBankApi().deleteQuestion;
      return null;
    };
    const change = mount(
      signedIn,
      <>
        <QuestionList />
        <Delete />
      </>,
    );
    await requests[0].answer(200, page(['Old entry']));
    change(otherPerson);
    await waitFor(() => expect(requests).toHaveLength(2));
    await last().answer(200, page(['Entry to delete']));
    await screen.findByText('Entry to delete');

    const removed = remove('Entry to delete');
    await waitFor(() => expect(last().method).toBe('DELETE'));
    await last().answer(204, undefined);
    await waitFor(() => expect(requests).toHaveLength(4));
    await last().answer(200, page(['Kept entry']));
    await removed;
    expect(await screen.findByText('Kept entry')).toBeInTheDocument();
    expect(screen.queryByText('Entry to delete')).toBeNull();
  });
});

test('Add includes each selected question once in selection order across pages', async () => {
  const choices: string[][] = [];
  render(
    <DynamicModal
      open
      multiSelect
      itemLabel="question"
      onClose={() => undefined}
      onSelect={(values) => choices.push(values)}
      fetchItems={(_query, _limit, offset) => ({
        body: {
          data: offset ? ['Third'] : ['First', 'Second'],
          totalCount: 3,
          totalPages: 2,
        },
        isPending: false,
        error: null,
      })}
      getItemId={(item: string) => item}
      renderItem={(item) => <span>{item}</span>}
    />,
  );

  await userEvent.click(screen.getByText('Second'));
  await userEvent.click(screen.getByRole('button', { name: 'Show Next Page' }));
  await userEvent.click(screen.getByText('Third'));
  await userEvent.click(
    screen.getByRole('button', { name: 'Show First Page' }),
  );
  await userEvent.click(screen.getByText('First'));
  await userEvent.click(screen.getByText('Second'));
  await userEvent.click(screen.getByText('Second'));
  await userEvent.click(
    screen.getByRole('button', { name: 'Add 3 questions' }),
  );
  expect(choices).toEqual([['Third', 'First', 'Second']]);
});
