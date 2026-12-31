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
  deleteSlide,
  reorderSlide,
  updateCourseSlideData,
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

async function save(dialog?: HTMLElement) {
  const button = dialog
    ? within(dialog).getByRole('button', { name: 'Try again' })
    : await screen.findByRole('button', { name: 'Save Files' });
  await waitFor(() => expect(button).toHaveProperty('disabled', false));
  await click(button);
  await waitFor(
    () => expect(store.getState().courseBuilder.savingCourse).toBe(false),
    { timeout: 5000 },
  );
}

async function savedAndCommitted() {
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByText('Saved')).toBeTruthy();
  await act(async () => {
    await gitView.handleCommit({ ...author, commitMessage: 'Save edits' });
  });
}

// The helper refuses every write below one path in the project storage until
// the author sees the failure.
async function saveWithRefusedWrite(path: string, failure: string | RegExp) {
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
    await save();
    await screen.findByText(failure);
  } finally {
    refusal.mockRestore();
  }
  expect(refused).toBe(true);
  return screen.getByRole('dialog');
}

async function close(dialog: HTMLElement) {
  await click(within(dialog).getByRole('button', { name: 'Close' }));
  expect(screen.queryByRole('dialog')).toBeNull();
}

it('clears the previous confirmation when the next save fails', async () => {
  editFirstSlide();
  await save();
  expect(screen.getByText('Saved')).toBeTruthy();
  addSecondSlide();
  await saveWithRefusedWrite(`${dir}/${secondSlide}`, /Write denied/);
  expect(screen.queryByText('Saved')).toBeNull();
});

it('retries a deleted slide after closing a staging failure', async () => {
  addSecondSlide();
  await save();
  await savedAndCommitted();
  act(() => {
    store.dispatch(deleteSlide({ lessonIndex: 0, slideIndex: 1 }));
  });
  await close(
    await saveWithRefusedWrite(`${gitdir}/index`, /Your files are saved/),
  );
  expect(store.getState().courseBuilder.filesLeftToStage).toContain(
    secondSlide,
  );
  await save();
  await savedAndCommitted();
  expect(await git.listFiles({ fs: disk, gitdir, ref: 'HEAD' })).not.toContain(
    secondSlide,
  );
});

it.each([firstSlide, secondSlide])(
  'retries the saved text of %s over an earlier staged edit',
  async (filepath) => {
    if (filepath === firstSlide) editFirstSlide();
    else addSecondSlide();
    await close(
      await saveWithRefusedWrite(`${gitdir}/objects/`, /Your files are saved/),
    );
    const path = `${dir}/${filepath}`;
    const text = written(filepath);
    disk.writeFileSync(path, 'An earlier version');
    await git.add({ fs: disk, dir, gitdir, filepath });
    disk.writeFileSync(path, text);
    await save();
    await savedAndCommitted();
    expect(await committed(filepath)).toBe(text);
  },
);

