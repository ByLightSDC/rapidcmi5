import { useContext } from 'react';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { createFsFromVolume, Volume } from 'memfs';
import { basename } from 'path-browserify';
import YAML from 'yaml';
import JSZip from 'jszip';
import { CourseData } from '@rapid-cmi5/cmi5-build-common';

import courseBuilder, { saveSlideContent } from '../store/courseBuilderReducer';
import repoManager, {
  fsType,
  setCurrentRepo,
} from '../store/repoManagerReducer';
import { GitContext, GitContextProvider } from '../session/GitContext';
import { GitOperations } from '../../services/git/gitOperations';
import { GitFS } from '../../services/storage/fileSystem';
import { createNewFsInstance } from '../../services/storage/gitFsInstance';
import { COMPILED_COURSE_PREFIX } from '../../services/course/courseImport';
import {
  createCourseInFs,
  renameCourseInFs,
} from '../../services/course/useCourseOperationsUtils';
import { RC5Context, RC5ContextProvider } from './RC5Context';
import { ILessonNode, LessonTreeNodeType } from './lessonNode';
import { useCourseData } from './useCourseData';

jest.mock('../session/usePublishActions', () => ({
  usePublishActions: () => ({}),
}));

const repo = { repoName: 'repo', fileSystemType: fsType.inBrowser };
const disk = '/inBrowser/repo/';
const texts = ['text of Map', 'text of Trail'];
const nested = ['coast/north/map', 'valley/trail'];

const createStore = () =>
  configureStore({
    reducer: { courseBuilder, repoManager },
    middleware: (getDefault) => getDefault({ serializableCheck: false }),
  });

let store: ReturnType<typeof createStore>;
let volume: InstanceType<typeof Volume>;
let fs: GitFS;
let project: React.ContextType<typeof GitContext>;
let lessonActions: React.ContextType<typeof RC5Context>;
let reorderLesson: ReturnType<typeof useCourseData>['handleReorderLesson'];

const Probe = () => {
  project = useContext(GitContext);
  lessonActions = useContext(RC5Context);
  reorderLesson = useCourseData().handleReorderLesson;
  return null;
};

const editor = () => store.getState().courseBuilder;

/** Starts an editor that holds nothing yet, and waits until the course is open. */
const openEditor = async (coursePath: string) => {
  cleanup();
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
  await waitFor(() => expect(editor().courseSource).not.toBeNull());
  await act(() => project.handleLoadCourse(coursePath));
  expect(editor().courseSource?.basePath).toBe(coursePath);
};

const lessons = () => editor().courseData.blocks.flatMap((block) => block.aus);
const shownTexts = () => lessons().map(({ slides }) => slides[0].content);
const paths = () =>
  lessons().map(({ dirPath, slides }) => [dirPath, slides[0].filepath]);
const file = (path: string) => volume.readFileSync(disk + path, 'utf8');

/** Gives the text of every file in a folder except RC5.yaml, by its path there. */
const filesIn = (folder: string) =>
  Object.fromEntries(
    Object.entries(volume.toJSON(disk + folder, undefined, true)).filter(
      ([path]) => path !== 'RC5.yaml',
    ),
  );

/**
 * Writes a course with one lesson in each folder.
 *
 * @param coursePath - The folder of the course.
 * @param namedPath - The course folder that the paths in RC5.yaml start with.
 * @param slideFolder - The subfolder of each lesson that holds its slide.
 */
const writeCourse = async (
  coursePath: string,
  folders: string[],
  { namedPath = coursePath, blockCount = 1, slideFolder = '' } = {},
) => {
  const aus = folders.map((folder, i) => ({
    auName: basename(folder),
    dirPath: `${namedPath}/${folder}`,
    slides: [
      {
        slideTitle: 'Start',
        filepath: `${namedPath}/${folder}/${slideFolder}start.md`,
      },
    ],
  }));
  const course: CourseData = {
    courseTitle: 'Field',
    courseId: 'https://example.com/field',
    courseDescription: '',
    rc5Version: '0.0.1',
    blocks:
      blockCount === 1
        ? [{ blockName: 'North', aus }]
        : aus.map((au, i) => ({ blockName: ['North', 'South'][i], aus: [au] })),
  };
  await fs.createFile(repo, `${coursePath}/RC5.yaml`, YAML.stringify(course));
  for (const [i, folder] of folders.entries()) {
    await fs.createFile(
      repo,
      `${coursePath}/${folder}/${slideFolder}start.md`,
      texts[i],
    );
  }
};

