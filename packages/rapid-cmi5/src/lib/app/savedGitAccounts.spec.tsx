import { useContext } from 'react';
import '@testing-library/jest-dom';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { ThemeProvider } from '@mui/material';
import { configureStore } from '@reduxjs/toolkit';
import { NotificationsProvider } from '@toolpad/core';
import type { GitAccount } from '@rapid-cmi5/cmi5-build-common';
import { commonAppReducer, lightTheme, setModal } from '@rapid-cmi5/ui';
import * as git from 'isomorphic-git';
import { createFsFromVolume, Volume } from 'memfs';
import { dirname } from 'path-browserify';
import { Provider } from 'react-redux';
import YAML from 'yaml';

import courseBuilder from '../state/store/courseBuilderReducer';
import repoManager, {
  fsType,
  setCurrentBranch,
  setCurrentRepo,
  setCurrentFileSystemType,
} from '../state/store/repoManagerReducer';
import { GitContext, GitContextProvider } from '../state/session/GitContext';
import { RapidCmi5OptsProvider } from '../state/session/RapidCmi5OptsContext';
import { createNewFsInstance } from '../services/storage/gitFsInstance';
import { getRepoPath, GitOperations } from '../services/git/gitOperations';
import { getGitDirectory } from '../services/git/gitMetadata';
import { forgetTypedAccounts } from '../services/git/typedAccounts';
import { RC5ContextProvider } from '../state/course/RC5Context';
import {
  cloneRepoModalId,
  createLocalRepoModalId,
  gitPullModalId,
  gitPushModalId,
  saveCourseFileBeforeModalId,
  saveCourseFileModalId,
} from '../state/dialogs/constants';
import RC5Modals from './RC5Modals';

jest.mock('../state/session/usePublishActions', () => ({
  usePublishActions: () => ({}),
}));
const mockPush = jest.fn();
const mockFetch = jest.fn();
// Only the transfer is replaced. It leaves the project that a clone would.
jest.mock('isomorphic-git', () => {
  const actual = jest.requireActual<typeof git>('isomorphic-git');
  return {
    ...actual,
    push: (options: unknown) => mockPush(options),
    fetch: (options: unknown) => mockFetch(options),
    clone: async (options: Parameters<typeof git.clone>[0]) => {
      const { fs, dir, gitdir, url = '' } = options;
      const repo = { fs, dir, gitdir };
      await actual.init({ ...repo, defaultBranch: 'main' });
      await actual.addRemote({ ...repo, remote: 'origin', url });
      await actual.commit({
        ...repo,
        message: 'Start',
        author: { name: 'Ada', email: 'ada@example.com' },
      });
    },
  };
});

const repo = { repoName: 'training', fileSystemType: fsType.inBrowser };
const gitdir = getGitDirectory(getRepoPath(repo));
const accounts: GitAccount[] = [
  { origin: 'https://git.example.com', username: 'ada', password: 'first' },
  { origin: 'https://git.example.com:8443', username: 'bob', password: 'port' },
];
const course = 'https://git.example.com/team/course.git';

let store: ReturnType<typeof createStore>;
let fs: ReturnType<typeof createFsFromVolume>;
let saveAuthor: jest.Mock;
let readStatus: () => Promise<void>;

const createStore = () =>
  configureStore({
    reducer: { commonApp: commonAppReducer, courseBuilder, repoManager },
    middleware: (getDefault) => getDefault({ serializableCheck: false }),
  });

function Status() {
  readStatus = useContext(GitContext).handleReadStatus;
  return null;
}

function renderDialogs(gitAccounts: GitAccount[] | undefined = accounts) {
  saveAuthor = jest.fn();
  render(
    <RapidCmi5OptsProvider
      opts={{
        userAuth: {
          userName: 'Shown Name',
          userEmail: 'shown@example.com',
          gitAccounts,
          // It names no server, so it is never filled in.
          gitCredentials: { username: 'any', password: 'server' },
        },
        handleOverrideGlobalGitConfig: saveAuthor,
      }}
    >
      <Provider store={store}>
        <ThemeProvider theme={lightTheme}>
          <NotificationsProvider>
            <GitContextProvider>
              <Status />
              <RC5ContextProvider>
                <RC5Modals />
              </RC5ContextProvider>
            </GitContextProvider>
          </NotificationsProvider>
        </ThemeProvider>
      </Provider>
    </RapidCmi5OptsProvider>,
  );
}

const open = (type: string) =>
  act(() => {
    store.dispatch(setModal({ type, id: null, name: null, meta: {} }));
  });

