import type { ComponentProps } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import repoManager from '../../../../state/store/repoManagerReducer';
import { Provider } from 'react-redux';
import { createTheme, ThemeProvider } from '@mui/material';
import courseBuilder, {
  openCourse,
  updateDirtyDisplay,
} from '../../../../state/store/courseBuilderReducer';
import {
  setCurrentRepo,
  setCurrentFileSystemType,
} from '../../../../state/store/repoManagerReducer';
import { store as appStore } from '../../../../state/store/store';
import {
  GitContext,
  GitContextProvider,
} from '../../../../state/session/GitContext';
import { createNewFsInstance } from '../../../../services/storage/gitFsInstance';
import { fsType } from '../../../../services/storage/repository';
import { SavedCourseHiddenError } from '../../../../services/course/authorError';
import { RC5Context } from '../../../../state/course/RC5Context';
import { saveCourseFileModalId } from '../../../../state/dialogs/constants';
import { MessageType } from '../../../../state/dialogs/CourseBuilderTypes';
import { getFsInstance } from '../../../../services/storage/gitFsInstance';
import { SaveCourseForm } from './SaveCourseForm';

const mockToast = jest.fn();
jest.mock('@rapid-cmi5/ui', () => ({
  ...jest.requireActual('@rapid-cmi5/ui'),
  useToaster: () => mockToast,
}));

const explanation = /Discard is not available/;
const createStore = () => {
  const store = configureStore({ reducer: { courseBuilder, repoManager } });
  store.dispatch(setCurrentFileSystemType(fsType.inBrowser));
  store.dispatch(setCurrentRepo('project'));
  return store;
};

const renderForm = (
  store: ComponentProps<typeof Provider>['store'],
  discardLessonChanges: () => Promise<void>,
  actions: {
    currentGitConfig?: { remoteRepoUrl: string };
    isRepoConnectedToRemote?: boolean;
    handleCommit?: jest.Mock;
    handlePushRepo?: jest.Mock;
    handleStageAll?: jest.Mock;
    saveCourseFile?: jest.Mock;
    getUnsavedPartMessage?: () => string | undefined;
    hasUnsavedField?: () => boolean;
  } = {},
  GitProvider = ({ children }: ComponentProps<typeof GitContextProvider>) => (
    <GitContext.Provider
      value={{ isRepoConnectedToRemote: false, ...actions } as never}
    >
      {children}
    </GitContext.Provider>
  ),
  notify?: MessageType,
  options: { shouldAutoCommit?: boolean; shouldAutoPush?: boolean } = {},
) => {
  const handleCloseModal = jest.fn();
  const handleModalAction = jest.fn();
  render(
    <Provider store={store}>
      <ThemeProvider
        theme={{ ...createTheme(), button: {}, header: {}, input: {} } as never}
      >
        <GitProvider>
          <RC5Context.Provider
            value={
              {
                discardLessonChanges,
                getUnsavedPartMessage: () => undefined,
                ...actions,
              } as never
            }
          >
            <SaveCourseForm
              defaultData={
                { commit: { commitMessage: 'message' }, ...options } as never
              }
              modalObj={
                { type: saveCourseFileModalId, meta: { notify } } as never
              }
              handleCloseModal={handleCloseModal}
              handleModalAction={handleModalAction}
            />
          </RC5Context.Provider>
        </GitProvider>
      </ThemeProvider>
    </Provider>,
  );
  return { handleCloseModal, handleModalAction };
};

const discardButton = () => screen.getByRole('button', { name: 'Discard' });
const save = () =>
  act(async () =>
    fireEvent.click(screen.getByRole('button', { name: 'Save' })),
  );

afterEach(() => {
  Reflect.deleteProperty(window, 'fsApi');
  jest.restoreAllMocks();
});

