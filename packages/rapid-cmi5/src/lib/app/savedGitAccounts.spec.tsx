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
import * as remoteTargets from '../services/git/remoteTargets';
import { forgetTypedAccounts } from '../services/git/typedAccounts';
import { RC5ContextProvider } from '../state/course/RC5Context';
import {
  cloneRepoModalId,
  createLocalRepoModalId,
  gitPullModalId,
  gitPushModalId,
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

const nameField = () => screen.findByRole('textbox', { name: /^User Name/ });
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

const closed = () =>
  waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), {
    timeout: 5000,
  });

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

  it('pushes when the remote cannot be named beforehand', async () => {
    await show(gitPushModalId, course, []);
    await expectSignIn('', '');
    await enterSignIn('typed', 'typed-too');
    jest
      .spyOn(remoteTargets, 'readRemoteTargets')
      .mockRejectedValue(new Error('Locked'));
    await pressInDialog('Push');
    await waitFor(() => expect(mockPush).toHaveBeenCalledTimes(1));
    await closed();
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
  const field = (label: RegExp) =>
    screen.findByRole('textbox', { name: label });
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