beforeEach(async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  const gitFs = createNewFsInstance(false);
  fs = createFsFromVolume(new Volume());
  gitFs.fs = fs;
  // The author picks a folder of this computer here, which jsdom cannot offer.
  jest
    .spyOn(gitFs, 'createRepoInDir')
    .mockImplementation(async (repoName, create) => {
      const made = { fileSystemType: fsType.localFileSystem, repoName };
      await fs.promises.mkdir(dirname(getRepoPath(made)), { recursive: true });
      await create(made);
      return made;
    });
  await new GitOperations(gitFs).initGitRepo(repo);
  store = createStore();
  mockPush.mockReset().mockResolvedValue({ ok: true, refs: {} });
  mockFetch.mockReset().mockResolvedValue({ fetchHead: null });
});

afterEach(() => {
  jest.restoreAllMocks();
  forgetTypedAccounts();
});

const field = (label: RegExp) => screen.findByRole('textbox', { name: label });
const nameField = () => field(/^User Name/);
const passwordField = () =>
  screen.findByLabelText(/^Password/, { selector: 'input' });

async function expectSignIn(username: string, password: string) {
  await waitFor(async () => expect(await nameField()).toHaveValue(username));
  expect(await passwordField()).toHaveValue(password);
}

async function enterSignIn(username: string, password: string) {
  fireEvent.change(await nameField(), { target: { value: username } });
  fireEvent.change(await passwordField(), { target: { value: password } });
}

async function pressInDialog(name: string) {
  const button = within(await screen.findByRole('dialog')).getByRole('button', {
    name,
  });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
}

/** A save writes, stages and commits before it pushes. */
const slow = { timeout: 5000 };

const closed = () =>
  waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), slow);

