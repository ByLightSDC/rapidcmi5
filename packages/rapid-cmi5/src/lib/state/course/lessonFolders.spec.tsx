import { useContext } from 'react';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { createFsFromVolume, Volume } from 'memfs';
import YAML from 'yaml';
import {
  CourseData,
  Operation,
  createLessonDraft,
} from '@rapid-cmi5/cmi5-build-common';

import courseBuilder, {
  addASlide,
  updateAuAndSlideIndex,
  saveSlideContent,
  updateCourseAuData,
} from '../store/courseBuilderReducer';
import repoManager, {
  fsType,
  setCurrentRepo,
} from '../store/repoManagerReducer';
import { GitContext, GitContextProvider } from '../session/GitContext';
import { GitOperations } from '../../services/git/gitOperations';
import { GitFS } from '../../services/storage/fileSystem';
import { createNewFsInstance } from '../../services/storage/gitFsInstance';
import { createNewCourseInFs } from '../../services/course/useCourseOperationsUtils';
import { RC5Context, RC5ContextProvider } from './RC5Context';
import { useApplyLesson } from './useApplyLesson';
import { useCourseData } from './useCourseData';

// Read the lab with the course parser that the editor tests normally replace.
jest.mock('@rapid-cmi5/cmi5-build-common', () => ({
  ...jest.requireActual('@rapid-cmi5/cmi5-build-common'),
  ...jest
    .requireActual('../../bugCases/editorBundle.spec.helper')
    .loadEditor(
      "export { createLessonDraft, getScenarioDirectives } from '@rapid-cmi5/cmi5-build-common'",
    ),
}));

jest.mock('../session/usePublishActions', () => ({
  usePublishActions: () => ({}),
}));

const repo = { repoName: 'repo', fileSystemType: fsType.inBrowser };
const disk = '/inBrowser/repo/';

const createStore = () =>
  configureStore({
    reducer: { courseBuilder, repoManager },
    middleware: (getDefault) => getDefault({ serializableCheck: false }),
  });

let store: ReturnType<typeof createStore>;
let volume: InstanceType<typeof Volume>;
let createLesson: ReturnType<typeof useCourseData>['handleCreateLesson'];
let deleteLesson: (lessonIndex: number) => void;
let syncCourse: (courseData: CourseData) => Promise<unknown>;
let fs: GitFS;

let suggestion: ReturnType<typeof useApplyLesson>;
const Probe = () => {
  suggestion = useApplyLesson();
  createLesson = useCourseData().handleCreateLesson;
  deleteLesson = useContext(RC5Context).deleteLesson;
  syncCourse = useContext(GitContext).syncCurrentCourseWithGit;
  return null;
};

const editor = () => store.getState().courseBuilder;
const lessons = () => editor().courseData.blocks[0].aus;

/** Creates a lesson in the way the Create Lesson form does. */
const create = (auName: string) =>
  act(() =>
    createLesson({
      auName,
      blockIndex: 0,
      courseName: 'Course',
      repoPath: editor().courseSource?.repoPath ?? '',
      coursePath: 'course',
    }),
  );

const remove = (auName: string) =>
  act(() =>
    deleteLesson(lessons().findIndex((lesson) => lesson.auName === auName)),
  );

/** Stores text in the first slide of the lesson that was created last. */
const type = (content: string) =>
  act(() => {
    store.dispatch(saveSlideContent({ position: 0, content }));
  });

// The result of act is not a full promise, so it cannot be passed to expect.
const save = async () => {
  await act(() => syncCourse(editor().courseData) as Promise<void>);
};

const filesOnDisk = () =>
  Object.entries(volume.toJSON(`${disk}course`))
    .filter(([, content]) => content !== null)
    .map(([path]) => path.slice(disk.length))
    .sort();

