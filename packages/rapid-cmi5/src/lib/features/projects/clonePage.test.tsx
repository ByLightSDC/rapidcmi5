import '@testing-library/jest-dom';
import { type ContextType, type ReactNode, useContext } from 'react';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import type { GitAccount } from '@rapid-cmi5/cmi5-build-common';
import type http from 'isomorphic-git/http/web';
import { ProductThemeProvider, setModal } from '@rapid-cmi5/ui';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NotificationsProvider } from '@toolpad/core';
import { fs as zenFs } from '@zenfs/core';
import { Provider } from 'react-redux';
import { SelectGitDialogs } from '../../design-tools/course-builder/modals/git/SelectGitDialogs';
import { repoNameInUseMessage } from '../../services/course/messages';
import { signInRefusedMessages } from '../../services/git/pullMessages';
import { accountForRemote } from '../../services/git/savedAccounts';
import { serveRepository } from '../../services/git/test/gitServer';
import {
  forgetTypedAccounts,
  typedAccountFor,
} from '../../services/git/typedAccounts';
import { BrowserStore } from '../../services/storage/browserStore';
import type { GitFS } from '../../services/storage/fileSystem';
import { createNewFsInstance } from '../../services/storage/gitFsInstance';
import { projectsOn } from '../../services/storage/test/browserProjects';
import { TestFolder } from '../../services/storage/test/folderHandle';
import {
  createWebLocks,
  setWebLocks,
} from '../../services/storage/test/webLocks';
import { gitPushModalId } from '../../state/dialogs/constants';
import { ViewModeEnum } from '../../state/dialogs/CourseBuilderTypes';
import { GitContext, GitContextProvider } from '../../state/session/GitContext';
import { RapidCmi5OptsProvider } from '../../state/session/RapidCmi5OptsContext';
import {
  changeViewMode,
  currentViewMode,
} from '../../state/store/courseBuilderReducer';
import { setCurrentRepo } from '../../state/store/repoManagerReducer';
import { store } from '../../state/store/store';
import { StartScreen } from './StartScreen';

type Request = typeof http.request;

// Git needs a file system that has promises, also when it only uses folders.
jest.mock('@zenfs/core', () => {
  const { createFsFromVolume, Volume } =
    jest.requireActual<typeof import('memfs')>('memfs');
  return {
    fs: createFsFromVolume(new Volume()),
    StoreFS: class {},
    SyncTransaction: class {},
    Sync: (FileSystem: unknown) => FileSystem,
    configure: async () => undefined,
  };
});

// The screen, the dialog, Git and the file system are the real ones. Only the
// browser below them and the way to the server are replaced.
const mockSaved = new Map<string, unknown>();
jest.mock('idb-keyval', () => ({
  get: async (key: string) => mockSaved.get(key),
  getMany: async (keys: string[]) => keys.map((key) => mockSaved.get(key)),
  keys: async () => [...mockSaved.keys()],
  set: async (key: string, value: unknown) => {
    mockSaved.set(key, value);
  },
  del: async (key: string) => {
    mockSaved.delete(key);
  },
  delMany: async (keys: string[]) => {
    for (const key of keys) mockSaved.delete(key);
  },
}));
const mockServer = jest.fn<ReturnType<Request>, Parameters<Request>>();
jest.mock('isomorphic-git/http/web', () => ({
  __esModule: true,
  default: {
    request: (request: Parameters<Request>[0]) => mockServer(request),
  },
}));

const origin = 'https://git.example.com';
const url = `${origin}/team/harbor.git`;
const password = 'made-up-word';
const signedIn = Buffer.from(`ada:${password}`).toString('base64');
const pageLocks = navigator.locks;
const originalPicker = window.showDirectoryPicker;
const keepAuthor = jest.fn();

let remote: string;
let gitFs: GitFS;
let parent: TestFolder;
let picker: jest.Mock;

const inRemote = (...args: string[]) =>
  execFileSync(
    'git',
    [
      '-C',
      remote,
      '-c',
      'user.name=Ada',
      '-c',
      'user.email=a@example.com',
    ].concat(args),
    { stdio: 'pipe' },
  );