it('discards the changes when the files match the last save', async () => {
  const store = createStore();
  store.dispatch(updateDirtyDisplay({ counter: 2 }));
  const discard = jest.fn().mockResolvedValue(undefined);
  const { handleModalAction } = renderForm(store, discard);

  expect(screen.queryByText(explanation)).toBeNull();
  await act(async () => fireEvent.click(discardButton()));

  expect(discard).toHaveBeenCalled();
  expect(handleModalAction).toHaveBeenCalled();
  expect(store.getState().courseBuilder.dirtyDisplay).toBe(0);
});

it('asks before it closes a course that cannot be shown', async () => {
  const discard = jest
    .fn()
    .mockRejectedValueOnce(new SavedCourseHiddenError('Discard again.'))
    .mockResolvedValue(undefined);
  const { handleModalAction } = renderForm(createStore(), discard);

  await act(async () => fireEvent.click(discardButton()));
  expect(discard).toHaveBeenLastCalledWith(false);
  expect(screen.getByText('Discard again.')).toBeTruthy();
  expect(handleModalAction).not.toHaveBeenCalled();

  await act(async () => fireEvent.click(discardButton()));
  expect(discard).toHaveBeenLastCalledWith(true);
  expect(screen.queryByText('Discard again.')).toBeNull();
  expect(handleModalAction).toHaveBeenCalled();
});

it('does not offer Discard after a save that stopped part way', () => {
  const store = createStore();
  store.dispatch(
    openCourse({
      courseData: store.getState().courseBuilder.courseData,
      source: null,
    }),
  );
  store.dispatch({
    type: 'courseBuilder/recordSaveProgress',
    payload: { steps: [], changedFiles: ['course/renamed'] },
  });
  renderForm(store, jest.fn());

  expect(discardButton()).toHaveProperty('disabled', true);
  expect(screen.getByText(explanation)).toBeTruthy();
});

it('warns about a refused save, and still offers Discard', () => {
  const store = createStore();
  store.dispatch({
    type: 'courseBuilder/recordSaveProgress',
    payload: { steps: [], changedFiles: [], isRefused: true },
  });
  renderForm(store, jest.fn());

  expect(
    screen.getByText(/Do not reload the page until a save succeeds/),
  ).toBeTruthy();
  expect(screen.queryByText(/stopped part way/)).toBeNull();
  expect(discardButton()).toHaveProperty('disabled', false);
});

it('says that a save waits for other work on the project', async () => {
  let finish: () => void = () => undefined;
  const otherWork = new Promise<void>((resolve) => {
    finish = resolve;
  });
  jest
    .spyOn(getFsInstance(), 'runningSaves', 'get')
    .mockReturnValueOnce(otherWork);
  const saveCourseFile = jest.fn().mockResolvedValue([]);
  const { handleModalAction } = renderForm(createStore(), jest.fn(), {
    handleStageAll: jest.fn().mockResolvedValue(undefined),
    saveCourseFile,
  });

  await act(async () =>
    fireEvent.click(screen.getByRole('button', { name: 'Save' })),
  );
  expect(screen.getByText('Waiting for Other Project Work...')).toBeTruthy();
  expect(saveCourseFile).not.toHaveBeenCalled();

  await act(async () => finish());
  expect(saveCourseFile).toHaveBeenCalled();
  expect(handleModalAction).toHaveBeenCalled();
});

it.each(['project', 'other'])(
  'lets the author leave after the files are saved while Git is busy with %s',
  async (name) => {
    const fs = createNewFsInstance(false);
    jest.spyOn(fs, 'savesTogether').mockReturnValue(true);
    let release: () => void = () => undefined;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    const remote = fs.runGitWork(`/inBrowser/${name}`, () => pending);
    const handleStageAll = jest.fn().mockResolvedValue(undefined);
    const saveCourseFile = jest.fn().mockResolvedValue(['slide.md']);
    const { handleCloseModal } = renderForm(createStore(), jest.fn(), {
      handleStageAll,
      saveCourseFile,
    });
    try {
      await save();
      expect(
        screen.getByText(/Your files are saved.*Git is still busy/i),
      ).toBeTruthy();
      const cancel = screen.getByRole('button', { name: 'Cancel' });
      expect(cancel).toHaveProperty('disabled', false);
      fireEvent.click(cancel);
      expect(handleCloseModal).toHaveBeenCalled();
    } finally {
      await act(async () => {
        release();
        await remote;
      });
    }
    expect(handleStageAll).not.toHaveBeenCalled();
  },
);

