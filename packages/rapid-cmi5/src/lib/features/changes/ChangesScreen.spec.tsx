import '@testing-library/jest-dom';
import { configureStore } from '@reduxjs/toolkit';
import type { CourseData } from '@rapid-cmi5/cmi5-build-common';
import {
  commonAppReducer,
  commonAppTransReducer,
  defaultCourseData,
  setModal,
} from '@rapid-cmi5/ui';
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
import * as isomorphicGit from 'isomorphic-git';
import { createFsFromVolume, Volume } from 'memfs';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type ContextType, useContext } from 'react';
import { Provider } from 'react-redux';
import * as YAML from 'yaml';
import SelectGitDialogs from '../../design-tools/course-builder/modals/git/SelectGitDialogs';
import { AuthorError } from '../../services/course/authorError';
import { unsavedTextMessage } from '../../services/course/messages';
import { GitOperations } from '../../services/git/gitOperations';
import {
  fileRow,
  type ProjectChanges,
} from '../../services/git/projectChanges';
import { known, unknown } from '../../services/git/projectFacts';
import {
  olderMergeMessage,
  openMergeMessage,
} from '../../services/git/pullMessages';
import { stagedStatuses } from '../../services/git/StatusMatrix';
import type { GitFS } from '../../services/storage/fileSystem';
import { createNewFsInstance } from '../../services/storage/gitFsInstance';
import { registerUnsavedText } from '../../services/storage/unsavedText';
import { ViewModeEnum } from '../../state/dialogs/CourseBuilderTypes';
import { RC5Context, RC5ContextProvider } from '../../state/course/RC5Context';
import { useCourseData } from '../../state/course/useCourseData';
import { editsBeforeDiscardMessage } from '../../state/session/constants';
import { GitContext, GitContextProvider } from '../../state/session/GitContext';
import courseBuilder, {
  changeViewMode,
  handleCacheChange,
  openCourse,
  openSlide,
  rememberSlide,
  saveSlideContent,
  updateDirtyDisplay,
} from '../../state/store/courseBuilderReducer';
import repoManager, {
  countEndedAction,
  fsType,
  setCurrentBranch,
} from '../../state/store/repoManagerReducer';
import { ChangesInPanel } from './test/ChangesInPanel';
import { changedAfterReview } from './ChangeList';
import type { useComparison } from './useComparison';

jest.mock('../../state/session/usePublishActions', () => ({
  usePublishActions: () => ({}),
}));
// The comparison has a spec of its own, and its parser does not load here.
const mockCompare = jest.fn<void, Parameters<typeof useComparison>>();
jest.mock('./useComparison', () => ({
  useComparison: (
    ...args: Parameters<typeof useComparison>
  ): ReturnType<typeof useComparison> => {
    mockCompare(...args);
    return {
      key: '',
      both: true,
      rows: [],
      isFolded: false,
      changes: [],
      slideChange: undefined,
      source: null,
      note: undefined,
      writeOut: (text: string) => text,
      onCrash: () => undefined,
    };
  },
}));
/** The versions of the slide on the screen. */
const compared = () => {
  const [left, right, readFile] = mockCompare.mock.lastCall ?? [];
  return { left, right, readFile };
};

const repo = { repoName: 'birds', fileSystemType: fsType.localFileSystem };
const dir = '/localFileSystem/birds';
const gitdir = `${dir}/.rapid-git`;
const courseText = (title = 'Owls', slides = ['One'], folder = 'course') =>
  YAML.stringify({
    courseTitle: 'Birds',
    courseId: `https://example.com/${folder}`,
    blocks: [
      {
        blockName: 'Part',
        aus: [
          {
            auName: title,
            dirPath: `${folder}/owls`,
            slides: slides.map((slideTitle) => ({
              slideTitle,
              filepath: `${folder}/owls/${slideTitle.toLowerCase()}.md`,
            })),
          },
        ],
      },
    ],
  });

let volume: InstanceType<typeof Volume>;
let fs: GitFS;
let git: ContextType<typeof GitContext>;
let rc5: ContextType<typeof RC5Context>;
let store: ReturnType<typeof openStore>;

const openStore = () =>
  configureStore({
    reducer: {
      commonApp: commonAppReducer,
      commonAppTrans: commonAppTransReducer,
      courseBuilder,
      repoManager,
    },
    middleware: (getDefault) => getDefault({ serializableCheck: false }),
  });
const Probe = () => {
  git = useContext(GitContext);
  rc5 = useContext(RC5Context);
  // The course data of the editor follows the selected course.
  useCourseData();
  return null;
};
const remoteUrl = 'https://example.com/course.git';
const project = () => ({ fs: fs.getFs(), dir, gitdir });
const head = () => isomorphicGit.resolveRef({ ...project(), ref: 'HEAD' });
const write = (path: string, text: string) =>
  volume.writeFileSync(`${dir}/${path}`, text);
const read = (path: string) => String(volume.readFileSync(`${dir}/${path}`));
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const isOff = (name: string) =>
  button(name).getAttribute('aria-disabled') === 'true';
const status = (text: string | RegExp) =>
  screen.findByText(
    text,
    /^\d+ changes?$/.test(String(text)) || typeof text !== 'string'
      ? // The number of changes of the open item is another one.
        { selector: '[role=status]', ignore: '[role=main] *' }
      : undefined,
    { timeout: 5000 },
  );

const form = () => screen.getByRole('form', { name: 'Commit changes' });
const messageField = () =>
  within(form()).getByRole('textbox', { name: 'Commit message' });
async function commit(message: string, whileOpen?: () => unknown, clicks = 1) {
  fireEvent.change(messageField(), { target: { value: message } });
  await whileOpen?.();
  const confirm = button('Commit');
  await waitFor(() => expect(confirm).toBeEnabled());
  await act(async () => {
    for (let click = 0; click < clicks; click++) fireEvent.click(confirm);
  });
  return form();
}

/** Opens the project with these files changed since its only commit. */
async function openProject(files: Record<string, string> = {}) {
  store = openStore();
  jest.spyOn(fs, 'openLocalRepo').mockResolvedValue(repo);
  const tree = (screens: JSX.Element) => (
    <Provider store={store}>
      <NotificationsProvider>
        <GitContextProvider>
          <RC5ContextProvider>
            <>
              <Probe />
              {screens}
            </>
          </RC5ContextProvider>
        </GitContextProvider>
      </NotificationsProvider>
    </Provider>
  );
  const { rerender } = render(tree(<div />));
  await act(async () => {
    await git.openLocalRepo();
  });
  // The editor holds the course as it was before the files change.
  await waitFor(() => expect(openSlide(store.getState())?.content).toBe('one'));
  for (const [path, text] of Object.entries(files)) write(path, text);
  const showScreen = (isOpen: boolean) =>
    act(async () => {
      rerender(
        tree(
          <>
            <ChangesInPanel isOpen={isOpen} />
            <SelectGitDialogs />
          </>,
        ),
      );
    });
  store.dispatch(changeViewMode(ViewModeEnum.Changes));
  await showScreen(true);
  return showScreen;
}

beforeEach(async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  mockCompare.mockClear();
  volume = new Volume();
  fs = createNewFsInstance(false);
  fs.fs = createFsFromVolume(volume);
  const operations = new GitOperations(fs);
  await operations.initGitRepo(repo);
  for (const [path, value] of [
    ['user.name', 'Author'],
    ['user.email', 'author@example.com'],
  ])
    await isomorphicGit.setConfig({ ...project(), path, value });
  volume.mkdirSync(`${dir}/course/owls`, { recursive: true });
  write('course/RC5.yaml', courseText());
  write('course/owls/one.md', 'one');
  write('notes.txt', 'notes');
  await operations.gitAddAllModified(
    repo,
    await operations.gitRepoStatus(repo),
  );
  await operations.gitCommit(repo, 'First', 'author@example.com', 'Author');
});
afterEach(() => jest.restoreAllMocks());

it('labels the lesson group and keeps the group name in details', async () => {
  await openProject({
    'course/RC5.yaml': courseText().replace('Part', 'birds-on-the-move'),
  });
  const group = await screen.findByRole('button', {
    name: /^Lesson group/,
  });
  expect(group.textContent).not.toContain('birds-on-the-move');
  fireEvent.click(group);
  expect(
    await screen.findByText(/Lesson group “birds-on-the-move”/),
  ).toBeInTheDocument();
});