/** Saves a course with one lesson to the repository on the server. */
function commitCourse() {
  mkdirSync(`${remote}/harbor/lesson-1`, { recursive: true });
  writeFileSync(`${remote}/harbor/lesson-1/slide-1.md`, '# Tides');
  writeFileSync(
    `${remote}/harbor/RC5.yaml`,
    [
      'courseTitle: Harbor',
      'courseId: https://example.com/harbor',
      'blocks:',
      '  - blockName: Harbor',
      '    aus:',
      '      - auName: Lesson 1',
      '        dirPath: harbor/lesson-1',
      '        slides:',
      '          - slideTitle: Slide 1',
      '            type: slide',
      '            filepath: harbor/lesson-1/slide-1.md',
    ].join('\n'),
  );
  inRemote('add', '.');
  inRemote('commit', '-m', 'Start');
}

const signInOf = ({ headers }: Parameters<Request>[0]) =>
  headers?.['Authorization'];
/** A server that answers only one account, and repeats what others sent. */
const protectedServer: Request = async (request) =>
  signInOf(request) === `Basic ${signedIn}`
    ? serveRepository(remote)(request)
    : answer(401, `You sent ${signInOf(request)}`);
const answer = (statusCode: number, text = '') => ({
  url,
  statusCode,
  statusMessage: 'Answer',
  headers: {},
  body: (async function* () {
    yield new TextEncoder().encode(text);
  })(),
});

async function show(
  gitAccounts = [{ origin, username: '', password: '' }],
  dialogs?: ReactNode,
) {
  gitFs = createNewFsInstance(false);
  render(
    <Provider store={store}>
      <ProductThemeProvider preference="light">
        <RapidCmi5OptsProvider
          opts={{
            userAuth: {
              userName: 'Ada',
              userEmail: 'Ada@example.com',
              gitAccounts: gitAccounts.filter((account) => account.password),
            },
            handleOverrideGlobalGitConfig: keepAuthor,
          }}
        >
          <GitContextProvider>
            <>
              <StartScreen />
              {dialogs}
            </>
          </GitContextProvider>
        </RapidCmi5OptsProvider>
      </ProductThemeProvider>
    </Provider>,
  );
  await waitFor(() =>
    expect(
      screen.queryByRole('group', { name: 'Loading projects' }),
    ).toBeNull(),
  );
}

const dialog = () => within(screen.getByRole('dialog'));
const button = (name: string) => dialog().getByRole('button', { name });
const press = (name: string) => userEvent.click(button(name));
const field = (name: RegExp) => dialog().getByRole('textbox', { name });
const userNameField = () => field(/User name/);
const repositoryField = () => field(/Repository URL/);
const authorNameField = () => field(/Author name/);
const authorEmailField = () => field(/Author email/);
const projectNameField = () => field(/Project name/);

const accessField = () =>
  dialog().getByLabelText(/Personal access token/, { selector: 'input' });
async function enter(element: HTMLElement, text: string) {
  await userEvent.clear(element);
  await userEvent.click(element);
  if (text) await userEvent.paste(text);
}

/** Opens the dialog and enters the address, without cloning it. */
async function fillIn(address = url) {
  await userEvent.click(await screen.findByRole('button', { name: 'Clone' }));
  await screen.findByRole('dialog');
  await enter(repositoryField(), address);
}
async function clone() {
  await fillIn();
  await press('Clone');
}
const enterSignIn = async (user: string, word: string) => {
  await waitFor(() => expect(accessField()).toBeEnabled());
  await enter(userNameField(), user);
  await enter(accessField(), word);
};

/** The dialog is gone and the author sees the project. */
async function expectOpen({ hasCourse = true, name = 'harbor' } = {}) {
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), {
    timeout: 10_000,
  });
  const { repoManager } = store.getState();
  expect(repoManager.repoAccessObject?.repoName).toBe(name);
  expect(repoManager.fileState.selectedCourse?.basePath).toBe(
    hasCourse ? 'harbor' : undefined,
  );
}
const expectNotOpen = () => {
  expect(currentViewMode(store.getState())).toBe(ViewModeEnum.RepoSelector);
  expect(store.getState().repoManager.repoAccessObject).toBeNull();
};
const alert = () => dialog().findByRole('alert');
const expectSignInAsked = () =>
  waitFor(() =>
    expect(userNameField()).toHaveAccessibleDescription(
      'This server asks you to sign in.',
    ),
  );

/** A project is listed once all of it is in the picked folder. */
const isListed = () => mockSaved.size > 0;

/** Everything that outlives the running app, and every text on the page. */
const written = () =>
  [
    ...parent.files().map((path) => parent.text(path)),
    JSON.stringify([...mockSaved]),
    JSON.stringify(store.getState()),
    JSON.stringify({ ...localStorage, ...sessionStorage }),
    ...[console.log, console.warn, console.error].map((log) =>
      jest.mocked(log).mock.calls.flat().map(String).join(),
    ),
    document.body.textContent,
  ].join();

