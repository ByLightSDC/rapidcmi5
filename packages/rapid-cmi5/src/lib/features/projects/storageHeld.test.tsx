import '@testing-library/jest-dom';
import { ContextType, useContext, useEffect, useState } from 'react';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { NotificationsProvider } from '@toolpad/core';
import { createFsFromVolume, Volume } from 'memfs';
import { Provider } from 'react-redux';

import { GitContext, GitContextProvider } from '../../state/session/GitContext';
import {
  defaultCloneRepoData,
  defaultCourseData,
  ProductThemeProvider,
} from '@rapid-cmi5/ui';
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
import { createLocalRepoModalId } from '../../state/dialogs/constants';
import { store } from '../../state/store/store';
import CreateLocalRepoForm from './dialogs/CreateLocalRepoForm';
import { StartScreen } from './StartScreen';

const mockToaster = jest.fn();
jest.mock('@rapid-cmi5/ui', () => ({
  ...jest.requireActual('@rapid-cmi5/ui'),
  useToaster: () => mockToaster,
}));
let mockShowForm: () => void = () => undefined;
jest.mock('../../state/dialogs/useRC5Prompts', () => ({
  useRC5Prompts: () => ({ promptCreateLocalRepo: () => mockShowForm() }),
}));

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

/** The form that the app shows beside this screen. */
function NewProjectForm() {
  const [isOpen, setIsOpen] = useState(false);
  useEffect(() => {
    mockShowForm = () => setIsOpen(true);
  }, []);
  if (!isOpen) return null;
  return (
    <NotificationsProvider>
      <CreateLocalRepoForm
        defaultData={{
          ...defaultCloneRepoData,
          repoRemoteUrl: '',
          authorName: 'Author',
          authorEmail: 'author@example.com',
        }}
        modalObj={{ type: createLocalRepoModalId, id: null, name: null }}
        handleCloseModal={() => setIsOpen(false)}
        handleModalAction={() => setIsOpen(false)}
      />
    </NotificationsProvider>
  );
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
const openingIsDone = () =>
  waitFor(() => expect(screen.queryByText('Opening…')).toBeNull(), {
    timeout: 8000,
  });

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
      <ProductThemeProvider preference="light">
        <GitContextProvider>
          <>
            <StartScreen />
            <NewProjectForm />
            <Session />
          </>
        </GitContextProvider>
      </ProductThemeProvider>
    </Provider>,
  );
}

it('keeps a recent project in the list while another tab has a folder open', async () => {
  const close = await otherTab('picked-folders');
  renderPage();
  await click('Open field-course');

  expect(await panel()).toHaveTextContent(
    'Another tab has a project folder open',
  );
  expect(gitFs.removeRecentProject).not.toHaveBeenCalled();
  expect(screen.getByText('field-course')).toBeInTheDocument();
  await openingIsDone();
  expect(screen.queryByText(/Couldn't open/)).toBeNull();
  expect(mockToaster).not.toHaveBeenCalled();

  // The panel tries the same project again.
  await click('Retry');
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'The other tab still has it open.',
  );
  await close();
});

it('retries until the other tab has closed', async () => {
  const close = await otherTab('browser-store');
  renderPage();
  await click('Open RapidCMI5 tutorial');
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
  await openingIsDone();
  expect(screen.queryByTestId('storage-held-panel')).toBeNull();
});

it('does not send a refused form again, and asks to choose the project again', async () => {
  const picker = window.showDirectoryPicker;
  window.showDirectoryPicker = jest.fn();
  const opening = jest.spyOn(gitFs, 'openLocalRepo');
  const creating = jest.spyOn(gitFs, 'createRepoInDir');
  const close = await otherTab('picked-folders');
  renderPage();
  await click('Open field-course');
  await panel();
  await openingIsDone();

  // The form takes the place of the project that was refused before it.
  await click('New project');
  expect(screen.queryByTestId('storage-held-panel')).toBeNull();
  for (const [name, value] of [
    [/New Project Name/, 'new-course'],
    [/Remote Branch/, 'main'],
  ] as const)
    fireEvent.change(await screen.findByRole('textbox', { name }), {
      target: { value },
    });
  const submit = await screen.findByTestId('submit-button');
  await waitFor(() => expect(submit).toBeEnabled());
  fireEvent.click(submit);
  await panel();
  expect(creating).toHaveBeenCalledTimes(1);
  await click('Cancel');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  opening.mockClear();
  creating.mockClear();

  await click('Retry');
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'The other tab still has it open.',
  );
  await close();
  await click('Retry');
  await waitFor(() =>
    expect(mockToaster).toHaveBeenCalledWith({
      message:
        'This tab can open project folders now. Choose the project again.',
      severity: 'success',
    }),
  );
  expect(screen.queryByTestId('storage-held-panel')).toBeNull();
  expect(opening).not.toHaveBeenCalled();
  expect(creating).not.toHaveBeenCalled();
  expect(window.showDirectoryPicker).not.toHaveBeenCalled();
  expect(screen.queryByRole('dialog')).toBeNull();
  window.showDirectoryPicker = picker;
});