it('names a new lesson and calls it new', async () => {
  const course = YAML.parse(courseText());
  const lesson = { auName: 'Falcons', dirPath: 'falcons', slides: [] };
  course.blocks[0].aus.push(lesson);
  await openProject({ 'course/RC5.yaml': YAML.stringify(course) });
  fireEvent.click(
    await screen.findByRole('button', { name: /^Lesson details.*New/ }),
  );
  const editor = within(screen.getByRole('main'));
  expect(editor.getByText('Lesson “Falcons”.')).toBeInTheDocument();
  expect(editor.getByText('New.')).toBeInTheDocument();
  expect(editor.queryByText('1 change')).toBeNull();
});

it('shows both group names when one group is renamed and another is added', async () => {
  const course = YAML.parse(courseText());
  course.blocks[0].blockName = 'Residents';
  course.blocks.push({ blockName: 'Migration', aus: [] });
  await openProject({ 'course/RC5.yaml': YAML.stringify(course) });
  expect(
    await screen.findByRole('button', { name: /Residents.*Renamed/ }),
  ).toBeVisible();
  expect(screen.getByRole('button', { name: /Migration.*New/ })).toBeVisible();
});

it('names a changed lesson group even when the other group has no edits', async () => {
  const course = YAML.parse(courseText());
  course.blocks.push({ blockName: 'Migration', aus: [] });
  await openProject({ 'course/RC5.yaml': YAML.stringify(course) });
  expect(
    await screen.findByRole('button', { name: /Migration.*New/ }),
  ).toBeVisible();
  expect(screen.queryByRole('button', { name: /^Lesson group/ })).toBeNull();
});

it('shows the changes under their course and lesson and opens one to compare', async () => {
  await openProject({
    'course/owls/one.md': 'one edited',
    'course/RC5.yaml': courseText('Hawks'),
    'notes.txt': 'more notes',
  });
  await status('3 changes');
  expect(screen.getByText('3')).toHaveAttribute('aria-hidden', 'true');
  expect(screen.getAllByText('Hawks')).toHaveLength(1);
  expect(button('Commit')).toBeEnabled();
  expect(screen.queryByRole('button', { name: /^(Pull|Push)$/ })).toBeNull();
  expect(
    screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent),
  ).toEqual(['Hawks', 'Whole course']);
  expect(screen.getAllByRole('list')).toHaveLength(2);
  const slide = button(/^One/);
  fireEvent.click(slide);
  expect(slide).toHaveAttribute('aria-current', 'true');
  const shown = compared();
  expect(shown.left).toMatchObject({ version: await head(), text: 'one' });
  expect(shown.right).toMatchObject({ version: 'current', text: 'one edited' });
  fireEvent.click(button(/^Lesson details/));
  expect(screen.getByText('Its earlier name is “Owls”.')).toBeInTheDocument();
  fireEvent.click(slide);
  // Another function would make the comparison read its pictures again.
  mockCompare.mockClear();
  await act(async () => {
    await git.handleReadStatus();
  });
  expect(mockCompare).toHaveBeenCalled();
  expect(compared().readFile).toBe(shown.readFile);
  fireEvent.click(button(/notes/));
  expect(screen.queryByRole('button', { name: 'Open slide' })).toBeNull();
});

it('says that nothing changed and keeps the focus while it reads again', async () => {
  await openProject();
  await status('No changes since your last commit.');
  expect(button('Add Git remote')).toBeInTheDocument();
  expect(isOff('Commit')).toBe(true);
  expect(screen.queryByRole('button', { name: /^(Push|Pull)$/ })).toBeNull();
  write('notes.txt', 'by another program');
  button('Check again').focus();
  fireEvent.click(button('Check again'));
  expect(isOff('Check again')).toBe(true);
  await status('1 change');
  expect(button('Check again')).toHaveFocus();
});

it('shows the reason of a failed read, and never an empty list', async () => {
  const original = fs.fs.promises.readFile;
  let isBroken = false;
  jest
    .spyOn(fs.fs.promises, 'readFile')
    .mockImplementation(async (...args: unknown[]) => {
      if (isBroken && args[0] === `${gitdir}/index`)
        throw Object.assign(new Error('Permission denied'), { code: 'EACCES' });
      return Reflect.apply(original, fs.fs.promises, args);
    });
  await openProject({ 'notes.txt': 'more notes' });
  await status('1 change');
  isBroken = true;
  fireEvent.click(button('Check again'));
  await waitFor(() =>
    expect(screen.getByRole('alert')).toHaveTextContent(
      "Couldn't read the changes. ",
    ),
  );
  expect(screen.queryByText('No changes since your last commit.')).toBeNull();
  isBroken = false;
  fireEvent.click(button('Try again'));
  await status('1 change');
});