it('does not wait for browser storage when saving a picked folder', async () => {
  const store = createStore();
  store.dispatch(setCurrentFileSystemType(fsType.localFileSystem));
  store.dispatch(setCurrentRepo('picked'));
  const fs = createNewFsInstance(false);
  let release: () => void = () => undefined;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  jest.spyOn(fs, 'runningSaves', 'get').mockReturnValue(pending);
  const { handleModalAction } = renderForm(store, jest.fn(), {
    handleStageAll: jest.fn().mockResolvedValue(undefined),
    saveCourseFile: jest.fn().mockResolvedValue(['slide.md']),
  });
  try {
    await save();
    expect(handleModalAction).toHaveBeenCalled();
  } finally {
    await act(async () => release());
  }
});

it('names the slide that the save left as it was', async () => {
  let message: string | undefined = 'The slide "Tides" was left as it was.';
  const actions = {
    handleStageAll: jest.fn().mockResolvedValue(undefined),
    // The save clears the state that the message is read from.
    saveCourseFile: jest.fn(async () => {
      message = undefined;
      return [];
    }),
    getUnsavedPartMessage: () => message,
  };
  renderForm(createStore(), jest.fn(), actions);

  await save();
  expect(mockToast).toHaveBeenLastCalledWith({
    message: expect.stringMatching(
      /^Files Saved.*\. The slide "Tides" was left as it was\.$/,
    ),
    severity: 'warning',
  });

  await save();
  expect(mockToast).toHaveBeenLastCalledWith({
    message: expect.not.stringContaining('Tides'),
    severity: 'success',
  });
});

it.each([
  [MessageType.navigate, true],
  [MessageType.changeCourse, true],
  [MessageType.createCourse, true],
  [MessageType.downloadCourseZip, false],
  [MessageType.testInPlayer, false],
  [MessageType.remountLesson, false],
])(
  'before %s with an unsaved field, asks to stay on the slide: %s',
  async (notify, shouldStay) => {
    const { handleModalAction } = renderForm(
      createStore(),
      jest.fn(),
      {
        handleStageAll: jest.fn().mockResolvedValue(undefined),
        saveCourseFile: jest.fn().mockResolvedValue([]),
        hasUnsavedField: () => true,
      },
      undefined,
      notify,
    );

    await save();
    expect(handleModalAction).toHaveBeenCalledWith(
      saveCourseFileModalId,
      2,
      expect.anything(),
      shouldStay,
    );
    expect(mockToast).toHaveBeenLastCalledWith(
      shouldStay
        ? {
            message: expect.stringMatching(
              /^Files Saved.*\. A field on the slide has a change that is not saved\.$/,
            ),
            severity: 'warning',
          }
        : {
            message: expect.stringMatching(/^Files Saved[^.]*$/),
            severity: 'success',
          },
    );
  },
);