it('says in the Clone dialog that another tab has a folder open, and keeps the form', async () => {
  const picker = window.showDirectoryPicker;
  window.showDirectoryPicker = jest.fn();
  const close = await otherTab('picked-folders');
  renderPage();
  await click('Clone');
  const field = (name: RegExp) => screen.findByRole('textbox', { name });
  const url = 'https://git.example.com/team/new-course.git';
  fireEvent.change(await field(/Repository URL/), { target: { value: url } });
  await click('Advanced');
  for (const [name, value] of [
    [/Author name/, 'Author'],
    [/Author email/, 'author@example.com'],
  ] as const)
    fireEvent.change(await field(name), { target: { value } });
  const dialog = within(screen.getByRole('dialog'));
  fireEvent.click(dialog.getByRole('button', { name: 'Clone' }));
  expect(await dialog.findByRole('alert')).toHaveTextContent(
    'Another tab has a project folder open',
  );
  expect(await field(/Repository URL/)).toHaveValue(url);
  expect(window.showDirectoryPicker).not.toHaveBeenCalled();

  fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(await panel()).toHaveTextContent(
    'Another tab has a project folder open',
  );
  expect(screen.queryByRole('alert')).toBeNull();
  await close();
  window.showDirectoryPicker = picker;
});

it('goes back to the projects', async () => {
  const close = await otherTab('browser-store');
  renderPage();
  await click('Open RapidCMI5 tutorial');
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
  await click('Open RapidCMI5 tutorial');
  await panel();
  await click('Ask the other tab to hand over');

  await sandboxIsOpen();
  await openingIsDone();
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
  await click('Open RapidCMI5 tutorial');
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
    await click('Open RapidCMI5 tutorial');
    await sandboxIsOpen();
    await openingIsDone();
  });

  it('closes the project for a tab that asks, and says so', async () => {
    const { lock, channel } = askForSandbox(new AbortController().signal);

    expect(await screen.findByTestId('storage-lost-notice')).toHaveTextContent(
      'This project moved to another tab',
    );
    await expect(lock).resolves.toBe('granted');
    expect(store.getState().repoManager.repoAccessObject).toBeNull();
    channel.close();

    await click('Open RapidCMI5 tutorial');
    await sandboxIsOpen();
    await openingIsDone();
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
  await click('Open RapidCMI5 tutorial');
  await sandboxIsOpen();
  await openingIsDone();

  expect(await screen.findByTestId('storage-lost-notice')).toHaveTextContent(
    'This tab can no longer save',
  );
});

it('refuses to open anything in a browser without Web Locks', async () => {
  setWebLocks(undefined);
  renderPage();
  await click('Open field-course');

  expect(
    await screen.findByText(
      /^Couldn't open field-course: .*still stored and unchanged/,
      { ignore: '[role="status"]' },
    ),
  ).toBeInTheDocument();
  expect(gitFs.removeRecentProject).not.toHaveBeenCalled();
  expect(screen.queryByTestId('storage-held-panel')).toBeNull();
});