describe('opening a slide', () => {
  const opened = () => {
    const state = store.getState();
    return {
      view: state.courseBuilder.viewMode,
      course: git.currentCourse?.basePath,
      path: openSlide(state)?.filepath,
      text: openSlide(state)?.content,
    };
  };
  const warning = () => store.getState().commonApp.modal.meta?.message;
  const water = {
    'water/RC5.yaml': courseText('Ducks', ['One', 'Two'], 'water'),
    'water/owls/one.md': 'first duck',
    'water/owls/two.md': 'second duck',
  };
  const show = async (files: Record<string, string>, row: RegExp) => {
    volume.mkdirSync(`${dir}/water/owls`, { recursive: true });
    await openProject(files);
    await status(/^\d+ changes?$/);
    fireEvent.click(button(row));
  };

  /** Holds the read of a file until it is released. */
  const hold = (path: string) => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let isHeld = false;
    const original = fs.fs.promises.readFile;
    jest
      .spyOn(fs.fs.promises, 'readFile')
      .mockImplementation(async (...args: unknown[]) => {
        if (String(args[0]) === `${dir}/${path}`) {
          isHeld = true;
          await gate;
        }
        return Reflect.apply(original, fs.fs.promises, args);
      });
    return {
      started: () => waitFor(() => expect(isHeld).toBe(true)),
      release: () =>
        act(async () => {
          release();
          await new Promise((resolve) => setTimeout(resolve, 200));
        }),
    };
  };

  it.each([
    [
      'the text that another program wrote',
      { 'course/owls/one.md': 'one edited' },
      /^One/,
      { path: 'course/owls/one.md', text: 'one edited' },
    ],
    [
      'a slide that another program added',
      {
        'course/RC5.yaml': courseText('Owls', ['One', 'Two']),
        'course/owls/two.md': 'two',
      },
      /^Two/,
      { path: 'course/owls/two.md', text: 'two' },
    ],
  ])('shows %s in the open course', async (_name, files, row, expected) => {
    await show(files, row);
    fireEvent.click(button('Open slide'));
    await waitFor(() =>
      expect(opened()).toEqual({
        view: ViewModeEnum.Designer,
        course: 'course',
        ...expected,
      }),
    );
  });

  it('says so when the slide is no longer in the course', async () => {
    await show(
      {
        'course/RC5.yaml': courseText('Owls', ['One', 'Two']),
        'course/owls/two.md': 'two',
      },
      /^Two/,
    );
    write('course/RC5.yaml', courseText());
    fireEvent.click(button('Open slide'));
    await waitFor(() => expect(warning()).toMatch(/no longer in the course/));
    expect(opened()).toEqual({
      view: ViewModeEnum.Changes,
      course: 'course',
      path: 'course/owls/one.md',
      text: 'one',
    });
  });

  it.each([
    ['is gone', false],
    ['is gone and another file ends with its path', true],
  ])('opens nothing when the file of the slide %s', async (_name, hasOther) => {
    await show({ 'course/owls/one.md': 'one edited' }, /^One/);
    volume.unlinkSync(`${dir}/course/owls/one.md`);
    if (hasOther) {
      volume.mkdirSync(`${dir}/course/backup/course/owls`, { recursive: true });
      write('course/backup/course/owls/one.md', 'unrelated');
    }
    fireEvent.click(button('Open slide'));
    await waitFor(() => expect(warning()).toMatch(/no longer in the course/));
    expect(opened()).toEqual({
      view: ViewModeEnum.Changes,
      course: 'course',
      path: 'course/owls/one.md',
      text: 'one',
    });
  });

  /** Adds to the slide in the editor and saves, as an author goes on. */
  const editAndSave = async () => {
    const text = `${openSlide(store.getState())?.content} extra`;
    await act(async () => {
      const position = store.getState().courseBuilder.currentSlideIndex;
      store.dispatch(saveSlideContent({ position, content: text }));
    });
    await act(async () => {
      await rc5.saveCourseFile();
      store.dispatch(updateDirtyDisplay({ counter: 0 }));
    });
  };
  const closeWarning = () =>
    act(async () => {
      store.dispatch(setModal({ type: '', id: null, name: null }));
    });
  const duck = 'water/owls/two.md';
  const remove = () => volume.unlinkSync(`${dir}/${duck}`);
  const addFileWithSamePath = () => {
    volume.mkdirSync(`${dir}/water/backup/water/owls`, { recursive: true });
    write(`water/backup/${duck}`, 'unrelated');
  };
  const nothing = () => undefined;

  // The load reads the text files of a course in the order of their names, so it has
  // not read the slide yet at the first of these files, and has at the last.
  const beforeSlide = 'water/aaa.md';
  const afterSlide = 'water/zzz.md';
  it.each<[string, () => void, string, () => void, string | null]>([
    [
      'was put back during the load',
      remove,
      afterSlide,
      () => write(duck, 'restored duck'),
      'restored duck',
    ],
    [
      'was put back as it was during the load',
      remove,
      afterSlide,
      () => write(duck, 'second duck'),
      'second duck',
    ],
    [
      'was put back during the load, and another file ends with its path',
      () => {
        remove();
        addFileWithSamePath();
      },
      afterSlide,
      () => write(duck, 'restored duck'),
      'restored duck',
    ],
    [
      'changed before the load read it',
      nothing,
      beforeSlide,
      () => write(duck, 'newer duck'),
      'newer duck',
    ],
    [
      'changed after the load read it',
      nothing,
      afterSlide,
      () => write(duck, 'newer duck'),
      'newer duck',
    ],
    ['was removed before the load read it', nothing, beforeSlide, remove, null],
    ['was removed after the load read it', nothing, afterSlide, remove, null],
    [
      'was removed during the load, and another file ends with its path',
      addFileWithSamePath,
      beforeSlide,
      remove,
      null,
    ],
  ])(
    'opens nothing and keeps the file when it %s',
    async (_name, prepare, heldFile, change, onDisk) => {
      await show(
        {
          ...water,
          // A save keeps the folder of a lesson that has the name of its folder.
          'water/RC5.yaml': courseText('Owls', ['One', 'Two'], 'water'),
          [beforeSlide]: 'first',
          [afterSlide]: 'last',
        },
        /^Two/,
      );
      prepare();
      const reading = hold(heldFile);
      fireEvent.click(button('Open slide'));
      await reading.started();
      change();
      await reading.release();
      const file = () =>
        volume.existsSync(`${dir}/${duck}`) ? read(duck) : null;
      const shown = opened();
      const message = warning();
      await editAndSave();
      expect(file()).toBe(onDisk);
      expect(shown).toEqual({
        view: ViewModeEnum.Changes,
        course: 'course',
        path: 'course/owls/one.md',
        text: 'one',
      });
      expect(message).toMatch(
        onDisk ? /changed after it was listed/ : /no longer in the course/,
      );

      // The list is read again, so the slide opens as it is now or is gone.
      await closeWarning();
      await waitFor(() =>
        expect(screen.queryByText('Comparing files')).toBeNull(),
      );
      if (!onDisk) {
        expect(screen.queryByRole('button', { name: /^Two/ })).toBeNull();
        return;
      }
      fireEvent.click(button('Open slide'));
      await waitFor(() =>
        expect(opened()).toMatchObject({ path: duck, text: onDisk }),
      );
      await editAndSave();
      expect(file()).toBe(`${onDisk} extra`);
    },
  );

  it('opens a slide of which only the line endings differ from the commit', async () => {
    await isomorphicGit.setConfig({
      ...project(),
      path: 'core.autocrlf',
      value: 'true',
    });
    const course = courseText('Owls', ['One', 'Two']);
    write('course/RC5.yaml', course);
    write('course/owls/two.md', 'two\nlines\n');
    const operations = new GitOperations(fs);
    await operations.gitAddAllModified(
      repo,
      await operations.gitRepoStatus(repo),
    );
    await operations.gitCommit(repo, 'Two', 'author@example.com', 'Author');
    await show(
      {
        'course/RC5.yaml': course.replace(
          'slideTitle: Two',
          'slideTitle: Second',
        ),
        'course/owls/two.md': 'two\r\nlines\r\n',
      },
      /^Second.*Renamed$/,
    );
    fireEvent.click(button('Open slide'));
    await waitFor(() =>
      expect(opened()).toMatchObject({
        view: ViewModeEnum.Designer,
        path: 'course/owls/two.md',
        text: 'two\r\nlines\r\n',
      }),
    );
  });

  it('keeps the editor away until the slide of another course is ready', async () => {
    await show(water, /^Two/);
    const reading = hold('water/owls/two.md');
    fireEvent.click(button('Open slide'));
    await reading.started();
    expect(opened()).toMatchObject({
      view: ViewModeEnum.Changes,
      course: 'course',
    });
    expect(screen.getByText('Opening the slide')).toBeInTheDocument();
    await reading.release();
    expect(opened()).toEqual({
      view: ViewModeEnum.Designer,
      course: 'water',
      path: 'water/owls/two.md',
      text: 'second duck',
    });
  });

  const edit = () => {
    store.dispatch(saveSlideContent({ position: 0, content: 'my edit' }));
    store.dispatch(updateDirtyDisplay({ reason: 'edit' }));
  };
  it.each([
    ['the author went on to edit', true, undefined],
    [
      'an edit came meanwhile',
      false,
      expect.stringMatching(/open course changed/),
    ],
  ])('keeps the open course when %s', async (_name, leaves, message) => {
    await show(water, /^Two/);
    const reading = hold('water/owls/two.md');
    fireEvent.click(button('Open slide'));
    await reading.started();
    act(() => {
      if (leaves) store.dispatch(changeViewMode(ViewModeEnum.Designer));
      edit();
    });
    await reading.release();
    expect(opened()).toMatchObject({
      view: leaves ? ViewModeEnum.Designer : ViewModeEnum.Changes,
      course: 'course',
      path: 'course/owls/one.md',
      text: 'my edit',
    });
    expect(store.getState().courseBuilder.dirtyDisplay).toBeGreaterThan(0);
    expect(warning()).toEqual(message);
  });

  const visit = (view: ViewModeEnum) =>
    act(async () => {
      store.dispatch(changeViewMode(view));
    });
  it.each<[string, () => unknown]>([
    [
      'the author left the screen and came back',
      async () => {
        await visit(ViewModeEnum.GitEditor);
        await visit(ViewModeEnum.Changes);
      },
    ],
    ['the author chose Pull', () => fireEvent.click(button('Pull'))],
    [
      'the author chose Check again',
      () => fireEvent.click(button('Check again')),
    ],
  ])('opens nothing later when %s', async (_name, choose) => {
    await isomorphicGit.addRemote({
      ...project(),
      remote: 'origin',
      url: remoteUrl,
    });
    await show(water, /^Two/);
    const reading = hold('water/owls/two.md');
    fireEvent.click(button('Open slide'));
    await reading.started();
    await act(async () => {
      await choose();
    });
    expect(screen.queryByText('Opening the slide')).toBeNull();
    await reading.release();
    expect(opened()).toMatchObject({
      view: ViewModeEnum.Changes,
      course: 'course',
      path: 'course/owls/one.md',
    });
  });

  it('gives no message about a slide that the author no longer waits for', async () => {
    await show(water, /^Two/);
    const reading = hold('water/owls/two.md');
    fireEvent.click(button('Open slide'));
    await reading.started();
    await visit(ViewModeEnum.GitEditor);
    volume.unlinkSync(`${dir}/water/owls/two.md`);
    await reading.release();
    expect(warning()).toBeUndefined();
    expect(opened().view).toBe(ViewModeEnum.GitEditor);
  });

  it('opens only the slide that was chosen last', async () => {
    await show({ ...water, 'course/owls/one.md': 'one edited' }, /^Two/);
    const reading = hold('water/owls/two.md');
    fireEvent.click(button('Open slide'));
    await reading.started();
    fireEvent.click(button(/^One.*Edited/));
    fireEvent.click(screen.getAllByRole('button', { name: 'Open slide' })[0]);
    await reading.release();
    await waitFor(() =>
      expect(opened()).toEqual({
        view: ViewModeEnum.Designer,
        course: 'course',
        path: 'course/owls/one.md',
        text: 'one edited',
      }),
    );
  });

  it('keeps a course that was changed and saved during the read', async () => {
    await show({ 'course/owls/one.md': 'one edited' }, /^One/);
    const reading = hold('course/owls/one.md');
    fireEvent.click(button('Open slide'));
    await reading.started();
    // An assistant can save the course while the screen stays open.
    act(() => {
      store.dispatch(saveSlideContent({ position: 0, content: 'newer' }));
      store.dispatch(updateDirtyDisplay({ counter: 0 }));
    });
    await reading.release();
    expect(opened()).toMatchObject({
      view: ViewModeEnum.Changes,
      text: 'newer',
    });
    expect(warning()).toMatch(/open course changed/);
  });

  it('discards the edits also when the slide then does not open', async () => {
    await show({ 'course/owls/one.md': 'one from elsewhere' }, /^One/);
    act(edit);
    await act(async () => {
      await rc5.discardLessonChanges();
    });
    expect(opened()).toMatchObject({
      view: ViewModeEnum.Changes,
      text: 'one from elsewhere',
    });
    await act(async () => {
      await rc5.saveCourseFile();
    });
    expect(read('course/owls/one.md')).toBe('one from elsewhere');
  });

  it.each([
    ['the saved course is read', 'course/owls/one.md', false],
    ['a course that cannot be shown is closed', 'course/RC5.yaml', true],
  ])(
    'keeps an edit that arrives while %s for a discard',
    async (_name, heldFile, isBroken) => {
      await show({ 'course/owls/one.md': 'one from elsewhere' }, /^One/);
      act(edit);
      if (isBroken) write('course/RC5.yaml', 'blocks: [');
      const reading = hold(heldFile);
      let answer: unknown;
      await act(async () => {
        rc5.discardLessonChanges(isBroken).then(
          () => (answer = 'discarded'),
          (error: unknown) => (answer = error),
        );
      });
      await reading.started();
      act(() => {
        expect(store.getState().courseBuilder.runningReads).toBeTruthy();
        store.dispatch(saveSlideContent({ position: 0, content: 'newer' }));
        store.dispatch(updateDirtyDisplay({ reason: 'edit' }));
      });
      await reading.release();
      await waitFor(() => expect(answer).toBeDefined());
      expect(answer).toEqual(new AuthorError(editsBeforeDiscardMessage));
      expect(opened()).toMatchObject({ course: 'course', text: 'newer' });
      expect(store.getState().courseBuilder.dirtyDisplay).toBeGreaterThan(0);
      if (isBroken) return;
      // The course that stayed open is older than the file.
      let saving: Promise<unknown> = Promise.resolve();
      act(() => {
        saving = rc5.saveCourseFile();
      });
      fireEvent.click(
        await screen.findByRole('button', { name: 'Keep my text' }),
      );
      await act(async () => {
        await saving;
      });
      expect(read('course/owls/one.md')).toBe('newer');
    },
  );
});

