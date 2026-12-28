import { execFileSync } from 'child_process';
import fsNode from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { useContext } from 'react';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { NotificationsProvider } from '@toolpad/core';
import { createFsFromVolume, Volume } from 'memfs';
import YAML from 'yaml';
import JSZip from 'jszip';
import * as git from 'isomorphic-git';
import {
  CourseData,
  generateBlockId,
  generateCmi5Xml,
  getLessonId,
  parseCourseDataYaml,
} from '@rapid-cmi5/cmi5-build-common';

import courseBuilder, {
  changeViewMode,
  saveSlideContent,
} from '../store/courseBuilderReducer';
import repoManager, {
  fsType,
  RepoAccessObject,
  setCurrentBranch,
  setCurrentRepo,
} from '../store/repoManagerReducer';
import { ViewModeEnum } from '../dialogs/CourseBuilderTypes';
import { GitContext, GitContextProvider } from '../session/GitContext';
import { getGitDirectory } from '../../services/git/gitMetadata';
import { getRepoPath, GitOperations } from '../../services/git/gitOperations';
import { unsavedTextMessage } from '../../services/course/messages';
import { GitFS } from '../../services/storage/fileSystem';
import { createNewFsInstance } from '../../services/storage/gitFsInstance';
import { COMPILED_COURSE_PREFIX } from '../../services/course/courseImport';
import {
  createCourseInFs,
  createNewCourseFS,
} from '../../services/course/useCourseOperationsUtils';
import { RC5Context, RC5ContextProvider } from './RC5Context';
import { LessonTreeNodeType } from './lessonNode';
import { useCourseData } from './useCourseData';

// An LMS keeps the credit of a learner under the id of the lesson. These cases
// rename in the editor, save on a disk in memory, open the course again and read
// the ids that an export of the saved file has.

jest.mock('../session/usePublishActions', () => ({
  usePublishActions: () => ({}),
}));

const repo = { repoName: 'repo', fileSystemType: fsType.inBrowser };
const disk = '/inBrowser/repo/';
const courseId =
  'https://example.com/field/3f0b8a52-7c1d-4e6f-9a2b-5d8c7e6f1a2b';
const oldCourses = path.resolve(
  __dirname,
  '../../../../../../test/old-courses',
);

const createStore = () =>
  configureStore({
    reducer: { courseBuilder, repoManager },
    middleware: (getDefault) => getDefault({ serializableCheck: false }),
  });

let store: ReturnType<typeof createStore>;
let volume: InstanceType<typeof Volume>;
let fs: GitFS;
let project: React.ContextType<typeof GitContext>;
let actions: React.ContextType<typeof RC5Context>;
let createLesson: ReturnType<typeof useCourseData>['handleCreateLesson'];

const Probe = () => {
  project = useContext(GitContext);
  actions = useContext(RC5Context);
  createLesson = useCourseData().handleCreateLesson;
  return null;
};

const editor = () => store.getState().courseBuilder;
const lessons = () => editor().courseData.blocks.flatMap(({ aus }) => aus);

/** Starts an editor that holds nothing yet, and waits until the course is open. */
const openEditor = async (coursePath = 'field') => {
  cleanup();
  store = createStore();
  store.dispatch(setCurrentRepo(repo.repoName));
  store.dispatch(changeViewMode(ViewModeEnum.Designer));
  render(
    <Provider store={store}>
      <NotificationsProvider>
        <GitContextProvider>
          <RC5ContextProvider>
            <Probe />
          </RC5ContextProvider>
        </GitContextProvider>
      </NotificationsProvider>
    </Provider>,
  );
  await waitFor(() => expect(editor().courseSource).not.toBeNull());
  await act(() => project.handleLoadCourse(coursePath));
  expect(editor().courseSource?.basePath).toBe(coursePath);
};

/** Starts an empty project. */
const startProject = async () => {
  volume = new Volume();
  fs = createNewFsInstance(false);
  fs.fs = createFsFromVolume(volume);
  await new GitOperations(fs).initGitRepo(repo, 'work');
};

