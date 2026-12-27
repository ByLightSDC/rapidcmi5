import '@testing-library/jest-dom';
import { ContextType, useContext, useEffect } from 'react';
import { createTheme, ThemeOptions, ThemeProvider } from '@mui/material';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { createFsFromVolume, Volume } from 'memfs';
import { Provider } from 'react-redux';

import { GitContext, GitContextProvider } from '../../state/session/GitContext';
import { defaultCourseData } from '@rapid-cmi5/ui';
import { BrowserStore } from '../../services/storage/browserStore';
import { projectsOn } from '../../services/storage/test/browserProjects';
import { fenceWrites } from '../../services/storage/writeFence';
import { GitFS } from '../../services/storage/fileSystem';
import { createNewFsInstance } from '../../services/storage/gitFsInstance';
import {
  createWebLocks,
  setWebLocks,
} from '../../services/storage/test/webLocks';
import { registerUnsavedText } from '../../services/storage/unsavedText';
import {
  StorageRoot,
  writerLease,
  writerLockName,
} from '../../services/storage/writerLock';
import { setCurrentRepo } from '../../state/store/repoManagerReducer';
import {
  changeViewMode,
  currentViewMode,
} from '../../state/store/courseBuilderReducer';
import { ViewModeEnum } from '../../state/dialogs/CourseBuilderTypes';
import { store } from '../../state/store/store';
import SelectProjectHomePage from './SelectProject';

const mockToaster = jest.fn();
jest.mock('@rapid-cmi5/ui', () => ({
  ...jest.requireActual('@rapid-cmi5/ui'),
  useToaster: () => mockToaster,
}));
jest.mock('../../state/dialogs/useRC5Prompts', () => ({
  useRC5Prompts: () => ({ promptCloneRepo: () => undefined }),
}));

const theme = createTheme({ gradients: {} } as ThemeOptions);
const recentProject = {
  id: 'recent-1',
  name: 'field-course',
  createdAt: '2026-01-01T00:00:00.000Z',
  lastAccessed: '2026-01-01T00:00:00.000Z',
  isValid: true,
  remoteUrl: '',
};
const pageLocks = navigator.locks;
const CHANNEL = 'rapidcmi5:storage-handover';

let gitFs: GitFS;
let disk: ReturnType<typeof createFsFromVolume>;
let session: ContextType<typeof GitContext>;

function Session() {
  const value = useContext(GitContext);
  useEffect(() => {
    session = value;
  });
  return null;
}

/** Holds a store as another tab does, until it is closed. */
async function otherTab(root: StorageRoot) {
  let close: () => void = () => undefined;
  const closed = new Promise<void>((resolve) => {
    close = resolve;
  });
  let granted: () => void = () => undefined;
  const holding = new Promise<void>((resolve) => {
    granted = resolve;
  });
  const request = navigator.locks.request(writerLockName(root), () => {
    granted();
    return closed;
  });
  await holding;
  return async () => {
    close();
    await request;
  };
}

const click = async (name: string | RegExp) =>
  fireEvent.click(await screen.findByRole('button', { name }));
const panel = () => screen.findByTestId('storage-held-panel');
const sandboxIsOpen = () =>
  waitFor(
    () =>
      expect(store.getState().repoManager.repoAccessObject?.repoName).toBe(
        'sandbox',
      ),
    { timeout: 8000 },
  );
const launchIsDone = () =>
  screen.findByRole('button', { name: 'Launch Sandbox' }, { timeout: 8000 });