it('writes no file and nothing to Git', async () => {
  await openProject({
    'course/owls/one.md': 'edited',
    'course/RC5.yaml': courseText('Hawks'),
    'notes.txt': 'more',
  });
  await status('3 changes');
  const before = volume.toJSON();
  const disk = fs.fs.promises as InstanceType<typeof Volume>['promises'];
  const writers = [
    ...(['writeFile', 'mkdir', 'unlink', 'rmdir', 'rename'] as const),
    ...(['symlink', 'rm', 'chmod', 'appendFile', 'copyFile'] as const),
  ].map((name) => jest.spyOn(disk, name));
  fireEvent.click(button('Check again'));
  await status('3 changes');
  for (const row of [/^Lesson details/, /^One/]) fireEvent.click(button(row));
  await compared().readFile?.('current', 'notes.txt');
  fireEvent.click(button('Open slide'));
  await waitFor(() =>
    expect(store.getState().courseBuilder.viewMode).toBe(ViewModeEnum.Designer),
  );
  act(() => {
    store.dispatch(changeViewMode(ViewModeEnum.Changes));
  });
  await status('3 changes');
  expect(messageField()).toHaveDisplayValue(/^Edited One, /);
  expect(writers.flatMap(({ mock }) => mock.calls)).toEqual([]);
  expect(volume.toJSON()).toEqual(before);
  // The watch is only worth something when it sees a real write.
  await act(() => git.handleStageFile('notes.txt'));
  expect(writers.flatMap(({ mock }) => mock.calls)).not.toEqual([]);
});