/** Writes a course with these lessons in a block, and opens it. */
const openCourse = async (...names: string[]) => {
  const course: CourseData = {
    courseTitle: 'Field',
    courseId,
    courseDescription: '',
    rc5Version: '0.0.1',
    blocks: [
      {
        blockName: 'net',
        aus: names.map((auName) => {
          const dirPath = `field/${auName.toLowerCase()}`;
          return {
            auName,
            dirPath,
            slides: [{ slideTitle: 'Start', filepath: `${dirPath}/start.md` }],
          };
        }),
      },
    ],
  };
  await fs.createFile(repo, 'field/RC5.yaml', YAML.stringify(course));
  for (const { dirPath } of course.blocks[0].aus) {
    await fs.createFile(repo, `${dirPath}/start.md`, `# ${dirPath}`);
  }
  await openEditor();
};

const rename = (from: string, to: string) => {
  const id = lessons().findIndex(({ auName }) => auName === from);
  expect(id).toBeGreaterThanOrEqual(0);
  act(() =>
    actions.changeLessonName(to, {
      id,
      name: from,
      type: LessonTreeNodeType.Lesson,
      block: 0,
      lesson: id,
      children: [],
      parent: null,
    }),
  );
};

const renameCourse = async (name: string, coursePath: string) => {
  await act(() => project.handleRenameCourse(name));
  await waitFor(() => expect(editor().courseSource?.basePath).toBe(coursePath));
};

const add = (auName: string) =>
  act(() =>
    createLesson({
      auName,
      blockName: 'net',
      courseName: 'Field',
      coursePath: 'field',
    }),
  );

const save = async () => {
  await act(async () => {
    await actions.saveCourseFile();
  });
};

/** Lets the disk refuse the files for which the function returns true. */
const failWrites = (isRefused: (file: string) => boolean) => {
  const files = fs.fs.promises as unknown as {
    writeFile: (...args: unknown[]) => Promise<void>;
  };
  const writeFile = files.writeFile.bind(files);
  return jest.spyOn(files, 'writeFile').mockImplementation(async (...args) => {
    if (isRefused(String(args[0]))) throw new Error('Disk full');
    return writeFile(...args);
  });
};

/** Lets the disk refuse the moves to a place for which the function returns true. */
const failMoves = (isRefused: (to: string) => boolean) => {
  const files = fs.fs.promises as unknown as {
    rename: (...args: unknown[]) => Promise<void>;
  };
  const move = files.rename.bind(files);
  return jest.spyOn(files, 'rename').mockImplementation(async (...args) => {
    if (isRefused(String(args[1]))) throw new Error('Disk full');
    return move(...args);
  });
};

const savedText = (coursePath = 'field') =>
  String(volume.readFileSync(`${disk}${coursePath}/RC5.yaml`, 'utf8'));

/** Gives the title and the id of every lesson in the exported manifest. */
const exported = (text: string) => {
  const course = parseCourseDataYaml(text);
  const manifest = new DOMParser().parseFromString(
    generateCmi5Xml(course),
    'application/xml',
  );
  return Array.from(manifest.querySelectorAll('au')).map((lesson) => [
    lesson.querySelector('title langstring')?.textContent,
    lesson.getAttribute('id')?.replace(`${course.courseId}/`, ''),
  ]);
};

const ownId = expect.stringMatching(/^net\/intro_[0-9a-f]{8}$/);

beforeEach(async () => {
  for (const method of ['error', 'log', 'warn'] as const) {
    jest.spyOn(console, method).mockImplementation(() => undefined);
  }
  // The encoder of the test environment returns an array of another realm.
  const { encode } = TextEncoder.prototype;
  jest.spyOn(TextEncoder.prototype, 'encode').mockImplementation(function (
    this: TextEncoder,
    text,
  ) {
    return Uint8Array.from(encode.call(this, text));
  });
  await startProject();
});

afterEach(() => jest.restoreAllMocks());

