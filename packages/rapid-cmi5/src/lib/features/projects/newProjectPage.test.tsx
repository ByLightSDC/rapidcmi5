import '@testing-library/jest-dom';
import * as git from 'isomorphic-git';
import { ProductThemeProvider } from '@rapid-cmi5/ui';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Provider } from 'react-redux';
import { repoNameInUseMessage } from '../../services/course/messages';
import type { GitFS } from '../../services/storage/fileSystem';
import { createNewFsInstance } from '../../services/storage/gitFsInstance';
import {
  desktopProjects,
  desktopRoot,
} from '../../services/storage/test/desktopProjects';
import { TestFolder } from '../../services/storage/test/folderHandle';
import {
  createWebLocks,
  setWebLocks,
} from '../../services/storage/test/webLocks';
import { ViewModeEnum } from '../../state/dialogs/CourseBuilderTypes';
import { courseCreatedNotStagedMessage } from '../../state/session/constants';
import { GitContextProvider } from '../../state/session/GitContext';
import { RapidCmi5OptsProvider } from '../../state/session/RapidCmi5OptsContext';
import {
  changeViewMode,
  currentViewMode,
} from '../../state/store/courseBuilderReducer';
import { setCurrentRepo } from '../../state/store/repoManagerReducer';
import { store } from '../../state/store/store';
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

// The screen, the dialog and the file system are the real ones. Only the
// browser and the desktop app below them are replaced.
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

const pageLocks = navigator.locks;
const originalPicker = window.showDirectoryPicker;
const keepAuthor = jest.fn();
const slide = 'harbor/harbor/lesson-1/slide-1.md';
let gitFs: GitFS;

const ada = { userName: 'Ada', userEmail: 'Ada@example.com' };