describe('committing from the screen', () => {
  const changed = { 'notes.txt': 'more notes', 'course/owls/one.md': 'edited' };
  const index = () => String(volume.readFileSync(`${gitdir}/index`, 'hex'));
  const committed = async (filepath: string) => {
    const { blob } = await isomorphicGit.readBlob({
      ...project(),
      oid: await head(),
      filepath,
    });
    return new TextDecoder().decode(blob);
  };
  const messages = async () =>
    (await isomorphicGit.log(project())).map(({ commit: { message } }) =>
      message.trim(),
    );
  /** Runs work in place of each write of a file with this in its path. */
  const whenWritten = (
    path: string,
    work: (write: () => Promise<unknown>) => Promise<unknown>,
  ) => {
    const original = fs.fs.promises.writeFile;
    jest
      .spyOn(fs.fs.promises, 'writeFile')
      .mockImplementation(async (...args: unknown[]) => {
        const writeFile = () => Reflect.apply(original, fs.fs.promises, args);
        return String(args[0]).endsWith(path) ? work(writeFile) : writeFile();
      });
  };
  const ioError = () => Object.assign(new Error('I/O error'), { code: 'EIO' });

  it('describes the scope and keeps a draft through Escape and a refresh without writing', async () => {
    await openProject(changed);
    await status('2 changes');
    const before = [await head(), index()];
    expect(button('Commit')).toHaveAccessibleDescription(
      /every file listed in Changes/,
    );
    expect(form()).toHaveTextContent(
      String(await isomorphicGit.currentBranch(project())),
    );
    const field = messageField();
    fireEvent.change(field, { target: { value: 'Keep this draft' } });
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(field).toHaveValue('Keep this draft');
    fireEvent.click(button('Check again'));
    await status('2 changes');
    expect(messageField()).toHaveValue('Keep this draft');
    expect([await head(), index()]).toEqual(before);
  });

  it('drops the message of a commit that ends after the author left', async () => {
    const showScreen = await openProject(changed);
    await status('2 changes');
    const branch = await isomorphicGit.currentBranch(project());
    let finish: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (finish = resolve));
    whenWritten(`/refs/heads/${String(branch)}`, async (writeBranch) => {
      await held;
      return writeBranch();
    });
    await commit('Both files');
    await showScreen(false);
    await showScreen(true);
    expect(messageField()).toHaveValue('Both files');
    await act(async () => finish());
    await waitFor(async () =>
      expect(await messages()).toEqual(['Both files', 'First']),
    );
    await status('No changes since your last commit.');
    expect(messageField()).toHaveValue('');
    write('notes.txt', 'a later change');
    fireEvent.click(button('Check again'));
    await status('1 change');
    expect(messageField()).toHaveValue('Edited notes.txt');
  });

  it('keeps a message only while its own change waits for a commit', async () => {
    const showScreen = await openProject(changed);
    await status('2 changes');
    fireEvent.change(messageField(), { target: { value: 'Both files' } });
    await showScreen(false);
    const commitAll = async (files: string[]) => {
      for (const file of files) await git.handleStageFile(file);
      await new GitOperations(fs).gitCommit(
        repo,
        'Elsewhere',
        'author@example.com',
        'Author',
      );
    };
    write('notes.txt', 'more and more notes');
    await showScreen(true);
    await status('2 changes');
    await showScreen(false);
    write('own.txt', 'another file');
    await act(() => commitAll(['own.txt']));
    await showScreen(true);
    await status('2 changes');
    expect(messageField()).toHaveValue('Both files');

    await act(() => commitAll(Object.keys(changed)));
    write('notes.txt', 'a later change');
    fireEvent.click(button('Check again'));
    await status('1 change');
    expect(messageField()).toHaveValue('Edited notes.txt');
  });

  it('keeps a message for two slides while one of them waits', async () => {
    const showScreen = await openProject({
      'course/RC5.yaml': courseText('Owls', ['One', 'Two']),
      'course/owls/one.md': 'edited',
      'course/owls/two.md': 'new',
    });
    await status('2 changes');
    fireEvent.change(messageField(), { target: { value: 'Both slides' } });
    await showScreen(false);
    await act(async () => {
      await git.handleStageFile('course/owls/one.md');
      await new GitOperations(fs).gitCommit(
        repo,
        'Elsewhere',
        'author@example.com',
        'Author',
      );
    });
    await showScreen(true);
    await status('1 change');
    expect(messageField()).toHaveValue('Both slides');
  });

  it('drops a message when only a change that came later still waits', async () => {
    const showScreen = await openProject({ 'notes.txt': 'more notes' });
    await status('1 change');
    fireEvent.change(messageField(), { target: { value: 'Only the notes' } });
    write('later.txt', 'a later file');
    fireEvent.click(button('Check again'));
    await status('2 changes');
    expect(messageField()).toHaveValue('Only the notes');
    await showScreen(false);
    await act(async () => {
      await git.handleStageFile('notes.txt');
      await new GitOperations(fs).gitCommit(
        repo,
        'Elsewhere',
        'author@example.com',
        'Author',
      );
    });
    await showScreen(true);
    await status('1 change');
    expect(messageField()).toHaveValue('Added later.txt');
  });

  it('keeps text that is typed right after a commit, before the next comparison', async () => {
    await openProject(changed);
    await status('2 changes');
    await commit('Both files', () => write('late.txt', 'late'));
    await waitFor(() => expect(messageField()).not.toHaveValue('Both files'));
    for (const value of ['Add', 'Add the late file']) {
      fireEvent.change(messageField(), { target: { value } });
      expect(messageField()).toHaveValue(value);
    }
    await status('1 change');
    expect(messageField()).toHaveValue('Add the late file');
  });

  it('keeps text from before the first comparison and suggests again after it was cleared', async () => {
    const showScreen = await openProject(changed);
    await status('2 changes');
    const suggestion = 'Edited One, edited notes.txt';
    expect(messageField()).toHaveValue(suggestion);
    await showScreen(false);
    await showScreen(true);
    fireEvent.change(messageField(), { target: { value: 'Early' } });
    await status('2 changes');
    expect(messageField()).toHaveValue('Early');
    fireEvent.change(messageField(), { target: { value: '' } });
    fireEvent.click(button('Check again'));
    await status('2 changes');
    expect(messageField()).toHaveValue('');
    await showScreen(false);
    await showScreen(true);
    await status('2 changes');
    expect(messageField()).toHaveValue(suggestion);
  });

  it('makes one commit of a double click, with staged and unstaged files', async () => {
    await openProject(changed);
    await status('2 changes');
    await act(() => git.handleStageFile('notes.txt'));
    await commit('Both files', undefined, 2);
    await status('No changes since your last commit.');
    expect(isOff('Commit')).toBe(true);
    expect(await messages()).toEqual(['Both files', 'First']);
    expect(await committed('notes.txt')).toBe('more notes');
    expect(await committed('course/owls/one.md')).toBe('edited');
    expect(git.modifiedFiles).toEqual([]);
  });

  it('lists and commits an edit that kept the size and the time', async () => {
    const path = `${dir}/notes.txt`;
    const { atime, mtime } = volume.statSync(path);
    await openProject({ 'notes.txt': 'other' });
    volume.utimesSync(path, atime, mtime);
    await status('1 change');
    await commit('Notes');
    await status('No changes since your last commit.');
    expect(await committed('notes.txt')).toBe('other');
  });

  it('shows unsaved text above the list and leaves it out of the commit', async () => {
    await openProject();
    act(() => {
      store.dispatch(saveSlideContent({ position: 0, content: 'my edit' }));
      store.dispatch(updateDirtyDisplay({ reason: 'edit' }));
    });
    write('notes.txt', 'more notes');
    fireEvent.click(button('Check again'));
    await status('1 change');
    const unsaved = screen.getByText(
      /has unsaved changes. Save them to include/,
    );
    expect(unsaved.compareDocumentPosition(button(/notes.txt/))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    await commit('Notes');
    await status('No changes since your last commit.');
    expect(await committed('course/owls/one.md')).toBe('one');
    expect(openSlide(store.getState())?.content).toBe('my edit');
    expect(store.getState().courseBuilder.dirtyDisplay).toBeGreaterThan(0);
  });

  it.each<[string, () => unknown, RegExp]>([
    [
      'another text of a listed file',
      () => write('notes.txt', 'less notes'),
      /notes\.txt changed after this list was shown\. Nothing was committed/,
    ],
    [
      'another commit',
      () =>
        isomorphicGit.commit({
          ...project(),
          message: 'Elsewhere',
          author: { name: 'Other', email: 'other@example.com' },
        }),
      /Another program changed the branch, so nothing was committed/,
    ],
    [
      'other staged text of a listed file',
      async () => {
        write('notes.txt', 'a staged part');
        await isomorphicGit.add({ ...project(), filepath: 'notes.txt' });
        write('notes.txt', 'more notes');
      },
      /notes\.txt differs from the file on disk\. Tick its row in Source Control/,
    ],
  ])(
    'refuses %s that came after the review, and reads again',
    async (_name, change, reason) => {
      await openProject(changed);
      await status('2 changes');
      let before: string[] = [];
      const dialog = await commit('Both files', async () => {
        write('late.txt', 'late');
        await change();
        before = [await head(), index()];
      });
      await waitFor(() => expect(dialog).toHaveTextContent(reason));
      expect([await head(), index()]).toEqual(before);
      expect(messageField()).toHaveValue('Both files');
      // The file that came late was not in the way, and is listed now.
      await status('3 changes');
      expect(screen.getByText('late.txt')).toBeInTheDocument();
    },
  );

  it('leaves everything as it was when the branch cannot be written', async () => {
    await openProject(changed);
    await status('2 changes');
    const before = [await head(), index()];
    const branch = await isomorphicGit.currentBranch(project());
    whenWritten(`/refs/heads/${String(branch)}`, async () => {
      throw Object.assign(new Error('Disk full'), { code: 'ENOSPC' });
    });
    const dialog = await commit('Both files');
    await waitFor(() => expect(dialog).toHaveTextContent('Disk full'));
    expect([await head(), index()]).toEqual(before);
    jest.mocked(fs.fs.promises.writeFile).mockRestore();
    await status('2 changes');
    expect(messageField()).toHaveValue('Both files');
    fireEvent.click(button('Commit'));
    await status('No changes since your last commit.');
    expect(await messages()).toEqual(['Both files', 'First']);
  });

  it('commits nothing when the name and email cannot be saved', async () => {
    await openProject(changed);
    await status('2 changes');
    const before = [await head(), index()];
    whenWritten(`${gitdir}/config`, async () => {
      throw ioError();
    });
    const dialog = await commit('Both files');
    await waitFor(() => expect(dialog).toHaveTextContent('I/O error'));
    expect([await head(), index()]).toEqual(before);
  });

  it('commits to no other branch than the one of the review', async () => {
    await openProject(changed);
    await status('2 changes');
    const branch = String(await isomorphicGit.currentBranch(project()));
    const before = await head();
    await isomorphicGit.branch({ ...project(), ref: 'other', checkout: true });
    act(() => {
      store.dispatch(setCurrentBranch('other'));
    });
    const dialog = await commit('Both files', () =>
      expect(button('Commit')).toHaveAccessibleDescription(
        expect.stringContaining(branch),
      ),
    );
    await waitFor(() => expect(dialog).toHaveTextContent('another branch'));
    for (const ref of [branch, 'other'])
      expect(await isomorphicGit.resolveRef({ ...project(), ref })).toBe(
        before,
      );
  });

  it('says that it cannot tell whether the commit was made', async () => {
    await openProject(changed);
    await status('2 changes');
    let isBroken = false;
    const original = fs.fs.promises.readFile;
    jest
      .spyOn(fs.fs.promises, 'readFile')
      .mockImplementation(async (...args: unknown[]) => {
        if (isBroken && String(args[0]).includes('/refs/heads/'))
          throw ioError();
        return Reflect.apply(original, fs.fs.promises, args);
      });
    const branch = await isomorphicGit.currentBranch(project());
    whenWritten(`/refs/heads/${String(branch)}`, async (writeBranch) => {
      await writeBranch();
      isBroken = true;
      throw ioError();
    });
    const dialog = await commit('Both files');
    await waitFor(() =>
      expect(dialog).toHaveTextContent('Could not confirm the commit.'),
    );
    expect(dialog).not.toHaveTextContent(/nothing was committed/i);
    isBroken = false;
    expect(isOff('Commit')).toBe(true);
    await waitFor(() => expect(isOff('Check again')).toBe(false));
    write('late.txt', 'a later change');
    fireEvent.click(button('Check again'));
    await status('1 change');
    await waitFor(() => expect(isOff('Commit')).toBe(false));
    expect(form()).not.toHaveTextContent('Could not confirm the commit.');
    expect(await messages()).toEqual(['Both files', 'First']);
  });

  it('says what to do when the list of staged files could not follow', async () => {
    await openProject({ ...changed, 'new.txt': 'new' });
    await status('3 changes');
    whenWritten(`${gitdir}/index`, async () => {
      throw ioError();
    });
    await commit('All files');
    await screen.findByText(/^The commit is made, but Git could not update/);
    await status('No changes since your last commit.');
    expect(await messages()).toEqual(['All files', 'First']);
    jest.mocked(fs.fs.promises.writeFile).mockRestore();

    // One click on each row, as the message says, puts everything right.
    const ticked = git.modifiedFiles.filter(({ status: state }) =>
      stagedStatuses.includes(state),
    );
    expect(ticked.map(({ name }) => name)).toEqual(['new.txt']);
    expect(git.modifiedFiles).toHaveLength(3);
    const { handleUnStageFile, handleStageFile } = git;
    for (const file of git.modifiedFiles)
      await act(() =>
        ticked.includes(file)
          ? handleUnStageFile(file.name)
          : handleStageFile(file.name),
      );
    await act(() => git.handleReadStatus());
    expect(git.modifiedFiles).toEqual([]);
    expect(await committed('new.txt')).toBe('new');
  });
});