describe('a lesson that is renamed in the editor', () => {
  it('has the same id after it is saved and opened again', async () => {
    await openCourse('Intro', 'Lab');
    expect(exported(savedText())[0]).toEqual(['Intro', 'net/intro']);

    rename('Intro', 'Start');
    await save();
    await openEditor();

    expect(lessons()[0]).toMatchObject({
      auName: 'Start',
      keptId: 'net/intro',
      dirPath: 'field/start',
    });
    expect(savedText()).toContain('auName: Start\n        keptId: net/intro\n');
    expect(exported(savedText())).toEqual([
      ['Start', 'net/intro'],
      ['Lab', 'net/lab'],
    ]);
  });

  it('keeps the text that was stored right before', async () => {
    await openCourse('Intro', 'Lab');
    act(() => {
      store.dispatch(saveSlideContent({ position: 0, content: 'New text' }));
      actions.changeLessonName('Final', {
        id: 1,
        name: 'Lab',
        type: LessonTreeNodeType.Lesson,
        block: 0,
        lesson: 1,
        children: [],
        parent: null,
      });
    });
    await save();

    expect(volume.readFileSync(`${disk}field/intro/start.md`, 'utf8')).toBe(
      'New text',
    );
  });

  it('keeps one id through two saved names, and has no line when it is back', async () => {
    await openCourse('Intro');
    for (const [from, to] of [
      ['Intro', 'Start'],
      ['Start', 'Begin'],
      ['Begin', 'Intro'],
    ]) {
      rename(from, to);
      await save();
      await openEditor();
      expect(exported(savedText())).toEqual([[to, 'net/intro']]);
    }

    expect(savedText()).not.toContain('keptId');
  });

  it('keeps its id when two lessons swap their names', async () => {
    await openCourse('Intro', 'Lab');
    rename('Intro', 'Other');
    await save();
    rename('Lab', 'Intro');
    await save();
    rename('Other', 'Lab');
    await save();
    await openEditor();

    expect(exported(savedText())).toEqual([
      ['Lab', 'net/intro'],
      ['Intro', 'net/lab'],
    ]);
  });

  it('keeps the id of its first save when it was new', async () => {
    await openCourse('Intro');
    await add('Lab');
    await save();

    rename('Lab', 'Quiz');
    await save();

    expect(exported(savedText())[1]).toEqual(['Quiz', 'net/lab']);
  });

  it('keeps its id when a new lesson gets the old name', async () => {
    await openCourse('Intro');
    rename('Intro', 'Start');
    await add('Intro');
    await save();
    await openEditor();

    const ids = exported(savedText());
    expect(ids).toEqual([
      ['Start', 'net/intro'],
      ['Intro', ownId],
    ]);

    // The new lesson must not get the id of the other one later.
    act(() => actions.deleteLesson(0));
    await save();
    expect(exported(savedText())).toEqual([ids[1]]);
  });

  it.each([
    ['the lesson first', ['lesson', 'course']],
    ['the course first', ['course', 'lesson']],
  ])(
    'keeps its id when the course is renamed too, %s',
    async (_name, order) => {
      await openCourse('Intro', 'Lab');
      for (const part of order) {
        if (part === 'course') {
          await renameCourse('Meadow', 'meadow');
        } else {
          rename('Intro', 'Start');
          await save();
        }
      }
      await openEditor('meadow');

      expect(exported(savedText('meadow'))).toEqual([
        ['Start', 'net/intro'],
        ['Lab', 'net/lab'],
      ]);
    },
  );
});