beforeEach(() => {
  remote = mkdtempSync(`${tmpdir()}/rapidcmi5-clone-page-`);
  inRemote('init', '-b', 'lessons');
  parent = new TestFolder('projects');
  parent.put('other/notes.md', 'Original');
  picker = jest.fn(async () => parent.handle());
  window.showDirectoryPicker = picker;
  mockSaved.clear();
  jest.clearAllMocks();
  mockServer.mockImplementation((request) => serveRepository(remote)(request));
  setWebLocks(createWebLocks());
  store.dispatch(setCurrentRepo(null));
  store.dispatch(changeViewMode(ViewModeEnum.RepoSelector));
  for (const kind of ['log', 'warn', 'error'] as const)
    jest.spyOn(console, kind).mockImplementation(() => undefined);
});

afterEach(async () => {
  await gitFs.closeStore('picked-folders');
  forgetTypedAccounts();
  rmSync(remote, { recursive: true, force: true });
  window.showDirectoryPicker = originalPicker;
  setWebLocks(pageLocks);
  jest.useRealTimers();
  jest.restoreAllMocks();
});

// Each case renders the whole start screen and clones a project.
jest.setTimeout(30_000);

it('clones an open repository without a sign-in and opens its course', async () => {
  commitCourse();
  await show();
  await clone();
  await expectOpen();

  expect(parent.text('harbor/harbor/lesson-1/slide-1.md')).toBe('# Tides');
  expect(parent.text('harbor/.rapid-git/HEAD')).toBe(
    'ref: refs/heads/lessons\n',
  );
  const config = parent.text('harbor/.rapid-git/config');
  expect(config).toContain(`url = ${url}`);
  expect(config).toContain('ada@example.com');
  expect(mockServer.mock.calls.map(([request]) => signInOf(request))).toEqual(
    mockServer.mock.calls.map(() => undefined),
  );
  expect(picker).toHaveBeenCalledTimes(1);
  expect(keepAuthor).not.toHaveBeenCalled();
});

it('opens a repository that has no saves', async () => {
  await show();
  await clone();
  await expectOpen({ hasCourse: false });
  expect(parent.text('harbor/.rapid-git/config')).toContain(`url = ${url}`);
});

it('takes only the project that is deleted off the list', async () => {
  let git: ContextType<typeof GitContext> | undefined;
  const Probe = () => {
    git = useContext(GitContext);
    return null;
  };
  commitCourse();
  await show(undefined, <Probe />);
  const listed = async () =>
    (await gitFs.getRecentProjects()).map(({ name }) => name);
  await clone();
  await expectOpen();
  const folder = store.getState().repoManager.repoAccessObject;
  expect(await listed()).toEqual(['harbor']);

  jest.spyOn(BrowserStore, 'open').mockResolvedValue(projectsOn(() => zenFs));
  await zenFs.promises.mkdir('/inBrowser');
  await act(async () => git?.openSandbox());
  expect(store.getState().repoManager.repoAccessObject).not.toEqual(folder);
  await act(async () => git?.handleDeleteCurrentRepo());
  expectNotOpen();
  expect(await listed()).toEqual(['harbor']);

  act(() => {
    store.dispatch(setCurrentRepo(folder));
  });
  await act(async () => git?.handleDeleteCurrentRepo());
  expect(await listed()).toEqual([]);
  expect(parent.files()).toEqual(['other/notes.md']);
});