/** Reads the text of a lesson by the paths that RC5.yaml lists. */
const savedSlides = (auName: string) => {
  const meta = YAML.parse(
    volume.readFileSync(`${disk}course/RC5.yaml`, 'utf8') as string,
  ) as CourseData;
  const saved = meta.blocks
    .flatMap((block) => block.aus)
    .filter((lesson) => lesson.auName === auName);
  expect(saved).toHaveLength(1);
  return saved[0].slides.map(({ filepath }) => [
    filepath,
    volume.readFileSync(disk + filepath, 'utf8'),
  ]);
};

/** Opens the project in an editor that holds nothing yet. */
const openEditor = async () => {
  store = createStore();
  store.dispatch(setCurrentRepo(repo.repoName));
  render(
    <Provider store={store}>
      <GitContextProvider>
        <RC5ContextProvider>
          <Probe />
        </RC5ContextProvider>
      </GitContextProvider>
    </Provider>,
  );
  await waitFor(() => expect(editor().courseSource?.basePath).toBe('course'));
};

/** Restarts the editor, so the text can only come from the files. */
const reloadedText = async (auName: string) => {
  cleanup();
  await openEditor();
  return lessons()
    .filter((lesson) => lesson.auName === auName)
    .map(({ slides }) => slides.map(({ content }) => content));
};

beforeEach(async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  volume = new Volume();
  fs = createNewFsInstance(false);
  fs.fs = createFsFromVolume(volume);
  await new GitOperations(fs).initGitRepo(repo);
  await createNewCourseInFs({
    r: repo,
    fsInstance: fs,
    courseTitle: 'Course',
    coursePath: 'course',
    courseAu: 'intro',
    courseDescription: 'Course',
    courseId: 'course',
  });
  await openEditor();
  // Selecting the course loads it a second time.
  await act(() => new Promise((resolve) => setTimeout(resolve, 300)));
});

afterEach(() => jest.restoreAllMocks());

describe('a lesson that is created again after it was deleted', () => {
  it('keeps the text that was typed before the first save', async () => {
    await create('Topic');
    remove('Topic');
    await create('Topic');
    type('text of the replacement');
    await save();

    expect(savedSlides('Topic')).toEqual([
      ['course/topic/slide-1.md', 'text of the replacement'],
    ]);
    expect(editor().courseOperations).toEqual({});
    expect(await reloadedText('Topic')).toEqual([['text of the replacement']]);
  });

  it('keeps the text when RC5.yaml fails and the save is tried again', async () => {
    await create('Topic');
    remove('Topic');
    await create('Topic');
    type('text of the replacement');
    jest.spyOn(fs, 'updateFile').mockRejectedValueOnce(new Error('Disk full'));
    await expect(save()).rejects.toThrow('Disk full');
    await save();

    expect(savedSlides('Topic')).toEqual([
      ['course/topic/slide-1.md', 'text of the replacement'],
    ]);
    expect(await reloadedText('Topic')).toEqual([['text of the replacement']]);
  });

  it('keeps its first slide when nothing was typed', async () => {
    await create('Topic');
    remove('Topic');
    await create('Topic');
    const { content, filepath } = lessons()[1].slides[0];
    await save();

    expect(savedSlides('Topic')).toEqual([[filepath, content]]);
  });

  it('does not write the slides of the deleted one', async () => {
    await create('Topic');
    act(() => {
      store.dispatch(
        addASlide({
          blockIndex: 0,
          auIndex: 1,
          slide: {
            slideTitle: 'Extra',
            content: 'extra',
            filepath: 'course/topic/extra.md',
          },
        }),
      );
    });
    remove('Topic');
    expect(editor().courseOperations).toEqual({
      'course/topic': Operation.Delete,
    });
    await create('Topic');
    await save();

    expect(filesOnDisk()).toEqual([
      'course/RC5.yaml',
      'course/intro/slide-1.md',
      'course/topic/slide-1.md',
    ]);
  });

  it('replaces the files that an earlier save wrote', async () => {
    await create('Topic');
    type('old text');
    await save();
    type('old text, changed');
    remove('Topic');
    await create('Topic');
    type('new text');
    await save();

    expect(savedSlides('Topic')).toEqual([
      ['course/topic/slide-1.md', 'new text'],
    ]);
    expect(await reloadedText('Topic')).toEqual([['new text']]);
    expect(filesOnDisk()).toEqual([
      'course/RC5.yaml',
      'course/intro/slide-1.md',
      'course/topic/slide-1.md',
    ]);
  });
});

