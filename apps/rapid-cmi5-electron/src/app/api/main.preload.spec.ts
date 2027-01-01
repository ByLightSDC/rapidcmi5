import { EventEmitter } from 'events';

// The preload script runs as it is. Electron's two ends are made here: what it
// gives to the page, and what it sends to the main process.

const mockPage: Record<string, unknown> = {};
const mockSent = jest.fn();
const mockHeard = new EventEmitter();
const number = 7;

jest.mock('electron', () => ({
  contextBridge: {
    exposeInMainWorld: (name: string, api: unknown) => (mockPage[name] = api),
  },
  ipcRenderer: {
    sendSync: () => number,
    send: (...args: unknown[]) => mockSent(...args),
    invoke: async (...args: unknown[]) => mockSent(...args),
    on: (channel: string, run: () => void) => mockHeard.on(channel, run),
    removeListener: (channel: string, run: () => void) =>
      mockHeard.removeListener(channel, run),
  },
}));

interface Events {
  on(channel: string, handler: (data: unknown) => void): () => void;
  send(channel: string, data: unknown): void;
}
const events = () => mockPage['electronEvents'] as Events;
const tasks = [
  'slide:readCurrent',
  'slide:suggest',
  'slide:read',
  'course:outline',
  'lesson:draft',
];

beforeAll(async () => {
  await import('./main.preload');
});
beforeEach(() => mockSent.mockClear());

test.each(tasks)('the page hears %s and answers with its number', (task) => {
  const heard = jest.fn();
  const stop = events().on(task, heard);
  mockHeard.emit(task, {}, { requestId: 'one' });
  stop();
  mockHeard.emit(task, {}, { requestId: 'two' });
  events().send(`${task}:done`, { ok: true });

  expect(heard.mock.calls).toEqual([[{ requestId: 'one' }]]);
  expect(mockSent.mock.calls).toEqual([[`${task}:done`, number, { ok: true }]]);
});

test.each([
  'fs:readFile',
  'quit',
  'course:saveCourse',
  'slide:suggest:done',
  '__proto__',
])('the page cannot listen to %s', (channel) => {
  expect(() => events().on(channel, jest.fn())).toThrow(
    `The app has no event "${channel}".`,
  );
  expect(mockHeard.listenerCount(channel)).toBe(0);
});

test.each([
  'quit',
  'renderer:own',
  'course:saveCourse:done',
  'slide:suggest',
  '__proto__',
])('the page cannot send %s', (channel) => {
  expect(() => events().send(channel, {})).toThrow(
    `The app has no event "${channel}".`,
  );
  expect(mockSent).not.toHaveBeenCalled();
});

/** Every call that the page can make in a group, with nothing given to it. */
const calls = (group: string) =>
  Object.entries(mockPage[group] as Record<string, () => Promise<unknown>>);

test('every setting is asked for with the number of the page', async () => {
  for (const [, call] of calls('userSettingsApi')) await call();

  expect(mockSent.mock.calls.length).toBeGreaterThan(10);
  for (const [channel, sentNumber] of mockSent.mock.calls) {
    expect(channel).toMatch(/^userSettingsApi:/);
    expect(sentNumber).toBe(number);
  }
});

test('the page can ask for a list of files that has to be complete', async () => {
  const { getFolderStructure } = Object.fromEntries(calls('fsApi')) as Record<
    string,
    (...args: unknown[]) => Promise<unknown>
  >;
  await getFolderStructure('/project', '', false, true);

  expect(mockSent.mock.calls).toEqual([
    ['fs:getFolderStructure', number, '/project', '', false, true],
  ]);
});

test('the window receives a missing file code when a read fails', async () => {
  const { fsApi } = await import('./main.preload');
  mockSent.mockResolvedValueOnce({
    status: 'fileError',
    code: 'ENOENT',
    message: 'Could not read (ENOENT).',
  });
  await expect(fsApi.readFile('repo/note.md')).rejects.toMatchObject({
    code: 'ENOENT',
  });
});