describe('a repository that needs a sign-in', () => {
  beforeEach(() => {
    commitCourse();
    mockServer.mockImplementation(protectedServer);
  });

  it('asks for it, refuses a wrong one and opens with the right one', async () => {
    await show();
    await fillIn();
    await enter(projectNameField(), 'harbor');
    await press('Clone');
    await expectSignInAsked();
    expect(repositoryField()).toHaveValue(url);
    expect(projectNameField()).toHaveValue('harbor');
    expect(parent.files()).toEqual(['other/notes.md']);

    await enterSignIn('ada', 'other-made-up');
    await press('Clone');
    await waitFor(() =>
      expect(accessField()).toHaveAccessibleDescription(
        'This server refused the sign-in. Check the user name and the token.',
      ),
    );
    expect(written()).not.toContain('other-made-up');
    expect(typedAccountFor(origin)).toBeUndefined();

    await enterSignIn('ada', password);
    await press('Clone');
    await expectOpen();
    expect(picker).toHaveBeenCalledTimes(3);
  });

  it('keeps the typed sign-in for its server while the app runs, and writes it nowhere', async () => {
    await show();
    await fillIn();
    await press('Advanced');
    await enterSignIn('ada', password);
    await press('Clone');
    await expectOpen();

    expect(typedAccountFor(origin)).toEqual({
      origin,
      username: 'ada',
      password,
    });
    expect(typedAccountFor(`${origin}:8443`)).toBeUndefined();
    expect(typedAccountFor('https://other.example.com')).toBeUndefined();
    expect(written()).toContain(url);
    expect(written()).not.toContain(password);
    expect(written()).not.toContain(signedIn);
  });

  it('sends the typed sign-in with a Push of the cloned project', async () => {
    // The repository on the server has its branch checked out.
    inRemote('config', 'receive.denyCurrentBranch', 'ignore');
    await show(
      [],
      <NotificationsProvider>
        <SelectGitDialogs />
      </NotificationsProvider>,
    );
    await fillIn();
    await press('Advanced');
    await enterSignIn('ada', password);
    await press('Clone');
    await expectOpen();
    mockServer.mockClear();

    act(() => {
      store.dispatch(
        setModal({ type: gitPushModalId, id: null, name: null, meta: {} }),
      );
    });
    await waitFor(() => expect(field(/^User name/)).toHaveValue('ada'));
    expect(
      dialog().getByLabelText(/^Personal access token/, { selector: 'input' }),
    ).toHaveValue(password);
    await waitFor(() => expect(button('Push')).toBeEnabled());
    await press('Push');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), {
      timeout: 10_000,
    });
    const sent = mockServer.mock.calls.map(([request]) => request);
    expect(sent.some((one) => one.url.includes('git-receive-pack'))).toBe(true);
    expect(signInOf(sent[sent.length - 1])).toBe(`Basic ${signedIn}`);
  });

  describe('after one was typed for its server', () => {
    const replaced = { origin, username: 'ada', password: 'other-made-up' };

    /** Clones with a typed sign-in, and opens the dialog for the next clone. */
    async function cloneAndFillIn(saved: GitAccount[], next = url) {
      await show(saved);
      await fillIn();
      await press('Advanced');
      await enterSignIn('ada', password);
      await press('Clone');
      await expectOpen();
      mockServer.mockClear();
      await fillIn(next);
      await enter(projectNameField(), 'second');
      await press('Advanced');
    }
    const sentSignIns = () => [
      ...new Set(mockServer.mock.calls.map(([request]) => signInOf(request))),
    ];

    it.each([
      ['with none saved', [], protectedServer, `Basic ${signedIn}`],
      [
        'over an older saved one',
        [replaced],
        protectedServer,
        `Basic ${signedIn}`,
      ],
      // An open repository never asks for it, so nothing is sent.
      [
        'over an older saved one, for an open repository',
        [replaced],
        (request: Parameters<Request>[0]) => serveRepository(remote)(request),
        undefined,
      ],
    ])(
      'fills in that one again and keeps it, %s',
      async (_case, saved, server, sent) => {
        await cloneAndFillIn(saved);
        mockServer.mockImplementation(server);
        expect(userNameField()).toHaveValue('ada');
        expect(accessField()).toHaveValue(password);
        expect(userNameField()).toHaveAccessibleDescription(
          'Entered earlier for git.example.com. It is not saved.',
        );
        await press('Clone');
        await expectOpen({ name: 'second' });
        expect(sentSignIns()).toEqual([sent]);
        // The next pull or push asks here for its sign-in.
        expect(accountForRemote(saved, url)?.password).toBe(password);
        expect(written()).not.toContain(password);
      },
    );

    it('fills in and sends nothing for another port', async () => {
      await cloneAndFillIn([], `${origin}:8443/team/harbor.git`);
      expect(userNameField()).toHaveValue('');
      expect(accessField()).toHaveValue('');
      await press('Clone');
      await expectSignInAsked();
      expect(sentSignIns()).toEqual([undefined]);
    });
  });

  it('sends a saved sign-in only to its own server', async () => {
    await show([{ origin, username: 'ada', password }]);
    await fillIn(`${origin}:8443/team/harbor.git`);
    await press('Clone');
    await expectSignInAsked();
    expect(mockServer.mock.calls.map(([request]) => signInOf(request))).toEqual(
      [undefined],
    );
    await enter(repositoryField(), url);
    await press('Clone');
    await expectOpen();
  });

  it('shows and logs nothing of an answer that repeats the sign-in', async () => {
    mockServer.mockImplementation(async (request) =>
      answer(500, `${signInOf(request)} ${password}`),
    );
    await show();
    await fillIn();
    await press('Advanced');
    await enterSignIn('ada', password);
    await press('Clone');
    expect(await alert()).toHaveTextContent(
      'The project could not be cloned. Try again.',
    );
    expect(written()).not.toContain(password);
    expect(written()).not.toContain(signedIn);
    expect(parent.files()).toEqual(['other/notes.md']);
  });
});

