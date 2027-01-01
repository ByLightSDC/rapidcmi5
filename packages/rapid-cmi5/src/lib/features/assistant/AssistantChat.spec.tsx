import '@testing-library/jest-dom';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AppNotificationsProvider } from '@rapid-cmi5/ui';
import { AssistantChat, type AssistantChatProps } from './AssistantChat';
import { LessonNotices } from './LessonNotices';
import type { ChatEdit } from './chatTurns';
import { bothAssistants, fakeAssistants } from './test/fakeAssistants';

// The test preset replaces the parser of Markdown. The answers have a spec of their own.
jest.mock('./AnswerText', () => ({
  AnswerText: ({ text }: { text: string }) => <p>{text}</p>,
}));

const slide = { mark: 1, key: 'packets' };

function page(
  props: Partial<AssistantChatProps>,
  api: AssistantChatProps['api'],
) {
  return (
    <AppNotificationsProvider>
      <AssistantChat
        api={api}
        isOpen
        slide={slide}
        edit={null}
        onShowEdit={() => undefined}
        {...props}
      />
    </AppNotificationsProvider>
  );
}

async function open(
  props: Partial<AssistantChatProps> = {},
  { api, fake } = fakeAssistants(),
) {
  const user = userEvent.setup();
  const { rerender, unmount } = render(page(props, api));
  const tell: typeof fake.tell = (...told) => act(() => fake.tell(...told));
  await act(async () => undefined);
  return {
    user,
    fake,
    tell,
    unmount,
    change: (next: Partial<AssistantChatProps>) =>
      rerender(page({ ...props, ...next }, api)),
    ask: async (text: string) => {
      await user.type(box(), `${text}{Enter}`);
    },
    sent: () => fake.calls.filter(([call]) => call === 'send'),
  };
}

const box = () => screen.getByRole('textbox', { name: 'Message' });
const log = () => screen.getByRole('log', { name: 'Conversation' });
const button = (name: string) => screen.getByRole('button', { name });

