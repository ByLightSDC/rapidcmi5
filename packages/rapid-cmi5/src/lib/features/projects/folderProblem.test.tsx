import '@testing-library/jest-dom';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { Provider } from 'react-redux';
import YAML from 'yaml';
import { defaultCourseData, ProductThemeProvider } from '@rapid-cmi5/ui';

import { GitContextProvider } from '../../state/session/GitContext';
import {
  KeptFileError,
  StalledWriteError,
} from '../../services/storage/folderStore';
import { GitFS } from '../../services/storage/fileSystem';
import { createNewFsInstance } from '../../services/storage/gitFsInstance';
import { TestFolder } from '../../services/storage/test/folderHandle';
import {
  createWebLocks,
  setWebLocks,
} from '../../services/storage/test/webLocks';
import { writerLockName } from '../../services/storage/writerLock';
import { setCurrentRepo } from '../../state/store/repoManagerReducer';
import { store } from '../../state/store/store';
import FolderTroubleNotice from './FolderTroubleNotice';
import { StartScreen } from './StartScreen';

// Git needs a file system that has promises, also when it only uses folders.
jest.mock('@zenfs/core', () => {
  const { createFsFromVolume, Volume } =
    jest.requireActual<typeof import('memfs')>('memfs');
  return {
    fs: createFsFromVolume(new Volume()),
    StoreFS: class {},
    SyncTransaction: class {},
    Sync: (FileSystem: unknown) => FileSystem,
  };
});

// Everything above the browser is real. The folders below fail as it reports it.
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

const mockToaster = jest.fn();
jest.mock('@rapid-cmi5/ui', () => ({
  ...jest.requireActual('@rapid-cmi5/ui'),
  useToaster: () => mockToaster,
}));
jest.mock('../../state/dialogs/useRC5Prompts', () => ({
  useRC5Prompts: () => ({}),
}));

const pageLocks = navigator.locks;
const originalPicker = window.showDirectoryPicker;
const click = async (name: string | RegExp) =>
  fireEvent.click(await screen.findByRole('button', { name }));
const message = (text: string | RegExp) =>
  screen.findByText(text, { ignore: '[role="status"]' }, { timeout: 5000 });