describe('a new lesson that is renamed before its first save', () => {
  it('has the id of its last name, and keeps that id once it is saved', async () => {
    await openCourse('Intro');
    await add('New lesson');
    rename('New lesson', 'Routers');
    rename('Routers', 'Switches');
    await save();

    expect(savedText()).not.toContain('keptId');
    expect(exported(savedText())[1]).toEqual(['Switches', 'net/switches']);

    rename('Switches', 'Bridges');
    await save();
    expect(exported(savedText())[1]).toEqual(['Bridges', 'net/switches']);
  });

  it('gets no line after a save that failed before the course file', async () => {
    await openCourse('Intro');
    await add('Lab');
    const failing = failWrites((file) => file.endsWith('.md'));
    await expect(save()).rejects.toThrow();
    failing.mockRestore();

    rename('Lab', 'Quiz');
    await save();

    expect(savedText()).not.toContain('keptId');
    expect(exported(savedText())[1]).toEqual(['Quiz', 'net/quiz']);
  });

  it('keeps its id after a save that failed at the course file', async () => {
    await openCourse('Intro');
    await add('Lab');
    const failing = failWrites((file) => file.includes('RC5.yaml'));
    await expect(save()).rejects.toThrow();
    failing.mockRestore();

    // The disk can hold the course file although its write failed.
    rename('Lab', 'Quiz');
    await save();

    expect(exported(savedText())[1]).toEqual(['Quiz', 'net/lab']);
  });

  it('gets no line after a failed save that has moved its folder', async () => {
    await openCourse('Intro');
    await add('Lab');
    await add('Den');
    rename('Lab', 'Quiz');
    rename('Den', 'Nest');
    const failing = failMoves((folder) => folder.includes('nest'));
    await expect(save()).rejects.toThrow();
    failing.mockRestore();
    expect(lessons()[1].dirPath).toBe('field/quiz');

    rename('Quiz', 'Exam');
    await save();

    expect(savedText()).not.toContain('keptId');
    expect(exported(savedText())[1]).toEqual(['Exam', 'net/exam']);
  });

  it('keeps the id that a running save writes', async () => {
    await openCourse('Intro');
    await add('Lab');
    let isRenamed = false;
    failWrites((file) => {
      if (file.includes('RC5.yaml') && !isRenamed) {
        isRenamed = true;
        rename('Lab', 'Quiz');
      }
      return false;
    });
    await save();
    expect(exported(savedText())[1]).toEqual(['Lab', 'net/lab']);

    await save();

    expect(exported(savedText())[1]).toEqual(['Quiz', 'net/lab']);
  });

  it('is forgotten when it is deleted, because a saved lesson can get its folder', async () => {
    await openCourse('Intro');
    await add('Lab');
    expect(editor().newLessons).toEqual(['field/lab']);
    act(() => actions.deleteLesson(1));
    expect(editor().newLessons).toEqual([]);
  });
});

describe('a course that is read again after its files changed', () => {
  /** Commits every file of the project, and gives the id of the commit. */
  const commit = async () => {
    const dir = getRepoPath(repo);
    const target = { fs: fs.fs, dir, gitdir: getGitDirectory(dir) };
    await git.add({ ...target, filepath: '.' });
    const author = { name: 'Author', email: 'author@example.com' };
    return git.commit({ ...target, message: 'Save the course', author });
  };

  const goTo = async (id: string) => {
    act(() => void store.dispatch(setCurrentBranch('work')));
    await act(() => project.handleGitCommitReset(id));
  };

  it('keeps the id of a saved lesson that has the folder of a dropped new one', async () => {
    await openCourse('Intro', 'Lab');
    const published = await commit();
    act(() => actions.deleteLesson(1));
    await save();
    await add('Lab');
    expect(editor().newLessons).toEqual(['field/lab']);

    // The author gives up the new lesson, and the course file cannot be shown.
    await fs.createFile(repo, 'field/RC5.yaml', 'blocks: [');
    await act(() => actions.discardLessonChanges(true));
    expect(editor().closedMessage).toBeDefined();
    await goTo(published);
    expect(exported(savedText())[1]).toEqual(['Lab', 'net/lab']);
    expect(editor().closedMessage).toBeUndefined();

    rename('Lab', 'Quiz');
    await save();

    expect(exported(savedText())[1]).toEqual(['Quiz', 'net/lab']);
  });

  it('has the line that the files have, before and after a rename', async () => {
    await openCourse('Intro', 'Lab');
    const first = await commit();
    rename('Intro', 'Start');
    await save();
    const second = await commit();

    await goTo(first);
    expect(lessons()[0].auName).toBe('Intro');
    expect(lessons()[0].keptId).toBeUndefined();

    await goTo(second);
    expect(lessons()[0]).toMatchObject({
      auName: 'Start',
      keptId: 'net/intro',
    });
    rename('Start', 'Begin');
    await save();
    expect(exported(savedText())).toEqual([
      ['Begin', 'net/intro'],
      ['Lab', 'net/lab'],
    ]);
  });

  it('is not read again while a rename is not saved', async () => {
    await openCourse('Intro', 'Lab');
    const first = await commit();
    await add('Quiz');
    rename('Intro', 'Start');
    rename('Quiz', 'Test');

    await expect(goTo(first)).rejects.toThrow(unsavedTextMessage);
    await save();

    expect(exported(savedText())).toEqual([
      ['Start', 'net/intro'],
      ['Lab', 'net/lab'],
      ['Test', 'net/test'],
    ]);
  });
});

