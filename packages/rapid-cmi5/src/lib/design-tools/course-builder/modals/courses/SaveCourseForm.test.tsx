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
import { DestinationChangeError } from '../../../../services/git/gitErrors';
import { SavedCourseHiddenError } from '../../../../services/course/authorError';
import { RC5Context } from '../../../../state/course/RC5Context';
import { saveCourseFileModalId } from '../../../../state/dialogs/constants';
import { SuperSaveFormType } from '../../../../state/dialogs/CourseBuilderApiTypes';
import { MessageType } from '../../../../state/dialogs/CourseBuilderTypes';
import { getFsInstance } from '../../../../services/storage/gitFsInstance';
import { registerUnsavedText } from '../../../../services/storage/unsavedText';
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
    currentGitConfig?: object;
    handleCommit?: jest.Mock;
    handlePushRepo?: jest.Mock;
    handleStageAll?: jest.Mock;
    isRepoConnectedToRemote?: boolean;
    saveCourseFile?: jest.Mock;
    getUnsavedPartMessage?: () => string | undefined;
    getUnsavedFieldMessage?: () => string | undefined;
  } = {},
  GitProvider = ({ children }: ComponentProps<typeof GitContextProvider>) => (
    <GitContext.Provider
      value={{ isRepoConnectedToRemote: false, ...actions } as never}
    >
      {children}
    </GitContext.Provider>
  ),
  notify?: MessageType,
  options: Partial<SuperSaveFormType> = {},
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
                getUnsavedFieldMessage: () => undefined,
                ...actions,
              } as never
            }
          >
            <SaveCourseForm
              defaultData={
                {
                  commit: { commitMessage: 'message' },
                  ...options,
                } as SuperSaveFormType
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

let forgetField: (() => void) | undefined;
afterEach(() => {
  forgetField?.();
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
  [undefined, false],
])(
  'names an unsaved field after a save before %s, and asks to stay on the slide: %s',
  async (notify, shouldStay) => {
    forgetField = registerUnsavedText({
      isUnsaved: () => true,
      texts: () => [],
      fields: { areUnsaved: () => true, leaveOutClosed: () => undefined },
    });
    const { handleModalAction } = renderForm(
      createStore(),
      jest.fn(),
      {
        handleStageAll: jest.fn().mockResolvedValue(undefined),
        saveCourseFile: jest.fn().mockResolvedValue([]),
        getUnsavedFieldMessage: () => 'The field "Title" is not saved.',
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
    expect(mockToast).toHaveBeenLastCalledWith({
      message: expect.stringMatching(
        /^Files Saved[^.]*\. The field "Title" is not saved\.$/,
      ),
      severity: 'warning',
    });
  },
);

it('names an unsaved field once, when the repeated save succeeds', async () => {
  mockToast.mockClear();
  renderForm(createStore(), jest.fn(), {
    handleStageAll: jest.fn().mockResolvedValue(undefined),
    saveCourseFile: jest
      .fn()
      .mockRejectedValueOnce(new Error('The disk is full.'))
      .mockResolvedValue([]),
    getUnsavedFieldMessage: () => 'The field "Title" is not saved.',
  });

  await save();
  expect(screen.getByText('The disk is full.')).toBeTruthy();
  expect(mockToast).not.toHaveBeenCalled();
  await save();
  expect(mockToast).toHaveBeenCalledTimes(1);
  expect(mockToast).toHaveBeenCalledWith({
    message: expect.stringContaining('The field "Title" is not saved.'),
    severity: 'warning',
  });
});

const failed = (reason: string) =>
  jest.fn().mockRejectedValue(new Error(reason));

it.each([
  ['staging', { handleStageAll: failed('The index is locked.') }],
  ['the commit', { handleCommit: failed('The author is missing') }],
  ['the push', { handlePushRepo: failed('The remote is gone.') }],
])(
  'names an unsaved field when the files are written and %s fails',
  async (_name, failure) => {
    mockToast.mockClear();
    const { handleModalAction } = renderForm(
      createStore(),
      jest.fn(),
      {
        handleStageAll: jest.fn().mockResolvedValue(undefined),
        handleCommit: jest.fn().mockResolvedValue(undefined),
        currentGitConfig: {},
        isRepoConnectedToRemote: true,
        saveCourseFile: jest.fn().mockResolvedValue([]),
        getUnsavedFieldMessage: () => 'The field "Title" is not saved.',
        ...failure,
      },
      undefined,
      undefined,
      {
        commit: { commitMessage: 'message' },
        shouldAutoCommit: true,
        shouldAutoPush: true,
      } as SuperSaveFormType,
    );

    await save();
    expect(screen.getByRole('alert').textContent).toMatch(
      /(locked|missing|gone)\..* The field "Title" is not saved\.$/,
    );
    expect(mockToast).not.toHaveBeenCalled();
    expect(handleModalAction).not.toHaveBeenCalled();
  },
);

it('names an unsaved field when the project goes elsewhere, and asks for the sign-in again', async () => {
  const destination = {
    id: 'https://other.example.com',
    server: 'https://other.example.com',
  };
  const handlePushRepo = jest
    .fn()
    .mockRejectedValueOnce(new DestinationChangeError(destination, true))
    .mockResolvedValue(undefined);
  renderForm(
    createStore(),
    jest.fn(),
    {
      handleStageAll: jest.fn().mockResolvedValue(undefined),
      handlePushRepo,
      isRepoConnectedToRemote: true,
      saveCourseFile: jest.fn().mockResolvedValue([]),
      getUnsavedFieldMessage: () => 'The field "Title" is not saved.',
    },
    undefined,
    undefined,
    {
      push: { repoUsername: 'author', repoPassword: 'secret', force: false },
      shouldAutoCommit: false,
      shouldAutoPush: true,
    },
  );

  await save();
  expect(screen.getByRole('alert').textContent).toMatch(
    /now goes to https:\/\/other\.example\.com\. Nothing was sent\..* The field "Title" is not saved\.$/,
  );

  await save();
  expect(handlePushRepo).toHaveBeenLastCalledWith(
    expect.objectContaining({
      repoUsername: '',
      repoPassword: '',
      destination: destination.id,
    }),
    expect.any(Function),
  );
});

it('names an unsaved field when the files are written and Git is busy', async () => {
  const fs = createNewFsInstance(false);
  jest.spyOn(fs, 'savesTogether').mockReturnValue(true);
  let release: () => void = () => undefined;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  const remote = fs.runGitWork('/inBrowser/project', () => pending);
  renderForm(createStore(), jest.fn(), {
    saveCourseFile: jest.fn().mockResolvedValue([]),
    getUnsavedFieldMessage: () => 'The field "Title" is not saved.',
  });
  try {
    await save();
    expect(screen.getByRole('alert').textContent).toMatch(
      /^Your files are saved\..*busy.* The field "Title" is not saved\.$/,
    );
  } finally {
    await act(async () => {
      release();
      await remote;
    });
  }
});

it('does not report a save that wrote nothing as saved', async () => {
  mockToast.mockClear();
  renderForm(createStore(), jest.fn(), {
    saveCourseFile: failed('The disk is full.'),
    getUnsavedFieldMessage: () => 'The field "Title" is not saved.',
  });

  await save();
  expect(screen.getByRole('alert').textContent).toBe(
    "Couldn't confirm the save. The disk is full.",
  );
  expect(mockToast).not.toHaveBeenCalled();
});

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
        getUnsavedFieldMessage: () =>
          'A field on the slide has a change that is not saved.',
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
      jest.fn(async (_request: unknown, ...rest: unknown[]) => {
        const onStatusUnread = rest.at(-1);
        if (isUnread && typeof onStatusUnread === 'function') onStatusUnread();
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
  expect(handleStageAll).toHaveBeenLastCalledWith(
    false,
    ['course/slide.md', 'course/RC5.yaml'],
    true,
  );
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
    {},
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

describe('a choice made right before Save, without leaving the form first', () => {
  const checkbox = (name: string) => {
    const input = document.querySelector(`input[name="${name}"]`);
    if (!(input instanceof HTMLInputElement)) throw new Error(`No ${name}`);
    return input;
  };
  const openForm = (saveCourseFile = jest.fn().mockResolvedValue([])) => {
    const actions = {
      currentGitConfig: {},
      handleCommit: jest.fn(),
      handlePushRepo: jest.fn(),
      handleStageAll: jest.fn(),
      isRepoConnectedToRemote: true,
      saveCourseFile,
    };
    const push = { repoUsername: 'author', repoPassword: '', force: false };
    const { handleModalAction } = renderForm(
      createStore(),
      jest.fn(),
      actions,
      undefined,
      undefined,
      {
        commit: { authorName: '', authorEmail: '', commitMessage: 'message' },
        push,
        shouldAutoCommit: true,
        shouldAutoPush: true,
      },
    );
    return { ...actions, handleModalAction };
  };

  it('is what the save does and what the next dialog starts with', async () => {
    const { handleCommit, handleModalAction, handlePushRepo } = openForm();
    const message = screen.getByRole('textbox', { name: 'Commit Message' });
    await act(async () => fireEvent.click(checkbox('shouldAutoPush')));
    await act(async () =>
      fireEvent.change(message, { target: { value: 'Whole message' } }),
    );
    await save();

    expect(handleCommit).toHaveBeenCalledWith(
      expect.objectContaining({ commitMessage: 'Whole message' }),
      'save',
      expect.any(Function),
    );
    expect(handlePushRepo).not.toHaveBeenCalled();
    expect(mockToast).toHaveBeenLastCalledWith(
      expect.objectContaining({ message: 'Files Saved & Committed Locally' }),
    );
    expect(handleModalAction).toHaveBeenCalledWith(
      saveCourseFileModalId,
      2,
      expect.objectContaining({
        commit: expect.objectContaining({ commitMessage: 'Whole message' }),
        shouldAutoCommit: true,
        shouldAutoPush: false,
      }),
      false,
    );
  });

  it('decides which steps a failed save names', async () => {
    openForm(jest.fn().mockRejectedValue(new Error('Quota exceeded')));
    await act(async () => fireEvent.click(checkbox('shouldAutoPush')));
    await save();

    expect(screen.getByRole('alert').textContent).toBe(
      "Couldn't confirm the save. Commit did not run. Quota exceeded",
    );
  });

  it('also counts when a failed save is repeated', async () => {
    const { handleCommit, handlePushRepo } = openForm(
      jest
        .fn()
        .mockRejectedValueOnce(new Error('Quota exceeded'))
        .mockResolvedValue([]),
    );
    await save();
    expect(screen.getByText('Quota exceeded')).toBeTruthy();

    await act(async () => fireEvent.click(checkbox('shouldAutoCommit')));
    await act(async () => fireEvent.click(checkbox('shouldAutoPush')));
    await save();

    expect(handleCommit).not.toHaveBeenCalled();
    expect(handlePushRepo).not.toHaveBeenCalled();
    expect(mockToast).toHaveBeenLastCalledWith(
      expect.objectContaining({ message: 'Files Saved Locally' }),
    );
  });
});