it.each([
  [true, true, 'Files Saved, Committed & Pushed to Remote'],
  [true, false, 'Files Saved & Committed Locally'],
  [
    false,
    true,
    'Files Saved Locally. Only earlier commits were pushed. These edits are not committed',
  ],
])(
  'names the steps and the unsaved field in one notice (commit %s, push %s)',
  async (shouldAutoCommit, shouldAutoPush, steps) => {
    mockToast.mockClear();
    const handleCommit = jest.fn().mockResolvedValue(undefined);
    const handlePushRepo = jest.fn().mockResolvedValue(undefined);
    const { handleModalAction } = renderForm(
      createStore(),
      jest.fn(),
      {
        currentGitConfig: { remoteRepoUrl: 'https://example.com/course.git' },
        isRepoConnectedToRemote: true,
        handleCommit,
        handlePushRepo,
        handleStageAll: jest.fn().mockResolvedValue(undefined),
        saveCourseFile: jest.fn().mockResolvedValue([]),
        hasUnsavedField: () => true,
      },
      undefined,
      MessageType.navigate,
      { shouldAutoCommit, shouldAutoPush },
    );

    await save();

    expect(handleCommit).toHaveBeenCalledTimes(Number(shouldAutoCommit));
    expect(handlePushRepo).toHaveBeenCalledTimes(Number(shouldAutoPush));
    expect(mockToast.mock.calls).toEqual([
      [
        {
          message: `${steps}. A field on the slide has a change that is not saved.`,
          severity: 'warning',
        },
      ],
    ]);
    expect(handleModalAction).toHaveBeenCalledWith(
      saveCourseFileModalId,
      2,
      expect.anything(),
      true,
    );
  },
);

it.each([
  ['the commit', true, false, true],
  ['the commit and the push', true, true, true],
  ['only the commit before a push', true, false, false],
])(
  'tells once that the Git status was not read after %s',
  async (_name, isUnreadAfterCommit, isUnreadAfterPush, isWarning) => {
    mockToast.mockClear();
    const step = (isUnread: boolean) =>
      jest.fn(async (_request: unknown, onStatusUnread?: () => void) => {
        if (isUnread) onStatusUnread?.();
      });
    const shouldAutoPush = isUnreadAfterPush || !isWarning;
    renderForm(
      createStore(),
      jest.fn(),
      {
        currentGitConfig: { remoteRepoUrl: 'https://example.com/course.git' },
        isRepoConnectedToRemote: true,
        handleCommit: step(isUnreadAfterCommit),
        handlePushRepo: step(isUnreadAfterPush),
        handleStageAll: jest.fn().mockResolvedValue(undefined),
        saveCourseFile: jest.fn().mockResolvedValue([]),
      },
      undefined,
      undefined,
      { shouldAutoCommit: true, shouldAutoPush },
    );

    await save();

    const steps = shouldAutoPush
      ? 'Files Saved, Committed & Pushed to Remote'
      : 'Files Saved & Committed Locally';
    expect(mockToast.mock.calls).toEqual([
      [
        isWarning
          ? {
              message: `${steps}. Couldn't check the Git status. Read Status Again in Source Control.`,
              severity: 'warning',
            }
          : { message: steps, severity: 'success' },
      ],
    ]);
  },
);

it('shows why the changes could not be discarded and keeps them', async () => {
  const store = createStore();
  store.dispatch(updateDirtyDisplay({ counter: 2 }));
  const { handleModalAction } = renderForm(
    store,
    jest.fn().mockRejectedValue(new Error('Could not read the course')),
  );

  await act(async () => fireEvent.click(discardButton()));

  expect(screen.getByText('Could not read the course')).toBeTruthy();
  expect(handleModalAction).not.toHaveBeenCalled();
  expect(store.getState().courseBuilder.dirtyDisplay).toBe(2);
});

