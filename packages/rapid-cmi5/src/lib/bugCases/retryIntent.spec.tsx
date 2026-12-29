import { useContext } from 'react';
import { Provider } from 'react-redux';
import { ThemeProvider } from '@mui/material';
import { configureStore } from '@reduxjs/toolkit';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { NotificationsProvider } from '@toolpad/core';
import { commonAppReducer, lightTheme } from '@rapid-cmi5/ui';
import * as git from 'isomorphic-git';
import { createFsFromVolume, Volume } from 'memfs';

import courseBuilder, {
  addASlide,
  changeViewMode,
  markSlideEdited,
  saveSlideContent,
  updateDirtyDisplay,
} from '../state/store/courseBuilderReducer';
import repoManager from '../state/store/repoManagerReducer';
import { fsType } from '../services/storage/repository';
import { ViewModeEnum } from '../state/dialogs/CourseBuilderTypes';
import { GitContext, GitContextProvider } from '../state/session/GitContext';
import { BrowserStore } from '../services/storage/browserStore';
import {
  createNewFsInstance,
  getFsInstance,
} from '../services/storage/gitFsInstance';
import { projectsOn } from '../services/storage/test/browserProjects';
import { getGitDirectory } from '../services/git/gitMetadata';
import { GitOperations } from '../services/git/gitOperations';
import { createNewCourseInFs } from '../services/course/useCourseOperationsUtils';
import { RC5Context, RC5ContextProvider } from '../state/course/RC5Context';
import { ILessonNode, LessonTreeNodeType } from '../state/course/lessonNode';
import { useCourseData } from '../state/course/useCourseData';
import RC5Modals from '../app/RC5Modals';
import { SaveSlideButton } from '../design-tools/rapidcmi5_mdx/toolbar/components/SaveSlideButton';

const repo = { repoName: 'sandbox', fileSystemType: fsType.inBrowser };
const dir = '/inBrowser/sandbox';
const gitdir = getGitDirectory(dir);
const firstSlide = 'alpha/intro/slide-1.md';
const secondSlide = 'alpha/intro/slide-2.md';
const original = 'Welcome to alpha';
const draft = 'The new introduction';
const added = 'A second slide';
const author = { authorName: 'Author', authorEmail: 'author@example.org' };

const createStore = () =>
  configureStore({
    reducer: { commonApp: commonAppReducer, courseBuilder, repoManager },
    middleware: (getDefault) => getDefault({ serializableCheck: false }),
  });

let store: ReturnType<typeof createStore>;
let disk: ReturnType<typeof createFsFromVolume>;
let gitView: React.ContextType<typeof GitContext>;
let lessonActions: React.ContextType<typeof RC5Context>;

function Editor() {
  useCourseData();
  gitView = useContext(GitContext);
  lessonActions = useContext(RC5Context);
  return null;
}

const head = () => git.resolveRef({ fs: disk, gitdir, ref: 'HEAD' });
const written = (path: string) => disk.readFileSync(`${dir}/${path}`, 'utf8');
async function committed(path: string) {
  const { blob } = await git.readBlob({
    fs: disk,
    gitdir,
    oid: await head(),
    filepath: path,
  });
  return new TextDecoder().decode(blob);
}

beforeEach(async () => {
  disk = createFsFromVolume(new Volume());
  const fsInstance = createNewFsInstance(false);
  fsInstance.fs = disk;
  // This stands in for the browser storage, so opening it mounts nothing.
  jest.spyOn(BrowserStore, 'open').mockResolvedValue(projectsOn(() => disk));
  fsInstance.isBrowserFsLoaded = false;
  const operations = new GitOperations(fsInstance);
  await operations.initGitRepo(repo);
  await operations.setGitConfig(repo, { ...author, remoteRepoUrl: '' });
  await createNewCourseInFs({
    r: repo,
    fsInstance,
    courseTitle: 'alpha',
    coursePath: 'alpha',
    courseAu: 'intro',
    courseDescription: 'alpha',
    courseId: 'alpha',
    baseSlideContent: original,
  });
  await operations.gitAddAllModified(
    repo,
    await operations.gitRepoStatus(repo),
  );
  await operations.gitCommit(
    repo,
    'Create alpha',
    author.authorEmail,
    author.authorName,
  );

  store = createStore();
  store.dispatch(changeViewMode(ViewModeEnum.Designer));
  render(
    <Provider store={store}>
      <ThemeProvider theme={lightTheme}>
        <NotificationsProvider>
          <GitContextProvider>
            <RC5ContextProvider>
              <>
                <Editor />
                <SaveSlideButton />
                <RC5Modals />
              </>
            </RC5ContextProvider>
          </GitContextProvider>
        </NotificationsProvider>
      </ThemeProvider>
    </Provider>,
  );
  // This is what Launch Sandbox does.
  await act(() => gitView.openSandbox());
  await waitFor(() => {
    expect(gitView.directoryTree.map((node) => node.id)).toContain('alpha');
    expect(gitView.currentGitConfig.authorName).toBe(author.authorName);
    expect(gitView.isRepoConnectedToRemote).toBe(false);
  });
  expect(written(firstSlide)).toBe(original);
});

