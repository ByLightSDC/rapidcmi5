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
import { Provider } from 'react-redux';
import YAML from 'yaml';

import courseBuilder from '../state/store/courseBuilderReducer';
import repoManager, {
  fsType,
  setCurrentBranch,
  setCurrentRepo,
  setCurrentFileSystemType,
} from '../state/store/repoManagerReducer';
import { GitContextProvider } from '../state/session/GitContext';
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

const createStore = () =>
  configureStore({
    reducer: { commonApp: commonAppReducer, courseBuilder, repoManager },
    middleware: (getDefault) => getDefault({ serializableCheck: false }),
  });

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
  const show = async (type: string, url?: string, saved = accounts) => {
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
      await setRemote(course);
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
      await show(type);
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
    await waitFor(() =>
      expect(store.getState().courseBuilder.courseSource).not.toBeNull(),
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

  describe.each([
    ['Pull', gitPullModalId, mockFetch],
    ['Push', gitPushModalId, mockPush],
    ['Save', saveCourseFileModalId, mockPush],
  ])('when the project goes elsewhere before a %s', (name, type, transfer) => {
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
    ]);
  });
});
