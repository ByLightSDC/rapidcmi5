import { useContext } from 'react';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { createFsFromVolume, Volume } from 'memfs';
import YAML from 'yaml';
import { CourseData, Operation } from '@rapid-cmi5/cmi5-build-common';

import courseBuilder, {
  addASlide,
  saveSlideContent,
  updateCourseAuData,
} from '../../../redux/courseBuilderReducer';
import repoManager, {
  fsType,
  setCurrentRepo,
} from '../../../redux/repoManagerReducer';
import {
  GitContext,
  GitContextProvider,
} from '../../course-builder/GitViewer/session/GitContext';
import { GitOperations } from '../../course-builder/GitViewer/utils/gitOperations';
import { GitFS } from '../../course-builder/GitViewer/utils/fileSystem';
import { createNewFsInstance } from '../../course-builder/GitViewer/utils/gitFsInstance';
import { createNewCourseInFs } from '../../course-builder/GitViewer/utils/useCourseOperationsUtils';
import { RC5Context, RC5ContextProvider } from '../contexts/RC5Context';
import { useCourseData } from './useCourseData';

jest.mock('../../course-builder/GitViewer/session/usePublishActions', () => ({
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

const Probe = () => {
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
      blockName: editor().courseData.blocks[0].blockName,
      courseName: 'Course',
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
