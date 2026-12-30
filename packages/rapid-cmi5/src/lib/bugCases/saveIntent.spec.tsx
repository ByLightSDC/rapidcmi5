import { useContext } from 'react';
import { Provider } from 'react-redux';
import { ThemeProvider } from '@mui/material';
import { configureStore } from '@reduxjs/toolkit';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { NotificationsProvider } from '@toolpad/core';
import { commonAppReducer, lightTheme } from '@rapid-cmi5/ui';
import * as git from 'isomorphic-git';
import { createFsFromVolume, Volume } from 'memfs';

import courseBuilder, {
  changeViewMode,
  saveSlideContent,
  updateDirtyDisplay,
} from '../state/store/courseBuilderReducer';
import repoManager from '../state/store/repoManagerReducer';
import { fsType } from '../services/storage/repository';
import { ViewModeEnum } from '../state/dialogs/CourseBuilderTypes';
import { useRC5Prompts } from '../state/dialogs/useRC5Prompts';
import { GitContext, GitContextProvider } from '../state/session/GitContext';
import { BrowserStore } from '../services/storage/browserStore';
import { createNewFsInstance } from '../services/storage/gitFsInstance';
import { projectsOn } from '../services/storage/test/browserProjects';
import { getGitDirectory } from '../services/git/gitMetadata';
import { GitOperations } from '../services/git/gitOperations';
import { createNewCourseInFs } from '../services/course/useCourseOperationsUtils';
import { RC5Context, RC5ContextProvider } from '../state/course/RC5Context';
import { useCourseData } from '../state/course/useCourseData';
import RC5Modals from '../app/RC5Modals';
import { SaveSlideButton } from '../design-tools/rapidcmi5_mdx/toolbar/components/SaveSlideButton';

// The waits below end with the state they wait for. This limit only stops a case
// that never gets there, however little processor time it has.
jest.setTimeout(60_000);

const repo = { repoName: 'sandbox', fileSystemType: fsType.inBrowser };
const dir = '/inBrowser/sandbox';
const gitdir = getGitDirectory(dir);
const slide = 'alpha/intro/slide-1.md';
const original = 'Welcome to alpha';
const draft = 'The new introduction';
const author = { authorName: 'Author', authorEmail: 'author@example.org' };
const remoteUrl = 'https://git.example.org/training.git';
const remoteDir = '/remote';

const createStore = () =>
  configureStore({
    reducer: { commonApp: commonAppReducer, courseBuilder, repoManager },
    middleware: (getDefault) => getDefault({ serializableCheck: false }),
  });

let store: ReturnType<typeof createStore>;
let disk: ReturnType<typeof createFsFromVolume>;
let remoteDisk: ReturnType<typeof createFsFromVolume>;
let gitView: React.ContextType<typeof GitContext>;
let lessons: React.ContextType<typeof RC5Context>;
let prompts: ReturnType<typeof useRC5Prompts>;

