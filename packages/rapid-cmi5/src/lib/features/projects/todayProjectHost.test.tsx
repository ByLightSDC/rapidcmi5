import { ContextType, useContext, useEffect, useRef, useState } from 'react';
import { ProductThemeProvider } from '@rapid-cmi5/ui';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Provider } from 'react-redux';
import { createNewFsInstance } from '../../services/storage/gitFsInstance';
import type { GitFS } from '../../services/storage/fileSystem';
import { TestFolder } from '../../services/storage/test/folderHandle';
import {
  createWebLocks,
  setWebLocks,
} from '../../services/storage/test/webLocks';
import { writerLockName } from '../../services/storage/writerLock';
import { GitContext, GitContextProvider } from '../../state/session/GitContext';
import { setCurrentRepo } from '../../state/store/repoManagerReducer';
import { store } from '../../state/store/store';
import { RecentProjects } from './RecentProjects';
import { Opening, todayProjectHost } from './todayProjectHost';

// The screen, the host and the file system are the real ones. Only the browser
// and the desktop app below them are replaced.
const mockSaved = new Map<string, unknown>();
let mockListError: Error | undefined;
let mockReadError: Error | undefined;
jest.mock('idb-keyval', () => ({
  get: async (key: string) => {
    if (mockReadError) throw mockReadError;
    return mockSaved.get(key);
  },
  getMany: async (keys: string[]) => keys.map((key) => mockSaved.get(key)),
  keys: async () => {
    if (mockListError) throw mockListError;
    return [...mockSaved.keys()];
  },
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

const fakeIndexedDb: typeof import('fake-indexeddb') = process
  .getBuiltinModule('node:module')
  .createRequire(__filename)('fake-indexeddb');
const pageIndexedDb = window.indexedDB;
const pageLocks = navigator.locks;
const originalPicker = window.showDirectoryPicker;
const onHeld = jest.fn<void, [Opening]>();
let gitFs: GitFS;

function Screen({ isDesktop }: { isDesktop: boolean }) {
  const git = useContext(GitContext);
  const latest = useRef<ContextType<typeof GitContext>>(git);
  useEffect(() => {
    latest.current = git;
  });
  const [host] = useState(() =>
    todayProjectHost(() => latest.current, { isDesktop, onHeld }),
  );
  return (
    <RecentProjects
      host={host}
      environment={
        isDesktop
          ? { kind: 'desktop' }
          : {
              kind: 'browser',
              canPickFolder: true,
              storageAvailable: true,
              sitesExpire: false,
            }
      }
      onNewProject={jest.fn()}
      onClone={jest.fn()}
      onOpened={jest.fn()}
      desktopAppUrl="https://example.com/app"
      canLocate={!isDesktop}
      offerTutorial={!isDesktop}
      whileOpening="refuse"
    />
  );
}

async function show(isDesktop: boolean) {
  gitFs = createNewFsInstance(isDesktop);
  const user = userEvent.setup();
  const view = render(
    <Provider store={store}>
      <ProductThemeProvider preference="light">
        <GitContextProvider>
          <Screen isDesktop={isDesktop} />
        </GitContextProvider>
      </ProductThemeProvider>
    </Provider>,
  );
  await waitFor(() =>
    expect(
      screen.queryByRole('group', { name: 'Loading projects' }),
    ).toBeNull(),
  );
  return { user, ...view };
}

const button = (name: string | RegExp) => screen.findByRole('button', { name });

beforeEach(() => {
  mockSaved.clear();
  mockListError = undefined;
  mockReadError = undefined;
  onHeld.mockClear();
  setWebLocks(createWebLocks());
  store.dispatch(setCurrentRepo(null));
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(async () => {
  await gitFs.closeStore('picked-folders');
  Reflect.deleteProperty(window, 'fsApi');
  window.showDirectoryPicker = originalPicker;
  window.indexedDB = pageIndexedDb;
  setWebLocks(pageLocks);
  jest.restoreAllMocks();
});

describe('in the browser', () => {
  const save = (folder: TestFolder, id = 'one') =>
    mockSaved.set(`courses/${id}`, {
      id,
      name: folder.name,
      isValid: true,
      lastAccessed: '2026-01-01T00:00:00.000Z',
      dirHandle: folder.handle(),
    });

  it('keeps a project whose permission was refused, and asks again', async () => {
    const folder = new TestFolder('Networks');
    folder.permission = 'denied';
    save(folder);
    const { user } = await show(false);
    expect(screen.getByText('Folder · needs permission')).toBeTruthy();

    await user.click(await button('Open Networks'));
    expect(await screen.findByText(/^Permission denied/)).toBeTruthy();
    // The permission is there now, so the same button gets further.
    folder.permission = 'granted';
    folder.isMissing = true;
    await user.click(await button('Try again to open Networks'));
    expect(await screen.findByText(/^Not found/)).toBeTruthy();
    expect(mockSaved.has('courses/one')).toBe(true);
  });

  it('tells two folders of the same name apart by when they were added', async () => {
    const tab = createNewFsInstance(false);
    for (let count = 0; count < 2; count += 1) {
      const folder = new TestFolder('Networks');
      folder.put('.rapid-git/HEAD', 'ref: refs/heads/main\n');
      folder.put(
        '.rapid-git/config',
        '[core]\n\trepositoryformatversion = 0\n',
      );
      window.showDirectoryPicker = async () => folder.handle();
      await tab.openLocalRepo();
    }
    await tab.closeStore('picked-folders');
    await show(false);
    expect(screen.getAllByText(/^Added .*\d/)).toHaveLength(2);
  });

  it('asks about another folder, and changes nothing on Cancel', async () => {
    const folder = new TestFolder('Networks');
    folder.isMissing = true;
    save(folder);
    const other = new TestFolder('Basics');
    other.put('.rapid-git/HEAD', 'ref: refs/heads/main\n');
    window.showDirectoryPicker = async () => other.handle();
    const before = mockSaved.get('courses/one');
    const { user } = await show(false);
    await user.click(await button('Open Networks'));
    await user.click(await button('Locate folder… for Networks'));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/holds the project Basics/)).toBeTruthy();
    await user.click(within(dialog).getByText('Cancel'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByText(/^Not found/)).toBeTruthy();
    expect(screen.queryByText(/Couldn't (open|locate)/)).toBeNull();
    expect(mockSaved.get('courses/one')).toBe(before);
  });

  it('copies nothing of an older project when the screen goes away during its question', async () => {
    const folder = new TestFolder('Networks');
    folder.put('.git/HEAD', 'ref: refs/heads/main\n');
    save(folder);
    const { user, unmount } = await show(false);
    await user.click(await button('Open Networks'));
    await screen.findByTestId('repository-compatibility-dialog');
    unmount();
    // The storage closes only when no work on it is left.
    await gitFs.closeStore('picked-folders');
    expect(folder.files()).toEqual(['.git/HEAD']);
  });

  it('leaves a folder that another tab holds to the app, without an error on the row', async () => {
    save(new TestFolder('Networks'));
    let close: () => void = () => undefined;
    const closed = new Promise<void>((resolve) => (close = resolve));
    const { user } = await show(false);
    const holding = navigator.locks.request(
      writerLockName('picked-folders'),
      () => closed,
    );
    await user.click(await button('Open Networks'));
    await waitFor(() =>
      expect(onHeld).toHaveBeenCalledWith({ type: 'recent', id: 'one' }),
    );
    await waitFor(() => expect(screen.queryByText('Opening…')).toBeNull());
    expect(screen.queryByText(/Couldn't open/)).toBeNull();
    await act(async () => {
      close();
      await holding;
    });
  });

  describe('removing a project from the list', () => {
    const rename = [{ version: 1, copy: '.a.md.renaming' }];
    const remove = async (user: ReturnType<typeof userEvent.setup>) => {
      await user.click(await button('Project options for Networks'));
      await user.click(
        screen.getByRole('menuitem', { name: 'Remove from list' }),
      );
    };

    it('waits for the other tab that has a folder open', async () => {
      save(new TestFolder('Networks'));
      let close: () => void = () => undefined;
      const closed = new Promise<void>((resolve) => (close = resolve));
      const { user } = await show(false);
      const holding = navigator.locks.request(
        writerLockName('picked-folders'),
        () => closed,
      );
      await remove(user);
      expect(
        await screen.findByText(
          "Couldn't remove Networks: Another tab has a project folder open. Close that tab, then remove this project.",
        ),
      ).toBeTruthy();
      expect(mockSaved.has('courses/one')).toBe(true);
      await act(async () => {
        close();
        await holding;
      });

      await remove(user);
      await waitFor(() =>
        expect(
          screen.queryByRole('button', { name: 'Open Networks' }),
        ).toBeNull(),
      );
      expect(mockSaved.has('courses/one')).toBe(false);
    });

    it('keeps a project whose rename is not finished, and says what to do', async () => {
      save(new TestFolder('Networks'));
      mockSaved.set('temporary-names/one', rename);
      const { user } = await show(false);
      await remove(user);
      expect(
        await screen.findByText(
          /^Couldn't remove Networks: .* reload this page and open the project to repair it\./,
        ),
      ).toBeTruthy();
      expect(await button('Open Networks')).toBeTruthy();
      expect([...mockSaved.keys()]).toEqual([
        'courses/one',
        'temporary-names/one',
      ]);
    });
  });

  it('says that the tutorial was not made when the browser aborts its storage', async () => {
    window.indexedDB = new fakeIndexedDb.IDBFactory();
    const open = window.indexedDB.open.bind(window.indexedDB);
    jest.spyOn(window.indexedDB, 'open').mockImplementation((...args) => {
      const request = open(...args);
      request.addEventListener('upgradeneeded', () =>
        request.transaction?.abort(),
      );
      return request;
    });
    const { user } = await show(false);
    await user.click(await button('Open RapidCMI5 tutorial'));
    expect(
      await screen.findByText(/^Couldn't open RapidCMI5 tutorial: The browser/),
    ).toBeTruthy();
    expect(await button('Try again to open RapidCMI5 tutorial')).toBeTruthy();
  });

  it('says that a project was not opened when the read of its shortcut is aborted', async () => {
    save(new TestFolder('Networks'));
    const picker = jest.fn();
    window.showDirectoryPicker = picker;
    const { user } = await show(false);
    mockReadError = new DOMException('Aborted', 'AbortError');
    await user.click(await button('Open Networks'));
    expect(
      await screen.findByText(/^Couldn't open Networks: The browser/),
    ).toBeTruthy();
    expect(picker).not.toHaveBeenCalled();
  });

  it('says nothing when the author closes the folder picker', async () => {
    save(new TestFolder('Networks'));
    const picker = jest.fn(() =>
      Promise.reject(new DOMException('No folder was chosen', 'AbortError')),
    );
    window.showDirectoryPicker = picker;
    const { user } = await show(false);
    await user.click(await button('Open folder'));
    await waitFor(() => expect(picker).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByText('Opening…')).toBeNull());
    expect(screen.queryByText(/Couldn't open/)).toBeNull();
  });

  it('shows why a project failed while a search hides it', async () => {
    const folder = new TestFolder('Networks');
    save(folder);
    save(new TestFolder('Security'), 'two');
    const { user } = await show(false);
    let resume: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (resume = resolve));
    const read = jest.fn((call: string) =>
      call === 'keys' ? held : undefined,
    );
    folder.beforeRead = read;
    await user.click(await button('Open Networks'));
    await waitFor(() => expect(read).toHaveBeenCalledWith('keys', ''));
    const field = screen.getByRole<HTMLInputElement>('textbox', {
      name: 'Search projects',
    });
    // At once, because the waiting screen of a slow opening takes the focus.
    await user.click(field);
    await user.paste('security');
    await user.keyboard('{Enter}');
    folder.isMissing = true;
    await act(async () => resume());
    expect(
      await screen.findByText("Couldn't open Networks: it was not found", {
        ignore: '[role="status"]',
      }),
    ).toBeTruthy();
    expect(field.value).toBe('security');
  });

  it('says that the list cannot be read, and reads it again', async () => {
    save(new TestFolder('Networks'));
    mockListError = new Error('The database is closed');
    const { user } = await show(false);
    expect(screen.getByText(/Couldn't read your recent projects/)).toBeTruthy();
    mockListError = undefined;
    await user.click(await button('Try again'));
    expect(await button('Open Networks')).toBeTruthy();
  });
});

describe('on desktop', () => {
  const project = {
    id: 'Networks',
    name: 'Networks',
    isValid: true,
    lastAccessed: '2026-01-01T00:00:00.000Z',
  };
  let calls: string[];
  let answers: Record<string, () => unknown>;

  beforeEach(() => {
    calls = [];
    answers = {
      getRecentProjects: () => [project],
      openProject: () => true,
      stat: () => null,
    };
    Reflect.set(
      window,
      'fsApi',
      new Proxy(
        {},
        {
          get:
            (_target, name: string) =>
            async (...args: unknown[]) => {
              calls.push(`${name} ${args[0] ?? ''}`.trim());
              return answers[name]?.();
            },
        },
      ),
    );
  });

  it('says that the list cannot be read instead of showing a first visit', async () => {
    answers.getRecentProjects = () => {
      throw new Error('EACCES');
    };
    await show(true);
    expect(screen.getByText(/Couldn't read your recent projects/)).toBeTruthy();
    expect(screen.queryByText('Create your first project')).toBeNull();
  });

  it('keeps a project whose folder is gone, without Locate', async () => {
    const { user } = await show(true);
    await user.click(await button('Open Networks'));
    expect(await screen.findByText(/^Not found/)).toBeTruthy();
    expect(await button('Try again to open Networks')).toBeTruthy();
    expect(await button('Remove from list: Networks')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Locate/ })).toBeNull();
    expect(calls).not.toContain('removeRecentProject Networks');
  });

  it('says why a project is not opened', async () => {
    answers.projectLocation = () => {
      throw new Error(
        "Error invoking remote method 'fs:projectLocation': ProjectRefusedError: The project folder is a link.",
      );
    };
    const { user } = await show(true);
    await user.click(await button('Open Networks'));
    expect(
      await screen.findByText(
        "Can't open Networks: The project folder is a link.",
      ),
    ).toBeTruthy();
  });

  it('says nothing when the author leaves the project to another RapidCMI5', async () => {
    answers.stat = () => ({ isDirectory: true });
    answers.openProject = () => false;
    const { user } = await show(true);
    await user.click(await button('Open Networks'));
    await waitFor(() => expect(calls).toContain('openProject Networks'));
    await waitFor(() => expect(screen.queryByText('Opening…')).toBeNull());
    expect(screen.queryByText(/Couldn't open|Can't open/)).toBeNull();
    expect(calls).not.toContain('addRecentProject Networks');
  });

  it('removes only the list entry of a project and leaves its folder', async () => {
    const { user } = await show(true);
    calls = [];
    await user.click(await button('Project options for Networks'));
    const item = screen.getByRole('menuitem', { name: /^Remove from list/ });
    expect(item.textContent).toContain('The project folder stays');
    await user.click(item);
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Open Networks' }),
      ).toBeNull(),
    );
    expect(calls).toEqual(['removeRecentProject Networks']);
  });
});