it('opens a course in which the line of a lesson is empty', async () => {
  await openCourse('Intro');
  const text = savedText().replace(
    'auName: Intro\n',
    'auName: Intro\n        keptId:\n',
  );
  expect(text).toContain('keptId:');
  await fs.createFile(repo, 'field/RC5.yaml', text);

  await openEditor();

  expect(exported(savedText())).toEqual([['Intro', 'net/intro']]);
  rename('Intro', 'Start');
  await save();
  expect(exported(savedText())).toEqual([['Start', 'net/intro']]);
});

describe('a rename that is not saved', () => {
  it('leaves the old name and no line when the disk fails, and both change on a retry', async () => {
    await openCourse('Intro');
    const before = savedText();
    rename('Intro', 'Start');
    const failing = failWrites((file) => file.includes('RC5.yaml'));

    await expect(save()).rejects.toThrow();

    expect(savedText()).toBe(before);

    failing.mockRestore();
    await save();
    expect(exported(savedText())).toEqual([['Start', 'net/intro']]);
  });

  it('is undone as a whole when the author discards it', async () => {
    await openCourse('Intro');
    rename('Intro', 'Start');

    await act(async () => {
      await actions.discardLessonChanges();
    });

    expect(lessons()[0].auName).toBe('Intro');
    expect(lessons()[0].keptId).toBeUndefined();
  });
});

describe('a course of an older release', () => {
  const release = path.join(oldCourses, 'v0.28.0');
  const readOld = (file: string) =>
    fsNode.readFileSync(path.join(release, file), 'utf8');

  const openOldCourse = async () => {
    const source = path.join(release, 'projects/fixtures/quizzes');
    const entries = fsNode.readdirSync(source, {
      recursive: true,
      withFileTypes: true,
    });
    for (const entry of entries.filter((item) => item.isFile())) {
      const file = path.join(entry.parentPath, entry.name);
      await fs.createFile(
        repo,
        `quizzes/${path.relative(source, file)}`,
        fsNode.readFileSync(file, 'utf8'),
      );
    }
    await openEditor('quizzes');
  };

  const releasedIds = () =>
    [...readOld('packages/quizzes/cmi5.xml').matchAll(/<au id="([^"]*)"/g)].map(
      ([, id]) => id,
    );

  it('keeps the id of its released package on the first rename', async () => {
    await openOldCourse();
    rename('Quizzes', 'Questions');
    await save();

    const course = parseCourseDataYaml(savedText('quizzes'));
    expect(exported(savedText('quizzes'))[0][0]).toBe('Questions');
    expect(
      exported(savedText('quizzes')).map(
        ([, id]) => `${course.courseId}/${id}`,
      ),
    ).toEqual(releasedIds());
  });

  it('gets no line from a save without a rename', async () => {
    await openOldCourse();
    await save();

    expect(savedText('quizzes')).not.toContain('keptId');
  });
});