describe('comparing the files', () => {
  /** Holds the comparison until it is told how many files are done. */
  const openHeld = () => {
    const reads: ((count: number) => void)[] = [];
    let finish: () => void = () => undefined;
    const open = openSession({
      readChanges: (onCompared = () => undefined) => {
        reads.push(onCompared);
        return new Promise((resolve) => {
          finish = () => resolve(changesOf('Birds'));
        });
      },
    });
    return { reads, open, finish: () => act(async () => finish()) };
  };

  it('shows how many files are done, and nothing of it afterwards', async () => {
    const { reads, finish } = openHeld();
    await waitFor(() => expect(reads).toHaveLength(1));
    expect(screen.getByRole('status')).toHaveTextContent('Comparing files');
    expect(isOff('Commit')).toBe(true);
    act(() => reads[0](1));
    expect(screen.queryByText(/files compared/)).toBeNull();
    act(() => reads[0](101));
    expect(screen.getByText('100 files compared')).toBeInTheDocument();
    await finish();
    expect(screen.getByRole('status')).toHaveTextContent('1 change');
    expect(screen.queryByText(/files compared/)).toBeNull();
    expect(isOff('Commit')).toBe(false);
  });

  it.each([
    ['the author leaves', (): void => cleanup()],
    ['a dialog opens', () => openDialog('settings')],
    ['an action changes the project', () => endAction()],
  ])('stops when %s', async (_name, change) => {
    const { reads } = openHeld();
    await waitFor(() => expect(reads).toHaveLength(1));
    act(change);
    expect(() => reads[0](2)).toThrow();
  });

  it('also stops a second comparison when the author leaves', async () => {
    const { reads, finish } = openHeld();
    await waitFor(() => expect(reads).toHaveLength(1));
    await finish();
    act(() => openDialog('settings'));
    act(() => openDialog(''));
    expect(reads).toHaveLength(1);
    fireEvent.click(button('Check again'));
    await waitFor(() => expect(reads).toHaveLength(2));
    cleanup();
    expect(() => reads[1](2)).toThrow();
  });

  it('compares again after an action, once its dialog is closed', async () => {
    const { reads, finish } = openHeld();
    await waitFor(() => expect(reads).toHaveLength(1));
    await finish();
    fireEvent.focus(window);
    act(() => openDialog('settings'));
    act(() => endAction());
    expect(reads).toHaveLength(1);
    act(() => openDialog(''));
    await waitFor(() => expect(reads).toHaveLength(2));
  });
});

describe('with a remote', () => {
  let remote: string;
  const originalFetch = Object.getOwnPropertyDescriptor(globalThis, 'fetch');
  const remoteGit = (args: string[], input: string | Uint8Array = '') =>
    execFileSync('git', args, { cwd: remote, input });
  const commitRemote = (file: string, text: string) => {
    writeFileSync(join(remote, file), text);
    remoteGit(['add', '.']);
    remoteGit(['commit', '--quiet', '-m', 'Remote change']);
  };

  /** Answers the network calls of the editor as a Git server does. */
  const serve = async (
    input: RequestInfo | URL,
    { method = 'GET', body }: RequestInit = {},
  ) => {
    const url = new URL(String(input));
    const service =
      url.searchParams.get('service') ?? url.pathname.split('/').pop() ?? '';
    const isListing = method === 'GET';
    const output = remoteGit(
      [
        service.replace('git-', ''),
        '--stateless-rpc',
        ...(isListing ? ['--advertise-refs'] : []),
        '.',
      ],
      body instanceof Uint8Array ? body : '',
    );
    const line = `# service=${service}\n`;
    const prefix = isListing
      ? `${(line.length + 4).toString(16).padStart(4, '0')}${line}0000`
      : '';
    const type = `application/x-${service}-${isListing ? 'advertisement' : 'result'}`;
    return {
      url: String(url),
      status: 200,
      statusText: 'OK',
      headers: new Map([['content-type', type]]),
      arrayBuffer: async () =>
        Uint8Array.from(Buffer.concat([Buffer.from(prefix), output])).buffer,
    };
  };

  beforeEach(async () => {
    remote = mkdtempSync(join(tmpdir(), 'rc5-remote-'));
    const branch = await isomorphicGit.currentBranch(project());
    remoteGit(['init', '--quiet', `--initial-branch=${branch ?? ''}`]);
    for (const [name, value] of [
      ['user.name', 'Author'],
      ['user.email', 'author@example.com'],
      ['receive.denyCurrentBranch', 'updateInstead'],
    ])
      remoteGit(['config', name, value]);
    Object.defineProperty(globalThis, 'fetch', {
      value: serve,
      configurable: true,
      writable: true,
    });
    await isomorphicGit.addRemote({
      ...project(),
      remote: 'origin',
      url: remoteUrl,
    });
    await new GitOperations(fs).gitPush(repo, '', '', false, {
      url: remoteUrl,
    });
  });
  afterEach(() => {
    if (originalFetch)
      Object.defineProperty(globalThis, 'fetch', originalFetch);
    else Reflect.deleteProperty(globalThis, 'fetch');
    rmSync(remote, { recursive: true, force: true });
  });

  /** Opens a dialog of Source Control and confirms or cancels it. */
  const answer = async (name: 'Pull' | 'Push', choice: string = name) => {
    fireEvent.click(button(name === 'Pull' ? 'Pull' : /^Push/));
    // Another dialog is open until the app has looked for a saved sign-in.
    await screen.findByLabelText(/^User name/, { selector: 'input' });
    const dialog = await screen.findByRole('dialog');
    for (const label of [/^User name/, /^Personal access token/])
      fireEvent.change(
        within(dialog).getByLabelText(label, { selector: 'input' }),
        {
          target: { value: 'author' },
        },
      );
    const confirm = within(dialog).getByRole('button', { name: choice });
    await waitFor(() => expect(confirm).toBeEnabled());
    await act(async () => {
      fireEvent.click(confirm);
    });
    return dialog;
  };
  const isClosed = () =>
    waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), {
      timeout: 5000,
    });

  it.each([
    [
      'a slide',
      () => {
        store.dispatch(saveSlideContent({ position: 0, content: 'my edit' }));
        store.dispatch(updateDirtyDisplay({ reason: 'edit' }));
        return () => undefined;
      },
    ],
    [
      'a file',
      () => registerUnsavedText({ isUnsaved: () => true, texts: () => [] }),
    ],
  ])('refuses a pull while %s has unsaved text', async (_name, type) => {
    await openProject();
    await status('No changes since your last commit.');
    commitRemote('notes.txt', 'from the remote');
    let forget: () => void = () => undefined;
    act(() => {
      forget = type();
    });
    try {
      const dialog = await answer('Pull');
      await waitFor(() => expect(dialog).toHaveTextContent(unsavedTextMessage));
      expect(read('notes.txt')).toBe('notes');
    } finally {
      forget();
    }
  });

  it('shows the project as it is after a pull and after a push', async () => {
    await openProject({ 'own.txt': 'own' });
    await status('1 change');
    commitRemote('notes.txt', 'from the remote');
    await answer('Pull');
    await isClosed();
    expect(read('notes.txt')).toBe('from the remote');
    await status('1 change');
    // The new text is in the last commit now, so it is no change.
    expect(screen.queryByText('notes.txt')).toBeNull();
    expect(screen.getByText(/^Has every commit, as of/)).toBeInTheDocument();
    await act(async () => {
      await git.handleStageFile('own.txt');
      await new GitOperations(fs).gitCommit(
        repo,
        'Own',
        'author@example.com',
        'Author',
      );
    });
    fireEvent.click(button('Check again'));
    await status('No changes since your last commit.');
    expect(
      screen.getByText(/^1 commit not pushed · origin\//),
    ).toBeInTheDocument();
    await answer('Push');
    await isClosed();
    await screen.findByText(/^Has every commit, as of/);
    expect(screen.queryByText(/^1 commit not pushed/)).toBeNull();
  });

  it('does not compare the files again after a cancelled dialog', async () => {
    await openProject({ 'own.txt': 'own' });
    await status('1 change');
    const load = jest.spyOn(fs.fs.promises, 'readFile');
    await answer('Pull', 'Cancel');
    await isClosed();
    expect(
      screen.getByText('1 change', { selector: '[role=status]' }),
    ).toBeInTheDocument();
    expect(load.mock.calls.map(([path]) => path)).not.toContain(
      `${dir}/own.txt`,
    );
    expect(isOff('Commit')).toBe(false);
  });
});