async function show(userAuth: typeof ada | null = ada) {
  gitFs = createNewFsInstance(Reflect.has(window, 'fsApi'));
  render(
    <Provider store={store}>
      <ProductThemeProvider preference="light">
        <RapidCmi5OptsProvider
          opts={{
            userAuth: userAuth ?? undefined,
            handleOverrideGlobalGitConfig: keepAuthor,
          }}
        >
          <GitContextProvider>
            <StartScreen />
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
const press = (name: string) =>
  userEvent.click(dialog().getByRole('button', { name }));
const nameField = () => dialog().getByRole('textbox', { name: /Project name/ });

/** Opens the dialog and names the project, without creating it. */
async function fillIn() {
  await userEvent.click(
    await screen.findByRole('button', { name: 'New project' }),
  );
  await screen.findByRole('dialog');
  await userEvent.click(nameField());
  await userEvent.paste('Harbor');
}
async function create() {
  await fillIn();
  await press('Create project');
}

/** The view and the slide that the author sees after an opening. */
const expectOpen = async () => {
  await waitFor(
    () => expect(currentViewMode(store.getState())).toBe(ViewModeEnum.Designer),
    { timeout: 10_000 },
  );
  const { fileState } = store.getState().repoManager;
  expect(fileState.selectedCourse?.basePath).toBe('harbor');
  expect(store.getState().courseBuilder.currentSlideIndex).toBe(0);
};
const expectNotOpen = () => {
  expect(currentViewMode(store.getState())).toBe(ViewModeEnum.RepoSelector);
  expect(store.getState().repoManager.repoAccessObject).toBeNull();
};

beforeEach(() => {
  mockSaved.clear();
  jest.clearAllMocks();
  setWebLocks(createWebLocks());
  store.dispatch(setCurrentRepo(null));
  store.dispatch(changeViewMode(ViewModeEnum.RepoSelector));
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(async () => {
  await gitFs.closeStore('picked-folders');
  Reflect.deleteProperty(window, 'fsApi');
  window.showDirectoryPicker = originalPicker;
  setWebLocks(pageLocks);
  jest.useRealTimers();
  jest.restoreAllMocks();
});

// Each case renders the whole start screen and creates a project.
jest.setTimeout(30_000);

describe('a new project in the browser', () => {
  let parent: TestFolder;
  let picker: jest.Mock;

  beforeEach(() => {
    parent = new TestFolder('projects');
    parent.put('other/notes.md', 'Original');
    picker = jest.fn(async () => parent.handle());
    window.showDirectoryPicker = picker;
  });

  const refuse = (call: string, end: string, name = 'QuotaExceededError') => {
    parent.before = (made, path) => {
      if (made === call && path.endsWith(end))
        throw new DOMException('Refused', name);
    };
  };

  it('opens on its first slide, with everything staged and nothing committed', async () => {
    await show();
    await create();
    await expectOpen();

    expect(parent.text(slide)).toBeTruthy();
    expect(parent.text('harbor/.rapid-git/config')).toContain(
      'ada@example.com',
    );
    const repo = store.getState().repoManager.repoAccessObject;
    const dir = `/localFileSystem/${repo?.folderKey}/harbor`;
    const status = await git.statusMatrix({
      fs: gitFs.getFs(),
      dir,
      gitdir: `${dir}/.rapid-git`,
    });
    expect(status).toEqual([
      ['harbor/RC5.yaml', 0, 2, 2],
      ['harbor/lesson-1/slide-1.md', 0, 2, 2],
    ]);
    expect(picker).toHaveBeenCalledTimes(1);
    expect(keepAuthor).not.toHaveBeenCalled();
    expect(mockToaster).not.toHaveBeenCalled();
  });

  it('keeps the author for new projects when asked', async () => {
    await show();
    await fillIn();
    await press('Advanced');
    await userEvent.click(
      dialog().getByRole('checkbox', { name: 'Remember as my Git account' }),
    );
    await press('Create project');
    await expectOpen();
    expect(keepAuthor).toHaveBeenCalledTimes(1);
    expect(keepAuthor).toHaveBeenCalledWith({
      authorName: 'Ada',
      authorEmail: 'ada@example.com',
    });
  });

  it('asks for the author before it makes anything', async () => {
    await show(null);
    await create();
    expect(
      await dialog().findByRole('textbox', { name: /Author name/ }),
    ).toBeInvalid();
    expect(picker).not.toHaveBeenCalled();
    expect(parent.files()).toEqual(['other/notes.md']);
  });

  it('goes back to the form when the folder window is closed', async () => {
    picker.mockRejectedValueOnce(new DOMException('Closed', 'AbortError'));
    await show();
    await create();
    await waitFor(() =>
      expect(
        dialog().getByRole('button', { name: 'Create project' }),
      ).toBeEnabled(),
    );
    expect(nameField()).toHaveValue('Harbor');
    expect(dialog().queryByRole('alert')).toBeNull();
    expect(parent.files()).toEqual(['other/notes.md']);

    await press('Create project');
    await expectOpen();
  });

  it('refuses a name that is in use, on the name, and changes nothing', async () => {
    parent.put('harbor/notes.md', 'Original');
    await show();
    await create();
    await waitFor(() =>
      expect(nameField()).toHaveAccessibleDescription(
        expect.stringContaining(repoNameInUseMessage),
      ),
    );
    expect(parent.files()).toEqual(['other/notes.md', 'harbor/notes.md']);
    expectNotOpen();
  });

  it('names the place when the browser does not allow to save there', async () => {
    picker.mockRejectedValueOnce(new DOMException('No', 'NotAllowedError'));
    await show();
    await create();
    expect(
      await dialog().findByText(/did not allow saving in that folder/),
    ).toBeVisible();
    expect(parent.files()).toEqual(['other/notes.md']);
  });

  it('leaves nothing when the slide cannot be written, and works on the next try', async () => {
    refuse('close', '/slide-1.md');
    await show();
    await create();
    const alert = await dialog().findByRole('alert');
    expect(alert).toHaveTextContent(/slide-1\.md": the disk is full\./);
    expect(alert).not.toHaveTextContent('left at');
    expect([...parent.root.keys()]).toEqual(['other']);
    expectNotOpen();

    parent.before = () => undefined;
    await press('Try again');
    await expectOpen();
  });

  it('names the folder that could not be removed', async () => {
    parent.before = (made, path) => {
      if (made === 'close' && path.endsWith('/slide-1.md'))
        throw new DOMException('Full', 'QuotaExceededError');
      if (made === 'removeEntry')
        throw new DOMException('Refused', 'NotAllowedError');
    };
    await show();
    await create();
    const alert = await dialog().findByRole('alert');
    expect(alert).toHaveTextContent('The project could not be finished.');
    expect(alert).toHaveTextContent('left at harbor');
    expect(screen.queryByRole('button', { name: 'Open harbor' })).toBeNull();
  });

  it('names the folder of a write that never ends', async () => {
    await show();
    await fillIn();
    const writing = parent.pause('close', slide);
    jest.useFakeTimers();
    act(() => dialog().getByRole('button', { name: 'Create project' }).click());
    await act(async () => {
      await writing.started;
      await jest.advanceTimersByTimeAsync(61_000);
    });
    const alert = dialog().getByRole('alert');
    expect(alert).toHaveTextContent('has not finished writing the project');
    expect(alert).toHaveTextContent('left at harbor');
    expectNotOpen();
    await act(async () => {
      writing.resume();
      await jest.runOnlyPendingTimersAsync();
    });
  });

  it('opens with a warning when its files could not be staged', async () => {
    refuse('close', '/.rapid-git/index');
    await show();
    await create();
    await expectOpen();
    await waitFor(() =>
      expect(mockToaster).toHaveBeenCalledWith(
        expect.objectContaining({
          message: courseCreatedNotStagedMessage,
          severity: 'warning',
        }),
      ),
    );
  });

  it('is in the list when it was made but could not be opened', async () => {
    await show();
    await fillIn();
    // The course is read again only when the project opens, and no answer comes.
    let answer = () => undefined as void;
    let reach = () => undefined as void;
    const answered = new Promise<void>((resolve) => (answer = resolve));
    const reading = new Promise<void>((resolve) => (reach = resolve));
    parent.beforeRead = async (_call, path) => {
      const isListed = [...mockSaved.keys()].some((key) =>
        key.startsWith('courses/'),
      );
      if (!isListed || !path.startsWith('harbor/harbor')) return;
      reach();
      await answered;
    };
    jest.useFakeTimers();
    act(() => dialog().getByRole('button', { name: 'Create project' }).click());
    await act(async () => {
      await reading;
      await jest.advanceTimersByTimeAsync(91_000);
    });
    expect(dialog().getByRole('alert')).toHaveTextContent(
      'The project was created in harbor, but it could not be opened. Open it from Recent projects.',
    );
    await act(async () => {
      answer();
      await jest.runOnlyPendingTimersAsync();
    });
    jest.useRealTimers();
    expect(parent.text(slide)).toBeTruthy();
    expect(currentViewMode(store.getState())).toBe(ViewModeEnum.RepoSelector);
    await press('Cancel');
    parent.beforeRead = () => undefined;
    await userEvent.click(
      await screen.findByRole('button', { name: 'Open harbor' }),
    );
    await expectOpen();
  });
});

describe('a new project on desktop', () => {
  let desktop: ReturnType<typeof desktopProjects>;

  beforeEach(() => {
    desktop = desktopProjects();
    Reflect.set(window, 'fsApi', desktop.calls);
  });

  it('opens on its first slide in the folder of the projects', async () => {
    await show();
    await fillIn();
    expect(
      dialog().getByText('Saved in your RapidCMI5 folder as harbor.'),
    ).toBeVisible();
    await press('Create project');
    await expectOpen();
    const dir = `${desktopRoot}/harbor`;
    expect(await git.statusMatrix({ fs: desktop.disk, dir })).toEqual([
      ['harbor/RC5.yaml', 0, 2, 2],
      ['harbor/lesson-1/slide-1.md', 0, 2, 2],
    ]);
    expect(desktop.listed).toContain('harbor');
  });

  it('refuses the name of a folder that is there, on the name', async () => {
    desktop.disk.mkdirSync(`${desktopRoot}/harbor`, { recursive: true });
    await show();
    await create();
    await waitFor(() =>
      expect(nameField()).toHaveAccessibleDescription(
        expect.stringContaining(repoNameInUseMessage),
      ),
    );
    expect(desktop.disk.readdirSync(`${desktopRoot}/harbor`)).toEqual([]);
  });

  it('names the folder that stays when the slide cannot be written', async () => {
    const { writeFile } = desktop.calls;
    desktop.calls.writeFile = async (path, data) => {
      if (path.endsWith('.md')) throw new Error('The disk is full.');
      return writeFile(path, data);
    };
    await show();
    await create();
    const alert = await dialog().findByRole('alert');
    expect(alert).toHaveTextContent('The project could not be finished.');
    expect(alert).toHaveTextContent('left at harbor');
    expect(desktop.listed).toEqual([]);

    // The folder is never taken over by the next try.
    await press('Try again');
    await waitFor(() =>
      expect(nameField()).toHaveAccessibleDescription(
        expect.stringContaining(repoNameInUseMessage),
      ),
    );
  });
});