afterEach(() => {
  cleanup();
  jest.restoreAllMocks();
});

// Each user event runs in its own awaited act, as each event is a separate task
// in a browser. React applies the updates of one event before the next starts,
// but storage work that the event started can still be running.
async function userEvent(event: () => void) {
  await act(async () => event());
}

// Chromium moves the focus to a control on mouse down, before the click.
async function click(element: HTMLElement) {
  await userEvent(() => element.focus());
  await userEvent(() => fireEvent.click(element));
}

function editFirstSlide() {
  act(() => {
    store.dispatch(saveSlideContent({ position: 0, content: draft }));
    store.dispatch(updateDirtyDisplay({ reason: 'edit' }));
  });
}

// This dispatches the action of Add Slide in the slide menu, with a known file
// name.
function addSecondSlide() {
  act(() => {
    store.dispatch(
      addASlide({
        auIndex: 0,
        blockIndex: 0,
        slide: { content: added, slideTitle: 'Slide 2', filepath: secondSlide },
        insertionPoint: 1,
      }),
    );
  });
}

async function openSaveDialog() {
  const button = await screen.findByRole('button', { name: 'Save Files' });
  await waitFor(() => expect(button).toHaveProperty('disabled', false));
  await click(button);
  // Another dialog is open while the app reads where the project goes.
  await screen.findByRole('textbox', { name: 'Commit Message' });
  return screen.findByRole('dialog');
}

const proposedMessage = (dialog: HTMLElement) =>
  within(dialog).getByRole<HTMLTextAreaElement>('textbox', {
    name: 'Commit Message',
  }).value;

const save = (dialog: HTMLElement) =>
  click(within(dialog).getByRole('button', { name: 'Save' }));

async function savedAndCommitted() {
  // Committing real Git data can take over a second on a busy machine.
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), {
    timeout: 5000,
  });
  expect(screen.getByText(/^Files Saved/).textContent).toBe(
    'Files Saved & Committed Locally',
  );
}

// The helper refuses every write below one path in the project storage until
// the author sees the failure.
async function saveWithRefusedWrite(
  dialog: HTMLElement,
  path: string,
  failure: string | RegExp,
) {
  const { promises } = disk;
  const write = promises.writeFile.bind(promises);
  let refused = false;
  const refusal = jest
    .spyOn(promises, 'writeFile')
    .mockImplementation(async (...args) => {
      if (String(args[0]).startsWith(path)) {
        refused = true;
        throw Error('Write denied');
      }
      return write(...args);
    });
  try {
    await save(dialog);
    await within(dialog).findByText(failure);
  } finally {
    refusal.mockRestore();
  }
  expect(refused).toBe(true);
  expect(screen.getByRole('dialog')).toBe(dialog);
}

async function close(dialog: HTMLElement) {
  await click(within(dialog).getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('dialog')).toBeNull();
}