describe('two authors who rename the same lesson', () => {
  /** Lets one author rename the lesson of the shared file, and gives their file. */
  const renameIn = async (base: string, name: string) => {
    await startProject();
    await fs.createFile(repo, 'field/RC5.yaml', base);
    await fs.createFile(repo, 'field/intro/start.md', '# Start');
    await openEditor();
    rename('Intro', name);
    await save();
    return savedText();
  };

  /** Merges the files as Git does, and settles each conflict with one side. */
  const merge = (base: string, ours: string, theirs: string) => {
    const folder = fsNode.mkdtempSync(path.join(tmpdir(), 'merge-'));
    try {
      const files = Object.entries({ ours, base, theirs }).map(
        ([name, text]) => {
          const file = path.join(folder, name);
          fsNode.writeFileSync(file, text);
          return file;
        },
      );
      let merged: string;
      try {
        merged = execFileSync('git', ['merge-file', '-p', ...files], {
          encoding: 'utf8',
          stdio: 'pipe',
        });
      } catch (error) {
        // Git ends with the number of conflicts and still prints the file.
        merged = (error as { stdout: string }).stdout;
      }
      const conflict = /^<<<<<<< .*\n([^]*?)^=======\n([^]*?)^>>>>>>> .*\n/gm;
      return [merged.replace(conflict, '$1'), merged.replace(conflict, '$2')];
    } finally {
      fsNode.rmSync(folder, { recursive: true, force: true });
    }
  };

  it.each([
    ['two names', 'Start', 'Begin'],
    ['the same name', 'Start', 'Start'],
  ])('keep one id with either side after %s', async (_name, first, second) => {
    await openCourse('Intro');
    await save();
    const base = savedText();
    const ours = await renameIn(base, first);
    const theirs = await renameIn(base, second);

    const [withOurs, withTheirs] = merge(base, ours, theirs);

    expect(exported(withOurs)).toEqual([[first, 'net/intro']]);
    expect(exported(withTheirs)).toEqual([[second, 'net/intro']]);
    expect(withOurs.match(/keptId/g)).toHaveLength(1);
  });
});

describe('two authors who add a lesson with the same name', () => {
  const lab = { auName: 'Lab', dirPath: 'field/lab' };
  const quiz = { auName: 'Quiz', keptId: 'net/lab', dirPath: 'field/quiz' };

  // One author published "Lab". The other one saved a "Lab" too and renamed it.
  const openMerged = async () => {
    const course = {
      courseTitle: 'Field',
      courseId,
      rc5Version: '0.0.1',
      blocks: [
        {
          blockName: 'net',
          aus: [lab, quiz].map((lesson) => ({
            ...lesson,
            slides: [
              { slideTitle: 'Start', filepath: `${lesson.dirPath}/start.md` },
            ],
          })),
        },
      ],
    };
    await fs.createFile(repo, 'field/RC5.yaml', YAML.stringify(course));
    for (const { dirPath } of [lab, quiz])
      await fs.createFile(repo, `${dirPath}/start.md`, '# Start');
    await openEditor();
  };

  it.each([
    ['Quiz', 'Test'],
    ['Lab', 'Practice'],
  ])('keep the credit where it is when %s is renamed', async (from, to) => {
    await openMerged();
    rename(from, to);
    await save();

    expect(() => exported(savedText())).toThrow('Only the author knows');

    // The author knows that learners have taken "Lab", and removes the other line.
    const course = parseCourseDataYaml(savedText());
    delete course.blocks[0].aus[1].keptId;
    const [taken, other] = exported(YAML.stringify(course));
    expect(taken[1]).toBe('net/lab');
    expect(other[1]).not.toBe('net/lab');
  });
});

