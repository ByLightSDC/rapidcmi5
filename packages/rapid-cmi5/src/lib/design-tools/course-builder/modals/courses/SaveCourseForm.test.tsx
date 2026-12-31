import { type ComponentProps, type ContextType, useContext } from 'react';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { commonAppReducer } from '@rapid-cmi5/ui';
import * as git from 'isomorphic-git';
import { createFsFromVolume, Volume } from 'memfs';
import repoManager from '../../../../state/store/repoManagerReducer';
import { Provider } from 'react-redux';
import { createTheme, ThemeProvider } from '@mui/material';
import courseBuilder, {
  keepSavedSlides,
  openCourse,
  updateDirtyDisplay,
} from '../../../../state/store/courseBuilderReducer';
import {
  selectCourse,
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
import type { LeftOut } from '../../../../services/git/commitRules';
import { GitOperations } from '../../../../services/git/gitOperations';
import { createNewCourseInFs } from '../../../../services/course/useCourseOperationsUtils';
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
jest.mock('../../../../state/session/usePublishActions', () => ({
  usePublishActions: () => ({}),
}));
const mockServer = jest.fn();
jest.mock('isomorphic-git/http/web', () => ({
  __esModule: true,
  default: { request: (request: unknown) => mockServer(request) },
}));

it('shows the default commit message when there is no file list', async () => {
  renderForm(createStore(), jest.fn(), {}, undefined, undefined, {
    commit: { authorName: '', authorEmail: '', commitMessage: '' },
    shouldAutoCommit: true,
  });
  const message = screen.getByRole<HTMLTextAreaElement>('textbox', {
    name: 'Commit Message',
  });
  await waitFor(() => expect(message.value).toBe('Save course'));
});

const explanation = /Discard is not available/;
const createStore = () => {
  const store = configureStore({ reducer: { courseBuilder, repoManager } });
  store.dispatch(setCurrentFileSystemType(fsType.inBrowser));
  store.dispatch(setCurrentRepo('project'));
  return store;
};

const noFiles = async (): Promise<LeftOut> => ({});

const renderForm = (
  store: ComponentProps<typeof Provider>['store'],
  discardLessonChanges: () => Promise<void>,
  actions: {
    currentGitConfig?: object;
    handleCommit?: jest.Mock;
    handlePushRepo?: jest.Mock;
    handleStageAll?: jest.Mock;
    isRepoConnectedToRemote?: boolean;
    readLeftOut?: () => Promise<LeftOut>;
    saveCourseFile?: jest.Mock;
    getUnsavedPartMessage?: () => string | undefined;
    getUnsavedFieldMessage?: () => string | undefined;
  } = {},
  GitProvider = ({ children }: ComponentProps<typeof GitContextProvider>) => (
    <GitContext.Provider
      value={
        {
          isRepoConnectedToRemote: false,
          readLeftOut: noFiles,
          ...actions,
        } as never
      }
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
const saveButton = () => screen.getByRole('button', { name: 'Save' });
/** Saves once the window knows which staged files stay out of the commit. */
const save = async () => {
  await waitFor(() => expect(saveButton()).toHaveProperty('disabled', false), {
    timeout: 4000,
  });
  await act(async () => fireEvent.click(saveButton()));
};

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

describe('staged files that are about to stay out of a commit', () => {
  const stay =
    /^These staged files stay out of the commit unless this save changes them, because they were not staged in the editor: from this course: training\/picture\.png; from elsewhere: notes\.md\. To commit them, check that their rows are ticked in Source Control/;
  const open = (
    readLeftOut: () => Promise<LeftOut>,
    options: Partial<SuperSaveFormType> = { shouldAutoCommit: true },
    actions: Parameters<typeof renderForm>[2] = {},
  ) => {
    const store = createStore();
    store.dispatch(selectCourse({ basePath: 'training', courseData: null }));
    return renderForm(
      store,
      jest.fn(),
      { readLeftOut, ...actions },
      undefined,
      undefined,
      options,
    );
  };
  const files = async () => ({ leftOut: ['notes.md', 'training/picture.png'] });

  it('are named in the window before the author commits', async () => {
    const handleCommit = jest.fn();
    open(files, undefined, { handleCommit });

    expect(await screen.findByText(stay)).toBeTruthy();
    expect(handleCommit).not.toHaveBeenCalled();
  });

  it('are named only while the save is to commit', async () => {
    open(files, { shouldAutoCommit: false });
    const box = await screen.findByRole('checkbox', { name: 'Commit Changes' });
    expect(screen.queryByText(stay)).toBeNull();

    fireEvent.click(box);

    expect(await screen.findByText(stay)).toBeTruthy();
  });

  it('are all named, also when there are many', async () => {
    const many = Array.from({ length: 14 }, (_, at) => `notes/${at}.md`);
    open(async () => ({ leftOut: many }));

    expect(
      await screen.findByText((text) => text.includes(`: ${many.join(', ')}.`)),
    ).toBeTruthy();
  });

  it('are named apart when they are new and not on the disk any more', async () => {
    open(async () => ({ gone: ['gone.md'] }));

    const text = await screen.findByText(
      /deleted after staging .*: gone\.md\./,
    );
    expect(text.textContent).toMatch(/restore .* or tick their rows/i);
    expect(text.textContent).not.toContain('then commit there');
  });

  it('are read before the author can commit', async () => {
    let answer: (files: LeftOut) => void = () => undefined;
    const readLeftOut = () =>
      new Promise<LeftOut>((resolve) => {
        answer = resolve;
      });
    const saveCourseFile = jest.fn().mockResolvedValue([]);
    const handleCommit = jest.fn().mockResolvedValue(undefined);
    open(readLeftOut, undefined, {
      handleCommit,
      handleStageAll: jest.fn().mockResolvedValue(undefined),
      saveCourseFile,
    });

    expect(
      await screen.findByText(/^Checking which staged files/),
    ).toBeTruthy();
    expect(saveButton()).toHaveProperty('disabled', true);
    await act(async () => fireEvent.click(saveButton()));
    expect(saveCourseFile).not.toHaveBeenCalled();

    await act(async () => answer(await files()));
    expect(screen.getByText(stay)).toBeTruthy();
    await save();
    expect(handleCommit).toHaveBeenCalled();
  });

  it('are read before a commit that the author chooses right before Save', async () => {
    const saveCourseFile = jest.fn().mockResolvedValue([]);
    open(
      () => new Promise<LeftOut>(() => undefined),
      { shouldAutoCommit: false },
      { saveCourseFile },
    );
    const box = await screen.findByRole('checkbox', { name: 'Commit Changes' });

    await act(async () => {
      fireEvent.click(box);
      fireEvent.click(saveButton());
    });

    expect(saveCourseFile).not.toHaveBeenCalled();
    expect(
      await screen.findByText(/^Checking which staged files/),
    ).toBeTruthy();
  });

  it('do not hold up a save without a commit', async () => {
    const saveCourseFile = jest.fn().mockResolvedValue([]);
    open(
      () => new Promise<LeftOut>(() => undefined),
      { shouldAutoCommit: false },
      {
        handleStageAll: jest.fn().mockResolvedValue(undefined),
        saveCourseFile,
      },
    );
    await screen.findByRole('checkbox', { name: 'Commit Changes' });
    await save();

    expect(saveCourseFile).toHaveBeenCalled();
  });
});

describe('a save in a picked folder beside another program', () => {
  const repo = { repoName: 'repo', fileSystemType: fsType.localFileSystem };
  const dir = '/localFileSystem/repo';
  const gitdir = `${dir}/.rapid-git`;

  /** Opens the dialog over Git and a file system, with the browser replaced. */
  const start = async (options: Partial<SuperSaveFormType> = {}) => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    mockToast.mockClear();
    const gitFs = createNewFsInstance(false);
    gitFs.fs = createFsFromVolume(new Volume());
    const operations = new GitOperations(gitFs);
    await operations.initGitRepo(repo);
    await createNewCourseInFs({
      r: repo,
      fsInstance: gitFs,
      courseTitle: 'Course',
      coursePath: 'course',
      courseAu: 'intro',
      courseDescription: 'Course',
      courseId: 'course',
    });
    await gitFs.createFile(repo, 'notes.txt', 'First');
    await operations.gitAddAllModified(
      repo,
      await operations.gitRepoStatus(repo),
    );
    await operations.gitCommit(repo, 'First', 'a@example.com', 'Author');
    await operations.gitAttachRemoteRepo(
      repo,
      'https://git.example.com/course.git',
    );
    jest.spyOn(gitFs, 'openLocalRepo').mockResolvedValue(repo);

    const store = configureStore({
      reducer: { commonApp: commonAppReducer, courseBuilder, repoManager },
      middleware: (getDefault) => getDefault({ serializableCheck: false }),
    });
    store.dispatch(setCurrentFileSystemType(repo.fileSystemType));
    store.dispatch(setCurrentRepo(repo.repoName));
    store.dispatch(selectCourse({ basePath: 'course', courseData: null }));

    const at = { fs: gitFs.getFs(), dir, gitdir };
    const stageAsOther = async () => {
      for (const filepath of ['notes.txt', 'course/picture.png']) {
        await gitFs.createFile(repo, filepath, 'Theirs');
        await git.add({ ...at, filepath });
      }
    };
    /** The disk refuses calls for one file. */
    const refuse = (call: 'readFile' | 'writeFile', file: string) => {
      const original = gitFs.fs.promises[call];
      jest
        .spyOn(gitFs.fs.promises, call)
        .mockImplementation(async (...args: unknown[]) => {
          if (args[0] === `${gitdir}/${file}`)
            throw Object.assign(new Error('EIO: i/o error'), { code: 'EIO' });
          return Reflect.apply(original, gitFs.fs.promises, args);
        });
    };
    const saveCourseFile = jest.fn(async () => {
      await gitFs.createFile(repo, 'course/slide.md', 'Saved');
      return ['course/slide.md'];
    });
    /** A slide that a save wrote and could not stage, and that waits for the next. */
    const waitWithEarlierSlide = async (stagedText: string) => {
      // Opening the project reads its course, which replaces the open one.
      await waitFor(() =>
        expect(store.getState().courseBuilder.runningReads).toBe(0),
      );
      const filepath = 'course/earlier.md';
      await gitFs.createFile(repo, filepath, stagedText);
      await git.add({ ...at, filepath });
      const slide = { slideTitle: 'Earlier', content: 'Earlier', filepath };
      act(() => {
        store.dispatch(
          openCourse({
            courseData: {
              courseTitle: 'Course',
              courseId: 'course',
              blocks: [
                {
                  blockName: 'Block',
                  aus: [
                    { auName: 'intro', dirPath: 'course', slides: [slide] },
                  ],
                },
              ],
            },
            source: null,
          }),
        );
        store.dispatch(keepSavedSlides([filepath]));
      });
    };
    return {
      stageAsOther,
      waitWithEarlierSlide,
      refuse,
      saveCourseFile,
      committed: async () =>
        git.listFiles({ ...at, ref: 'HEAD' }).then((files) => files.sort()),
      open: async () => {
        let app: ContextType<typeof GitContext> | undefined;
        const Probe = () => {
          app = useContext(GitContext);
          return null;
        };
        renderForm(
          store,
          jest.fn(),
          { saveCourseFile },
          ({ children }) => (
            <GitContextProvider>
              <>
                <Probe />
                {children}
              </>
            </GitContextProvider>
          ),
          undefined,
          {
            commit: {
              authorName: 'Author',
              authorEmail: 'a@example.com',
              commitMessage: 'Save',
            },
            shouldAutoCommit: true,
            ...options,
          },
        );
        await act(async () => {
          await app?.openLocalRepo();
        });
      },
    };
  };
  const named =
    'from this course: course/picture.png; from elsewhere: notes.txt.';
  // A commit in a real project takes longer than a wait does by default.
  const patient = { timeout: 15_000 };
  const alerts = () =>
    [...screen.queryAllByRole('alert'), ...screen.queryAllByRole('status')]
      .map(({ textContent }) => textContent)
      .join('\n');

  it('names the staged files again after the branch could not be written', async () => {
    const project = await start();
    const saveSlide = project.saveCourseFile.getMockImplementation();
    project.saveCourseFile.mockImplementationOnce(async () => {
      await project.stageAsOther();
      return (await saveSlide?.()) ?? [];
    });
    project.refuse('writeFile', 'refs/heads/main');
    await project.open();
    await save();

    await waitFor(
      () => expect(alerts()).toContain('Your files are saved and staged.'),
      patient,
    );
    await waitFor(() => expect(alerts()).toContain(named), patient);
    expect(alerts()).toContain('stay out of the commit');
    expect(await project.committed()).not.toContain('course/picture.png');
  }, 40_000);

  it('says that the staged files are unknown when the note cannot be read, and still saves', async () => {
    const project = await start();
    // The note is only there once the app has staged a file.
    await project.saveCourseFile();
    const operations = new GitOperations(getFsInstance());
    await operations.gitStageFile(repo, 'course/slide.md');
    project.refuse('readFile', 'rapid-staged.json');
    await project.open();

    expect(
      await screen.findByText(
        /Couldn't check which staged files stay out of the commit/,
        {},
        patient,
      ),
    ).toBeTruthy();
    expect(saveButton()).toHaveProperty('disabled', false);
  }, 40_000);

  it.each([
    ['commits', 'the text that was saved', 'Earlier', true],
    ['leaves out and names', 'another text', 'Theirs', false],
  ])(
    '%s a slide of an earlier save when another program staged %s',
    async (_does, _what, text, isCommitted) => {
      const project = await start();
      await project.open();
      await project.waitWithEarlierSlide(text);
      await save();

      await waitFor(() => expect(mockToast).toHaveBeenCalled(), patient);
      const files = await project.committed();
      expect(files).toContain('course/slide.md');
      expect(files.includes('course/earlier.md')).toBe(isCommitted);
      const messages = JSON.stringify(mockToast.mock.calls);
      expect(messages.includes('course/earlier.md')).toBe(!isCommitted);
    },
    40_000,
  );

  it('names the staged files that are not in the commit when the push fails', async () => {
    const project = await start({ shouldAutoPush: true });
    await project.stageAsOther();
    mockServer.mockReset().mockRejectedValue(new TypeError('Failed to fetch'));
    await project.open();
    await screen.findByRole('checkbox', { name: 'Push to Remote' }, patient);
    await save();

    await waitFor(
      () => expect(alerts()).toContain('are not in the commit'),
      patient,
    );
    expect(alerts()).toContain(named);
    expect(mockServer).toHaveBeenCalled();
    expect(mockToast).not.toHaveBeenCalled();
    const files = await project.committed();
    expect(files).toContain('course/slide.md');
    expect(files).not.toContain('course/picture.png');
  }, 40_000);
});

describe('staged files that a save leaves out of its commit', () => {
  const leftOut = [
    ...Array.from({ length: 12 }, (_, at) => `another/${at}.md`),
    'training/slides/one.md',
  ];
  const elsewhere = `${leftOut.slice(0, 10).join(', ')} and 2 more`;
  const named = `These staged files are not in the commit, because they were not staged in the editor: from this course: training/slides/one.md; from elsewhere: ${elsewhere}. To commit them, check that their rows are ticked in Source Control, then commit there.`;
  const committed = { status: 'committed', commit: 'id', isIndexBehind: false };
  const saveWith = async (outcome: object, shouldAutoPush = false) => {
    mockToast.mockClear();
    const store = createStore();
    store.dispatch(selectCourse({ basePath: 'training', courseData: null }));
    renderForm(
      store,
      jest.fn(),
      {
        currentGitConfig: { remoteRepoUrl: 'https://example.com/course.git' },
        isRepoConnectedToRemote: true,
        handleCommit: jest.fn().mockResolvedValue(outcome),
        handlePushRepo: jest.fn().mockResolvedValue(undefined),
        handleStageAll: jest.fn().mockResolvedValue(undefined),
        saveCourseFile: jest.fn().mockResolvedValue([]),
      },
      undefined,
      undefined,
      { shouldAutoCommit: true, shouldAutoPush },
    );
    await save();
  };

  it.each([
    [
      'after a commit',
      { ...committed, leftOut },
      false,
      'Files Saved & Committed Locally',
    ],
    [
      'after a push',
      { ...committed, leftOut },
      true,
      'Files Saved, Committed & Pushed to Remote',
    ],
    [
      'without a commit',
      { status: 'nothingToCommit', leftOut },
      false,
      'Files Saved Locally. The save had no change to commit',
    ],
    [
      'without a commit before a push',
      { status: 'nothingToCommit', leftOut },
      true,
      'Files Saved Locally & Earlier Commits Pushed. The save had no change to commit',
    ],
  ])(
    'are named %s, those of the open course first',
    async (_name, outcome, isPushed, steps) => {
      await saveWith(outcome, isPushed);

      expect(mockToast.mock.calls).toEqual([
        [{ message: `${steps}. ${named}`, severity: 'warning' }],
      ]);
    },
  );

  it('are not mentioned when there are none', async () => {
    await saveWith(committed);

    expect(mockToast.mock.calls).toEqual([
      [{ message: 'Files Saved & Committed Locally', severity: 'success' }],
    ]);
  });
});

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