it('deletes the files of a saved lesson when the lesson is deleted', async () => {
  await create('Topic');
  type('text');
  await save();
  expect(filesOnDisk()).toContain('course/topic/slide-1.md');
  type('changed text');
  remove('Topic');
  await save();

  expect(filesOnDisk()).toEqual(['course/RC5.yaml', 'course/intro/slide-1.md']);
});

it('keeps a lesson that has its folder inside the folder of a deleted one', async () => {
  await create('Topic');
  const [intro] = lessons();
  act(() => {
    store.dispatch(
      updateCourseAuData({
        blockIndex: 0,
        lessonIndex: 1,
        au: {
          ...lessons()[1],
          dirPath: 'course/intro/topic',
          slides: [
            {
              slideTitle: 'Slide 1',
              content: '',
              filepath: 'course/intro/topic/slide-1.md',
            },
          ],
        },
      }),
    );
  });
  type('nested text');
  await save();
  type('newer nested text');
  remove(intro.auName);
  await save();

  expect(savedSlides('Topic')).toEqual([
    ['course/intro/topic/slide-1.md', 'newer nested text'],
  ]);
});

it('saves only kept slides and undoes the lesson after another edit and save', async () => {
  const lab = { name: 'Map scale', uuid: 'a-lab' };
  const session = createLessonDraft({ newId: () => 'id', lab });
  session.propose({
    title: 'Coast',
    goal: 'Read a map',
    slides: ['One', 'Two', 'Three'].map((title, i) => ({
      title,
      goal: title,
      practice: i === 2 ? 'lab' : undefined,
    })),
  });
  await session.write(1, 'Start here.');
  await session.write(2, 'Leave out.');
  await session.write(3, ':::lab\n:::');
  const draft = session.current();
  if (!draft) throw new Error('The plan was refused.');
  expect(draft.slides[2].markdown).toContain(lab.uuid);
  const before = filesOnDisk();
  const original = lessons();
  const conflict = {
    ...draft,
    outline: { ...draft.outline, title: original[0].auName },
  };
  await act(() =>
    suggestion.apply(conflict, [0, 2], () => {
      throw new Error('A refused draft must stay open.');
    }),
  );
  expect(suggestion.problem).toContain('different lesson title');
  expect(lessons()).toEqual(original);
  expect(filesOnDisk()).toEqual(before);
  await act(() => suggestion.apply(draft, [0, 2], () => undefined));
  expect(suggestion.problem).toBe('');
  expect(filesOnDisk()).toEqual(before);
  expect(editor()).toMatchObject({ currentAuIndex: 1, currentSlideIndex: 0 });
  expect(lessons()[1].slides.map((s) => s.slideTitle)).toEqual([
    'One',
    'Three',
  ]);
  await save();
  expect(savedSlides('Coast')).toEqual([
    ['course/coast/one.md', '# One\n\nStart here.\n'],
    ['course/coast/three.md', draft.slides[2].markdown],
  ]);
  const saved = YAML.parse(
    volume.readFileSync(`${disk}course/RC5.yaml`, 'utf8') as string,
  );
  expect(saved.blocks[0].aus[1]).toMatchObject({
    rangeosScenarioName: lab.name,
    rangeosScenarioUUID: lab.uuid,
  });
  act(() => {
    store.dispatch(updateAuAndSlideIndex([0, 0]));
  });
  type('Another edit');
  act(() => {
    store.dispatch(updateAuAndSlideIndex([1, 1]));
  });
  await act(() => suggestion.undo(() => undefined));
  expect(editor()).toMatchObject({ currentAuIndex: 0, currentSlideIndex: 0 });
  expect(suggestion.problem).toBe('');
  await save();
  expect(filesOnDisk()).toEqual(before);
  expect(await reloadedText('intro')).toEqual([['Another edit']]);

  const placeholder = createLessonDraft({ newId: () => 'new' });
  placeholder.propose(draft.outline);
  await placeholder.write(1, 'Start here.');
  await placeholder.write(3, ':::lab\n:::');
  const empty = placeholder.current();
  if (!empty?.isLabMissing) throw new Error('Expected a place for a lab.');
  await act(() => suggestion.apply(empty, [0, 2], () => undefined));
  expect(suggestion.problem).toBe('');
  await act(() => suggestion.undo(() => undefined));
  expect(suggestion.problem).toBe('');
  expect(lessons()).toHaveLength(1);
});