describe('a dialog for the open project', () => {
  const openProject = async (url?: string, saved = accounts) => {
    if (url) {
      await git.setConfig({
        fs,
        gitdir,
        path: 'remote.origin.url',
        value: url,
      });
    }
    store.dispatch(setCurrentFileSystemType(repo.fileSystemType));
    store.dispatch(setCurrentRepo(repo.repoName));
    store.dispatch(setCurrentBranch('main'));
    renderDialogs(saved);
    // The app reads this when it opens a project.
    await act(() => readStatus());
  };

  const show = async (type: string, url?: string, saved = accounts) => {
    await openProject(url, saved);
    open(type);
  };

  describe.each([
    ['Pull', gitPullModalId],
    ['Push', gitPushModalId],
    ['Save', saveCourseFileModalId],
  ])('%s', (_name, type) => {
    it.each([course, 'https://bob@git.example.com/team/course.git'])(
      'fills in the sign-in of the server of %s',
      async (url) => {
        await show(type, url);
        await expectSignIn('ada', 'first');
      },
    );

    it.each([
      ['another server', 'https://other.example.com/course.git'],
      ['another scheme', 'http://git.example.com/course.git'],
      ['a password in its address', 'https://ada:x@git.example.com/course.git'],
    ])('stays empty for a remote with %s', async (_label, url) => {
      await show(type, url);
      await expectSignIn('', '');
    });

    it('tells two ports of a server apart', async () => {
      await show(type, 'https://GIT.example.com:8443/course.git');
      await expectSignIn('bob', 'port');
    });

    it('stays empty without a saved sign-in', async () => {
      await show(type, course, []);
      await expectSignIn('', '');
    });
  });

  it.each([gitPullModalId, gitPushModalId])(
    'opens %s without a sign-in when there is no remote',
    async (type) => {
      await show(type);
      await expectSignIn('', '');
    },
  );

  describe.each([
    ['Pull', gitPullModalId],
    ['Push', gitPushModalId],
    ['Save', saveCourseFileModalId],
    ['Save before another action', saveCourseFileBeforeModalId],
  ])('%s, while the settings of the project are being read', (_name, type) => {
    const showSlowly = async () => {
      await openProject(course);
      const { readFile } = fs.promises;
      let release: () => void = () => undefined;
      const waiting = new Promise<void>((resolve) => {
        release = resolve;
      });
      jest
        .spyOn(fs.promises, 'readFile')
        .mockImplementation(async (path, ...rest) => {
          if (String(path).endsWith('/config')) await waiting;
          return readFile(path, ...rest);
        });
      open(type);
      return () => act(async () => release());
    };

    it('covers the editor and then asks for the sign-in', async () => {
      const release = await showSlowly();
      const dialog = screen.getByRole('dialog');
      expect(dialog).toHaveTextContent('Looking for a saved sign-in');
      expect(
        screen.getByTestId('sign-in-lookup').contains(document.activeElement),
      ).toBe(true);

      await release();
      await expectSignIn('ada', 'first');
      expect(screen.getAllByRole('dialog')).toHaveLength(1);
      expect(screen.getByRole('dialog')).not.toHaveTextContent(
        'Looking for a saved sign-in',
      );
    });

    it.each([
      ['Cancel', () => pressInDialog('Cancel')],
      [
        'Escape',
        async () =>
          fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' }),
      ],
    ])('can be cancelled with %s', async (_way, cancel) => {
      const release = await showSlowly();
      await cancel();
      await closed();
      expect(store.getState().commonApp.modal).toMatchObject({ type: '' });
      expect(store.getState().commonApp.modal.meta).toBeUndefined();
      await release();
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });

  it('fills in the sign-in of the server a push goes to', async () => {
    await git.setConfig({
      fs,
      gitdir,
      path: 'remote.origin.pushurl',
      value: 'https://git.example.com:8443/course.git',
    });
    await show(gitPushModalId, course);
    await expectSignIn('bob', 'port');
  });

  describe.each([
    ['Pull', gitPullModalId, mockFetch],
    ['Push', gitPushModalId, mockPush],
  ])('after a %s with a typed sign-in', (name, type, transfer) => {
    const send = async () => {
      await show(type, course, []);
      await expectSignIn('', '');
      await enterSignIn('typed', 'typed-too');
      await pressInDialog(name);
      await waitFor(() => expect(transfer).toHaveBeenCalledTimes(1));
    };

    it.each([
      ['Pull', gitPullModalId],
      ['Push', gitPushModalId],
      ['Save', saveCourseFileModalId],
    ])('fills it in for the next %s', async (_next, next) => {
      await send();
      await closed();
      open(next);
      await expectSignIn('typed', 'typed-too');
    });

    it('asks again once all were forgotten', async () => {
      await send();
      await closed();
      forgetTypedAccounts();
      open(type);
      await expectSignIn('', '');
    });

    it('does not keep it when the server refuses', async () => {
      transfer.mockRejectedValue(new Error('Refused'));
      await send();
      await waitFor(() => expect(screen.getByRole('dialog')).toBeVisible());
      act(() => {
        store.dispatch(setModal({ type: '', id: null, name: null }));
      });
      open(type);
      await expectSignIn('', '');
    });
  });

  const setRemote = (value: string) =>
    git.setConfig({ fs, gitdir, path: 'remote.origin.url', value });
  const setPushUrl = (value: string) =>
    git.setConfig({ fs, gitdir, path: 'remote.origin.pushurl', value });

  /** Opens the dialog for a project with a course, which a save needs. */
  const showCourse = async (type: string) => {
    const gitFs = createNewFsInstance(false);
    gitFs.fs = fs;
    await gitFs.createFile(
      repo,
      'intro/RC5.yaml',
      YAML.stringify({
        courseTitle: 'Intro',
        courseId: 'https://example.com/intro',
        blocks: [
          {
            blockName: 'Intro',
            aus: [
              {
                auName: 'Start',
                dirPath: 'intro/start',
                slides: [
                  { slideTitle: 'Start', filepath: 'intro/start/start.md' },
                ],
              },
            ],
          },
        ],
      }),
    );
    await gitFs.createFile(repo, 'intro/start/start.md', 'Hello');
    for (const [path, value] of [
      ['user.name', 'Ada'],
      ['user.email', 'ada@example.com'],
    ]) {
      await git.setConfig({ fs, gitdir, path, value });
    }
    await show(type, course);
    await waitFor(
      () => expect(store.getState().courseBuilder.courseSource).not.toBeNull(),
      slow,
    );
    await expectSignIn('ada', 'first');
    if (type === saveCourseFileModalId) {
      fireEvent.change(await field(/^Commit Message/), {
        target: { value: 'Add a course' },
      });
      await leaveForm();
    }
  };

  /** The Save dialog takes over what was entered when the focus leaves it. */
  const leaveForm = async () => {
    await act(() => Promise.resolve());
    fireEvent.blur(await passwordField());
  };

  /**
   * Presses the button, and types in the form at the moment when the app reads
   * where the project goes now. The fields stay open during that time.
   */
  const sendWhileTyping = async (name: string) => {
    const typed: [RegExp, string] =
      name === 'Save'
        ? [/^Commit Message/, 'Add a course and more']
        : [/^User Name/, 'ada-again'];
    const element = await field(typed[0]);
    let hasTyped = false;
    const { readFile } = fs.promises;
    const settings = jest
      .spyOn(fs.promises, 'readFile')
      .mockImplementation(async (path, ...rest) => {
        // A save also reads the settings to stage and to commit.
        const isSending =
          name !== 'Save' || !!screen.queryByText('Pushing to Remote...');
        if (!hasTyped && isSending && String(path).endsWith('/config')) {
          hasTyped = true;
          fireEvent.change(element, { target: { value: typed[1] } });
        }
        return readFile(path, ...rest);
      });
    await pressInDialog(name);
    await screen.findByText(/Nothing was sent/, undefined, slow);
    settings.mockRestore();
    expect(hasTyped).toBe(true);
    if (name === 'Save') expect(element).toHaveValue(typed[1]);
  };

  /** The Save dialog takes over an edit 100 ms after the last one. */
  const autoSaved = () =>
    act(() => new Promise((resolve) => setTimeout(resolve, 300)));

  /**
   * Sends once more, after the form had time to save. A save goes without a
   * sign-in, and the other dialogs do not send before one is entered.
   */
  const expectNothingKept = async (name: string, transfer: jest.Mock) => {
    expect(transfer).not.toHaveBeenCalled();
    await expectSignIn('', '');
    await autoSaved();
    await expectSignIn('', '');
    const next =
      name === 'Save'
        ? { username: '', password: '' }
        : { username: 'other', password: 'other-too' };
    if (next.username) await enterSignIn(next.username, next.password);
    await pressInDialog(name);
    await waitFor(() => expect(transfer).toHaveBeenCalledTimes(1), slow);
    const { onAuth, url } = transfer.mock.calls[0][0];
    expect(url).toBe('https://other.example.com/team/course.git');
    expect(onAuth()).toEqual(next);
  };

  describe.each([
    ['Pull', gitPullModalId, mockFetch],
    ['Push', gitPushModalId, mockPush],
    ['Save', saveCourseFileModalId, mockPush],
  ])('when the project goes elsewhere before a %s', (name, type, transfer) => {
    it('drops the sign-in also when the author types during the send', async () => {
      await showCourse(type);
      await setRemote('https://other.example.com/team/course.git');
      await sendWhileTyping(name);
      await expectNothingKept(name, transfer);
    });

    it('asks for the sign-in of the other server', async () => {
      await showCourse(type);
      await setRemote('https://other.example.com/team/course.git');
      await pressInDialog(name);

      expect(
        await screen.findByText(
          /now goes to https:\/\/other\.example\.com\./,
          undefined,
          slow,
        ),
      ).toBeVisible();
      expect(transfer).not.toHaveBeenCalled();
      await expectSignIn('', '');

      await enterSignIn('other', 'other-too');
      await leaveForm();
      await pressInDialog(name);
      await waitFor(() => expect(transfer).toHaveBeenCalledTimes(1), slow);
      const { onAuth } = transfer.mock.calls[0][0];
      expect(onAuth()).toEqual({ username: 'other', password: 'other-too' });
    });

    it('does not repeat an address that holds a password', async () => {
      await showCourse(type);
      await setRemote('https://ada:hidden@other.example.com/course.git');
      await pressInDialog(name);
      await screen.findByText(/now goes to another address/, undefined, slow);
      expect(document.body).not.toHaveTextContent('hidden');
      expect(transfer).not.toHaveBeenCalled();
    });

    it('goes on for another path of the same server', async () => {
      await showCourse(type);
      await setRemote('https://git.example.com/team/other.git');
      await pressInDialog(name);
      await waitFor(() => expect(transfer).toHaveBeenCalledTimes(1), slow);
    });
  });

  describe.each([
    ['Pull', gitPullModalId, mockFetch],
    ['Push', gitPushModalId, mockPush],
  ])('when the remote cannot be read for a %s', (name, type, transfer) => {
    afterEach(() => jest.useRealTimers());

    // Other files are read at the same time, so only the settings fail.
    const failSettings = (fail: () => Promise<never>) => {
      const { readFile } = fs.promises;
      return jest
        .spyOn(fs.promises, 'readFile')
        .mockImplementation((path, ...rest) =>
          String(path).endsWith('/config') ? fail() : readFile(path, ...rest),
        );
    };

    const isAskedAgain = async (settings: jest.SpyInstance) => {
      expect(
        await screen.findByText(/could not be read, so nothing was sent/),
      ).toBeVisible();
      expect(transfer).not.toHaveBeenCalled();
      await expectSignIn('ada', 'first');
      settings.mockRestore();
      await pressInDialog(name);
      await waitFor(() => expect(transfer).toHaveBeenCalledTimes(1));
    };

    it('says so and sends it with the next press', async () => {
      await show(type, course);
      await expectSignIn('ada', 'first');
      const settings = failSettings(() => Promise.reject(new Error('Locked')));
      await pressInDialog(name);
      await isAskedAgain(settings);
    });

    it('does not wait for ever', async () => {
      await show(type, course);
      await expectSignIn('ada', 'first');
      const settings = failSettings(() => new Promise(() => undefined));
      jest.useFakeTimers();
      fireEvent.click(screen.getByRole('button', { name }));
      await act(() => jest.advanceTimersByTimeAsync(10_000));
      jest.useRealTimers();
      await isAskedAgain(settings);
    });
  });

  it('sends the sign-in that is typed right before Save', async () => {
    await showCourse(saveCourseFileModalId);
    await enterSignIn('typed', 'typed-too');
    await pressInDialog('Save');
    await waitFor(() => expect(mockPush).toHaveBeenCalledTimes(1), slow);
    const { onAuth, url } = mockPush.mock.calls[0][0];
    expect(url).toBe(course);
    expect(onAuth()).toEqual({ username: 'typed', password: 'typed-too' });
  });

  describe('a Save that is refused after Enter in one of its fields', () => {
    beforeEach(async () => {
      await showCourse(saveCourseFileModalId);
      const form = (await passwordField()).closest('form');
      if (!form) throw new Error('The dialog has no form.');
      await act(async () => {
        fireEvent.submit(form);
      });
      await setRemote('https://other.example.com/team/course.git');
      await pressInDialog('Save');
      await screen.findByText(/Nothing was sent/, undefined, slow);
    });

    it('drops the sign-in', () => expectNothingKept('Save', mockPush));

    it('sends the same sign-in when the author enters it again', async () => {
      await expectSignIn('', '');
      await autoSaved();
      await enterSignIn('ada', 'first');
      await leaveForm();
      await pressInDialog('Save');
      await waitFor(() => expect(mockPush).toHaveBeenCalledTimes(1), slow);
      const { onAuth } = mockPush.mock.calls[0][0];
      expect(onAuth()).toEqual({ username: 'ada', password: 'first' });
    });
  });

  const other = 'https://other.example.com/team/course.git';
  const proxy = 'https://proxy.example.com';
  const setProxy = (value: string) =>
    git.setConfig({ fs, gitdir, path: 'http.corsProxy', value });

  const actions: [string, string, jest.Mock][] = [
    ['Pull', gitPullModalId, mockFetch],
    ['Push', gitPushModalId, mockPush],
    ['Save', saveCourseFileModalId, mockPush],
  ];

  /** Opens the dialog again while the Git settings are read in another way. */
  const reopen = async (type: string, readSettings: () => Promise<unknown>) => {
    act(() => {
      store.dispatch(setModal({ type: '', id: null, name: null }));
    });
    const { readFile } = fs.promises;
    const settings = jest
      .spyOn(fs.promises, 'readFile')
      .mockImplementation(async (path, ...rest) => {
        if (String(path).endsWith('/config')) await readSettings();
        return readFile(path, ...rest);
      });
    open(type);
    return settings;
  };

  /** Gives a pull, a push and the plain address of origin servers of their own. */
  const setSeparateServers = async () => {
    await setPushUrl('https://write.example.com/team/course.git');
    for (const [path, value] of [
      ['remote.upstream.url', 'https://upstream.example.com/team/course.git'],
      ['branch.main.remote', 'upstream'],
    ])
      await git.setConfig({ fs, gitdir, path, value });
  };
  const serverOf = (name: string) =>
    `https://${name === 'Pull' ? 'upstream' : 'write'}.example.com`;

  const enterMessage = async () => {
    fireEvent.change(await field(/^Commit Message/), {
      target: { value: 'Add a course' },
    });
    await leaveForm();
  };

  describe.each(actions)(
    'when a %s was opened before its server was known',
    (name, type, transfer) => {
      afterEach(() => jest.useRealTimers());

      const typeAndSend = async (username: string, password: string) => {
        await enterSignIn(username, password);
        await leaveForm();
        await pressInDialog(name);
      };

      const isAskedFor = async (server: string) => {
        expect(
          await screen.findByText(
            (text) =>
              text.startsWith(
                `This project goes to ${server}. Nothing was sent.`,
              ),
            undefined,
            slow,
          ),
        ).toBeVisible();
        expect(transfer).not.toHaveBeenCalled();
        await expectSignIn('', '');
      };

      it('asks again after the settings could not be read', async () => {
        await showCourse(type);
        const settings = await reopen(type, () =>
          Promise.reject(new Error('Locked')),
        );
        await expectSignIn('', '');
        settings.mockRestore();
        await setRemote(other);
        if (name === 'Save') await enterMessage();

        await typeAndSend('typed', 'typed-too');
        await isAskedFor('https://other.example.com');

        await typeAndSend('other', 'other-too');
        await waitFor(() => expect(transfer).toHaveBeenCalledTimes(1), slow);
        const { onAuth, url } = transfer.mock.calls[0][0];
        expect(url).toBe(other);
        expect(onAuth()).toEqual({ username: 'other', password: 'other-too' });
      });

      it('drops a sign-in when the author types during the send', async () => {
        await showCourse(type);
        const settings = await reopen(type, () =>
          Promise.reject(new Error('Locked')),
        );
        await expectSignIn('', '');
        settings.mockRestore();
        await setRemote(other);
        if (name === 'Save') await enterMessage();
        await enterSignIn('typed', 'typed-too');
        await leaveForm();
        await sendWhileTyping(name);
        await expectNothingKept(name, transfer);
      });

      it('asks again when the settings were read too late', async () => {
        await showCourse(type);
        let release: () => void = () => undefined;
        const waiting = new Promise<void>((resolve) => {
          release = resolve;
        });
        jest.useFakeTimers();
        const settings = await reopen(type, () => waiting);
        await act(() => jest.advanceTimersByTimeAsync(10_000));
        jest.useRealTimers();
        await expectSignIn('', '');
        if (name === 'Save') await enterMessage();
        await enterSignIn('typed', 'typed-too');
        await leaveForm();
        await act(async () => release());
        settings.mockRestore();

        await pressInDialog(name);
        await isAskedFor('https://git.example.com');
      });
    },
  );

  it.each(actions)(
    'names the server of a %s before a sign-in is typed',
    async (name, type, transfer) => {
      await showCourse(type);
      await setSeparateServers();
      await reopen(type, () => Promise.resolve());
      await expectSignIn('', '');
      expect(
        screen.getByText(`This project goes to ${serverOf(name)}.`),
      ).toBeVisible();
      if (name === 'Save') {
        await enterMessage();
        // Commit Changes comes first and Push to Remote second.
        const [, pushInfo] = screen.getAllByRole('button', {
          name: 'button-info',
        });
        fireEvent.focus(pushInfo);
        const tooltip = await screen.findByRole('tooltip');
        expect(tooltip).toHaveTextContent(
          `This project goes to ${serverOf(name)}.`,
        );
        expect(tooltip).not.toHaveTextContent('git.example.com');
      }

      await enterSignIn('typed', 'typed-too');
      await leaveForm();
      await pressInDialog(name);
      await waitFor(() => expect(transfer).toHaveBeenCalledTimes(1), slow);
      expect(transfer.mock.calls[0][0].url).toBe(
        `${serverOf(name)}/team/course.git`,
      );
    },
  );

  it.each(
    actions.flatMap(([name, type, transfer]) =>
      [450, 2_100].map((delay) => ({ name, type, transfer, delay })),
    ),
  )(
    'asks once for the sign-in of a $name when each read takes $delay ms',
    async ({ name, type, transfer, delay }) => {
      await showCourse(type);
      await setSeparateServers();
      await setProxy(proxy);
      let slowReads = 0;
      // A save also reads the settings to stage and commit, which is not slowed
      // down here, because only the lookups have a limit.
      await reopen(type, async () => {
        // The status is read again after the sign-in was sent.
        if (transfer.mock.calls.length > 0) return;
        if (screen.queryByText(/^(Saving|Staging|Committing) .+\.\.\./)) return;
        slowReads++;
        await new Promise((resolve) => setTimeout(resolve, delay));
      });
      await screen.findByText(
        (text) =>
          text.startsWith(`This project goes to ${serverOf(name)} through`),
        undefined,
        { timeout: 10_000 },
      );
      if (name === 'Save') await enterMessage();
      await enterSignIn('typed', 'typed-too');
      await leaveForm();
      await pressInDialog(name);
      await waitFor(() => expect(transfer).toHaveBeenCalledTimes(1), {
        timeout: 15_000,
      });
      // One read when the dialog opens and one before the sign-in is sent.
      expect(slowReads).toBe(2);
      const { onAuth, url } = transfer.mock.calls[0][0];
      expect(url).toBe(`${serverOf(name)}/team/course.git`);
      expect(onAuth()).toEqual({ username: 'typed', password: 'typed-too' });
    },
    40_000,
  );

  it.each(actions)(
    'waits for the server of a %s also without a saved sign-in',
    async (_name, type) => {
      await show(type, course, []);
      await expectSignIn('', '');
      let release: () => void = () => undefined;
      const waiting = new Promise<void>((resolve) => {
        release = resolve;
      });
      await reopen(type, () => waiting);
      expect(await screen.findByTestId('sign-in-lookup')).toBeVisible();
      expect(screen.queryByRole('textbox', { name: /^User Name/ })).toBeNull();
      await act(async () => release());
      await expectSignIn('', '');
    },
  );

  it('saves on this computer while the server is not known', async () => {
    await showCourse(saveCourseFileModalId);
    const settings = await reopen(saveCourseFileModalId, () =>
      Promise.reject(new Error('Locked')),
    );
    await expectSignIn('', '');
    settings.mockRestore();
    await enterMessage();
    fireEvent.click(screen.getByRole('checkbox', { name: /Push to Remote/ }));
    await act(() => Promise.resolve());
    fireEvent.blur(await field(/^Commit Message/));
    await pressInDialog('Save');
    await closed();
    const [last] = await git.log({ fs, gitdir, depth: 1 });
    expect(last.commit.message).toBe('Add a course\n');
    expect(mockPush).not.toHaveBeenCalled();
  });

  it.each([
    ['Pull', gitPullModalId, mockFetch],
    ['Push', gitPushModalId, mockPush],
  ])('says so when there is nowhere to %s', async (name, type, transfer) => {
    await show(type);
    await expectSignIn('', '');
    await enterSignIn('typed', 'typed-too');
    await pressInDialog(name);
    expect(await screen.findByText(/has no remote repository/)).toBeVisible();
    expect(transfer).not.toHaveBeenCalled();
  });

  describe.each(actions)('a %s of a project behind a proxy', (name, type) => {
    const transfer = type === gitPullModalId ? mockFetch : mockPush;
    const route =
      'goes to https://git.example.com through the proxy https://proxy.example.com, which also receives the sign-in.';

    const showBehindProxy = async () => {
      await showCourse(type);
      await setProxy(proxy);
      await reopen(type, () => Promise.resolve());
      await expectSignIn('', '');
      if (name === 'Save') await enterMessage();
    };
    const typeAndSend = async () => {
      await enterSignIn('typed', 'typed-too');
      await leaveForm();
      await pressInDialog(name);
    };

    it('names the route first and then takes it', async () => {
      await showBehindProxy();
      expect(screen.getByText(`This project ${route}`)).toBeVisible();
      await typeAndSend();
      await waitFor(() => expect(transfer).toHaveBeenCalledTimes(1), slow);
      const { corsProxy, onAuth, url } = transfer.mock.calls[0][0];
      expect({ corsProxy, url }).toEqual({ corsProxy: proxy, url: course });
      expect(onAuth()).toEqual({ username: 'typed', password: 'typed-too' });
    });

    it('asks again when its remote changes', async () => {
      await showBehindProxy();
      await setRemote(other);
      await typeAndSend();
      const changed = route.replace('git.example', 'other.example');
      expect(
        await screen.findByText(
          (text) => text.startsWith(`This project now ${changed} Nothing`),
          undefined,
          slow,
        ),
      ).toBeVisible();
      // What the dialog says about the route follows the change.
      expect(screen.getByText(`This project ${changed}`)).toBeVisible();
      expect(screen.queryByText(`This project ${route}`)).toBeNull();
      expect(transfer).not.toHaveBeenCalled();
      await expectSignIn('', '');
    });

    it('asks again when its proxy is new', async () => {
      await showCourse(type);
      await setProxy(proxy);
      await pressInDialog(name);
      expect(
        await screen.findByText(
          (text) => text.startsWith(`This project now ${route} Nothing`),
          undefined,
          slow,
        ),
      ).toBeVisible();
      expect(transfer).not.toHaveBeenCalled();
      await expectSignIn('', '');
    });
  });

  describe.each(actions)('the requests of a %s', (name, type, transfer) => {
    const originalFetch = Object.getOwnPropertyDescriptor(globalThis, 'fetch');
    let requests: { url: string; signIn?: string }[];

    beforeEach(() => {
      requests = [];
      Object.defineProperty(globalThis, 'fetch', {
        configurable: true,
        writable: true,
        // It asks for a sign-in as a Git server does, and then refuses it.
        value: async (
          url: string,
          { headers = {} }: { headers?: Record<string, string> },
        ) => {
          requests.push({ url, signIn: headers['Authorization'] });
          return {
            url,
            status: headers['Authorization'] ? 403 : 401,
            statusText: 'Answer',
            headers: new Map(),
            arrayBuffer: async () => new ArrayBuffer(0),
          };
        },
      });
    });

    afterEach(() => {
      if (originalFetch)
        Object.defineProperty(globalThis, 'fetch', originalFetch);
      else Reflect.deleteProperty(globalThis, 'fetch');
    });

    const signIn = `Basic ${Buffer.from('ada:first').toString('base64')}`;
    const service = name === 'Pull' ? 'git-upload-pack' : 'git-receive-pack';
    const listing = `git.example.com/team/course.git/info/refs?service=${service}`;

    it.each([
      ['server', () => setRemote(other)],
      ['push address', () => setPushUrl(other)],
      ['proxy', () => setProxy(proxy)],
    ])(
      'keep to the checked server when the settings get another %s',
      async (_what, change) => {
        await showCourse(type);
        // A push needs a commit to send.
        await git.commit({
          fs,
          gitdir,
          message: 'Start',
          author: { name: 'Ada', email: 'ada@example.com' },
        });
        // The settings change after the check and before the library reads them.
        transfer.mockImplementation(async (options) => {
          await change();
          const library = jest.requireActual<typeof git>('isomorphic-git');
          return name === 'Pull'
            ? library.fetch(options)
            : library.push(options);
        });
        await pressInDialog(name);
        await waitFor(() => expect(requests).toHaveLength(2), slow);
        expect(requests).toEqual([
          { url: `https://${listing}`, signIn: undefined },
          { url: `https://${listing}`, signIn },
        ]);
      },
    );
  });

  it('opens without a sign-in when the project cannot be read', async () => {
    await show(gitPushModalId, course);
    act(() => {
      store.dispatch(setModal({ type: '', id: null, name: null }));
    });
    jest.spyOn(fs.promises, 'readFile').mockRejectedValue(new Error('Locked'));
    open(gitPushModalId);
    await expectSignIn('', '');
  });
});

describe.each([
  ['Clone', cloneRepoModalId],
  ['Create', createLocalRepoModalId],
])('%s', (name, type) => {
  const enter = async (label: RegExp, value: string) =>
    fireEvent.change(await field(label), { target: { value } });
  const enterUrl = (value: string) => enter(/^Remote Repository URL/, value);

  const show = async (saved?: GitAccount[]) => {
    renderDialogs(saved);
    open(type);
    fireEvent.click(await screen.findByText(/Git Credentials/));
    await expectSignIn('', '');
  };

  it('fills in the sign-in once the typed URL names its server', async () => {
    await show();
    await enterUrl('https://git.example.co');
    await expectSignIn('', '');
    await enterUrl(course);
    await expectSignIn('ada', 'first');
  });

  it('takes the sign-in out again when the URL names another server', async () => {
    await show();
    await enterUrl(course);
    await expectSignIn('ada', 'first');
    await enterUrl('https://git.example.com.test/course.git');
    await expectSignIn('', '');
    await enterUrl('https://git.example.com:8443/course.git');
    await expectSignIn('bob', 'port');
  });

  it('keeps what the author typed', async () => {
    await show();
    await enter(/^User Name/, 'typed');
    await enterUrl(course);
    await expectSignIn('typed', '');
    await enterUrl('https://other.example.com/course.git');
    await expectSignIn('typed', '');
  });

  it('keeps a changed user and takes only the saved token out', async () => {
    await show();
    await enterUrl(course);
    await expectSignIn('ada', 'first');
    await enter(/^User Name/, 'typed');
    await enterUrl('https://other.example.com/course.git');
    await expectSignIn('typed', '');
  });

  const otherServers = [
    ['port', 'https://git.example.com:8444/team/course.git'],
    ['host', 'https://other.example.com/team/course.git'],
    ['password in the address', 'https://ada:x@git.example.com/course.git'],
  ];

  it.each(otherServers)(
    'takes a typed token out when the URL gets another %s',
    async (_label, url) => {
      await show([]);
      await enterUrl(course);
      await enterSignIn('typed', 'typed-too');
      await enterUrl(url);
      await expectSignIn('typed', '');
    },
  );

  it.each(otherServers)(
    'takes a changed sign-in out when the URL gets another %s',
    async (_label, url) => {
      await show();
      await enterUrl(course);
      await expectSignIn('ada', 'first');
      fireEvent.change(await passwordField(), { target: { value: 'typed' } });
      await enterUrl(url);
      await expectSignIn('', '');
    },
  );

  it('keeps a typed sign-in for another path of its server', async () => {
    await show([]);
    await enterUrl(course);
    await enterSignIn('typed', 'typed-too');
    await enterUrl('https://ada@git.example.com/team/other.git');
    await expectSignIn('typed', 'typed-too');
  });

  it('gives a token that was typed first to the server that is typed next', async () => {
    await show([]);
    await enterSignIn('typed', 'typed-too');
    await enterUrl('https://git.example.co');
    await enterUrl(course);
    await expectSignIn('typed', 'typed-too');
    fireEvent.blur(await field(/^Remote Repository URL/));
    await enterUrl('https://other.example.com/course.git');
    await expectSignIn('typed', '');
  });

  it('stays empty without a sign-in for the server', async () => {
    await show([]);
    await enterUrl(course);
    await expectSignIn('', '');
  });

  const makeProject = async () => {
    await show([]);
    await enterUrl(course);
    await enter(/^Remote Branch/, 'main');
    await enter(/^New Project Name/, 'new-course');
    await enterSignIn('typed', 'typed-too');
    await pressInDialog(name);
    await waitFor(() => expect(saveAuthor).toHaveBeenCalledTimes(1), {
      timeout: 5000,
    });
  };

  it('fills in the typed sign-in for the first push', async () => {
    await makeProject();
    await closed();
    open(gitPushModalId);
    await expectSignIn('typed', 'typed-too');
  });

  it('keeps the typed sign-in out of the store, the storage and the log', async () => {
    await makeProject();
    await closed();
    const written = [
      JSON.stringify(store.getState()),
      JSON.stringify({ ...localStorage, ...sessionStorage }),
      JSON.stringify(jest.mocked(console.log).mock.calls),
      JSON.stringify(jest.mocked(console.error).mock.calls),
    ];
    expect(written.join()).not.toContain('typed-too');
  });

  it('passes on the author and nothing of the typed sign-in', async () => {
    await makeProject();
    expect(saveAuthor.mock.calls[0]).toEqual([
      { authorName: 'Shown Name', authorEmail: 'shown@example.com' },
      undefined,
      [],
    ]);
  });
});
