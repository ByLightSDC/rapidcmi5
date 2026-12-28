import type { BrowserWindow, WebContents } from 'electron';
import { EventEmitter } from 'events';
import { ownerChannel } from '../../constants';
import type { setOwnWindow as SetOwnWindow } from '../../rendererOwner';
import type { requestFromRenderer as RequestFromRenderer } from './rendererBridge';

// The messages of the page arrive as Electron delivers them. Only the pages
// are made here.

const mockMessages = new EventEmitter();
jest.mock('electron', () => ({
  ipcMain: {
    handle: jest.fn(),
    on: (channel: string, run: () => void) => mockMessages.on(channel, run),
    removeListener: (channel: string, run: () => void) =>
      mockMessages.removeListener(channel, run),
  },
}));

const reply = 'slide:readCurrent:done';

/** A window whose page remembers what it was asked. */
function openWindow() {
  const asked: { requestId: string }[] = [];
  const contents = Object.assign(new EventEmitter(), {
    send: (_channel: string, payload: { requestId: string }) =>
      asked.push(payload),
  });
  // The bridge and the check of the page use only these members of a window.
  const sender = contents as unknown as WebContents;
  return { asked, sender, window: { webContents: sender } as BrowserWindow };
}
let own: ReturnType<typeof openWindow>;
let setOwnWindow: typeof SetOwnWindow;
let requestFromRenderer: typeof RequestFromRenderer;

const from = (sender: WebContents, parent: object | null = null) => ({
  sender,
  senderFrame: { url: 'http://localhost:4200/', parent },
});

/** What a page gets when it asks for its number, as its preload does. */
function ask(): unknown {
  const event = { ...from(own.sender), returnValue: undefined };
  mockMessages.emit(ownerChannel, event);
  return event.returnValue;
}

const read = () =>
  requestFromRenderer(own.window, {
    sendChannel: 'slide:readCurrent',
    replyChannel: reply,
    timeoutMs: 50,
  });

const answer = (text: string) => ({ ...own.asked[0], ok: true, text });

beforeAll(async () => {
  // Loading these registers the channel of the number, which needs the emitter above.
  ({ setOwnWindow } = await import('../../rendererOwner'));
  ({ requestFromRenderer } = await import('./rendererBridge'));
});

beforeEach(() => {
  own = openWindow();
  setOwnWindow(own.sender, () => true);
});

test('the page in use answers an assistant', async () => {
  const number = ask();
  const result = read();
  mockMessages.emit(reply, from(own.sender), number, answer('slide'));

  await expect(result).resolves.toMatchObject({ text: 'slide' });
  expect(mockMessages.listenerCount(reply)).toBe(0);
});

test('only the page in use answers an assistant', async () => {
  const before = ask();
  const number = ask();
  const result = read();
  const other = openWindow().sender;
  mockMessages.emit(reply, from(own.sender), before, answer('old page'));
  mockMessages.emit(reply, from(own.sender), undefined, answer('no number'));
  mockMessages.emit(reply, from(own.sender, {}), number, answer('a frame'));
  mockMessages.emit(reply, from(other), number, answer('other window'));
  mockMessages.emit(reply, from(own.sender), number, null);
  mockMessages.emit(reply, from(own.sender), number, answer('own page'));

  await expect(result).resolves.toMatchObject({ text: 'own page' });
});

test('an assistant stops waiting when no page answers', async () => {
  ask();

  await expect(read()).rejects.toThrow(`Timed out waiting for ${reply}`);
  expect(mockMessages.listenerCount(reply)).toBe(0);
});