const plannedLesson = (title: string) => ({
  draft: {
    outline: { title, goal: title, slides: [{ title, goal: title }] },
    slides: [{ title, markdown: '# ' + title + '\n', problems: [] }],
    isLabMissing: false,
  },
  kept: [0],
});
it('replaces only the untouched starter and undoes just the last group after Save', async () => {
  const first = lessons()[0];
  const apply = (...titles: string[]) =>
    act(() =>
      suggestion.applyMany(titles.map(plannedLesson), () => undefined, first),
    );
  const undo = () => act(() => suggestion.undo(() => undefined));
  const names = () => lessons().map((au) => au.auName);
  await apply('Cables', 'Cables');
  expect(suggestion.problem).toContain('different lesson title');
  expect(names()).toEqual(['intro']);
  await apply('Cables');
  expect(names()).toEqual(['Cables']);
  await save();
  await undo();
  await save();
  expect(names()).toEqual(['intro']);
  expect(savedSlides('intro')[0][1]).toBe(first.slides[0].content);
  await apply('Cables');
  await save();
  await apply('Names', 'Routes');
  await save();
  expect(names()).toEqual(['Cables', 'Names', 'Routes']);
  await undo();
  await save();
  expect(names()).toEqual(['Cables']);
  await undo();
  expect(names()).toEqual(['intro']);
  expect(await reloadedText('Cables')).toEqual([['# Cables\n']]);
});

it('can undo an earlier group independently and append after a later lesson is removed', async () => {
  const apply = (title: string, before?: string) =>
    act(() =>
      suggestion.applyMany([plannedLesson(title)], () => undefined, undefined, [
        before,
      ]),
    );
  await apply('Names');
  const later = lessons()[1].dirPath;
  const first = suggestion.applied;
  await apply('Routes');
  await act(() => suggestion.undo(() => undefined, first));
  expect(lessons().map((au) => au.auName)).toEqual(['intro', 'Routes']);
  await apply('Cables', later);
  expect(suggestion.problem).toBe('');
  expect(lessons().map((au) => au.auName)).toEqual([
    'intro',
    'Routes',
    'Cables',
  ]);
});

it('appends when a later lesson was deleted and saved', async () => {
  await act(() =>
    suggestion.applyMany([plannedLesson('Names')], () => undefined),
  );
  const later = lessons()[1].dirPath;
  expect(suggestion.undoable).toHaveLength(1);
  type('Keep these edits');
  expect(suggestion.undoable).toHaveLength(0);
  await save();
  remove('Names');
  await save();
  await act(() =>
    suggestion.applyMany(
      [plannedLesson('Cables')],
      () => undefined,
      undefined,
      [later],
    ),
  );
  expect(suggestion.problem).toBe('');
  expect(lessons().map((au) => au.auName)).toEqual(['intro', 'Cables']);
});

it('keeps a starter edited while the course was being planned', async () => {
  const first = lessons()[0];
  type('Keep this');
  const title = 'Cables';
  const draft = {
    outline: { title, goal: title, slides: [{ title, goal: title }] },
    slides: [{ title, markdown: '# Cables\n', problems: [] }],
    isLabMissing: false,
  };
  await act(() =>
    suggestion.applyMany([{ draft, kept: [0] }], () => undefined, first),
  );
  await save();
  expect(lessons().map((lesson) => lesson.auName)).toEqual(['intro', 'Cables']);
  expect(await reloadedText('intro')).toEqual([['Keep this']]);
});