function Editor() {
  useCourseData();
  gitView = useContext(GitContext);
  lessons = useContext(RC5Context);
  prompts = useRC5Prompts();
  return null;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

// Each pkt-line of the Git wire protocol starts with its length in four hex
// digits.
const pktLine = (payload: Uint8Array | string) => {
  const bytes = typeof payload === 'string' ? encoder.encode(payload) : payload;
  const line = new Uint8Array(bytes.length + 4);
  line.set(encoder.encode((bytes.length + 4).toString(16).padStart(4, '0')));
  line.set(bytes, 4);
  return line;
};

const concat = (...parts: Uint8Array[]) => {
  const all = new Uint8Array(
    parts.reduce((size, part) => size + part.length, 0),
  );
  let offset = 0;
  for (const part of parts) {
    all.set(part, offset);
    offset += part.length;
  }
  return all;
};

const flush = encoder.encode('0000');
const noCommit = '0'.repeat(40);
let packs = 0;

// The remote is a bare repository on its own volume that speaks smart HTTP,
// so a push reaches it through the browser's network layer.
async function remoteResponse(url: string, body?: Uint8Array) {
  const capabilities = 'report-status side-band-64k';
  if (url === `${remoteUrl}/info/refs?service=git-receive-pack`) {
    const refs = await git.listBranches({ fs: remoteDisk, gitdir: remoteDir });
    const lines: Uint8Array[] = [];
    for (const [index, branch] of refs.entries()) {
      const oid = await git.resolveRef({
        fs: remoteDisk,
        gitdir: remoteDir,
        ref: branch,
      });
      const tail = index === 0 ? `\0${capabilities}` : '';
      lines.push(pktLine(`${oid} refs/heads/${branch}${tail}\n`));
    }
    if (lines.length === 0) {
      lines.push(pktLine(`${noCommit} capabilities^{}\0${capabilities}\n`));
    }
    return {
      type: 'application/x-git-receive-pack-advertisement',
      bytes: concat(
        pktLine('# service=git-receive-pack\n'),
        flush,
        ...lines,
        flush,
      ),
    };
  }
  if (url === `${remoteUrl}/git-receive-pack` && body) {
    const updates: { ref: string; oid: string }[] = [];
    let offset = 0;
    for (;;) {
      const size = parseInt(decoder.decode(body.slice(offset, offset + 4)), 16);
      offset += size === 0 ? 4 : size;
      if (size === 0) break;
      const [command] = decoder
        .decode(body.slice(offset - size + 4, offset))
        .split('\0');
      const [, oid, ref] = command.trim().split(' ');
      updates.push({ ref, oid });
    }
    const pack = body.slice(offset);
    if (pack.length > 0) {
      packs += 1;
      const filepath = `objects/pack/pack-${packs}.pack`;
      await remoteDisk.promises.writeFile(`${remoteDir}/${filepath}`, pack);
      await git.indexPack({
        fs: remoteDisk,
        dir: remoteDir,
        gitdir: remoteDir,
        filepath,
      });
    }
    for (const { ref, oid } of updates) {
      await git.writeRef({
        fs: remoteDisk,
        gitdir: remoteDir,
        ref,
        value: oid,
        force: true,
      });
    }
    const report = concat(
      pktLine('unpack ok\n'),
      ...updates.map(({ ref }) => pktLine(`ok ${ref}\n`)),
      flush,
    );
    return {
      type: 'application/x-git-receive-pack-result',
      bytes: concat(pktLine(concat(new Uint8Array([1]), report)), flush),
    };
  }
  throw new Error(`Unexpected request to ${url}`);
}

async function remoteFetch(input: string, init: { body?: Uint8Array } = {}) {
  const { type, bytes } = await remoteResponse(input, init.body);
  return {
    url: input,
    status: 200,
    statusText: 'OK',
    headers: new Map([['content-type', type]]),
    body: null,
    arrayBuffer: async () => bytes.slice().buffer,
  };
}

const remoteHead = () =>
  git.resolveRef({ fs: remoteDisk, gitdir: remoteDir, ref: 'main' });

async function fileAt(
  fs: typeof disk,
  repoDir: string,
  oid: string,
  filepath: string,
) {
  const { blob } = await git.readBlob({ fs, gitdir: repoDir, oid, filepath });
  return decoder.decode(blob);
}

const head = () => git.resolveRef({ fs: disk, gitdir, ref: 'HEAD' });
const committed = async () => fileAt(disk, gitdir, await head(), slide);
const subject = async () =>
  (
    await git.readCommit({ fs: disk, gitdir, oid: await head() })
  ).commit.message.trim();
const written = () => disk.readFileSync(`${dir}/${slide}`, 'utf8');
const pushed = async () =>
  fileAt(remoteDisk, remoteDir, await remoteHead(), slide);

// A staged file has the same contents in the index as in the folder.
async function isStaged() {
  const [[, headStatus, workdir, stage]] = await git.statusMatrix({
    fs: disk,
    dir,
    gitdir,
    filepaths: [slide],
  });
  return headStatus === 1 && workdir === 2 && stage === 2;
}

async function createProject(withRemote: boolean, isDetached = false) {
  disk = createFsFromVolume(new Volume());
  const fsInstance = createNewFsInstance(false);
  fsInstance.fs = disk;
  // This stands in for the browser storage, so opening it mounts nothing.
  jest.spyOn(BrowserStore, 'open').mockResolvedValue(projectsOn(() => disk));
  fsInstance.isBrowserFsLoaded = false;
  const operations = new GitOperations(fsInstance);
  await operations.initGitRepo(repo);
  await operations.setGitConfig(repo, { ...author, remoteRepoUrl: '' });
  await createNewCourseInFs({
    r: repo,
    fsInstance,
    courseTitle: 'alpha',
    coursePath: 'alpha',
    courseAu: 'intro',
    courseDescription: 'alpha',
    courseId: 'alpha',
    baseSlideContent: original,
  });
  await operations.gitAddAllModified(
    repo,
    await operations.gitRepoStatus(repo),
  );
  await operations.gitCommit(
    repo,
    'Create alpha',
    author.authorEmail,
    author.authorName,
  );
  if (withRemote) {
    remoteDisk = createFsFromVolume(new Volume());
    await git.init({
      fs: remoteDisk,
      dir: remoteDir,
      gitdir: remoteDir,
      bare: true,
    });
    Object.defineProperty(globalThis, 'fetch', {
      configurable: true,
      value: remoteFetch,
    });
    await operations.gitAttachRemoteRepo(repo, remoteUrl);
    await operations.gitPush(repo, 'author', 'token', false, {
      url: remoteUrl,
    });
    expect(await remoteHead()).toBe(await head());
  }
  if (isDetached) {
    await git.branch({ fs: disk, gitdir, ref: 'other' });
    await git.checkout({ fs: disk, dir, gitdir, ref: await head() });
  }

  store = createStore();
  store.dispatch(changeViewMode(ViewModeEnum.Designer));
  render(
    <Provider store={store}>
      <ThemeProvider theme={lightTheme}>
        <NotificationsProvider>
          <GitContextProvider>
            <RC5ContextProvider>
              <>
                <Editor />
                <SaveSlideButton />
                <RC5Modals />
              </>
            </RC5ContextProvider>
          </GitContextProvider>
        </NotificationsProvider>
      </ThemeProvider>
    </Provider>,
  );
  // This is what Launch Sandbox does.
  await act(() => gitView.openSandbox());
  await waitFor(() => {
    expect(gitView.directoryTree.map((node) => node.id)).toContain('alpha');
    expect(gitView.currentGitConfig.authorName).toBe(author.authorName);
    expect(gitView.isRepoConnectedToRemote).toBe(withRemote);
  });
  expect(store.getState().courseBuilder.courseData.courseTitle).toBe('alpha');
}

/** Lets the app work, one task at a time, until it has reached the state. */
async function until(isReached: () => boolean) {
  while (!isReached()) {
    await act(() => new Promise<void>((next) => setTimeout(next)));
  }
}

const openDialogs = () => document.querySelectorAll('[role="dialog"]').length;

/** Another dialog is open while the app reads where the project goes. */
const saveDialogOpened = () =>
  until(
    () =>
      openDialogs() === 1 &&
      document.querySelector('[name="commit.commitMessage"]') !== null,
  );

/** The dialog disables its buttons from the click on Save until the save ends. */
async function saveEnded() {
  const save = screen.queryByRole('button', { name: 'Save' });
  if (!(save instanceof HTMLButtonElement)) return;
  await until(() => !save.isConnected || !save.disabled);
}

/** A save that went through closes the dialog, and a refused one explains itself. */
async function saveClosedDialog() {
  await saveEnded();
  expect(document.querySelector('[role="dialog"] [role="alert"]')).toBeNull();
  await until(() => openDialogs() === 0);
}

// The author types in the slide and opens the save dialog from the toolbar.
async function openSaveDialog(text = draft) {
  act(() => {
    // A text that the slide already has is no edit.
    if (text !== original) {
      store.dispatch(saveSlideContent({ position: 0, content: text }));
    }
    store.dispatch(updateDirtyDisplay({ reason: 'edit' }));
  });
  const button = await screen.findByRole('button', { name: 'Save Files' });
  await waitFor(() => expect(button).toHaveProperty('disabled', false));
  fireEvent.click(button);
  await saveDialogOpened();
  return screen.getByRole('dialog');
}

function option(
  dialog: HTMLElement,
  name: 'shouldAutoCommit' | 'shouldAutoPush',
) {
  const input = dialog.querySelector(`input[name="${name}"]`);
  if (!(input instanceof HTMLInputElement)) {
    throw new Error(`The save dialog has no ${name} option.`);
  }
  return input;
}

// Each user event runs in its own awaited act, as each event is a separate task
// in a browser. React applies the updates of one event before the next starts,
// but storage work that the event started can still be running.
async function userEvent(event: () => void) {
  await act(async () => event());
}

// Chromium moves the focus to a control on mouse down, before the click.
async function click(element: HTMLElement) {
  await userEvent(() => element.focus());
  await userEvent(() => fireEvent.click(element));
}

// Every setTimeout and clearTimeout is faked, so the form's 100 ms delay ends
// only when the test moves the clock. The other timer functions stay real.
function holdFormTimers() {
  jest.useFakeTimers({
    doNotFake: [
      'Date',
      'hrtime',
      'nextTick',
      'performance',
      'queueMicrotask',
      'requestAnimationFrame',
      'cancelAnimationFrame',
      'requestIdleCallback',
      'cancelIdleCallback',
      'setImmediate',
      'clearImmediate',
      'setInterval',
      'clearInterval',
    ],
  });
}

// The helper makes the change, moves the faked clock by the given time and
// then clicks Save.
async function saveAfter(
  dialog: HTMLElement,
  change: () => Promise<void>,
  elapsed: number,
) {
  holdFormTimers();
  try {
    await change();
    await userEvent(() => jest.advanceTimersByTime(elapsed));
    await click(within(dialog).getByRole('button', { name: 'Save' }));
  } finally {
    jest.useRealTimers();
  }
}

async function outcome() {
  await saveClosedDialog();
  return screen.getByText(/^Files Saved/).textContent;
}

/** Closes the notices one by one, as only the first of the queue is shown. */
async function takeNotices() {
  const notices: (string | null | undefined)[] = [];
  for (;;) {
    const notice = document.querySelector<HTMLElement>('.MuiSnackbar-root');
    if (!notice) return notices;
    notices.push(notice.querySelector('.MuiAlert-message')?.textContent);
    await click(within(notice).getByRole('button', { name: 'Close' }));
  }
}

const nativeFetch = Object.getOwnPropertyDescriptor(globalThis, 'fetch');
afterEach(() => {
  cleanup();
  jest.restoreAllMocks();
  if (nativeFetch) Object.defineProperty(globalThis, 'fetch', nativeFetch);
  else Reflect.deleteProperty(globalThis, 'fetch');
});

// Clicking Save moves the focus out of the form, which stores a pending change
// of the options or the message at once, also before the form's own delay.
// Leaving the form by keyboard from an info button skips this, so Save reads
// what the form shows. A browser spec covers that route.

describe('without a remote', () => {
  beforeEach(() => createProject(false));

  it('asks before losing an edited commit message when cancelling Save', async () => {
    const dialog = await openSaveDialog();
    const field = within(dialog).getByRole('textbox', {
      name: 'Commit Message',
    });
    const value = 'Save for review';
    await userEvent(() => fireEvent.change(field, { target: { value } }));
    await userEvent(() => fireEvent.keyDown(field, { key: 'Escape' }));
    const question = await screen.findByRole('dialog', {
      name: 'Drop your changes?',
    });
    await click(within(question).getByRole('button', { name: 'Keep editing' }));
    expect(field).toHaveProperty('value', value);
    await click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await click(
      within(
        await screen.findByRole('dialog', { name: 'Drop your changes?' }),
      ).getByRole('button', { name: 'Drop changes' }),
    );
    await until(() => openDialogs() === 0);
  });

  it('uses the slide list when the edit arrives after the dialog opens', async () => {
    const dialog = await openSaveDialog(original);
    const field = within(dialog).getByRole('textbox', {
      name: 'Commit Message',
    });
    expect(field).toHaveProperty('value', '');
    act(() => {
      store.dispatch(saveSlideContent({ position: 0, content: draft }));
    });
    const message = `File: ${slide}, Operation: Edit`;
    await waitFor(() => expect(field).toHaveProperty('value', message));
    await click(within(dialog).getByRole('button', { name: 'Save' }));
    await outcome();
    expect(await subject()).toBe(message);
    expect(await committed()).toBe(draft);
  });

  it('commits staged work when there are no slide edits to list', async () => {
    const path = 'notes.md';
    disk.writeFileSync(`${dir}/${path}`, 'Course notes');
    await git.add({ fs: disk, dir, gitdir, filepath: path });
    const dialog = await openSaveDialog(original);
    await click(within(dialog).getByRole('button', { name: 'Save' }));
    await outcome();
    expect(await subject()).toBe('Save course');
    expect(await fileAt(disk, gitdir, await head(), path)).toBe('Course notes');
  });

  it('uses the message the author typed when there are no slide edits to list', async () => {
    const dialog = await openSaveDialog(original);
    const field = within(dialog).getByRole('textbox', {
      name: 'Commit Message',
    });
    const value = 'Save for review';
    await saveAfter(
      dialog,
      () => userEvent(() => fireEvent.change(field, { target: { value } })),
      100,
    );
    await outcome();
    expect(await subject()).toBe(value);
  });

  it('keeps the dialog open when the author clears the slide list', async () => {
    const before = await head();
    const dialog = await openSaveDialog();
    const field = within(dialog).getByRole('textbox', {
      name: 'Commit Message',
    });
    expect(field).toHaveProperty('value', `File: ${slide}, Operation: Edit`);
    await saveAfter(
      dialog,
      () => userEvent(() => fireEvent.change(field, { target: { value: '' } })),
      100,
    );
    const missing = /requires a "message" parameter/;
    await saveEnded();
    within(dialog).getByText(missing);
    expect(await head()).toBe(before);

    await click(
      within(within(dialog).getByRole('alert')).getByRole('button', {
        name: 'Close',
      }),
    );
    expect(within(dialog).queryByText(missing)).toBeNull();
    await click(within(dialog).getByRole('button', { name: 'Save' }));
    await saveEnded();
    within(dialog).getByText(missing);
    expect(await head()).toBe(before);
  });

  it.each([99, 100])(
    'saves without a commit when Commit Changes is cleared %i ms before Save',
    async (elapsed) => {
      const before = await head();
      const dialog = await openSaveDialog();
      await saveAfter(
        dialog,
        () => click(option(dialog, 'shouldAutoCommit')),
        elapsed,
      );
      expect(await outcome()).toBe('Files Saved Locally');
      expect(written()).toBe(draft);
      expect(await isStaged()).toBe(true);
      expect(await head()).toBe(before);
    },
  );

  it.each([99, 100])(
    'commits the last character typed %i ms before Save',
    async (elapsed) => {
      const dialog = await openSaveDialog();
      const field = within(dialog).getByRole('textbox', {
        name: 'Commit Message',
      });
      const type = (value: string) =>
        userEvent(() => fireEvent.change(field, { target: { value } }));
      await saveAfter(
        dialog,
        async () => {
          await userEvent(() => field.focus());
          await type('Rewrite the introductio');
          await userEvent(() => jest.advanceTimersByTime(100));
          await type('Rewrite the introduction');
        },
        elapsed,
      );
      expect(await outcome()).toBe('Files Saved & Committed Locally');
      expect(await subject()).toBe('Rewrite the introduction');
      expect(await committed()).toBe(draft);
    },
  );
});

describe('without a branch', () => {
  beforeEach(() => createProject(false, true));

  it('commits on the open commit and moves no branch', async () => {
    const branchTips = () =>
      Promise.all(
        ['main', 'other'].map((ref) =>
          git.resolveRef({ fs: disk, gitdir, ref: `refs/heads/${ref}` }),
        ),
      );
    const before = await head();
    expect(await git.currentBranch({ fs: disk, gitdir })).toBeUndefined();
    const dialog = await openSaveDialog();
    await click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(await outcome()).toBe('Files Saved & Committed Locally');
    expect(await committed()).toBe(draft);
    const { commit } = await git.readCommit({
      fs: disk,
      gitdir,
      oid: await head(),
    });
    expect(commit.parent).toEqual([before]);
    expect(await git.currentBranch({ fs: disk, gitdir })).toBeUndefined();
    expect(await branchTips()).toEqual([before, before]);
  });
});

describe('with a remote', () => {
  beforeEach(() => createProject(true));

  it.each([99, 100])(
    'commits without pushing when Push to Remote is cleared %i ms before Save',
    async (elapsed) => {
      const before = await remoteHead();
      const dialog = await openSaveDialog();
      await saveAfter(
        dialog,
        () => click(option(dialog, 'shouldAutoPush')),
        elapsed,
      );
      expect(await outcome()).toBe('Files Saved & Committed Locally');
      expect(await committed()).toBe(draft);
      expect(await remoteHead()).toBe(before);
    },
  );

  it('pushes the edit when Commit and Push are both chosen', async () => {
    const dialog = await openSaveDialog();
    await click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await outcome()).toBe('Files Saved, Committed & Pushed to Remote');
    expect(await remoteHead()).toBe(await head());
    expect(await pushed()).toBe(draft);
  });

  it('names the saved files before the steps skipped after a staging refusal', async () => {
    const before = await remoteHead();
    const dialog = await openSaveDialog();
    const write = disk.promises.writeFile.bind(disk.promises);
    jest
      .spyOn(disk.promises, 'writeFile')
      .mockImplementation(async (...args) => {
        if (args[0] === gitdir + '/index') throw new Error('Write denied');
        return write(...args);
      });
    await click(within(dialog).getByRole('button', { name: 'Save' }));
    await saveEnded();
    const alert = within(dialog).getByRole('alert');
    expect(written()).toBe(draft);
    expect(await head()).toBe(before);
    expect(await remoteHead()).toBe(before);
    expect(alert.textContent).toMatch(
      /^Your files are saved, but not staged in Git.*Commit did not run.*Push did not run/i,
    );
  });

  it('keeps the save and tells the author that a refused commit stopped the push', async () => {
    const before = await remoteHead();
    const dialog = await openSaveDialog();
    const write = disk.promises.writeFile.bind(disk.promises);
    jest
      .spyOn(disk.promises, 'writeFile')
      .mockImplementation(async (...args) => {
        if (args[0] === gitdir + '/refs/heads/main')
          throw new Error('Write denied');
        return write(...args);
      });
    await click(within(dialog).getByRole('button', { name: 'Save' }));
    await saveEnded();
    const alert = within(dialog).getByRole('alert');
    expect(written()).toBe(draft);
    expect(await head()).toBe(before);
    expect(await remoteHead()).toBe(before);
    expect(alert.textContent).toMatch(
      /saved and staged.*confirm the commit.*push did not run/i,
    );
  });

  it('names the completed work when the remote refuses a push', async () => {
    const before = await remoteHead();
    Object.defineProperty(globalThis, 'fetch', {
      configurable: true,
      value: async (url: string) => ({
        ...(await remoteFetch(url)),
        status: 403,
        statusText: 'Forbidden',
      }),
    });
    const dialog = await openSaveDialog();
    await click(within(dialog).getByRole('button', { name: 'Save' }));
    await saveEnded();
    const alert = within(dialog).getByRole('alert');
    expect(await committed()).toBe(draft);
    expect(await remoteHead()).toBe(before);
    expect(alert.textContent).toMatch(
      /saved and committed locally.*authorization has failed/i,
    );
  });

  it('reports delivery when only the local tracking write fails', async () => {
    const before = await remoteHead();
    const dialog = await openSaveDialog();
    const write = disk.promises.writeFile.bind(disk.promises);
    jest
      .spyOn(disk.promises, 'writeFile')
      .mockImplementation(async (...args) => {
        if (args[0] === gitdir + '/refs/remotes/origin/main')
          throw new Error('Write denied');
        return write(...args);
      });
    await click(within(dialog).getByRole('button', { name: 'Save' }));
    await saveClosedDialog();
    screen.getByText(/Pushed.*couldn't check/i);
    expect(await pushed()).toBe(draft);
    expect(
      await git.resolveRef({
        fs: disk,
        gitdir,
        ref: 'refs/remotes/origin/main',
      }),
    ).toBe(before);
    expect(gitView.readProjectFacts().unpushed.kind).toBe('unknown');
    const receipt = gitView.readProjectFacts().pushed;
    expect(receipt).toMatchObject({ kind: 'known', value: true });
    await act(() => gitView.handleReadStatus());
    expect(gitView.readProjectFacts().pushed).toEqual(receipt);
  });

  it('keeps the times of the save and push when status is checked again', async () => {
    const dialog = await openSaveDialog();
    expect(gitView.readProjectFacts().unsaved).toMatchObject({ value: true });
    await click(within(dialog).getByRole('button', { name: 'Save' }));
    await outcome();
    const facts = gitView.readProjectFacts();
    expect(facts).toMatchObject({
      saved: {
        kind: 'known',
        value: { project: 'sandbox', storage: 'browser' },
        at: expect.any(Number),
      },
      committed: { kind: 'known', value: await head() },
      unpushed: { kind: 'known', value: 0 },
      pushed: { kind: 'known', value: true, at: expect.any(Number) },
    });
    await act(() => gitView.handleReadStatus());
    expect(gitView.readProjectFacts().pushed).toEqual(facts.pushed);
    expect(gitView.readProjectFacts().saved).toEqual(facts.saved);
  });

  it.each([
    'remote.pushDefault',
    'branch.main.pushRemote',
    'branch.main.remote',
  ])(
    'reports a push to origin as pushed when %s names another remote',
    async (path) => {
      const project = { fs: disk, dir, gitdir };
      await git.addRemote({
        ...project,
        remote: 'review',
        url: 'https://git.example.org/review.git',
      });
      await git.setConfig({ ...project, path, value: 'review' });
      const dialog = await openSaveDialog();
      await click(within(dialog).getByRole('button', { name: 'Save' }));
      expect(await outcome()).toBe('Files Saved, Committed & Pushed to Remote');
      // The simulated network answers only for the address of origin.
      expect(await remoteHead()).toBe(await head());
      expect(gitView.unpushedCommits).toBe(0);
      expect(gitView.canPush).toBe(false);
      expect(gitView.noPushConfirmed).toBe(false);
    },
  );

  it('takes only a push as proof when origin has a separate push address', async () => {
    const project = { fs: disk, dir, gitdir };
    await git.setConfig({
      ...project,
      path: 'remote.origin.url',
      value: 'https://git.example.org/mirror.git',
    });
    await git.setConfig({
      ...project,
      path: 'remote.origin.pushurl',
      value: remoteUrl,
    });
    await act(() => gitView.handleReadStatus());
    expect(gitView.unpushedCommits).toBeNull();
    expect(gitView.canPush).toBe(true);

    const dialog = await openSaveDialog();
    await click(within(dialog).getByRole('button', { name: 'Save' }));
    await outcome();
    expect(await takeNotices()).toEqual([
      'Files Saved, Committed & Pushed to Remote',
    ]);
    expect(await remoteHead()).toBe(await head());
    const { pushed: proof } = gitView.readProjectFacts();
    expect(proof).toMatchObject({ kind: 'known', value: true });
    await act(() => gitView.handleReadStatus());
    expect(gitView.readProjectFacts().pushed).toEqual(proof);
    expect(gitView.canPush).toBe(false);
  });

  it('keeps the commit and names it when the network goes away', async () => {
    const before = await remoteHead();
    Object.defineProperty(globalThis, 'fetch', {
      configurable: true,
      value: async () => {
        throw new TypeError('Failed to fetch');
      },
    });
    const dialog = await openSaveDialog();
    await click(within(dialog).getByRole('button', { name: 'Save' }));
    await saveEnded();
    const alert = within(dialog).getByRole('alert');
    expect(await committed()).toBe(draft);
    expect(await remoteHead()).toBe(before);
    expect(alert.textContent).toMatch(
      /saved and committed locally.*couldn't confirm.*push/i,
    );
  });

  it('pushes again after the connection was cut behind an accepted push', async () => {
    Object.defineProperty(globalThis, 'fetch', {
      configurable: true,
      value: async (url: string, init: { body?: Uint8Array }) => {
        const reply = await remoteFetch(url, init);
        if (init.body) throw new TypeError('Failed to fetch');
        return reply;
      },
    });
    const dialog = await openSaveDialog();
    await click(within(dialog).getByRole('button', { name: 'Save' }));
    await saveEnded();
    const alert = within(dialog).getByRole('alert');
    expect(await pushed()).toBe(draft);
    expect(alert.textContent).toMatch(
      /saved and committed locally.*couldn't confirm the push/i,
    );
    expect(gitView.unpushedCommits).toBe(1);
    expect(gitView.canPush).toBe(true);

    Object.defineProperty(globalThis, 'fetch', {
      configurable: true,
      value: remoteFetch,
    });
    await act(() =>
      gitView.handlePushRepo({
        repoUsername: 'author',
        repoPassword: 'token',
        force: false,
        destination: new URL(remoteUrl).origin,
      }),
    );
    expect(await remoteHead()).toBe(await head());
    expect(gitView.unpushedCommits).toBe(0);
  });

  it('reports the push even if the next status read fails', async () => {
    Object.defineProperty(globalThis, 'fetch', {
      configurable: true,
      value: async (url: string, init: { body?: Uint8Array }) => {
        const reply = await remoteFetch(url, init);
        if (init.body) disk.writeFileSync(gitdir + '/index', 'broken');
        return reply;
      },
    });
    act(() => {
      store.dispatch(saveSlideContent({ position: 0, content: draft }));
      store.dispatch(updateDirtyDisplay({ reason: 'edit' }));
      lessons.addEditor({ current: null, getUnsavedFields: () => [undefined] });
    });
    act(() => prompts.promptNavAway(ViewModeEnum.GitEditor));
    await saveDialogOpened();
    await click(screen.getByRole('button', { name: 'Save' }));
    await saveClosedDialog();
    expect(gitView.isStatusStale).toBe(true);
    expect(await pushed()).toBe(draft);
    expect(await takeNotices()).toEqual([
      "Files Saved, Committed & Pushed to Remote. Couldn't check the Git status. Read Status Again in Source Control. A field on the slide has a change that is not saved.",
    ]);

    await act(() =>
      gitView.handlePushRepo({
        repoUsername: 'author',
        repoPassword: 'token',
        force: false,
        destination: new URL(remoteUrl).origin,
      }),
    );
    expect(await takeNotices()).toEqual([
      "Pushed to the remote. Couldn't check the Git status. Read Status Again in Source Control.",
    ]);
  });

  describe('when only Push to Remote is chosen', () => {
    let message: string | null;
    beforeEach(async () => {
      const before = await head();
      const dialog = await openSaveDialog();
      await saveAfter(
        dialog,
        () => click(option(dialog, 'shouldAutoCommit')),
        100,
      );
      message = await outcome();
      expect(await isStaged()).toBe(true);
      expect(await head()).toBe(before);
      expect(await pushed()).toBe(original);
    });

    it('says that the edits stayed local', () => {
      expect(message).toBe(
        'Files Saved Locally. Only earlier commits were pushed. These edits are not committed',
      );
    });
  });
});

it('reports an unreadable comparison and recovers without changing the local commit', async () => {
  await createProject(true);
  const file = gitdir + '/refs/remotes/origin/main';
  const before = await remoteHead();
  disk.writeFileSync(file, 'broken');
  await act(() => gitView.handleReadStatus());
  expect(gitView.unpushedCommits).toBeNull();
  expect(gitView.checkError).toMatch(/remote branch could not be read/);
  expect(gitView.readProjectFacts()).toMatchObject({
    committed: { kind: 'known', value: before },
    unpushed: { kind: 'unknown' },
    pushed: { kind: 'unknown' },
  });
  disk.writeFileSync(file, before + '\n');
  await act(() => gitView.handleReadStatus());
  expect(gitView.unpushedCommits).toBe(0);
  expect(gitView.checkError).toBeNull();
  expect(gitView.readProjectFacts().pushed.kind).toBe('unknown');
  expect(await head()).toBe(before);
});