describe('saving after a save that could not stage its files', () => {
  let before: string;
  let dialog: HTMLElement;
  beforeEach(async () => {
    before = await head();
    editFirstSlide();
    dialog = await openSaveDialog();
    // A full store refuses the new Git object of the slide.
    await saveWithRefusedWrite(
      dialog,
      `${gitdir}/objects/`,
      'Your files are saved, but not staged in Git. Could not stage all files. Choose Save to stage them again.',
    );
    expect(written(firstSlide)).toBe(draft);
    expect(await head()).toBe(before);
  });

  it('commits the edit when Save is repeated in the open dialog', async () => {
    await save(dialog);
    await savedAndCommitted();
    expect(await committed(firstSlide)).toBe(draft);
  });

  describe('once the dialog was closed', () => {
    let first: string;
    beforeEach(async () => {
      await close(dialog);
      addSecondSlide();
      await save(await openSaveDialog());
      await savedAndCommitted();
      expect(await head()).not.toBe(before);
      expect(await committed(secondSlide)).toBe(added);
      first = await committed(firstSlide);
    });

    it('commits the earlier edit', () => {
      expect(first).toBe(draft);
    });
  });

  it('commits the edit when a later save finds it on disk and fails too', async () => {
    await close(dialog);
    // The author types and undoes it, so this save writes no slide.
    act(() => {
      store.dispatch(markSlideEdited(firstSlide));
      store.dispatch(updateDirtyDisplay({ reason: 'edit' }));
    });
    const second = await openSaveDialog();
    await saveWithRefusedWrite(
      second,
      `${gitdir}/objects/`,
      /not staged in Git/,
    );
    await close(second);
    addSecondSlide();
    await save(await openSaveDialog());
    await savedAndCommitted();
    expect(await committed(secondSlide)).toBe(added);
    expect(await committed(firstSlide)).toBe(draft);
  });

  describe('once the first slide changed after the dialog was closed', () => {
    const onDisk = `${dir}/${firstSlide}`;
    const saveSecondSlide = async () => {
      addSecondSlide();
      await save(await openSaveDialog());
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), {
        timeout: 5000,
      });
      expect(await committed(secondSlide)).toBe(added);
      return screen.getByText(/^Files Saved/).textContent;
    };

    beforeEach(() => close(dialog));

    it.each([
      ['its file was deleted', () => disk.unlinkSync(onDisk)],
      [
        'its text was replaced',
        () => disk.writeFileSync(onDisk, 'Other program'),
      ],
    ])('leaves it out and says so when %s', async (_what, change) => {
      change();
      expect(await saveSecondSlide()).toContain(`"${firstSlide}" changed`);
      expect(await committed(firstSlide)).toBe(original);
    });

    it('leaves it out and says so when its file cannot be read', async () => {
      const { promises } = disk;
      const read = promises.readFile.bind(promises);
      const refusal = jest
        .spyOn(promises, 'readFile')
        .mockImplementation(async (...args) => {
          if (String(args[0]) === onDisk)
            throw Object.assign(Error('Read denied'), { code: 'EACCES' });
          return read(...args);
        });
      expect(await saveSecondSlide()).toContain(
        `"${firstSlide}" changed or could not be read`,
      );
      expect(refusal).toHaveBeenCalledWith(onDisk, expect.anything());
      expect(await committed(firstSlide)).toBe(original);
      expect(written(firstSlide)).toBe(draft);
    });

    it.each<[string, () => Promise<void>]>([
      ['the file', () => gitView.handleUnStageFile(firstSlide)],
      ['all files', () => gitView.handleUnstageAll()],
    ])('leaves it out when the author unstaged %s', async (_what, unstage) => {
      await act(() => gitView.handleStageFile(firstSlide));
      await act(() => unstage());
      expect(await saveSecondSlide()).toBe('Files Saved & Committed Locally');
      expect(await committed(firstSlide)).toBe(original);
      expect(written(firstSlide)).toBe(draft);
    });

    it('leaves it out when the author committed other files without it', async () => {
      disk.writeFileSync(`${dir}/notes.txt`, 'notes');
      await act(() => gitView.handleStageFile('notes.txt'));
      await act(() =>
        gitView.handleCommit({ ...author, commitMessage: 'Notes' }),
      );
      expect(await saveSecondSlide()).toBe('Files Saved & Committed Locally');
      expect(await committed(firstSlide)).toBe(original);
    });

    it('takes no other file from the folder of a renamed lesson', async () => {
      const lesson: ILessonNode = {
        id: 0,
        name: 'intro',
        type: LessonTreeNodeType.Lesson,
        block: 0,
        lesson: 0,
        children: [],
        parent: null,
      };
      act(() => lessonActions.changeLessonName('After', lesson));
      const second = await openSaveDialog();
      await saveWithRefusedWrite(
        second,
        `${gitdir}/objects/`,
        /not staged in Git/,
      );
      await close(second);
      disk.writeFileSync(`${dir}/alpha/after/private.txt`, 'private');
      act(() => {
        store.dispatch(updateDirtyDisplay({ reason: 'edit' }));
      });
      await save(await openSaveDialog());
      await savedAndCommitted();
      await expect(committed('alpha/after/private.txt')).rejects.toThrow();
    });
  });
});

it('commits an edit with a slide that is added after it was saved', async () => {
  editFirstSlide();
  await save(await openSaveDialog());
  await savedAndCommitted();
  addSecondSlide();
  await save(await openSaveDialog());
  await savedAndCommitted();
  expect(await committed(secondSlide)).toBe(added);
  expect(await committed(firstSlide)).toBe(draft);
});

describe('the message proposed for a save', () => {
  beforeEach(() => {
    editFirstSlide();
    addSecondSlide();
  });

  it('names every changed slide', async () => {
    const message = proposedMessage(await openSaveDialog());
    expect(message).toContain(firstSlide);
    expect(message).toContain(secondSlide);
  });

  describe('after a save that stopped after the first slide', () => {
    let message: string;
    beforeEach(async () => {
      // Folders are still written file by file, so a save can stop halfway. A
      // save in browser storage keeps either every file or none.
      jest.spyOn(getFsInstance(), 'savesTogether').mockReturnValue(false);
      const dialog = await openSaveDialog();
      await saveWithRefusedWrite(
        dialog,
        `${dir}/${secondSlide}`,
        /Write denied/,
      );
      expect(written(firstSlide)).toBe(draft);
      await close(dialog);
      const reopened = await openSaveDialog();
      message = proposedMessage(reopened);
      expect(message).toContain(secondSlide);
      // The repeated save commits the first slide too.
      await save(reopened);
      await savedAndCommitted();
      expect(await committed(firstSlide)).toBe(draft);
      expect(await committed(secondSlide)).toBe(added);
    });

    // The message of the next commit leaves out a slide that it contains.
    it.failing('still names the first slide', () => {
      expect(message).toContain(firstSlide);
    });
  });
});