describe('a recent project whose folder has a problem', () => {
  let gitFs: GitFS;
  let folder: TestFolder;
  let listed: unknown;

  beforeEach(async () => {
    mockToaster.mockClear();
    mockSaved.clear();
    setWebLocks(createWebLocks());
    store.dispatch(setCurrentRepo(null));
    folder = new TestFolder('field-course');
    for (const [id, saved] of [
      ['recent-1', folder],
      ['recent-2', new TestFolder('safety-course')],
    ] as const)
      mockSaved.set(`courses/${id}`, {
        id,
        name: saved.name,
        isValid: true,
        lastAccessed: '2026-01-01T00:00:00.000Z',
        dirHandle: saved.handle(),
      });
    listed = mockSaved.get('courses/recent-1');
    gitFs = createNewFsInstance(false);
    for (const method of ['error', 'log', 'warn'] as const)
      jest.spyOn(console, method).mockImplementation(() => undefined);
    window.showDirectoryPicker = jest
      .fn()
      .mockRejectedValue(new Error('No folder may be asked for.'));
    render(
      <Provider store={store}>
        <ProductThemeProvider preference="light">
          <GitContextProvider>
            <StartScreen />
          </GitContextProvider>
        </ProductThemeProvider>
      </Provider>,
    );
    await screen.findByRole('button', { name: 'Open field-course' });
  });

  afterEach(async () => {
    await gitFs.closeStore('picked-folders');
    window.showDirectoryPicker = originalPicker;
    setWebLocks(pageLocks);
    jest.restoreAllMocks();
  });

  /** Nothing about the project has changed in the list. */
  const isKept = () => mockSaved.get('courses/recent-1') === listed;

  it('stays without permission, and asks again after a click', async () => {
    folder.permission = 'denied';
    await click('Open field-course');
    expect(await message(/^Permission denied\./)).toBeInTheDocument();
    expect(isKept()).toBe(true);
    expect(mockToaster).not.toHaveBeenCalled();

    // The permission is there now, so the same button gets further.
    folder.permission = 'granted';
    folder.isMissing = true;
    await click('Try again to open field-course');
    expect(await message(/^Not found/)).toHaveTextContent(
      'The folder may have been moved, or its drive may not be connected.',
    );
    expect(isKept()).toBe(true);
  });

  it('says that the folder does not answer', async () => {
    folder.isSilent = true;
    await click('Open field-course');
    expect(
      await message('This project did not answer in time.'),
    ).toBeInTheDocument();
    await screen.findByRole('button', {
      name: 'Try again to open field-course',
    });
    expect(isKept()).toBe(true);
  });

  it('opens one project at a time, also when it is clicked twice', async () => {
    let resume: () => void = () => undefined;
    const read = jest.fn(
      () => new Promise<void>((resolve) => (resume = resolve)),
    );
    folder.beforeRead = read;
    folder.isMissing = true;
    const refusal = /^Another project is still being opened/;
    await click('Open field-course');
    await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
    await click('Open field-course');
    expect(
      screen.queryByText(refusal, { ignore: '[role="status"]' }),
    ).toBeNull();
    await click('Open safety-course');
    expect(await message(refusal)).toBeInTheDocument();
    await act(async () => resume());
    await message(/^Not found/);
    expect(read).toHaveBeenCalledTimes(1);

    // The author can try again once it has ended.
    await click('Try again to open field-course');
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    await act(async () => resume());
    await message(/^Not found/);
  });

  it('shows the courses of another folder, and changes nothing on Cancel', async () => {
    folder.isMissing = true;
    const moved = new TestFolder('moved-course');
    moved.put('.rapid-git/HEAD', 'ref: refs/heads/main\n');
    moved.put('.rapid-git/config', '[core]\n\trepositoryformatversion = 0\n');
    moved.put('safety/RC5.yaml', YAML.stringify(defaultCourseData));
    const before = moved.files();
    window.showDirectoryPicker = async () => moved.handle();
    await click('Open field-course');
    await message(/^Not found/);

    await click('Locate folder… for field-course');
    const dialog = await screen.findByRole('dialog', {
      name: 'Is this the right project?',
    });
    expect(dialog).toHaveTextContent('moved-course');
    expect(within(dialog).getByRole('listitem')).toHaveTextContent('safety');
    await click('Cancel');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    // Nothing was opened, so the author can still choose.
    expect(await message(/^Not found/)).toBeInTheDocument();
    await screen.findByRole('button', {
      name: 'Locate folder… for field-course',
    });
    expect(isKept()).toBe(true);
    expect(moved.files()).toEqual(before);
  });

  it('stays when the folder that the author confirms is no project', async () => {
    folder.isMissing = true;
    const other = new TestFolder('photos');
    window.showDirectoryPicker = async () => other.handle();
    await click('Open field-course');
    await message(/^Not found/);

    await click('Locate folder… for field-course');
    await click('Use this folder');
    expect(
      await message(
        /^Couldn't locate field-course: Choose a RapidCMI5 project folder that uses Git\.$/,
      ),
    ).toBeInTheDocument();
    expect(isKept()).toBe(true);
    expect(await message(/^Not found/)).toBeInTheDocument();
    expect(other.files()).toEqual([]);
  });

  describe('that another tab replaced with a folder of the same name', () => {
    const isGone =
      /^Couldn't open field-course: This project is no longer in the list\./;

    /** Confirms another folder in a second tab, and closes that tab. */
    const replace = async () => {
      const other = new TestFolder('field-course');
      other.put('.rapid-git/HEAD', 'ref: refs/heads/main\n');
      other.put('.rapid-git/config', '[core]\n\trepositoryformatversion = 0\n');
      const picker = window.showDirectoryPicker;
      window.showDirectoryPicker = async () => other.handle();
      const tab = new GitFS(false);
      await tab.locateLocalRepo('recent-1', async () => true);
      await tab.closeStore('picked-folders');
      window.showDirectoryPicker = picker;
    };
    const nothingOpened = () => {
      expect(store.getState().repoManager.repoAccessObject).toBeNull();
      expect(window.showDirectoryPicker).not.toHaveBeenCalled();
    };

    it('is not opened by its row', async () => {
      folder.isMissing = true;
      await replace();
      await click('Open field-course');
      expect(await message(isGone)).toBeInTheDocument();
      nothingOpened();
    });

    it('is not opened by Try again', async () => {
      folder.isMissing = true;
      await click('Open field-course');
      await message(/^Not found/);
      await replace();
      await click('Try again to open field-course');
      expect(await message(isGone)).toBeInTheDocument();
      nothingOpened();
    });

    it('is not opened by Retry after the other tab had the folders', async () => {
      folder.isMissing = true;
      let close: () => void = () => undefined;
      const closed = new Promise<void>((resolve) => (close = resolve));
      const holding = navigator.locks.request(
        writerLockName('picked-folders'),
        () => closed,
      );
      await click('Open field-course');
      await screen.findByTestId('storage-held-panel');
      await waitFor(() => expect(screen.queryByText('Opening…')).toBeNull());
      close();
      await holding;
      await replace();
      await click('Retry');
      expect(await message(isGone)).toBeInTheDocument();
      nothingOpened();
    });
  });

  it('stays when it does not open for an unknown reason', async () => {
    folder.beforeRead = () => {
      throw new DOMException('Unknown', 'UnknownError');
    };
    await click('Open field-course');
    expect(await message(/^Couldn't open field-course: /)).toBeInTheDocument();
    expect(isKept()).toBe(true);
    expect(screen.queryByText(/^Not found/)).toBeNull();
  });
});

it('offers the text of a stalled save, for which no permission helps', () => {
  const onDownload = jest.fn();
  const { getByTestId } = render(
    <FolderTroubleNotice
      trouble={new StalledWriteError('/a.md', Promise.resolve())}
      access="needed"
      onGrant={jest.fn()}
      onDownload={onDownload}
    />,
  );
  expect(getByTestId('folder-trouble-notice')).not.toHaveTextContent(
    'Grant access',
  );
  fireEvent.click(
    screen.getByRole('button', { name: 'Download my latest edits' }),
  );
  expect(onDownload).toHaveBeenCalled();
});

it('names a file that stayed when its folder was moved', () => {
  render(
    <FolderTroubleNotice
      trouble={new KeptFileError(['lesson/a.md'], 'other')}
      access="needed"
      onGrant={jest.fn()}
      onDownload={jest.fn()}
    />,
  );
  const notice = screen.getByTestId('folder-trouble-notice');
  expect(notice).toHaveTextContent('Some files were kept');
  expect(notice).toHaveTextContent('"lesson/a.md"');
});
