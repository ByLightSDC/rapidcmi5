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
  updateDirtyDisplay,
} from '../redux/courseBuilderReducer';
import repoManager, { fsType } from '../redux/repoManagerReducer';
import { ViewModeEnum } from '../design-tools/course-builder/CourseBuilderTypes';
import {
  GitContext,
  GitContextProvider,
} from '../design-tools/course-builder/GitViewer/session/GitContext';
import { createNewFsInstance } from '../design-tools/course-builder/GitViewer/utils/gitFsInstance';
import { getGitDirectory } from '../design-tools/course-builder/GitViewer/utils/gitMetadata';
import { GitOperations } from '../design-tools/course-builder/GitViewer/utils/gitOperations';
import { createNewCourseInFs } from '../design-tools/course-builder/GitViewer/utils/useCourseOperationsUtils';
import {
  RC5Context,
  RC5ContextProvider,
} from '../design-tools/rapidcmi5_mdx/contexts/RC5Context';
import { useCourseData } from '../design-tools/rapidcmi5_mdx/data-hooks/useCourseData';
import RC5Modals from '../design-tools/rapidcmi5_mdx/modals/RC5Modals';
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
let lessons: React.ContextType<typeof RC5Context>;

function Editor() {
  useCourseData();
  gitView = useContext(GitContext);
  lessons = useContext(RC5Context);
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
  // The setup file stands in for the browser storage, so this mounts nothing.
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
    expect(lessons.saveMarkdownToCurrentSlide(draft)).toBe(true);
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
  return screen.findByRole('dialog');
}

const proposedMessage = (dialog: HTMLElement) =>
  within(dialog).getByRole<HTMLTextAreaElement>('textbox', {
    name: 'Commit Message',
  }).value;

const save = (dialog: HTMLElement) =>
  click(within(dialog).getByRole('button', { name: 'Save' }));

async function savedAndCommitted() {
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.getByText(/^Files Saved/).textContent).toBe(
    'Files Saved & Committed Locally',
  );
}

// The helper refuses every write below one path in the project storage until
// the author sees the failure.
async function saveWithRefusedWrite(
  dialog: HTMLElement,
  path: string,
  failure: RegExp,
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
      /^Could not stage all files$/,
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

    // The next save commits without the earlier edit and does not say so.
    it.failing('commits the earlier edit', () => {
      expect(first).toBe(draft);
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