beforeEach(() => {
  jest.clearAllMocks();
  setWebLocks(createWebLocks());
  store.dispatch(setCurrentRepo(null));
  gitFs = createNewFsInstance(false);
  disk = createFsFromVolume(new Volume());
  gitFs.fs = fenceWrites(disk);
  jest
    .spyOn(BrowserStore, 'open')
    .mockResolvedValue(projectsOn(() => gitFs.fs));
  jest.spyOn(gitFs, 'getRecentProjects').mockResolvedValue([recentProject]);
  jest.spyOn(gitFs, 'removeRecentProject').mockResolvedValue(undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(async () => {
  jest.restoreAllMocks();
  await gitFs.closeStore('browser-store');
  await gitFs.closeStore('picked-folders');
  setWebLocks(pageLocks);
});

function renderPage() {
  return render(
    <Provider store={store}>
      <ThemeProvider theme={theme}>
        <GitContextProvider>
          <>
            <SelectProjectHomePage />
            <Session />
          </>
        </GitContextProvider>
      </ThemeProvider>
    </Provider>,
  );
}

it('keeps a recent project in the list while another tab has a folder open', async () => {
  const close = await otherTab('picked-folders');
  renderPage();
  await click(/field-course/);

  expect(await panel()).toHaveTextContent(
    'Another tab has a project folder open',
  );
  expect(gitFs.removeRecentProject).not.toHaveBeenCalled();
  expect(screen.getByText('field-course')).toBeInTheDocument();
  expect(mockToaster).not.toHaveBeenCalled();
  await close();
});

it('retries until the other tab has closed', async () => {
  const close = await otherTab('browser-store');
  renderPage();
  await click('Launch Sandbox');
  expect(await panel()).toHaveTextContent('The list of these projects is in');
  expect(screen.queryByRole('alert')).toBeNull();

  await click('Retry');
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'The other tab still has it open.',
  );
  expect(store.getState().repoManager.repoAccessObject).toBeNull();

  await close();
  await click('Retry');
  await sandboxIsOpen();
  await launchIsDone();
  expect(screen.queryByTestId('storage-held-panel')).toBeNull();
});

it('goes back to the projects', async () => {
  const close = await otherTab('browser-store');
  renderPage();
  await click('Launch Sandbox');
  await panel();
  await click('Projects');

  expect(screen.queryByTestId('storage-held-panel')).toBeNull();
  await close();
});

it('opens the sandbox once the other tab has handed it over', async () => {
  const close = await otherTab('browser-store');
  const channel = new BroadcastChannel(CHANNEL);
  let closing: Promise<void> | undefined;
  channel.onmessage = ({ data }) => {
    if (data.type === 'ask' && data.store === 'browser-store') {
      closing = close();
    }
  };
  renderPage();
  await click('Launch Sandbox');
  await panel();
  await click('Ask the other tab to hand over');

  await sandboxIsOpen();
  await launchIsDone();
  await closing;
  channel.close();
});

it('says that the other tab has text to save', async () => {
  const close = await otherTab('browser-store');
  const channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = ({ data }) => {
    if (data.type === 'ask') channel.postMessage({ ...data, type: 'refused' });
  };
  renderPage();
  await click('Launch Sandbox');
  await panel();
  await click('Ask the other tab to hand over');

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'save in the other tab, then ask again.',
  );
  expect(store.getState().repoManager.repoAccessObject).toBeNull();
  channel.close();
  await close();
});

describe('with the sandbox open', () => {
  const askForSandbox = (signal: AbortSignal) => {
    const lock = navigator.locks.request(
      writerLockName('browser-store'),
      { signal },
      () => 'granted',
    );
    const channel = new BroadcastChannel(CHANNEL);
    channel.postMessage({
      type: 'ask',
      store: 'browser-store',
      requestId: 'other-tab',
    });
    return { lock, channel };
  };

  beforeEach(async () => {
    renderPage();
    await click('Launch Sandbox');
    await sandboxIsOpen();
    await launchIsDone();
  });

  it('closes the project for a tab that asks, and says so', async () => {
    const { lock, channel } = askForSandbox(new AbortController().signal);

    expect(await screen.findByTestId('storage-lost-notice')).toHaveTextContent(
      'This project moved to another tab',
    );
    await expect(lock).resolves.toBe('granted');
    expect(store.getState().repoManager.repoAccessObject).toBeNull();
    channel.close();

    await click('Launch Sandbox');
    await sandboxIsOpen();
    await launchIsDone();
    expect(screen.queryByTestId('storage-lost-notice')).toBeNull();
  });

  it('keeps the project while it has unsaved text', async () => {
    const remove = registerUnsavedText({
      isUnsaved: () => true,
      texts: () => [],
    });
    const controller = new AbortController();
    const { lock, channel } = askForSandbox(controller.signal);
    const answer = await new Promise((resolve) => {
      channel.onmessage = ({ data }) => resolve(data);
    });

    expect(answer).toMatchObject({ type: 'refused', requestId: 'other-tab' });
    expect(store.getState().repoManager.repoAccessObject).not.toBeNull();
    controller.abort(new Error('Refused'));
    await expect(lock).rejects.toThrow('Refused');
    channel.close();
    remove();
  });

  it('says that nothing more is saved after the lock was lost', async () => {
    await act(async () => writerLease('browser-store')?.lose());

    expect(await screen.findByTestId('storage-lost-notice')).toHaveTextContent(
      'This tab can no longer save',
    );
    // The project stays, because its text may exist nowhere else.
    expect(store.getState().repoManager.repoAccessObject).not.toBeNull();
    await expect(
      gitFs.fs.promises.writeFile('/inBrowser/sandbox/new.md', 'x'),
    ).rejects.toThrow('nothing was saved');

    // A save must give the reason, also when the files can no longer be read.
    const read = jest.spyOn(gitFs, 'getFileContent');
    await expect(
      session.syncCurrentCourseWithGit(defaultCourseData),
    ).rejects.toThrow('nothing was saved');
    expect(read).not.toHaveBeenCalled();
  });

  it.each<[string, () => Promise<void>]>([
    ['a discarded change', () => session.handleLoadCourse('sandbox')],
    ['a staged file', () => session.handleStageFile('sandbox/RC5.yaml')],
  ])('gives the reason for %s of a lost project', async (_name, action) => {
    await act(async () => writerLease('browser-store')?.lose());
    // The files of a database that was taken away cannot be read either.
    const unreadable = new Error('The database connection is closing.');
    jest.spyOn(disk.promises, 'stat').mockRejectedValue(unreadable);
    jest.spyOn(disk.promises, 'readdir').mockRejectedValue(unreadable);
    jest.spyOn(disk.promises, 'readFile').mockRejectedValue(unreadable);

    await expect(action()).rejects.toThrow('nothing was saved');
  });
});

it('says that the storage was lost while the project was opening', async () => {
  store.dispatch(changeViewMode(ViewModeEnum.RepoSelector));
  renderPage();
  // Showing the editor is the last step of an opening.
  const stop = store.subscribe(() => {
    if (currentViewMode(store.getState()) !== ViewModeEnum.Designer) return;
    stop();
    writerLease('browser-store')?.lose();
  });
  await click('Launch Sandbox');
  await sandboxIsOpen();
  await launchIsDone();

  expect(await screen.findByTestId('storage-lost-notice')).toHaveTextContent(
    'This tab can no longer save',
  );
});

it('refuses to open anything in a browser without Web Locks', async () => {
  setWebLocks(undefined);
  renderPage();
  await click(/field-course/);

  await waitFor(() =>
    expect(mockToaster).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining('still stored and unchanged'),
      }),
    ),
  );
  expect(gitFs.removeRecentProject).not.toHaveBeenCalled();
  expect(screen.queryByTestId('storage-held-panel')).toBeNull();
});