it('leads an open merge to Source Control', async () => {
  const other = await isomorphicGit.commit({
    ...project(),
    message: 'Theirs',
    parent: [],
    author: { name: 'Author', email: 'author@example.com' },
    noUpdateBranch: true,
  });
  volume.writeFileSync(`${gitdir}/MERGE_HEAD`, `${other}\n`);
  await openProject({ 'notes.txt': 'more notes' });
  await status('1 change');
  expect(screen.getByText(openMergeMessage)).toBeInTheDocument();
  expect(
    isOff('Commit') && !screen.queryByRole('button', { name: 'Pull' }),
  ).toBe(true);
  fireEvent.click(button('Open Source Control'));
  expect(store.getState().courseBuilder.viewMode).toBe(ViewModeEnum.GitEditor);
});

it('says that no push is confirmed yet instead of a failed check', async () => {
  await isomorphicGit.addRemote({
    ...project(),
    remote: 'origin',
    url: remoteUrl,
  });
  await openProject();
  await status('No changes since your last commit.');
  expect(screen.getByText('No push confirmed yet')).toBeVisible();
  expect(isOff('Push')).toBe(false);
});

const openDialog = (type: string) => {
  store.dispatch(setModal({ type, id: null, name: null }));
};
const endAction = () => {
  store.dispatch(countEndedAction());
};

/** Shows the screen in a session with these answers instead of a project. */
function openSession(answers: Partial<typeof git>) {
  store = openStore();
  let base: typeof git | undefined;
  const Default = () => {
    base = useContext(GitContext);
    return null;
  };
  render(<Default />).unmount();
  if (!base) throw new Error('No default session.');
  const session = { ...base, isFsLoaded: true, ...answers };
  const tree = (currentRepo: string) => (
    <Provider store={store}>
      <GitContext.Provider value={{ ...session, currentRepo }}>
        <ChangesInPanel />
      </GitContext.Provider>
    </Provider>
  );
  const { rerender } = render(tree('first'));
  return (currentRepo: string) => rerender(tree(currentRepo));
}
const changesOf = (title: string): ProjectChanges => ({
  commit: null,
  reviewed: {
    branch: 'main',
    commit: null,
    files: new Map([['notes.txt', '0'.repeat(40)]]),
  },
  courses: [{ title, path: title, rows: [], lessons: [] }],
  files: [fileRow(title, true, true)],
  problems: [],
  hasAppData: false,
});

it('drops the answer for a project that is no longer open', async () => {
  const answers: ((title: string) => void)[] = [];
  const open = openSession({
    readChanges: () =>
      new Promise((resolve) =>
        answers.push((title) => resolve(changesOf(title))),
      ),
  });
  await waitFor(() => expect(answers).toHaveLength(1));
  open('second');
  await waitFor(() => expect(answers).toHaveLength(2));
  await act(async () => answers[1]('Second'));
  await act(async () => answers[0]('First'));
  expect(button(/^Second/)).toBeInTheDocument();
  expect(screen.queryByText('First')).toBeNull();
});

it('keeps the rows of a project that another tab took over, and writes nothing', async () => {
  openSession({
    storageEnd: 'lost',
    isRepoConnectedToRemote: true,
    canPush: true,
    readChanges: async () => changesOf('Birds'),
  });
  await status('1 change');
  for (const name of ['Commit', 'Pull', 'Push']) expect(isOff(name)).toBe(true);
});

it('leads a merge of an older version to Source Control', async () => {
  openSession({
    hasOlderMerge: true,
    readChanges: async () => changesOf('Birds'),
  });
  await status('1 change');
  expect(screen.getByText(olderMergeMessage)).toBeInTheDocument();
  expect(
    isOff('Commit') && !screen.queryByRole('button', { name: 'Pull' }),
  ).toBe(true);
});

it('does not call the remote up to date without a contact', async () => {
  const answers = {
    unsaved: known(false),
    saved: known({ project: 'birds', storage: 'browser' as const }),
    committed: known('commit'),
    remote: known(true),
    unpushed: known(0),
    pushed: unknown('No contact yet.'),
  };
  openSession({
    isRepoConnectedToRemote: true,
    readChanges: async () => changesOf('Birds'),
    readProjectFacts: () => answers,
  });
  await status('1 change');
  expect(screen.getByText(/No contact yet/)).toBeInTheDocument();
  expect(screen.queryByText(/pushed|Has every commit/i)).toBeNull();
});