describe('the commit author', () => {
  beforeEach(commitCourse);

  it('is asked for before the folder and the server', async () => {
    await show();
    await fillIn();
    await press('Advanced');
    await enter(authorNameField(), '');
    await enter(authorEmailField(), '');
    await press('Clone');
    await waitFor(() => expect(authorNameField()).toHaveFocus());
    expect(authorNameField()).toBeInvalid();
    expect(authorEmailField()).toBeInvalid();
    expect(picker).not.toHaveBeenCalled();
    expect(mockServer).not.toHaveBeenCalled();
  });

  it('is kept for new projects only when asked', async () => {
    await show();
    await fillIn();
    await press('Advanced');
    await enter(authorNameField(), 'Pen Name');
    await userEvent.click(
      dialog().getByRole('checkbox', { name: 'Remember as my Git account' }),
    );
    await press('Clone');
    await expectOpen();
    expect(keepAuthor.mock.calls).toEqual([
      [{ authorName: 'Pen Name', authorEmail: 'ada@example.com' }],
    ]);
    expect(parent.text('harbor/.rapid-git/config')).toContain('Pen Name');
  });

  it('is kept without the sign-in that was typed for the clone', async () => {
    mockServer.mockImplementation(protectedServer);
    await show();
    await fillIn();
    await press('Advanced');
    await enterSignIn('ada', password);
    await userEvent.click(
      dialog().getByRole('checkbox', { name: 'Remember as my Git account' }),
    );
    await press('Clone');
    await expectOpen();
    expect(keepAuthor.mock.calls).toStrictEqual([
      [{ authorName: 'Ada', authorEmail: 'ada@example.com' }],
    ]);
  });
});

