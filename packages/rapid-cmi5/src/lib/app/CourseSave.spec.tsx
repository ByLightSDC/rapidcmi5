import { useContext, type ContextType } from 'react';
import { Provider } from 'react-redux';
import { ThemeProvider } from '@mui/material';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { commonAppReducer, lightTheme, setModal } from '@rapid-cmi5/ui';
import {
  OpenReviewError,
  SavedCourseHiddenError,
} from '../services/course/authorError';
import { PartialSaveError } from '../services/course/partialSaveError';
import { createNewFsInstance } from '../services/storage/gitFsInstance';
import { registerUnsavedText } from '../services/storage/unsavedText';
import { RC5Context } from '../state/course/RC5Context';
import { MessageType, ViewModeEnum } from '../state/dialogs/CourseBuilderTypes';
import {
  discardCourseModalId,
  saveCourseFileBeforeModalId,
  saveCourseFileModalId,
} from '../state/dialogs/constants';
import { GitContext, GitContextProvider } from '../state/session/GitContext';
import courseBuilder, {
  recordSaveProgress,
  updateDirtyDisplay,
} from '../state/store/courseBuilderReducer';
import repoManager, {
  fsType,
  setCurrentFileSystemType,
  setCurrentRepo,
} from '../state/store/repoManagerReducer';
import { CourseSave } from './CourseSave';

const mockToast = jest.fn();
jest.mock('@rapid-cmi5/ui', () => ({
  ...jest.requireActual('@rapid-cmi5/ui'),
  useToaster: () => mockToast,
}));

const button = (name: string) => screen.getByRole('button', { name });
const click = async (name: string) =>
  act(async () => {
    fireEvent.click(button(name));
  });
const field = 'The field "Title" is not saved.';

function open({
  type = saveCourseFileModalId,
  notify,
  course,
  stage,
  desktop = false,
  picked = false,
  partial = false,
  refused = false,
  git: changedGit,
}: {
  type?: string;
  notify?: MessageType;
  course?: Partial<ContextType<typeof RC5Context>>;
  stage?: ContextType<typeof GitContext>['handleStageAll'];
  desktop?: boolean;
  picked?: boolean;
  partial?: boolean;
  refused?: boolean;
  git?: Partial<ContextType<typeof GitContext>>;
} = {}) {
  const store = configureStore({
    reducer: { commonApp: commonAppReducer, courseBuilder, repoManager },
  });
  store.dispatch(
    setCurrentFileSystemType(
      desktop || picked ? fsType.localFileSystem : fsType.inBrowser,
    ),
  );
  store.dispatch(setCurrentRepo('project'));
  store.dispatch(updateDirtyDisplay({ reason: 'edited' }));
  if (partial || refused)
    store.dispatch(
      recordSaveProgress({
        steps: [],
        changedFiles: partial ? ['slide.md'] : [],
        isRefused: refused,
      }),
    );
  store.dispatch(
    setModal({
      type,
      id: null,
      name: null,
      meta: { notify, meta: { destination: ViewModeEnum.RepoSelector } },
    }),
  );
  const sendMessage = jest.fn();
  const saveCourseFile = jest.fn(async () => {
    store.dispatch(updateDirtyDisplay({ counter: 0 }));
    return ['course/slide.md'];
  });
  function Page() {
    const editor = useContext(RC5Context);
    const git = useContext(GitContext);
    const save = (
      <RC5Context.Provider
        value={{ ...editor, sendMessage, saveCourseFile, ...course }}
      >
        <CourseSave />
      </RC5Context.Provider>
    );
    return desktop ? (
      <GitContextProvider>{save}</GitContextProvider>
    ) : (
      <GitContext.Provider
        value={{
          ...git,
          handleStageAll: stage ?? git.handleStageAll,
          ...changedGit,
        }}
      >
        {save}
      </GitContext.Provider>
    );
  }
  render(
    <Provider store={store}>
      <ThemeProvider theme={lightTheme}>
        <Page />
      </ThemeProvider>
    </Provider>,
  );
  return { store, sendMessage, saveCourseFile };
}

beforeEach(() => {
  createNewFsInstance(false);
  mockToast.mockClear();
});
afterEach(() => {
  Reflect.deleteProperty(window, 'fsApi');
  jest.restoreAllMocks();
});

it('asks again before a discard that has to close the course', async () => {
  const discardLessonChanges = jest
    .fn()
    .mockRejectedValueOnce(new SavedCourseHiddenError('Close to discard.'))
    .mockResolvedValue(undefined);
  const { store } = open({
    type: discardCourseModalId,
    course: { discardLessonChanges },
  });
  expect(screen.getByText(/lose all unsaved edits/)).toBeTruthy();
  await click('Discard');
  expect(screen.getByText('Close to discard.')).toBeTruthy();
  expect(store.getState().courseBuilder.dirtyDisplay).toBeGreaterThan(0);
  await click('Close course');
  expect(discardLessonChanges.mock.calls).toEqual([[false], [true]]);
  expect(store.getState().courseBuilder.dirtyDisplay).toBe(0);
  expect(screen.queryByRole('dialog')).toBeNull();
});