const rename = (name: string) => act(() => project.handleRenameCourse(name));

/** Changes the text of the open slide in the way typing does, and saves. */
const editAndSave = async (content: string) => {
  act(() => {
    store.dispatch(saveSlideContent({ position: 0, content }));
  });
  await act(async () => {
    await project.syncCurrentCourseWithGit(editor().courseData);
  });
};

beforeEach(async () => {
  for (const method of ['error', 'log', 'warn'] as const) {
    jest.spyOn(console, method).mockImplementation(() => undefined);
  }
  volume = new Volume();
  fs = createNewFsInstance(false);
  fs.fs = createFsFromVolume(volume);
  await new GitOperations(fs).initGitRepo(repo);
});

afterEach(() => jest.restoreAllMocks());

describe('renaming a course', () => {
  it.each([1, 2])(
    'keeps the text of lessons in nested folders (blocks: %i)',
    async (blockCount) => {
      await writeCourse('field', nested, { blockCount });
      // This file belongs to no lesson, and a shortened path would point to it.
      await fs.createFile(repo, 'field/map/start.md', 'unrelated text');
      await openEditor('field');
      await rename('Journey');

      const expected = nested.map((folder) => [
        `journey/${folder}`,
        `journey/${folder}/start.md`,
      ]);
      await waitFor(() => expect(paths()).toEqual(expected));
      expect(shownTexts()).toEqual(texts);

      await editAndSave('edited text');
      expect(file('journey/coast/north/map/start.md')).toBe('edited text');
      expect(file('journey/map/start.md')).toBe('unrelated text');

      await openEditor('journey');
      expect(paths()).toEqual(expected);
      expect(shownTexts()).toEqual(['edited text', texts[1]]);
    },
  );

  it('keeps the lessons of a course that is itself in a nested folder', async () => {
    await writeCourse('courses/field', nested);
    await openEditor('courses/field');
    await rename('Journey');

    await waitFor(() => expect(paths()[0][0]).toBe('journey/coast/north/map'));
    expect(shownTexts()).toEqual(texts);
  });

  // An imported course can have such a layout.
  it('keeps the lessons that share a folder in the course', async () => {
    const folders = ['docs/intro', 'docs/next'];
    await writeCourse('field', folders);
    await openEditor('field');
    await rename('Journey');

    const expected = folders.map((folder) => [
      `journey/${folder}`,
      `journey/${folder}/start.md`,
    ]);
    await waitFor(() => expect(paths()).toEqual(expected));
    expect(shownTexts()).toEqual(texts);

    await editAndSave('edited text');
    await openEditor('journey');
    expect(paths()).toEqual(expected);
    expect(shownTexts()).toEqual(['edited text', texts[1]]);
    expect(filesIn('journey')).toEqual({
      'docs/intro/start.md': 'edited text',
      'docs/next/start.md': texts[1],
    });
  });

  // The rename saves the course first, and a save moves each slide into the folder
  // of its lesson.
  it('keeps the text of a slide in a subfolder of its lesson', async () => {
    await writeCourse('field', ['coast/map'], { slideFolder: 'pages/' });
    await fs.createFile(repo, 'field/coast/map/start.md', 'unrelated text');
    await fs.createFile(repo, 'field/coast/map/pages/notes.txt', 'notes');
    await openEditor('field');
    await rename('Journey');

    await waitFor(() =>
      expect(paths()).toEqual([
        ['journey/coast/map', 'journey/coast/map/start-1.md'],
      ]),
    );
    expect(shownTexts()).toEqual([texts[0]]);
    expect(filesIn('journey')).toEqual({
      'coast/map/start-1.md': texts[0],
      'coast/map/start.md': 'unrelated text',
      'coast/map/pages/notes.txt': 'notes',
    });
  });

  it('keeps a folder with a name that starts with two dots', async () => {
    await writeCourse('field', ['..hills/map']);
    await fs.createFile(repo, 'field/map/start.md', 'unrelated text');
    await openEditor('field');
    await rename('Journey');

    await waitFor(() =>
      expect(paths()).toEqual([
        ['journey/..hills/map', 'journey/..hills/map/start.md'],
      ]),
    );
    expect(shownTexts()).toEqual([texts[0]]);
  });

  it.each(['./field', '/field', 'trips/../field'])(
    'keeps the nested folders of paths that start with %s',
    async (namedPath) => {
      await writeCourse('field', nested, { namedPath });
      await fs.createFile(repo, 'trips/notes.txt', 'notes');
      await openEditor('field');
      await rename('Journey');

      await waitFor(() =>
        expect(paths()).toEqual(
          nested.map((folder) => [
            `journey/${folder}`,
            `journey/${folder}/start.md`,
          ]),
        ),
      );
      expect(shownTexts()).toEqual(texts);
    },
  );

  it('keeps a folder with a backslash in its name', async () => {
    await writeCourse('field', ['coast\\west/map']);
    await fs.createFile(repo, 'field/coast/west/map/start.md', 'other text');
    await openEditor('field');
    await rename('Journey');

    await waitFor(() =>
      expect(paths()).toEqual([
        ['journey/coast\\west/map', 'journey/coast\\west/map/start.md'],
      ]),
    );
    await openEditor('journey');
    expect(shownTexts()).toEqual([texts[0]]);
  });

  // Only "/" separates folders, so such a path does not name the course folder.
  it('shortens paths that are written with backslashes', async () => {
    await writeCourse('courses/field', nested);
    const meta = String(file('courses/field/RC5.yaml'));
    await fs.updateFile(
      repo,
      'courses/field/RC5.yaml',
      meta.replace(/courses\/field\/.*/g, (path) => path.replace(/\//g, '\\')),
    );
    const { courseData } = await renameCourseInFs({
      r: repo,
      fsInstance: fs,
      oldCoursePath: 'courses/field',
      newCourseTitle: 'Journey',
    });

    expect(
      courseData?.blocks[0].aus.map(({ dirPath, slides }) => [
        dirPath,
        slides[0].filepath,
      ]),
    ).toEqual(
      nested.map((folder) => {
        const name = `courses/field/${folder}`.replace(/\//g, '\\');
        return [`journey/${name}`, `journey/${name}/${name}\\start.md`];
      }),
    );
  });

  it('keeps a copied course apart from its original', async () => {
    const folders = ['map', 'trail'];
    await writeCourse('field', folders);
    await fs.createFile(repo, 'copies/notes.txt', 'notes');
    await openEditor('field');
    await act(() => project.handleCopyFile('field', 'copies'));
    await openEditor('copies/field');
    await rename('Journey');

    await waitFor(() =>
      expect(paths()).toEqual([
        ['journey/map', 'journey/map/start.md'],
        ['journey/trail', 'journey/trail/start.md'],
      ]),
    );
    expect(shownTexts()).toEqual(texts);

    await editAndSave('edited text');
    expect(file('journey/map/start.md')).toBe('edited text');
    expect(file('field/map/start.md')).toBe(texts[0]);
  });
});

// The paths of a copied or moved course still name its earlier folder, field. Such
// a path keeps only the last folder of the lesson and the name of the file.
describe('renaming a course whose paths name another folder', () => {
  it('shortens the paths of lessons in nested folders', async () => {
    await writeCourse('moved', nested, { namedPath: 'field' });
    await openEditor('moved');
    await rename('Journey');

    await waitFor(() =>
      expect(paths()).toEqual([
        ['journey/map', 'journey/map/start.md'],
        ['journey/trail', 'journey/trail/start.md'],
      ]),
    );
  });

  it('keeps the lesson when a folder inside has the earlier course name', async () => {
    await writeCourse('field', ['map']);
    await writeCourse('copies/field', ['map'], { namedPath: 'field' });
    await fs.createFile(repo, 'copies/field/field/map/start.md', 'unlisted');
    await openEditor('copies/field');
    await rename('Journey');

    await waitFor(() =>
      expect(paths()).toEqual([['journey/map', 'journey/map/start.md']]),
    );
    expect(shownTexts()).toEqual([texts[0]]);

    await editAndSave('edited text');
    expect(file('journey/map/start.md')).toBe('edited text');
    expect(file('journey/field/map/start.md')).toBe('unlisted');
  });

  it.each([
    ['another lesson', ['coast/north/map', 'north/map']],
    ['a file outside the lessons', ['coast/north/map']],
  ])('does not open %s in place of a missing slide', async (_name, folders) => {
    await writeCourse('moved', folders, { namedPath: 'field' });
    await fs.deleteDir(repo, 'moved/coast');
    volume.mkdirSync(`${disk}moved/north/map`, { recursive: true });
    volume.writeFileSync(`${disk}moved/north/map/start.md`, 'other text');
    await openEditor('moved');
    await rename('Journey');

    await waitFor(() =>
      expect(paths()[0]).toEqual(['journey/map', 'journey/map/start.md']),
    );
    expect(shownTexts()[0]).not.toBe('other text');

    await editAndSave('edited text');
    expect(file('journey/map/start.md')).toBe('edited text');
    expect(file('journey/north/map/start.md')).toBe('other text');
  });

  it('uses the shortened path when two files fit', async () => {
    await writeCourse('moved', ['coast/map'], { namedPath: 'field' });
    await fs.createFile(repo, 'moved/map/start.md', 'other text');
    await openEditor('moved');
    await rename('Journey');

    await waitFor(() =>
      expect(paths()).toEqual([['journey/map', 'journey/map/start.md']]),
    );
    expect(file('journey/coast/map/start.md')).toBe(texts[0]);
    expect(file('journey/map/start.md')).toBe('other text');
  });
});

describe('a lesson in a nested folder', () => {
  it('keeps its parent folders when it is renamed', async () => {
    await writeCourse('field', nested);
    await openEditor('field');
    const lesson: ILessonNode = {
      id: 0,
      name: 'map',
      type: LessonTreeNodeType.Lesson,
      block: 0,
      lesson: 0,
      children: [],
      parent: null,
    };
    act(() => lessonActions.changeLessonName('Atlas', lesson));
    await editAndSave('edited text');

    await openEditor('field');
    expect(paths()[0]).toEqual([
      'field/coast/north/atlas',
      'field/coast/north/atlas/start.md',
    ]);
    expect(shownTexts()).toEqual(['edited text', texts[1]]);
  });

  it('keeps its folder when it is moved in the course', async () => {
    await writeCourse('field', nested);
    await openEditor('field');
    act(() => reorderLesson(0, 1));
    await editAndSave('edited text');

    await openEditor('field');
    expect(paths().map(([folder]) => folder)).toEqual([
      'field/valley/trail',
      'field/coast/north/map',
    ]);
    expect(shownTexts()).toEqual([texts[1], 'edited text']);
  });
});

// The paths of a copied course name another folder than the one in the zip.
it.each([
  [
    'keeps the folders of a slide',
    'original',
    'journey/coast/map/pages/start.md',
    texts[0],
  ],
  [
    'shortens the path of a slide in a copied course',
    'copy',
    'journey/coast/map/start.md',
    'text at the short path',
  ],
])(
  '%s when a course is imported',
  async (_name, folder, expected, expectedText) => {
    // The encoder of the test environment returns an array of another realm.
    const { encode } = TextEncoder.prototype;
    jest.spyOn(TextEncoder.prototype, 'encode').mockImplementation(function (
      this: TextEncoder,
      text,
    ) {
      return Uint8Array.from(encode.call(this, text));
    });
    const slidePath = 'coast/map/pages/start.md';
    const zip = new JSZip();
    const root = `${COMPILED_COURSE_PREFIX}/${folder}`;
    zip.file(
      `${root}/RC5.yaml`,
      YAML.stringify({
        courseTitle: 'Original',
        courseId: 'https://example.com/original',
        courseDescription: '',
        rc5Version: '0.0.1',
        blocks: [
          {
            blockName: 'North',
            aus: [
              {
                auName: 'Map',
                dirPath: 'original/coast/map',
                slides: [
                  { slideTitle: 'Start', filepath: `original/${slidePath}` },
                ],
              },
            ],
          },
        ],
      }),
    );
    zip.file(`${root}/${slidePath}`, texts[0]);
    zip.file(`${root}/coast/map/start.md`, 'text at the short path');
    const content = await zip.generateAsync({ type: 'arraybuffer' });

    await createCourseInFs({
      availableCourses: [],
      courseTitle: 'journey',
      // The File of the test environment cannot be read as an array buffer.
      zipFile: { arrayBuffer: async () => content } as File,
      fsInstance: fs,
      r: repo,
      courseAu: '',
      courseId: 'https://example.com/journey',
      courseDescription: '',
    });
    await openEditor('journey');

    expect(paths()).toEqual([['journey/coast/map', expected]]);
    expect(shownTexts()).toEqual([expectedText]);
  },
);