it('stages the files of the first attempt when the save is repeated', async () => {
  const handleStageAll = jest
    .fn()
    .mockRejectedValueOnce(
      new Error(
        'Could not stage file in project (EBUSY). Another program may have it open.',
      ),
    )
    .mockResolvedValue(undefined);
  const saveCourseFile = jest
    .fn()
    .mockResolvedValueOnce(['course/slide.md', 'course/RC5.yaml'])
    .mockResolvedValue(['course/RC5.yaml']);
  const { handleModalAction } = renderForm(createStore(), jest.fn(), {
    handleStageAll,
    saveCourseFile,
  });

  await save();
  expect(
    screen.getByText(
      'Your files are saved, but not staged in Git. Could not stage file in project (EBUSY). Another program may have it open. Choose Save to stage them again.',
    ),
  ).toBeTruthy();
  expect(handleModalAction).not.toHaveBeenCalled();

  await save();
  expect(handleStageAll).toHaveBeenLastCalledWith(false, [
    'course/slide.md',
    'course/RC5.yaml',
  ]);
  expect(handleModalAction).toHaveBeenCalled();
});

it('shows the reason that the desktop app gives when it cannot stage a file', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  const slide = 'course/slide.md';
  const gitStage = jest
    .fn()
    .mockRejectedValue(
      new Error(
        "Error invoking remote method 'fs:gitStage': Error: Could not stage file in project (EBUSY). Another program may have it open.",
      ),
    );
  Reflect.set(window, 'fsApi', {
    getStatus: async () => [[slide, 1, 2, 1]],
    gitStage,
  });
  createNewFsInstance(true);
  appStore.dispatch(setCurrentFileSystemType(fsType.localFileSystem));
  appStore.dispatch(setCurrentRepo('project'));
  const { handleModalAction } = renderForm(
    appStore,
    jest.fn(),
    { saveCourseFile: jest.fn().mockResolvedValue([slide]) },
    GitContextProvider,
  );

  await save();

  expect(gitStage).toHaveBeenCalledWith(
    '/localFileSystem/project',
    [slide],
    [],
  );
  expect(
    screen.getByText(
      'Your files are saved, but not staged in Git. Could not stage file in project (EBUSY). Another program may have it open. Choose Save to stage them again.',
    ),
  ).toBeTruthy();
  expect(handleModalAction).not.toHaveBeenCalled();
});

it('distinguishes a saved course from a busy Git index', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  const slide = 'course/slide.md';
  Reflect.set(window, 'fsApi', {
    getStatus: async () => [[slide, 1, 2, 1]],
    gitStage: async () =>
      Promise.reject({ status: 'refused', reason: 'indexBusy' }),
  });
  createNewFsInstance(true);
  appStore.dispatch(setCurrentFileSystemType(fsType.localFileSystem));
  appStore.dispatch(setCurrentRepo('project'));
  const { handleModalAction } = renderForm(
    appStore,
    jest.fn(),
    { saveCourseFile: jest.fn().mockResolvedValue([slide]) },
    GitContextProvider,
  );
  await save();
  expect(
    screen.getByText(
      /Your files are saved.*Git.*list of changes.*another program.*Choose Save/i,
    ),
  ).toBeTruthy();
  expect(screen.queryByText(/was not saved/)).toBeNull();
  expect(handleModalAction).not.toHaveBeenCalled();
});

it('does not call a saved index unstaged when the status read fails', async () => {
  const slide = 'course/slide.md';
  let staged = false;
  Reflect.set(window, 'fsApi', {
    getStatus: async () => {
      if (staged) throw new Error('Cannot read status');
      return [[slide, 1, 2, 1]];
    },
    gitStage: async () => {
      staged = true;
    },
  });
  createNewFsInstance(true);
  appStore.dispatch(setCurrentFileSystemType(fsType.localFileSystem));
  appStore.dispatch(setCurrentRepo('project'));
  const { handleModalAction } = renderForm(
    appStore,
    jest.fn(),
    { saveCourseFile: jest.fn().mockResolvedValue([slide]) },
    GitContextProvider,
  );
  await save();
  expect(staged).toBe(true);
  expect(screen.queryByText(/not staged/)).toBeNull();
  expect(
    screen.getByText(
      'Your files are saved. Could not confirm which files were staged in Git. Check the Git view before committing.',
    ),
  ).toBeTruthy();
  expect(handleModalAction).not.toHaveBeenCalled();
});