describe('saving after a save that could not stage its files', () => {
  let before: string;
  let dialog: HTMLElement;
  beforeEach(async () => {
    before = await head();
    editFirstSlide();
    // A full store refuses the new Git object of the slide.
    dialog = await saveWithRefusedWrite(
      `${gitdir}/objects/`,
      /Your files are saved/,
    );
    expect(written(firstSlide)).toBe(draft);
    expect(await head()).toBe(before);
  });

  it('includes the edit in the next commit after Try again', async () => {
    await save(dialog);
    await savedAndCommitted();
    expect(await committed(firstSlide)).toBe(draft);
  });

  describe('once the dialog was closed', () => {
    let first: string;
    beforeEach(async () => {
      await close(dialog);
      addSecondSlide();
      await save();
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
    const second = await saveWithRefusedWrite(
      `${gitdir}/objects/`,
      /Your files are saved/,
    );
    await close(second);
    addSecondSlide();
    await save();
    await savedAndCommitted();
    expect(await committed(secondSlide)).toBe(added);
    expect(await committed(firstSlide)).toBe(draft);
  });

  describe('once the first slide changed after the dialog was closed', () => {
    const onDisk = `${dir}/${firstSlide}`;
    const saveSecondSlide = async () => {
      addSecondSlide();
      await save();
      const message = (await screen.findByRole('alert')).textContent;
      await act(async () => {
        await gitView.handleCommit({ ...author, commitMessage: 'Add slide' });
      });
      expect(await committed(secondSlide)).toBe(added);
      return message;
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
      const message = await saveSecondSlide();
      expect(
        screen.getByRole('dialog', {
          name: 'The course is saved, but one step is left',
        }),
      ).toBeTruthy();
      expect(message).toContain(`${firstSlide} was changed outside the editor`);
      // The author reads how to keep either text.
      expect(message).toContain('change the slide and save it again');
      expect(message).toContain('choose Commit in Changes');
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
        `${firstSlide} was changed outside the editor or could not be read`,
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
      expect(await saveSecondSlide()).toBe('Saved');
      expect(await committed(firstSlide)).toBe(original);
      expect(written(firstSlide)).toBe(draft);
    });

    it('leaves it out when the author committed other files without it', async () => {
      disk.writeFileSync(`${dir}/notes.txt`, 'notes');
      await act(() => gitView.handleStageFile('notes.txt'));
      await act(() =>
        gitView.handleCommit({ ...author, commitMessage: 'Notes' }),
      );
      expect(await saveSecondSlide()).toBe('Saved');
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
      const second = await saveWithRefusedWrite(
        `${gitdir}/objects/`,
        /Your files are saved/,
      );
      await close(second);
      disk.writeFileSync(`${dir}/alpha/after/private.txt`, 'private');
      act(() => {
        store.dispatch(updateDirtyDisplay({ reason: 'edit' }));
      });
      await save();
      await savedAndCommitted();
      await expect(committed('alpha/after/private.txt')).rejects.toThrow();
    });
  });
});

it('commits an edit with a slide that is added after it was saved', async () => {
  editFirstSlide();
  await save();
  await savedAndCommitted();
  addSecondSlide();
  await save();
  await savedAndCommitted();
  expect(await committed(secondSlide)).toBe(added);
  expect(await committed(firstSlide)).toBe(draft);
});

it('keeps both slides for an explicit commit after a partial save', async () => {
  editFirstSlide();
  addSecondSlide();
  jest.spyOn(getFsInstance(), 'savesTogether').mockReturnValue(false);
  const dialog = await saveWithRefusedWrite(
    `${dir}/${secondSlide}`,
    /Write denied/,
  );
  expect(dialog.textContent).toContain('The course was only partly saved');
  expect(dialog.textContent).toContain(`“Slide 2” (${secondSlide})`);
  expect(written(firstSlide)).toBe(draft);
  await close(dialog);
  await save();
  await savedAndCommitted();
  expect(await committed(firstSlide)).toBe(draft);
  expect(await committed(secondSlide)).toBe(added);
});

it('writes and stages once without a dialog or a new version', async () => {
  const before = await head();
  editFirstSlide();
  await click(await screen.findByRole('button', { name: 'Save Files' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  await screen.findByText('Saved');
  expect(written(firstSlide)).toBe(draft);
  expect(await head()).toBe(before);
  expect(
    await git.status({ fs: disk, dir, gitdir, filepath: firstSlide }),
  ).toBe('modified');
});

it('keeps external course edits when a clean editor receives a save request', async () => {
  const file = `${dir}/alpha/RC5.yaml`;
  const external = String(written('alpha/RC5.yaml')).replace(
    'courseTitle: alpha',
    'courseTitle: External',
  );
  disk.writeFileSync(file, external);
  await act(() => lessonActions.sendMessage({ type: 'saveCourse' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(written('alpha/RC5.yaml')).toBe(external);
  expect(screen.queryByText('Saved')).toBeNull();
});

it('keeps edits made during writes and retries through a seeded series of saves', async () => {
  let seed = 318;
  const pick = (length: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % length;
  };
  const slides = () =>
    store.getState().courseBuilder.courseData.blocks[0].aus[0].slides;
  const contents = () =>
    slides().map(({ slideTitle, content }) => ({ slideTitle, content }));
  const expected = contents();
  const type = (content: string) => {
    const position = store.getState().courseBuilder.currentSlideIndex;
    expected[position].content = content;
    store.dispatch(saveSlideContent({ position, content }));
    store.dispatch(updateDirtyDisplay({ reason: 'edit' }));
  };
  const actions = [
    (round: number) => type('Typed during write ' + round),
    (round: number) => {
      const slide = { slideTitle: 'Page ' + round, content: 'Added ' + round };
      expected.push({ ...slide });
      store.dispatch(
        addASlide({
          blockIndex: 0,
          auIndex: 0,
          slide: { ...slide, filepath: `alpha/intro/page-${round}.md` },
        }),
      );
    },
    (round: number) => {
      const slideIndex = pick(expected.length);
      const slideTitle = 'Part ' + round;
      expected[slideIndex].slideTitle = slideTitle;
      store.dispatch(
        updateCourseSlideData({
          blockIndex: 0,
          lessonIndex: 0,
          slideIndex,
          slide: { ...slides()[slideIndex], slideTitle },
        }),
      );
    },
    () => {
      const currentSlideIndex = pick(expected.length);
      const newSlideIndex = (currentSlideIndex + 1) % expected.length;
      expected.splice(
        newSlideIndex,
        0,
        ...expected.splice(currentSlideIndex, 1),
      );
      store.dispatch(
        reorderSlide({
          currentBlockIndex: 0,
          currentAuIndex: 0,
          newAuIndex: 0,
          currentSlideIndex,
          newSlideIndex,
        }),
      );
    },
    () => {
      const position = store.getState().courseBuilder.currentSlideIndex;
      const before = expected[position].content;
      type('An edit to undo');
      type(String(before));
    },
    () => {
      if (expected.length < 2) return;
      const slideIndex = pick(expected.length);
      expected.splice(slideIndex, 1);
      store.dispatch(deleteSlide({ lessonIndex: 0, slideIndex }));
    },
  ];
  const before = await head();
  const session = store;
  const loadCourse = gitView.handleLoadCourse;
  for (let round = 0; round < 12; round++) {
    act(() => type('Before write ' + round));
    const write = disk.promises.writeFile.bind(disk.promises);
    let edited = false;
    const fail = round % 3 === 1;
    const gate = jest
      .spyOn(disk.promises, 'writeFile')
      .mockImplementation(async (...args) => {
        if (!edited && String(args[0]).endsWith('/RC5.yaml')) {
          edited = true;
          actions[round % actions.length](round);
          const next = pick(actions.length);
          if (next !== round % actions.length) actions[next](round);
          session.dispatch(updateDirtyDisplay({ reason: 'during save' }));
          if (fail) throw Error('Write denied');
        }
        return write(...args);
      });
    await save();
    gate.mockRestore();
    expect(edited).toBe(true);
    expect(contents()).toEqual(expected);
    expect(store.getState().courseBuilder.dirtyDisplay).toBeGreaterThan(0);
    if (fail) {
      const dialog = screen.getByRole('dialog');
      expect(dialog.textContent).toContain('Write denied');
      await save(dialog);
    } else await save();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(store.getState().courseBuilder.dirtyDisplay).toBe(0);
    expect(new Set(slides().map((slide) => slide.filepath)).size).toBe(
      expected.length,
    );
    expect(
      slides().map(({ filepath, slideTitle }) => ({
        slideTitle,
        content: written(filepath),
      })),
    ).toEqual(expected);
    await act(() => loadCourse('alpha'));
    expect(contents()).toEqual(expected);
  }
  expect(await head()).toBe(before);
}, 60000);

it('stages every slide on retry after typing during a save that could not stage', async () => {
  editFirstSlide();
  const write = disk.promises.writeFile.bind(disk.promises);
  const gate = jest
    .spyOn(disk.promises, 'writeFile')
    .mockImplementation(async (...args) => {
      if (String(args[0]).endsWith('/RC5.yaml')) {
        store.dispatch(
          saveSlideContent({ position: 0, content: 'Newer text' }),
        );
        store.dispatch(updateDirtyDisplay({ reason: 'edit' }));
      }
      if (String(args[0]).startsWith(gitdir + '/objects/'))
        throw Error('Write denied');
      return write(...args);
    });
  try {
    await save();
    await screen.findByText(/Your files are saved/);
  } finally {
    gate.mockRestore();
  }
  expect(written(firstSlide)).toBe(draft);
  expect(store.getState().courseBuilder.savedSlides?.[firstSlide]).toBe(draft);
  await close(screen.getByRole('dialog'));
  addSecondSlide();
  await save();
  await savedAndCommitted();
  expect(await committed(firstSlide)).toBe('Newer text');
  expect(await committed(secondSlide)).toBe(added);
});
