import {
  ipcMain,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
  type WebContents,
} from 'electron';
import {
  GitRefusedError,
  type RefusedCall,
} from '@rapid-cmi5/react-editor/pull-rules';
import { ownerChannel } from './constants';

// Only the page that the app's own window shows now may work on the project
// files and the settings, send requests, start programs and answer an
// assistant. Each page asks for a number before its own code runs, and sends
// it with every call. Asking is what retires the page before it, because a new
// page asks and a navigation that is cancelled leaves the old page in use.

interface OwnWindow {
  contents: WebContents;
  /** Whether an address is the app's own page. */
  isAppPage: (url: string) => boolean;
}

let ownWindow: OwnWindow | null = null;
let lastNumber = 0;
let owner: number | null = null;

/** The page a message came from, or null when it is not the page of the app's own window. */
function pageOf({ sender, senderFrame }: IpcMainEvent | IpcMainInvokeEvent) {
  const isPage = sender === ownWindow?.contents && senderFrame?.parent === null;
  return isPage ? senderFrame : null;
}

/** Makes a window the one whose page works on the project files, until its page crashes or it is closed. */
export function setOwnWindow(
  contents: WebContents,
  isAppPage: OwnWindow['isAppPage'],
) {
  ownWindow = { contents, isAppPage };
  owner = null;
  contents.on('render-process-gone', () => {
    if (ownWindow?.contents === contents) owner = null;
  });
  contents.on('destroyed', () => {
    if (ownWindow?.contents !== contents) return;
    ownWindow = null;
    owner = null;
  });
}

/** The number of a page that asks for one, or null when it may not work on the files. */
function giveNumber(event: IpcMainEvent): number | null {
  const page = pageOf(event);
  if (!page) return null;
  // The page before this one is gone, even when this one gets no number.
  owner = ownWindow?.isAppPage(page.url) ? ++lastNumber : null;
  return owner;
}

ipcMain.on(ownerChannel, (event) => {
  // Electron answers the page as soon as the value is set.
  event.returnValue = giveNumber(event);
});

/** Whether a message comes from the page in use, by the number it was sent with. */
const isPageInUse = (
  event: IpcMainEvent | IpcMainInvokeEvent,
  number: unknown,
) => pageOf(event) !== null && owner !== null && number === owner;

/**
 * Hears an event of the page in use. The page's number comes first, as in a
 * call, and an event of any other page is left out.
 * @returns What stops listening.
 */
export function onOwned(channel: string, run: (data: unknown) => void) {
  const listener = (event: IpcMainEvent, number: unknown, data: unknown) => {
    if (isPageInUse(event, number)) run(data);
  };
  ipcMain.on(channel, listener);
  return () => {
    ipcMain.removeListener(channel, listener);
  };
}

/**
 * Handles a call of the window that only the page in use may make. The page's
 * number comes first. A refusal is returned as data, so that the window knows
 * the reason and not only its text.
 */
export function handleOwned<Args extends unknown[]>(
  channel: string,
  run: (event: IpcMainInvokeEvent, ...args: Args) => unknown,
) {
  ipcMain.handle(channel, async (event, number: unknown, ...args: Args) => {
    if (!isPageInUse(event, number))
      throw new Error(
        'This page of the app is no longer in use, so the app did not do what it asked for.',
      );
    try {
      return await run(event, ...args);
    } catch (error) {
      if (!(error instanceof GitRefusedError)) throw error;
      const { reason, file } = error;
      const refused: RefusedCall = { status: 'refused', reason, file };
      return refused;
    }
  });
}