describe('a clone that did not work', () => {
  beforeEach(commitCourse);

  it('goes back to the form when the folder window is closed', async () => {
    picker.mockRejectedValueOnce(new DOMException('Closed', 'AbortError'));
    await show();
    await clone();
    await waitFor(() => expect(button('Clone')).toBeEnabled());
    expect(repositoryField()).toHaveValue(url);
    expect(dialog().queryByRole('alert')).toBeNull();
    expect(mockServer).not.toHaveBeenCalled();

    await press('Clone');
    await expectOpen();
  });

  it.each([
    [404, /Repository URL/, 'No repository was found at this URL.'],
    [200, /Repository URL/, 'No repository was found at this URL.'],
    [403, /Personal access token/, signInRefusedMessages[403]],
  ])(
    'names the field after an answer %s without a repository',
    async (status, name, message) => {
      mockServer.mockImplementation(async () => answer(status, '<html>'));
      await show();
      await clone();
      await waitFor(() =>
        expect(
          dialog().getByLabelText(name, { selector: 'input' }),
        ).toHaveAccessibleDescription(expect.stringContaining(message)),
      );
      expect(parent.files()).toEqual(['other/notes.md']);
      expectNotOpen();
    },
  );

  it('refuses a name that is in use, on the name, before it asks the server', async () => {
    parent.put('harbor/notes.md', 'Original');
    await show();
    await clone();
    await waitFor(() =>
      expect(projectNameField()).toHaveAccessibleDescription(
        expect.stringContaining(repoNameInUseMessage),
      ),
    );
    expect(mockServer).not.toHaveBeenCalled();
    expect(parent.files()).toEqual(['other/notes.md', 'harbor/notes.md']);
    expectNotOpen();
  });

  it.each([
    ['never starts', () => new Promise<never>(() => undefined)],
    [
      'starts and never ends',
      async () => ({
        ...answer(401),
        body: (async function* () {
          yield new TextEncoder().encode('Sign');
          await new Promise(() => undefined);
        })(),
      }),
    ],
  ])('can be tried again after an answer that %s', async (_case, stalled) => {
    await show();
    await fillIn();
    const asked = new Promise<void>((resolve) =>
      mockServer.mockImplementation(() => {
        resolve();
        return stalled();
      }),
    );
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] });
    act(() => button('Clone').click());
    await act(async () => {
      await asked;
      await jest.advanceTimersByTimeAsync(31_000);
    });
    jest.useRealTimers();
    expect(await alert()).toHaveTextContent("Couldn't reach git.example.com.");
    expect(parent.files()).toEqual(['other/notes.md']);

    mockServer.mockImplementation((request) =>
      serveRepository(remote)(request),
    );
    await press('Try again');
    await expectOpen();
  });

  it('names the place when the browser does not allow to save there', async () => {
    picker.mockRejectedValueOnce(new DOMException('No', 'NotAllowedError'));
    await show();
    await clone();
    expect(
      await dialog().findByText(/did not allow saving in that folder/),
    ).toBeVisible();
    expect(parent.files()).toEqual(['other/notes.md']);
  });

  it('removes what it made when the connection breaks, and works on the next try', async () => {
    const breaking: Request = async (request) => {
      if (!request.body) return serveRepository(remote)(request);
      throw new TypeError('Failed to fetch');
    };
    mockServer.mockImplementation(breaking);
    await show();
    await clone();
    expect(await alert()).toHaveTextContent('server');
    expect([...parent.root.keys()]).toEqual(['other']);
    expectNotOpen();

    mockServer.mockImplementation((request) =>
      serveRepository(remote)(request),
    );
    await press('Try again');
    await expectOpen();
    expect(picker).toHaveBeenCalledTimes(2);
  });

  it('names the folder that could not be removed', async () => {
    parent.before = (made, path) => {
      if (made === 'close' && path.endsWith('/slide-1.md'))
        throw new DOMException('Full', 'QuotaExceededError');
      if (made === 'removeEntry')
        throw new DOMException('Refused', 'NotAllowedError');
    };
    await show();
    await clone();
    expect(await alert()).toHaveTextContent('left at harbor');
    expectNotOpen();
  });

  it('names the folder of a write that never ends', async () => {
    await show();
    await fillIn();
    const writing = parent.pause('close', 'harbor/harbor/lesson-1/slide-1.md');
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] });
    act(() => button('Clone').click());
    await act(async () => {
      await writing.started;
      await jest.advanceTimersByTimeAsync(61_000);
    });
    expect(dialog().getByRole('alert')).toHaveTextContent('left at harbor');
    expectNotOpen();
    await act(async () => {
      writing.resume();
      await jest.runOnlyPendingTimersAsync();
    });
  });

  it('says that the project is there when its settings were not saved', async () => {
    parent.before = (made, path) => {
      if (isListed() && made === 'close' && path.endsWith('.rapid-git/config'))
        throw new DOMException('Full', 'QuotaExceededError');
    };
    await show();
    await clone();
    expect(await alert()).toHaveTextContent(
      'The project was cloned into "harbor", but its settings were not saved.',
    );
    expect(parent.text('harbor/harbor/lesson-1/slide-1.md')).toBe('# Tides');
    expect(
      await screen.findByRole('button', { name: 'Open harbor', hidden: true }),
    ).toBeInTheDocument();
    expect(currentViewMode(store.getState())).toBe(ViewModeEnum.RepoSelector);
  });
});

it('lists a project that was cloned but could not be opened', async () => {
  commitCourse();
  await show();
  await fillIn();
  // The course is read again only when the project opens, and no answer comes.
  let answerRead = () => undefined as void;
  let reach = () => undefined as void;
  const answered = new Promise<void>((resolve) => (answerRead = resolve));
  const reading = new Promise<void>((resolve) => (reach = resolve));
  parent.beforeRead = async (_call, path) => {
    if (!isListed() || !path.startsWith('harbor/harbor')) return;
    reach();
    await answered;
  };
  jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] });
  act(() => button('Clone').click());
  await act(async () => {
    await reading;
    await jest.advanceTimersByTimeAsync(91_000);
  });
  expect(dialog().getByRole('alert')).toHaveTextContent(
    'The project was cloned into "harbor", but it could not be opened. Open it from Recent projects.',
  );
  await act(async () => {
    answerRead();
    await jest.runOnlyPendingTimersAsync();
  });
  jest.useRealTimers();
  expect(currentViewMode(store.getState())).toBe(ViewModeEnum.RepoSelector);

  await press('Cancel');
  parent.beforeRead = () => undefined;
  await userEvent.click(
    await screen.findByRole('button', { name: 'Open harbor' }),
  );
  await expectOpen();
});