describe('two lessons that share an id after a merge', () => {
  // One author published "Lab A". The other one saved a "Lab A" too and renamed it,
  // so only "Quiz" has the line. The title of the slide tells the lessons apart.
  const openMerged = async () => {
    const course = {
      courseTitle: 'Field',
      courseId,
      rc5Version: '0.0.1',
      blocks: [
        {
          blockName: 'net',
          aus: [
            {
              auName: 'Lab A',
              dirPath: 'field/lab-a',
              slideTitle: 'published',
            },
            {
              auName: 'Quiz',
              keptId: 'net/lab_a',
              dirPath: 'field/quiz',
              slideTitle: 'draft',
            },
          ].map(({ slideTitle, ...lesson }) => ({
            ...lesson,
            slides: [{ slideTitle, filepath: `${lesson.dirPath}/start.md` }],
          })),
        },
      ],
    };
    await fs.createFile(repo, 'field/RC5.yaml', YAML.stringify(course));
    for (const { dirPath } of course.blocks[0].aus)
      await fs.createFile(repo, `${dirPath}/start.md`, '# Start');
    await openEditor();
  };

  /** Gives the lessons of the saved file that have the credit of "Lab A". */
  const creditHolders = () => {
    const course = parseCourseDataYaml(savedText());
    return course.blocks.flatMap(({ blockName, aus }) => {
      const blockId = generateBlockId({ courseId, blockName });
      return aus
        .filter(
          (au) => getLessonId({ blockId, au }) === `${courseId}/net/lab_a`,
        )
        .map(({ slides }) => slides[0].slideTitle);
    });
  };

  const remove = (index: number) => act(() => actions.deleteLesson(index));

  type Step = [lesson: string, name: string | null, holders: string[]];
  const both = ['published', 'draft'];

  // A name of null deletes the lesson.
  const orders: Step[][] = [
    [
      ['draft', 'Lab-A', both],
      ['published', 'LAB A', both],
    ],
    [
      ['draft', 'Lab-A', both],
      ['published', 'Practice', both],
      ['draft', 'Test', both],
    ],
    [
      ['draft', 'Lab-A', both],
      ['published', null, ['draft']],
      ['draft', 'Test', ['draft']],
    ],
    [
      ['draft', 'Test', both],
      ['published', 'Lab-A', both],
      ['published', 'Practice', both],
    ],
    [
      ['draft', 'Test', both],
      ['published', 'Practice', both],
      ['draft', 'Lab-A', both],
      ['published', 'Lab A', both],
      ['draft', 'Test', both],
    ],
    [
      ['draft', 'Test', both],
      ['published', null, ['draft']],
      ['draft', 'Lab-A', ['draft']],
    ],
    [
      ['draft', null, ['published']],
      ['published', 'Lab-A', ['published']],
      ['published', 'Practice', ['published']],
    ],
    [
      ['published', null, ['draft']],
      ['draft', 'Lab-A', ['draft']],
      ['draft', 'Test', ['draft']],
    ],
    [
      ['published', 'Lab-A', both],
      ['draft', 'Lab.A', both],
      ['published', 'Practice', both],
    ],
    [
      ['published', 'Practice', both],
      ['published', 'Lab-A', both],
      ['draft', 'Lab.A', both],
      ['draft', 'Test', both],
    ],
    [
      ['published', 'Practice', both],
      ['draft', null, ['published']],
      ['published', 'Lab-A', ['published']],
    ],
  ];

  it.each(
    orders.map((steps): [string, Step[]] => [
      steps
        .map(
          ([lesson, name]) => `${lesson} ${name ? `is ${name}` : 'is deleted'}`,
        )
        .join(', '),
      steps,
    ]),
  )('keep the credit where it is when %s', async (_name, steps) => {
    await openMerged();
    expect(creditHolders()).toEqual(both);

    for (const [lesson, name, holders] of steps) {
      const index = lessons().findIndex(
        ({ slides }) => slides[0].slideTitle === lesson,
      );
      if (name === null) remove(index);
      else rename(lessons()[index].auName, name);
      await save();
      await openEditor();

      expect(creditHolders()).toEqual(holders);
      const text = savedText();
      if (holders.length > 1) {
        expect(() => exported(text)).toThrow('Only the author knows');
      } else {
        expect(exported(text)).toHaveLength(1);
      }
    }
  });

  it('lose the line only when no other lesson has the id', async () => {
    await openMerged();
    rename('Quiz', 'Lab-A');
    await save();
    await openEditor();
    expect(savedText()).toContain('auName: Lab-A\n        keptId: net/lab_a\n');

    remove(0);
    rename('Lab-A', 'Lab A');
    await save();

    expect(savedText()).not.toContain('keptId');
    expect(exported(savedText())).toEqual([['Lab A', 'net/lab_a']]);
  });
});