describe('while a pull waits for decisions', () => {
  const waiting: ContextType<typeof GitContext>['pullReview'] = {
    status: 'open',
    commits: { base: 'a', mine: 'b', theirs: 'c' },
    items: [],
    combined: [],
    refusals: [],
    isReady: false,
    isCommitted: false,
  };
  const refusal = new OpenReviewError('A pull is waiting.');

  it.each([undefined, MessageType.navigate])(
    'ends the pull and saves the text, leaving with %s',
    async (notify) => {
      const saveCourseFile = jest.fn().mockRejectedValueOnce(refusal);
      const handleEndReview = jest
        .fn()
        .mockRejectedValueOnce(new Error('The disk failed.'))
        .mockResolvedValue(undefined);
      const { store, sendMessage } = open({
        notify,
        course: { saveCourseFile },
        git: { pullReview: waiting, handleEndReview },
      });
      saveCourseFile.mockImplementation(async () => {
        store.dispatch(updateDirtyDisplay({ counter: 0 }));
        return ['course/slide.md'];
      });
      if (notify) await click('Save');
      await screen.findByText(/text is still in the editor.*End the pull/);

      await click('End the pull');
      expect(
        screen.getByText(/The pull was not ended.*The disk failed/),
      ).toBeTruthy();
      expect(saveCourseFile).toHaveBeenCalledTimes(1);
      expect(store.getState().courseBuilder.dirtyDisplay).toBeGreaterThan(0);

      await click('End the pull');
      expect(handleEndReview).toHaveBeenCalledTimes(2);
      expect(saveCourseFile).toHaveBeenCalledTimes(2);
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(sendMessage).toHaveBeenCalledTimes(notify ? 1 : 0);
    },
  );

  it('does not offer to end a pull whose files are written halfway', async () => {
    open({
      course: { saveCourseFile: jest.fn().mockRejectedValue(refusal) },
      git: { pullReview: { ...waiting, status: 'halfway' } },
    });
    await screen.findByText(/A pull is waiting/);
    expect(screen.queryByRole('button', { name: 'End the pull' })).toBeNull();
    expect(button('Try again')).toBeTruthy();
  });
});

it.each([true, false])(
  'blocks discard only for an incomplete write, partial %s',
  (partial) => {
    open({ type: discardCourseModalId, partial, refused: !partial });
    expect(button('Discard')).toHaveProperty('disabled', partial);
    expect(
      screen.getByText(partial ? /did not finish/ : /only be in this tab/),
    ).toBeTruthy();
  },
);

it.each([true, false])(
  'waits for browser saves only in browser storage, picked folder %s',
  async (picked) => {
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const fs = createNewFsInstance(false);
    jest.spyOn(fs, 'runningSaves', 'get').mockReturnValue(pending);
    const { store, saveCourseFile } = open({ picked });
    expect(saveCourseFile).toHaveBeenCalledTimes(picked ? 1 : 0);
    expect(store.getState().courseBuilder.savingCourse).toBe(true);
    await act(async () => finish());
    expect(mockToast).toHaveBeenCalledWith({
      message: 'Saved',
      severity: 'success',
    });
    expect(store.getState().courseBuilder.savingCourse).toBe(false);
  },
);

it.each([
  ['project', field, 'Some changes are not saved yet'],
  ['other', '', 'The course is saved, but one step is left'],
])(
  'leaves the saved files for retry while browser Git work runs in %s',
  async (name, unsaved, title) => {
    const fs = createNewFsInstance(false);
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    jest.spyOn(fs, 'savesTogether').mockReturnValue(true);
    const work = fs.runGitWork('/inBrowser/' + name, () => pending);
    try {
      open({ course: { getUnsavedFieldMessage: () => unsaved } });
      const message = await screen.findByRole('alert');
      expect(message.textContent).toContain('Your files are saved.');
      expect(screen.getByRole('dialog', { name: title })).toBeTruthy();
      expect(message.textContent).toContain('Other project work');
      expect(message.textContent).toContain(unsaved);
      await click('Close');
    } finally {
      release();
      await work;
    }
    expect(mockToast).not.toHaveBeenCalled();
  },
);

it('says that newer changes are not saved before the next step', async () => {
  const store = open({
    type: saveCourseFileBeforeModalId,
    notify: MessageType.downloadCourseZip,
    // The author types while the course is written.
    course: { saveCourseFile: async () => [] },
  });
  expect(
    await screen.findByRole('dialog', {
      name: 'Some changes are not saved yet',
    }),
  ).toBeTruthy();
  expect(screen.getByRole('alert').textContent).toContain(
    'Newer changes are still unsaved.',
  );
  expect(store.sendMessage).not.toHaveBeenCalled();
});