beforeEach(() => {
  localStorage.clear();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

it('starts with the first message and goes on in the same conversation', async () => {
  const { user, fake, tell, ask, sent } = await open();
  expect(fake.calls).toEqual([]);

  await ask('Make the intro shorter');
  expect(box()).toHaveValue('');
  expect(log()).toHaveTextContent('Make the intro shorter');
  tell({ type: 'tool', label: 'Reading this slide' });
  expect(log()).toHaveTextContent('Reading this slide');
  tell({ type: 'text', text: 'It is one' });
  tell({ type: 'text', text: ' sentence now.' });
  expect(screen.getByRole('status')).toBeEmptyDOMElement();
  // Enter waits with the next message until the answer is complete.
  await ask('Shorter');
  expect(sent()).toHaveLength(1);
  tell({ type: 'finished' });

  expect(screen.getByRole('status')).toHaveTextContent(
    'It is one sentence now.',
  );
  expect(screen.getByText('Reading this slide')).not.toBeVisible();
  await user.click(screen.getByRole('button', { name: /^Worked for/ }));
  expect(screen.getByText('Reading this slide')).toBeVisible();

  await user.type(box(), '{Enter}');
  expect(fake.calls).toEqual([
    ['start', 'claude'],
    ['send', 'conversation-1', { text: 'Make the intro shorter' }],
    ['send', 'conversation-1', { text: 'Shorter' }],
  ]);
});

it('stops an answer, keeps its text and goes on', async () => {
  const { user, fake, tell, ask } = await open();
  await ask('Explain routers');
  tell({ type: 'text', text: 'A router' });
  await user.click(button('Stop'));
  tell({ type: 'text', text: ' connects networks.' });

  expect(fake.calls).toContainEqual(['stop', 'conversation-1']);
  expect(log()).toHaveTextContent(/A router.*Stopped/);
  expect(log()).not.toHaveTextContent('connects');
  expect(box()).toHaveFocus();

  await ask('And switches?');
  tell({ type: 'text', text: 'late' }, { answer: 'answer-1' });
  tell({ type: 'text', text: 'A switch' });
  expect(log()).toHaveTextContent('A switch');
  expect(log()).not.toHaveTextContent('late');
});

it('ends an assistant that is stopped while it starts', async () => {
  const assistants = fakeAssistants();
  let start = () => undefined as void;
  const started = new Promise<void>((resolve) => (start = resolve));
  const { api } = assistants;
  const startNow = api.start;
  api.start = async (assistant) => {
    await started;
    return startNow(assistant);
  };
  const { user, fake, ask } = await open({}, assistants);
  await ask('Explain routers');
  await user.click(button('Stop'));
  expect(fake.calls).toEqual([['end', undefined]]);
  await act(async () => start());
  expect(fake.calls).toContainEqual(['end', 'conversation-1']);
  expect(fake.calls.some(([call]) => call === 'send')).toBe(false);
});

it('asks again after a failure, with the same message', async () => {
  const { user, fake, tell, ask } = await open();
  fake.refusal = {
    status: 'failed',
    problem: { kind: 'notSignedIn', message: 'Claude is not signed in.' },
  };
  await ask('Write a quiz');
  expect(log()).toHaveTextContent(/Write a quiz.*Claude is not signed in\./);
  expect(screen.getByRole('status')).toHaveTextContent('not signed in');

  await user.click(button('Try again'));
  const until = new Date();
  until.setHours(15, 0);
  tell({
    type: 'failed',
    isOver: false,
    problem: {
      kind: 'limitReached',
      message: 'Your limit is reached.',
      until: until.toISOString(),
    },
  });
  expect(log()).toHaveTextContent(/It is free again at (3:00.PM|15:00)\./);
  await user.click(button('Try again'));
  // Only a new conversation sees that the author has signed in.
  tell({
    type: 'failed',
    isOver: true,
    problem: { kind: 'notSignedIn', message: 'Claude is not signed in.' },
  });
  await user.click(button('Try again'));
  expect(fake.calls).toEqual([
    ['start', 'claude'],
    ['start', 'claude'],
    ['send', 'conversation-1', { text: 'Write a quiz' }],
    ['send', 'conversation-1', { text: 'Write a quiz' }],
    ['start', 'claude'],
    ['send', 'conversation-2', { text: 'Write a quiz' }],
  ]);
  expect(screen.getAllByText('Write a quiz')).toHaveLength(1);
});

it.each([
  ['notSignedIn', true],
  ['limitReached', false],
] as const)(
  'asks the other assistant the same after %s',
  async (kind, isOver) => {
    localStorage.setItem('assistantChat.assistant', 'codex');
    const { user, fake, tell, ask } = await open();
    await ask('Explain routers');
    tell({ type: 'text', text: 'A router' });
    tell({ type: 'finished' });
    await ask('Write a quiz');
    const problem = { kind, message: 'Codex cannot answer.' };
    if (kind === 'limitReached')
      tell({ type: 'text', text: 'You have hit your usage limit.' });
    tell({ type: 'failed', isOver, problem });
    expect(log()).toHaveTextContent(problem.message);
    expect(log()).not.toHaveTextContent('You have hit your usage limit.');
    await user.click(button('Use Claude'));

    expect(fake.calls.slice(-2)).toEqual([
      ['start', 'claude'],
      ['send', 'conversation-2', { text: 'Write a quiz' }],
    ]);
    expect(fake.calls.some(([call]) => call === 'end')).toBe(!isOver);
    // Claude does not know what was said to Codex.
    expect(log()).toHaveTextContent(/^Write a quiz/);
    expect(box()).toHaveValue('');
    expect(box()).toHaveFocus();
    expect(button('Assistant: Claude')).toBeInTheDocument();
    expect(localStorage.getItem('assistantChat.assistant')).toBe('claude');
  },
);

it.each([
  ['for another failure', 'other', undefined],
  ['that is not installed', 'limitReached', 'notInstalled'],
] as const)(
  'does not offer the other assistant %s',
  async (_when, kind, missing) => {
    const [claude, codex] = bothAssistants;
    const problem = missing && { kind: missing, message: 'Not installed.' };
    const { tell, ask } = await open(
      {},
      fakeAssistants([claude, { ...codex, problem }]),
    );
    await ask('Write a quiz');
    tell({ type: 'failed', isOver: false, problem: { kind, message: 'No.' } });
    expect(button('Try again')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Use Codex' })).toBeNull();
  },
);

it('puts a message without an answer back when only a new chat can go on', async () => {
  const { user, fake, tell, ask, sent } = await open();
  await ask('Explain routers');
  tell({ type: 'text', text: 'A router' });
  tell({ type: 'finished' });
  await ask('Write a quiz');
  tell({
    type: 'failed',
    isOver: true,
    problem: { kind: 'connectionLost', message: 'The connection ended.' },
  });
  await ask('Please');
  expect(sent()).toHaveLength(2);

  // One is always at the top, and one stands below the problem.
  await user.click(screen.getAllByRole('button', { name: 'New chat' })[1]);
  expect(box()).toHaveValue('Write a quiz\n\nPlease');
  expect(box()).toHaveFocus();
  await user.type(box(), '{Enter}');
  expect(fake.calls.slice(-2).map(([call]) => call)).toEqual(['start', 'send']);
});

/** What a call of the connection waits for. */
function hold<T>() {
  let give: (value: T) => void = () => undefined;
  let refuse: (error: Error) => void = () => undefined;
  const wait = new Promise<T>((resolve, reject) => {
    give = resolve;
    refuse = reject;
  });
  return { wait, give, refuse };
}
const lost = {
  type: 'failed',
  isOver: true,
  problem: { kind: 'connectionLost', message: 'The connection ended.' },
} as const;

it.each([
  ['between two answers', () => undefined, false],
  [
    'while a message is on its way',
    (send: ReturnType<typeof hold<string>>) => send.refuse(new Error('Over.')),
    true,
  ],
  [
    'just before a message gets its ID',
    (send: ReturnType<typeof hold<string>>) => send.give('answer-2'),
    true,
  ],
])('tells that the connection ended %s', async (_when, settle, isAsking) => {
  const { api, fake } = fakeAssistants();
  const { tell, ask } = await open({}, { api, fake });
  await ask('Explain routers');
  tell({ type: 'finished' });
  const send = hold<string>();
  api.send = () => send.wait;
  if (isAsking) await ask('Write a quiz');
  tell(lost, { answer: '' });
  await act(async () => settle(send));
  expect(log()).toHaveTextContent('The connection ended.');
  expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
});

it('keeps a message that could not be sent', async () => {
  const { api, fake } = fakeAssistants();
  api.send = () => Promise.reject(new Error('Refused.'));
  const { user, ask } = await open({}, { api, fake });
  await ask('Write a quiz');
  expect(log()).toHaveTextContent('The message could not be sent.');
  await user.click(button('New chat'));
  expect(box()).toHaveValue('Write a quiz');
});

it('shows what comes before the ID of an answer, also after a stop', async () => {
  const { api, fake } = fakeAssistants();
  const { user, tell, ask } = await open({}, { api, fake });
  await ask('Explain routers');
  tell({ type: 'finished' });
  const [stopped, next] = [hold<string>(), hold<string>()];
  const sends = [stopped, next];
  api.send = async () => sends.shift()?.wait ?? '';
  await ask('Write a quiz');
  await user.click(button('Stop'));
  await ask('Explain switches');
  await act(async () => stopped.give('answer-2'));
  tell({ type: 'text', text: 'A switch' }, { answer: 'answer-3' });
  tell({ type: 'finished' }, { answer: 'answer-3' });
  await act(async () => next.give('answer-3'));
  expect(log()).toHaveTextContent('A switch');
  expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
});

it('ends the next question too when an answer does not stop', async () => {
  const { api, fake } = fakeAssistants();
  const stop = hold<void>();
  api.stop = () => stop.wait;
  const { user, ask } = await open({}, { api, fake });
  await ask('Explain routers');
  await user.click(button('Stop'));
  await ask('Write a quiz');
  await act(async () => stop.refuse(new Error('Refused.')));
  expect(log()).toHaveTextContent(/Write a quiz.*this chat has ended/);
  expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
});

it('gives the selected text back with a message that has no answer', async () => {
  const field = document.createElement('div');
  field.innerHTML =
    '<div data-slide-mark="1"><p contenteditable="true">A packet</p></div>';
  document.body.append(field);
  const { user, ask, sent } = await open();
  act(() => {
    document.getSelection()?.selectAllChildren(field);
    document
      .getSelection()
      ?.setBaseAndExtent(
        field.querySelector('p') ?? field,
        0,
        field.querySelector('p') ?? field,
        1,
      );
    document.dispatchEvent(new Event('selectionchange'));
  });
  await ask('Fix this');
  expect(screen.getByText('This slide')).toBeInTheDocument();
  await user.click(button('New chat'));
  await user.type(box(), '{Enter}');
  const message = { text: 'Fix this', selection: 'A packet' };
  expect(sent().map(([, , one]) => one)).toEqual([message, message]);
  field.remove();
});

it.each([
  [
    'a new chat',
    async (user: ReturnType<typeof userEvent.setup>) =>
      user.click(button('New chat')),
  ],
  [
    'another assistant',
    async (user: ReturnType<typeof userEvent.setup>) => {
      await user.click(button('Assistant: Claude'));
      await user.click(screen.getByRole('menuitemradio', { name: 'Codex' }));
    },
  ],
])('ends the conversation with %s', async (_name, leave) => {
  const { user, fake, tell, ask, unmount } = await open();
  await ask('Explain routers');
  await leave(user);
  expect(fake.calls[fake.calls.length - 1]).toEqual(['end', 'conversation-1']);
  tell({ type: 'text', text: 'late' });
  expect(log()).toHaveTextContent('What should we work on?');
  expect(box()).toHaveValue('Explain routers');

  await ask(' and switches');
  tell({ type: 'text', text: 'late' }, { conversation: 'conversation-1' });
  expect(log()).not.toHaveTextContent('late');
  unmount();
  expect(fake.calls[fake.calls.length - 1]).toEqual(['end', 'conversation-2']);
});

it('remembers the last used assistant', async () => {
  localStorage.setItem('assistantChat.assistant', 'codex');
  const { user, fake } = await open();
  expect(log()).toHaveTextContent(
    'What you ask and the slides it reads go to Codex.',
  );
  await user.click(button('Check this lesson for mistakes'));
  expect(fake.calls[0]).toEqual(['start', 'codex']);
});

it('follows the end, unless the author reads further up', async () => {
  const { tell, ask } = await open();
  const size = { scrollHeight: 500, clientHeight: 200 };
  for (const name of ['scrollHeight', 'clientHeight'] as const)
    Object.defineProperty(log(), name, { get: () => size[name] });
  await ask('Explain routers');
  size.scrollHeight = 900;
  tell({ type: 'text', text: 'A router' });
  expect(log().scrollTop).toBe(900);

  log().scrollTop = 100;
  log().dispatchEvent(new Event('scroll', { bubbles: true }));
  size.scrollHeight = 1200;
  tell({ type: 'text', text: ' connects networks.' });
  expect(log().scrollTop).toBe(100);
});

it.each([
  ['before', true],
  ['after', false],
])(
  'tells what became of each edit that shows %s its event',
  async (_when, isFirst) => {
    const edit = (suggestion: string, state: ChatEdit['state']): ChatEdit => ({
      suggestion,
      state,
      slideKey: slide.key,
    });
    const onShowEdit = jest.fn();
    // This one is from AI Tools or from an earlier chat.
    const before = edit('zero', 'applied');
    const { user, tell, ask, change, sent } = await open({
      onShowEdit,
      edit: before,
    });
    const suggest = async (id: string) => {
      await ask('Shorter');
      if (isFirst) change({ edit: edit(id, 'waiting') });
      tell({ type: 'suggestion', slide: 'Slide 1', revision: id });
      if (!isFirst) change({ edit: edit(id, 'waiting') });
      tell({ type: 'finished' });
    };
    const rows = () =>
      screen
        .queryAllByText(/^Suggested change/)
        .map((row) => row.nextSibling?.textContent);

    await suggest('one');
    expect(rows()).toEqual(['Show']);
    await user.click(screen.getByText('Show'));
    expect(onShowEdit).toHaveBeenCalled();
    change({ edit: edit('one', 'elsewhere') });
    expect(rows()).toEqual(['Show']);
    change({ edit: edit('one', 'stale') });
    // The first slide of another course can have the same title.
    change({
      edit: edit('one', 'stale'),
      slide: { mark: 2, key: 'maps' },
    });
    expect(log()).toHaveTextContent('“Slide 1” changed after that');
    expect(screen.queryByRole('button', { name: 'Suggest again' })).toBeNull();
    change({ edit: edit('one', 'stale') });
    expect(log()).toHaveTextContent('This slide changed after that');
    await user.click(button('Suggest again'));
    expect(sent()).toHaveLength(2);
    tell({ type: 'finished' });

    await suggest('two');
    await suggest('three');
    change({ edit: edit('three', 'applied') });
    await suggest('four');
    change({ edit: null });
    expect(rows()).toEqual(['Replaced', 'Replaced', 'Applied', 'Declined']);
  },
);

it('looks again when no assistant is installed', async () => {
  const problem = { kind: 'notInstalled' as const, message: 'Not installed.' };
  const { user, fake } = await open(
    {},
    fakeAssistants([{ id: 'claude', name: 'Claude', problem }]),
  );
  expect(log()).toHaveTextContent('No assistant found');
  expect(screen.queryByRole('textbox')).toBeNull();
  fake.found = [{ id: 'claude', name: 'Claude' }];
  await user.click(button('Check again'));
  await waitFor(() => expect(box()).toHaveFocus());
});

it('keeps the newest look for assistants when an older one ends last', async () => {
  const { api, fake } = fakeAssistants();
  const [older, newer] = [hold<typeof fake.found>(), hold<typeof fake.found>()];
  const looks = [older, newer];
  api.list = async () => looks.shift()?.wait ?? [];
  const { change } = await open({}, { api, fake });
  change({ isOpen: false });
  change({ isOpen: true });
  await act(async () => newer.give(fake.found));
  await act(async () => older.give([]));
  expect(log()).not.toHaveTextContent('No assistant found');
  expect(box()).toBeInTheDocument();
});

it('offers to look at the course while no slide is open', async () => {
  await open({ slide: undefined });
  expect(screen.getByText('This course')).toBeInTheDocument();
  expect(button('Check the course for mistakes')).toBeInTheDocument();
});

it('waits for a topic and sends the chosen length with the lesson request', async () => {
  const { user, sent } = await open();
  await user.click(button('Write a lesson'));
  expect(box()).toHaveFocus();
  expect(box()).toHaveValue('Build a lesson on ');
  await user.click(button('Assistant: Claude'));
  await user.click(screen.getByRole('menuitemradio', { name: 'Codex' }));
  await user.click(box());
  await user.keyboard('rain for gardeners{Enter}');
  expect(sent()).toHaveLength(0);
  await user.click(button('About 20 minutes'));
  expect(sent()).toHaveLength(1);
  expect(JSON.stringify(sent())).toContain('rain for gardeners');
  expect(JSON.stringify(sent())).toContain('About 20 minutes');
});

it('names the lesson beside a check and links to the kept slide after Apply', async () => {
  const user = userEvent.setup();
  const showApplied = jest.fn();
  const lessonName = 'How DNS finds the server';
  const { container } = render(
    <LessonNotices
      lessonName={lessonName}
      reviews={{ 2: { verify: 'The resolver uses a local cache.' } }}
      kept={[0, 2]}
      omitted={[1]}
      applied={{
        auName: lessonName,
        dirPath: 'dns',
        slides: [
          { slideTitle: 'First', filepath: 'dns/first.md' },
          { slideTitle: 'Cache', filepath: 'dns/cache.md' },
        ],
      }}
      show={jest.fn()}
      showApplied={showApplied}
    />,
  );
  expect(container).toHaveTextContent(
    'Please check slide 2 of How DNS finds the server.',
  );
  await user.click(screen.getByRole('button', { name: 'slide 2' }));
  expect(showApplied).toHaveBeenCalledWith('dns/cache.md');
});