describe('a new course that is made from a course with a renamed lesson', () => {
  const makeSource = (): CourseData => ({
    courseTitle: 'Original',
    courseId: 'https://example.com/original',
    courseDescription: '',
    rc5Version: '0.0.1',
    blocks: ['net', 'web'].map((blockName) => ({
      blockName,
      aus: [
        {
          auName: 'Start',
          keptId: `${blockName}/intro`,
          dirPath: `original/${blockName}`,
          slides: [
            { slideTitle: 'One', filepath: `original/${blockName}/one.md` },
          ],
        },
      ],
    })),
  });

  it('has no old id after an import, and an own id for every lesson', async () => {
    const zip = new JSZip();
    const root = `${COMPILED_COURSE_PREFIX}/original`;
    zip.file(`${root}/RC5.yaml`, YAML.stringify(makeSource()));
    zip.file(`${root}/net/one.md`, '# One');
    zip.file(`${root}/web/one.md`, '# One');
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

    // An import gives both blocks the name of the course.
    expect(exported(savedText('journey'))).toEqual([
      ['Start', 'journey/start'],
      ['Start', expect.stringMatching(/^journey\/start_[0-9a-f]{8}$/)],
    ]);
  });

  describe('and that a desktop tool moves to another project', () => {
    const archive: RepoAccessObject = { ...repo, repoName: 'archive' };

    /** Reads the saved course with its slides, as the tool gets it. */
    const readCourse = (id: string): CourseData => {
      const course = parseCourseDataYaml(savedText());
      for (const slide of course.blocks.flatMap(({ aus }) =>
        aus.flatMap(({ slides }) => slides),
      )) {
        const file = `${disk}${slide.filepath}`;
        slide.content = String(volume.readFileSync(file, 'utf8'));
      }
      return { ...course, courseId: id };
    };

    const move = async (id: string) => {
      const given = await createNewCourseFS({
        course: readCourse(id),
        fsInstance: fs,
        r: archive,
      });
      const file = `${getRepoPath(archive)}/field/RC5.yaml`;
      const text = String(volume.readFileSync(file, 'utf8'));
      expect(parseCourseDataYaml(text).courseId).toBe(given);
      return { given, text };
    };

    beforeEach(async () => {
      await openCourse('Intro', 'Lab');
      rename('Intro', 'Start');
      await save();
      await new GitOperations(fs).initGitRepo(archive, 'work');
    });

    it('keeps the first id of the lesson with the same course id', async () => {
      const published = exported(savedText());
      expect(published).toEqual([
        ['Start', 'net/intro'],
        ['Lab', 'net/lab'],
      ]);

      const { given, text } = await move(courseId);

      expect(given).toBe(courseId);
      expect(exported(text)).toEqual(published);
      expect(text).toContain('auName: Start\n        keptId: net/intro\n');
    });

    it('keeps an id that two lessons share, which only the author can decide', async () => {
      const course = readCourse(courseId);
      course.blocks[0].aus[1].auName = 'Intro';

      await createNewCourseFS({ course, fsInstance: fs, r: archive });

      const file = `${getRepoPath(archive)}/field/RC5.yaml`;
      expect(() => exported(String(volume.readFileSync(file, 'utf8')))).toThrow(
        'Only the author knows',
      );
    });

    it('has no line when the course gets an id with a new UUID', async () => {
      const { given, text } = await move('https://example.com/meadow');

      expect(given).toMatch(/^https:\/\/example\.com\/meadow\/[0-9a-f-]{36}$/);
      expect(text).not.toContain('keptId');
      expect(exported(text)).toEqual([
        ['Start', 'net/start'],
        ['Lab', 'net/lab'],
      ]);
    });

    it('has no line when another course there uses the id', async () => {
      await fs.createFile(
        archive,
        'other/RC5.yaml',
        YAML.stringify({ ...makeSource(), courseId: courseId }),
      );

      const { given, text } = await move(courseId);

      expect(given).not.toBe(courseId);
      expect(text).not.toContain('keptId');
    });
  });

  it('stops the build when a desktop tool moves it with a new lesson that has a published id', async () => {
    const course = makeSource();
    course.courseId = courseId;
    // The new lesson stands before the published one.
    course.blocks[0].aus = ['Lab-1', 'Lab 1'].map((auName) => ({
      ...course.blocks[0].aus[0],
      auName,
      keptId: undefined,
    }));
    course.blocks.pop();

    await createNewCourseFS({ course, fsInstance: fs, r: repo });

    expect(() => exported(savedText('original'))).toThrow('Rename one of them');
  });

  it('has no line when a desktop tool creates it', async () => {
    await createNewCourseFS({ course: makeSource(), fsInstance: fs, r: repo });

    expect(savedText('original')).not.toContain('keptId');
    expect(exported(savedText('original'))).toEqual([
      ['Start', 'net/start'],
      ['Start', 'web/start'],
    ]);
  });
});