describe.each([
  ['the files cannot be staged', () => Promise.reject(Error('Index busy'))],
  ['a slide is left out', async () => ['course/slide.md']],
])('when %s', (_what, stage) => {
  it.each(['is marked', 'waits for its mark'])(
    'says that text typed during the write is not saved while it %s',
    async (state) => {
      const forget = registerUnsavedText({
        isUnsaved: () => state === 'waits for its mark',
        texts: () => [],
      });
      try {
        open({
          stage,
          course:
            state === 'is marked' ? { saveCourseFile: async () => [] } : {},
        });
        expect(
          await screen.findByRole('dialog', {
            name: 'Some changes are not saved yet',
          }),
        ).toBeTruthy();
        const { textContent } = screen.getByRole('alert');
        expect(textContent).toContain('Your files are saved');
        expect(textContent).toContain('Newer changes are still unsaved.');
      } finally {
        forget();
      }
    },
  );

  it('says that the course is saved without newer text', async () => {
    open({ stage });
    expect(
      await screen.findByRole('dialog', {
        name: 'The course is saved, but one step is left',
      }),
    ).toBeTruthy();
    expect(screen.getByRole('alert').textContent).not.toContain('Newer');
  });
});

it('does not say that files changed when the first slide failed', async () => {
  const progress = {
    steps: [{ type: 'write' as const, path: 'slide.md' }],
    changedFiles: ['slide.md'],
  };
  const { store } = open({
    course: {
      saveCourseFile: async () => {
        store.dispatch(recordSaveProgress(progress));
        throw new PartialSaveError('Disk full', progress);
      },
    },
  });
  const dialog = await screen.findByRole('dialog', {
    name: "Couldn't save the course",
  });
  expect(dialog.textContent).toContain('The last save did not finish.');
  expect(dialog.textContent).not.toContain('part way');
});

it('names a slide left out even when the write clears the warning', async () => {
  let part: string | undefined =
    'The last changes to the slide "Tides" are not saved.';
  open({
    course: {
      getUnsavedPartMessage: () => part,
      saveCourseFile: async () => {
        part = undefined;
        return [];
      },
    },
  });
  expect((await screen.findByRole('alert')).textContent).toContain('Tides');
  expect(mockToast).not.toHaveBeenCalled();
});

it('goes on past a slide that was kept as it was, and says so', async () => {
  const { sendMessage } = open({
    type: saveCourseFileBeforeModalId,
    notify: MessageType.downloadCourseZip,
    course: {
      // The write clears the list of changed slides that the message needs.
      getKeptSlideMessage: jest
        .fn()
        .mockReturnValueOnce('The slide "Tides" was left as it was.'),
    },
  });
  await waitFor(() => expect(sendMessage).toHaveBeenCalled());
  expect(mockToast).toHaveBeenCalledWith({
    message: 'Saved. The slide "Tides" was left as it was.',
    severity: 'warning',
  });
  expect(screen.queryByRole('dialog')).toBeNull();
});

it.each([
  MessageType.changeCourse,
  MessageType.createCourse,
  MessageType.navigate,
  MessageType.downloadCourseZip,
  MessageType.testInPlayer,
  MessageType.remountLesson,
  undefined,
])('keeps refused field text and stops before %s', async (notify) => {
  const { sendMessage, store } = open({
    type: saveCourseFileBeforeModalId,
    notify,
    course: { getUnsavedFieldMessage: () => field },
  });
  if (screen.queryByText('Save your changes?')) await click('Save');
  const message = await screen.findByRole('alert');
  expect(message.textContent).toContain('Your files are saved.');
  expect(message.textContent?.split(field)).toHaveLength(2);
  expect(store.getState().courseBuilder.dirtyDisplay).toBe(0);
  expect(sendMessage).not.toHaveBeenCalled();
  expect(mockToast).not.toHaveBeenCalled();
});

it.each(['busy file', 'busy index', 'status not read', 'plain folder'])(
  'reports the desktop outcome for %s',
  async (failure) => {
    let staged = false;
    Reflect.set(window, 'fsApi', {
      stat: async () =>
        failure === 'plain folder' ? null : { isDirectory: true },
      getStatus: async () => {
        if (staged) throw new Error('Cannot read status');
        return [['course/slide.md', 1, 2, 1]];
      },
      gitStage: async () => {
        if (failure === 'busy file')
          throw new Error(
            "Error invoking remote method 'fs:gitStage': Error: Could not stage file in project (EBUSY). Another program may have it open.",
          );
        if (failure === 'busy index')
          return Promise.reject({ status: 'refused', reason: 'indexBusy' });
        staged = true;
      },
    });
    createNewFsInstance(true);
    open({ desktop: true });
    if (failure === 'plain folder') {
      await waitFor(() =>
        expect(mockToast).toHaveBeenCalledWith({
          message: 'Saved',
          severity: 'success',
        }),
      );
      expect(staged).toBe(false);
      return;
    }
    const message = (await screen.findByRole('alert')).textContent;
    expect(message).toContain('Your files are saved.');
    expect(message).toContain('The change list could not be updated.');
    expect(message).not.toMatch(/staged/i);
    if (failure === 'busy file') expect(message).toContain('EBUSY');
    if (failure === 'busy index') expect(message).toMatch(/another program/i);
    expect(staged).toBe(failure === 'status not read');
    expect(mockToast).not.toHaveBeenCalled();
  },
);