it('does not call a project that was not checked yet a failed check', async () => {
  // The default session has the facts of a project before its first check.
  openSession({ readChanges: async () => changesOf('Birds') });
  await status('1 change');
  expect(screen.getAllByText('Not checked yet')).toHaveLength(3);
  expect(screen.queryByText('No commits yet.')).toBeNull();
  expect(screen.queryByText('No changes since your last commit.')).toBeNull();
  expect(screen.queryByText(/Couldn't check/)).toBeNull();
});

it('says that unsaved text waits for the end of a pull', async () => {
  const pullReview = { status: 'unreadable', reason: 'note' } as const;
  openSession({
    pullReview,
    handleReadReview: async () => pullReview,
    readChanges: async () => changesOf('Birds'),
    readProjectFacts: () => ({
      unsaved: known(true),
      saved: known({ project: 'birds', storage: 'computer' }),
      committed: known('commit'),
      remote: known(true),
      unpushed: known(0),
      pushed: unknown('No contact yet.'),
    }),
  });
  expect(
    await screen.findByText(/Saving waits until the pull is finished/),
  ).toBeInTheDocument();
  expect(screen.queryByText(/Save them to include them/)).toBeNull();
});

it('gives the reason of each fact that is not known, and no number', async () => {
  openSession({
    isRepoConnectedToRemote: true,
    readChanges: async () => changesOf('Birds'),
    readProjectFacts: () => ({
      unsaved: known(true),
      saved: known({ project: 'birds', storage: 'computer' }),
      committed: known('commit'),
      remote: known(true),
      unpushed: unknown('The history is not complete.'),
      pushed: unknown('No contact yet.'),
    }),
  });
  await status('1 change');
  for (const text of [
    /The editor has unsaved changes/,
    /^Last course save · birds, /,
    "Couldn't check. The history is not complete.",
    "Couldn't check. No contact yet.",
  ])
    expect(screen.getByText(text)).toBeInTheDocument();
  expect(screen.queryByText(/not pushed/)).toBeNull();
});

it('opens a slide in another block than the one that is open', () => {
  const [block] = defaultCourseData.blocks;
  const part = (name: string) => ({
    ...block,
    blockName: name,
    aus: [
      {
        ...block.aus[0],
        dirPath: name,
        slides: ['one', 'two'].map((slide) => ({
          slideTitle: slide,
          content: '',
          filepath: `${name}/${slide}.md`,
        })),
      },
    ],
  });
  const courseData: CourseData = {
    ...defaultCourseData,
    blocks: [part('first'), part('second')],
  };
  store = openStore();
  store.dispatch(openCourse({ courseData, source: null }));
  store.dispatch(
    rememberSlide({
      repo: 'birds',
      course: 'course',
      lessonPath: 'second',
      slidePath: 'second/two.md',
    }),
  );
  store.dispatch(
    handleCacheChange({ currentRepo: 'birds', currentCourse: 'course' }),
  );
  expect(openSlide(store.getState())?.filepath).toBe('second/two.md');
});

it('selects the first change and keeps the selection after checking again', async () => {
  await openProject({
    'course/owls/one.md': 'one edited',
    'notes.txt': 'notes updated',
  });
  await status('2 changes');
  expect(button(/^One/)).toHaveAttribute('aria-current', 'true');
  expect(
    within(screen.getByRole('main')).getByRole('button', {
      name: 'Open slide',
    }),
  ).toBeVisible();
  expect(screen.queryByRole('button', { name: /^(Push|Pull)$/ })).toBeNull();
  fireEvent.click(button(/notes.txt/));
  fireEvent.click(button('Check again'));
  await waitFor(() =>
    expect(button(/notes.txt/)).toHaveAttribute('aria-current', 'true'),
  );
});

it('describes player appearance and withholds unknown setting values', async () => {
  await openProject({
    'course/RC5.yaml':
      courseText() +
      'courseTheme:\n  contentWidth: small\ncustomField: private note\n',
  });
  await status('1 change');
  expect(button(/Player appearance/)).toBeInTheDocument();
  expect(screen.getByText(/^Content width/)).toBeInTheDocument();
  expect(screen.getByText('None')).toBeInTheDocument();
  expect(screen.getByText('Small')).toBeInTheDocument();
  expect(screen.getByText(/customField.*changed/)).toBeInTheDocument();
  expect(screen.queryByText(/private note/)).toBeNull();
});

it('offers the name and email again when the stored email cannot be used', async () => {
  const stored = { ...project(), path: 'user.email' };
  await isomorphicGit.setConfig({ ...stored, value: 'author@example' });
  await openProject({ 'notes.txt': 'new text' });
  await status('1 change');
  const before = await head();
  const email = within(form()).getByRole('textbox', { name: /Email/ });
  expect(email).toHaveValue('author@example');
  expect(
    within(form()).getByRole('textbox', { name: /Author name/ }),
  ).toHaveValue('Author');
  await commit('Update notes');
  expect(email).toHaveAccessibleDescription(
    'Enter an email address such as name@example.com.',
  );
  expect(await head()).toBe(before);

  fireEvent.change(email, { target: { value: 'author@example.com' } });
  await commit('Update notes');
  await status('No changes since your last commit.');
  const [{ commit: made }] = await isomorphicGit.log(project());
  expect(made.author).toMatchObject({
    name: 'Author',
    email: 'author@example.com',
  });
  expect(await isomorphicGit.getConfig(stored)).toBe('author@example.com');
  expect(screen.queryByRole('textbox', { name: /Email/ })).toBeNull();
});

it('asks for the commit message inline before writing', async () => {
  await openProject({ 'notes.txt': 'new text' });
  await status('1 change');
  const before = await head();
  const field = screen.getByRole('textbox', { name: 'Commit message' });
  expect(
    screen.queryByRole('textbox', { name: /Email|Author name/i }),
  ).toBeNull();
  fireEvent.change(field, { target: { value: '   ' } });
  fireEvent.click(button('Commit'));
  await waitFor(() => expect(field).toHaveAttribute('aria-invalid', 'true'));
  expect(await head()).toBe(before);
});

it('counts settings and files when suggesting a commit message', async () => {
  await openProject({
    'course/owls/one.md': 'New words',
    'course/RC5.yaml': courseText('New title'),
    'a.txt': 'A',
    'b.txt': 'B',
    'c.txt': 'C',
  });
  await status('5 changes');
  expect(messageField()).toHaveDisplayValue(/and 2 more$/);
});

it('names the reviewed slide when a later edit prevents the commit', async () => {
  const path = 'course/owls/one.md';
  await openProject({ [path]: 'New words' });
  await status('1 change');
  const form = await commit('My edit', () => write(path, 'Changed again'));
  await waitFor(() =>
    expect(form).toHaveTextContent(
      'One changed after this list was shown. Nothing was committed. Check it, then commit again.',
    ),
  );
  expect(form).not.toHaveTextContent(path);
});

it('names the first two changed items and counts any others', () => {
  const paths = [
    'course/RC5.yaml',
    'course/owls/one.md',
    'notes.txt',
    'other.txt',
  ];
  const message = changedAfterReview(paths, [
    {
      row: {
        ...fileRow(paths[0], true, true),
        kind: 'course',
        settings: ['Theme'],
      },
    },
    { row: { ...fileRow(paths[1], true, true), kind: 'slide', title: 'One' } },
  ]);
  expect(message).toBe(
    'Player appearance, One and 2 more changed after this list was shown. Nothing was committed. Check them, then commit again.',
  );
});

it('tells a first commit apart from an unread history', async () => {
  openSession({
    readChanges: async () => changesOf('Birds'),
    readProjectFacts: () => ({
      unsaved: known(false),
      saved: unknown('No save yet.'),
      committed: known(null),
      remote: known(false),
      unpushed: known(0),
      pushed: unknown('No remote.'),
    }),
  });
  await status('1 change');
  expect(screen.getByText('No commits yet.')).toBeVisible();
  expect(screen.queryByText('No changes since your last commit.')).toBeNull();
});

it('refreshes an untouched suggestion after refusal and clears the error on Check again', async () => {
  const path = 'course/owls/one.md';
  await openProject({ [path]: 'edited' });
  await status('1 change');
  expect(messageField()).toHaveValue('Edited One');
  write(path, 'changed again');
  write('notes.txt', 'another change');
  fireEvent.click(button('Commit'));
  await within(form()).findByText(/Nothing was committed/);
  await status('2 changes');
  expect(messageField()).toHaveDisplayValue(/notes\.txt/);
  fireEvent.click(button('Check again'));
  await status('2 changes');
  expect(within(form()).queryByRole('alert')).toBeNull();
});

const elsewhere = async (files: string[]) => {
  for (const file of files) await git.handleStageFile(file);
  await new GitOperations(fs).gitCommit(
    repo,
    'Elsewhere',
    'author@example.com',
    'Author',
  );
};
const undoNotes = async () => {
  const { blob } = await isomorphicGit.readBlob({
    ...project(),
    oid: await head(),
    filepath: 'notes.txt',
  });
  write('notes.txt', new TextDecoder().decode(blob));
};

it('drops a message when its change is undone and another file changes', async () => {
  const showScreen = await openProject({ 'notes.txt': 'more notes' });
  await status('1 change');
  fireEvent.change(messageField(), { target: { value: 'Only the notes' } });
  await showScreen(false);
  await undoNotes();
  write('later.txt', 'a later file');
  await showScreen(true);
  await status('1 change');
  expect(messageField()).toHaveValue('Added later.txt');
});

it('drops a message once every change it was typed for is committed', async () => {
  const showScreen = await openProject({
    'notes.txt': 'more notes',
    'course/owls/one.md': 'edited',
  });
  await status('2 changes');
  fireEvent.change(messageField(), { target: { value: 'Both files' } });
  await showScreen(false);
  await act(() => elsewhere(['notes.txt']));
  await showScreen(true);
  await status('1 change');
  write('notes.txt', 'a new idea');
  fireEvent.click(button('Check again'));
  await status('2 changes');
  await showScreen(false);
  await act(() => elsewhere(['course/owls/one.md']));
  await showScreen(true);
  await status('1 change');
  expect(messageField()).toHaveValue('Edited notes.txt');
});

it('keeps a message that was typed before anything changed', async () => {
  const showScreen = await openProject();
  await status('No changes since your last commit.');
  fireEvent.change(messageField(), { target: { value: 'Planned text' } });
  write('notes.txt', 'more notes');
  fireEvent.click(button('Check again'));
  await status('1 change');
  expect(messageField()).toHaveValue('Planned text');
  await showScreen(false);
  write('own.txt', 'own');
  await act(() => elsewhere(['own.txt']));
  await showScreen(true);
  await status('1 change');
  expect(messageField()).toHaveValue('Planned text');
});
