import {
  Operation,
  type CourseData,
  type FolderStruct,
} from '@rapid-cmi5/cmi5-build-common';
import { waitFor } from '@testing-library/react';
import * as git from 'isomorphic-git';
import type httpPlugin from 'isomorphic-git/http/web';
import JSZip from 'jszip';
import YAML from 'yaml';
import { defaultCourseData } from '@rapid-cmi5/ui';
import { COMPILED_COURSE_PREFIX } from '../course/courseImport';
import { repoNameInUseMessage } from '../course/messages';
import {
  computeCourseFromJsonFs,
  createLesson,
  findAllCourses,
  getCourseDataInFs,
  updatePaths,
} from '../course/useCourseOperationsUtils';
import { GitOperations } from '../git/gitOperations';
import { getRepoPath, GitFS } from './fileSystem';
import { fsType, RepoAccessObject } from './repository';
import { UnfinishedProjectError } from './reserveRoot';
import { TestFolder } from './test/folderHandle';
import { createWebLocks, setWebLocks } from './test/webLocks';
import { writerLockName } from './writerLock';

// Git needs a file system that has promises, also when it only uses folders.
jest.mock('@zenfs/core', () => {
  const { createFsFromVolume, Volume } =
    jest.requireActual<typeof import('memfs')>('memfs');
  return {
    fs: createFsFromVolume(new Volume()),
    StoreFS: class {},
    SyncTransaction: class {},
    Sync: (FileSystem: unknown) => FileSystem,
  };
});

const mockSaved = new Map<string, unknown>();
jest.mock('idb-keyval', () => ({
  get: async (key: string) => mockSaved.get(key),
  getMany: async (keys: string[]) => keys.map((key) => mockSaved.get(key)),
  keys: async () => [...mockSaved.keys()],
  set: async (key: string, value: unknown) => {
    mockSaved.set(key, value);
  },
  del: async (key: string) => {
    mockSaved.delete(key);
  },
  delMany: async (keys: string[]) => {
    for (const key of keys) mockSaved.delete(key);
  },
}));

const pageLocks = navigator.locks;
const originalPicker = window.showDirectoryPicker;

let instance: GitFS;
const pick = (folder: TestFolder) => {
  window.showDirectoryPicker = async () => folder.handle();
};
const open = async (folder: TestFolder) => {
  pick(folder);
  return instance.openLocalRepo();
};
/** Whether another tab could open a picked folder now. */
const isLockFree = async () => {
  // A store is given back after the work that used it has ended.
  await new Promise((resolve) => setTimeout(resolve));
  return navigator.locks.request(
    writerLockName('picked-folders'),
    { ifAvailable: true },
    (lock) => lock !== null,
  );
};
const project = async (name = 'course') => {
  const folder = new TestFolder(name);
  folder.put('.rapid-git/HEAD', 'ref: refs/heads/main\n');
  folder.put('.rapid-git/config', '[core]\n\trepositoryformatversion = 0\n');
  folder.put('a.md', 'text');
  return { folder, r: await open(folder) };
};

beforeEach(() => {
  setWebLocks(createWebLocks());
  instance = new GitFS(false);
  mockSaved.clear();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(async () => {
  await instance.closeStore('picked-folders');
  window.showDirectoryPicker = originalPicker;
  setWebLocks(pageLocks);
  jest.restoreAllMocks();
});

describe('a course in a picked folder', () => {
  const courseText = (courseTitle: string, coursePath = 'field') =>
    YAML.stringify({
      ...defaultCourseData,
      courseTitle,
      courseId: 'https://example.com/field',
      blocks: [
        {
          blockName: 'North',
          aus: [
            {
              auName: 'Map',
              dirPath: `${coursePath}/map`,
              slides: [
                { slideTitle: 'Start', filepath: `${coursePath}/map/start.md` },
              ],
            },
          ],
        },
      ],
    });
  const pathsIn = (folder: TestFolder, path: string) =>
    (YAML.parse(folder.text(path)) as CourseData).blocks[0].aus.map(
      ({ dirPath, slides }) => [dirPath, slides[0].filepath],
    );
  const idIn = (folder: TestFolder, path: string) =>
    (YAML.parse(folder.text(path)) as CourseData).courseId;
  const newId = /^https:\/\/example\.com\/field\/[0-9a-f-]{36}$/;

  it('gets a new id and its own paths in the copy of its folder, and the original stays as it is', async () => {
    const { folder, r } = await project();
    const original = courseText('Field', 'all/field');
    folder.put('all/field/RC5.yaml', original);
    folder.put(
      'all/field/inner/RC5.yaml',
      courseText('Inner', 'all/field/inner'),
    );
    folder.put('all/broken/RC5.yaml', 'blocks: [');

    expect(await instance.copyToDir(r, 'all', 'copies')).toEqual({
      ids: ['copies/all/broken/RC5.yaml'],
      paths: ['copies/all/broken/RC5.yaml'],
    });

    const ids = ['', 'inner/'].map((inner) =>
      idIn(folder, `copies/all/field/${inner}RC5.yaml`),
    );
    expect(ids).toEqual([
      expect.stringMatching(newId),
      expect.stringMatching(newId),
    ]);
    expect(ids[0]).not.toBe(ids[1]);
    expect(folder.text('copies/all/broken/RC5.yaml')).toBe('blocks: [');
    expect(folder.text('all/field/RC5.yaml')).toBe(original);
    for (const course of ['copies/all/field', 'copies/all/field/inner'])
      expect(pathsIn(folder, `${course}/RC5.yaml`)).toEqual([
        [`${course}/map`, `${course}/map/start.md`],
      ]);
  });

  it('is never in the copy with its old id or paths when the copy stops', async () => {
    const { folder, r } = await project();
    folder.put('field/RC5.yaml', courseText('Field'));
    folder.put('field/start.md', 'text');
    const seen: unknown[] = [];
    folder.afterClose = (path) => {
      if (path.endsWith('RC5.yaml'))
        seen.push(idIn(folder, path), pathsIn(folder, path));
    };
    folder.before = (call, path) => {
      if (call === 'write' && path.startsWith('copies/field/start.md'))
        throw new DOMException('Disk full', 'QuotaExceededError');
    };

    await expect(instance.copyToDir(r, 'field', 'copies')).rejects.toThrow();

    expect(seen).toEqual([
      expect.stringMatching(newId),
      [['copies/field/map', 'copies/field/map/start.md']],
    ]);
    expect(folder.files()).not.toContain('copies/field/RC5.yaml');
  });

  it.each([
    ['is named when it keeps its id and stays after a stopped copy', true],
    ['is not named when a stopped copy is removed', false],
  ])('%s', async (_name, isLeft) => {
    const { folder, r } = await project();
    const course = courseText('Field')
      .replace('courseId: ', 'courseId: &id ')
      .concat('ownField: *id\n');
    folder.put('field/RC5.yaml', course);
    folder.put('field/start.md', 'text');
    const full = new DOMException('Disk full', 'QuotaExceededError');
    folder.before = (call, path) => {
      if (call === 'write' && path.startsWith('copies/field/start.md'))
        throw full;
      if (isLeft && call === 'removeEntry' && path.endsWith('RC5.yaml'))
        throw new DOMException('In use', 'NoModificationAllowedError');
    };

    const error = await instance
      .copyToDir(r, 'field', 'copies')
      .catch((error) => error);

    expect(error.keptIds).toEqual(
      isLeft ? ['copies/field/RC5.yaml'] : undefined,
    );
    expect(folder.files().includes('copies/field/RC5.yaml')).toBe(isLeft);
    expect(folder.text('field/RC5.yaml')).toBe(course);
  });

  it('keeps its id when its folder gets another name', async () => {
    const { folder, r } = await project();
    folder.put('field/RC5.yaml', courseText('Field'));

    await instance.renameFileOrFolder(r, 'field', 'moved');

    expect(folder.text('moved/RC5.yaml')).toBe(courseText('Field'));
  });
});

it('saves to the right one of two folders with the same name', async () => {
  const first = await project();
  const second = await project();

  await instance.createFile(first.r, 'a.md', 'first');
  await instance.createFile(second.r, 'lesson/a.md', 'second');

  expect(first.folder.text('a.md')).toBe('first');
  expect(first.folder.files()).not.toContain('lesson/a.md');
  expect(second.folder.text('a.md')).toBe('text');
  expect(second.folder.text('lesson/a.md')).toBe('second');
});

it('stages slides with equal text that were saved together', async () => {
  const { r } = await project();
  const operations = new GitOperations(instance);
  const names = Array.from({ length: 8 }, (_, index) => `slide-${index}.md`);

  // Git keeps equal files as one object, so all slides write the same file.
  for (const text of ['first', 'second', 'third']) {
    for (const name of names) await instance.createFile(r, name, text);
    const staged = await operations.gitAddAllModified(
      r,
      await operations.gitRepoStatus(r, names),
    );
    expect(staged).toEqual(names.map((name) => ({ name, status: 'added' })));
  }
});

it('keeps the place of a project that is opened again', async () => {
  const { folder, r } = await project();
  expect(await open(folder)).toEqual(r);
});

it('opens a folder once when it is opened twice at the same time', async () => {
  const other = await project('other');
  const { folder } = await project();
  await instance.closeStore('picked-folders');
  await open(other.folder);
  pick(folder);
  const [first, second] = await Promise.all([
    instance.openLocalRepo(),
    instance.openLocalRepo(),
  ]);
  expect(second).toEqual(first);
  expect(await instance.getRecentProjects()).toHaveLength(2);
});

it('makes a project in the chosen folder and then only writes the project', async () => {
  const parent = new TestFolder('courses');
  pick(parent);
  const r = await instance.createRepoInDir('course', async (place) => {
    await new GitOperations(instance).initGitRepo(place);
  });

  await instance.createFile(r, 'a.md', 'text');

  expect(parent.text('course/a.md')).toBe('text');
  expect(parent.text('course/.rapid-git/HEAD')).toContain('refs/heads/main');
  await expect(
    instance.fs.promises.readdir(getRepoPath({ ...r, repoName: '' })),
  ).rejects.toMatchObject({ code: 'ENOENT' });
});

describe('a new project in a picked folder', () => {
  const make = (parent: TestFolder, name = 'course') => {
    pick(parent);
    return instance.createRepoInDir(name, (place) =>
      new GitOperations(instance).initGitRepo(place, 'work'),
    );
  };

  it.each([
    ['course', 'course'],
    ['COURSE', 'course'],
    ['Cafe\u0301', 'Café'],
  ])('keeps %s when creating %s', async (existing, name) => {
    const parent = new TestFolder('projects');
    parent.put(`${existing}/.rapid-git/HEAD`, 'Original');
    await expect(make(parent, name)).rejects.toThrow(repoNameInUseMessage);
    expect(parent.files()).toEqual([`${existing}/.rapid-git/HEAD`]);
    expect(parent.text(parent.files()[0])).toBe('Original');
  });

  it('says how a course folder without Git becomes a project', async () => {
    const parent = new TestFolder('projects');
    parent.put('course/first/RC5.yaml', 'courseTitle: First');
    await expect(make(parent)).rejects.toThrow(
      'The directory name chosen is already in use. If that folder holds a course without Git, create a project with another name, copy the course into it and open that project again.',
    );
    expect(parent.files()).toEqual(['course/first/RC5.yaml']);
    expect(parent.text('course/first/RC5.yaml')).toBe('courseTitle: First');
  });

  it('leaves the folder alone when it cannot finish listing projects', async () => {
    const parent = new TestFolder('projects');
    parent.put('course/lesson.md', 'Original');
    parent.beforeRead = (call, path) => {
      if (call === 'keys' && !path)
        throw new DOMException('Unreadable', 'NotReadableError');
    };
    await expect(make(parent)).rejects.toThrow();
    expect(parent.files()).toEqual(['course/lesson.md']);
    expect(parent.text('course/lesson.md')).toBe('Original');
  });

  it('gives a name to just one of two simultaneous creations', async () => {
    const parent = new TestFolder('projects');
    const results = await Promise.allSettled([
      make(parent),
      make(parent, 'COURSE'),
    ]);
    expect(
      results.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    expect(parent.root.size).toBe(1);
  });

  it('leaves files that arrive as the browser creates the folder', async () => {
    const parent = new TestFolder('projects');
    let lookups = 0;
    parent.before = (call, path) => {
      if (call === 'getDirectoryHandle' && path === 'course' && ++lookups === 2)
        parent.put('course/lesson.md', 'Original');
    };
    await expect(make(parent)).rejects.toThrow();
    expect(parent.files()).toEqual(['course/lesson.md']);
    expect(parent.text('course/lesson.md')).toBe('Original');
  });

  it('takes back only its own files after the first write fails', async () => {
    const parent = new TestFolder('projects');
    parent.put('other/lesson.md', 'Original');
    parent.before = (call, path) => {
      if (call === 'close' && path.endsWith('/HEAD'))
        throw new DOMException('Full', 'QuotaExceededError');
    };
    await expect(make(parent)).rejects.toThrow();
    expect([...parent.root.keys()]).toEqual(['other']);
    expect(parent.text('other/lesson.md')).toBe('Original');
  });

  it('opens only the folder it made after the last write', async () => {
    const parent = new TestFolder('projects');
    pick(parent);
    await expect(
      instance.createRepoInDir('course', async (place) => {
        await new GitOperations(instance).initGitRepo(place, 'work');
        parent.refusesCompare = true;
      }),
    ).rejects.toThrow('course');
    expect(parent.text('course/.rapid-git/HEAD')).toContain('refs/heads/work');
    expect(await instance.getRecentProjects()).toEqual([]);
  });

  it('names an unfinished project when creation and cleanup both fail', async () => {
    const parent = new TestFolder('projects');
    parent.before = (call, path) => {
      if (
        (call === 'close' && path.endsWith('/HEAD')) ||
        call === 'removeEntry'
      )
        throw new DOMException('Refused', 'NotAllowedError');
    };
    const creating = make(parent);
    await expect(creating).rejects.toBeInstanceOf(UnfinishedProjectError);
    await expect(creating).rejects.toMatchObject({ folderName: 'course' });
    expect(parent.root.has('course')).toBe(true);
    expect(await instance.getRecentProjects()).toEqual([]);
  });

  it.each(['found again', 'listed'])(
    'names the new folder when it cannot be %s',
    async (check) => {
      const parent = new TestFolder('projects');
      const unreadable = () => new DOMException('Bad', 'NotReadableError');
      let lookups = 0;
      if (check === 'listed')
        parent.beforeRead = (call, path) => {
          if (call === 'keys' && path === 'course') throw unreadable();
        };
      else
        parent.before = (call, path) => {
          // The first two look for the name and make the folder.
          if (
            call === 'getDirectoryHandle' &&
            path === 'course' &&
            ++lookups === 3
          )
            throw unreadable();
        };

      const creating = make(parent);

      await expect(creating).rejects.toBeInstanceOf(UnfinishedProjectError);
      await expect(creating).rejects.toMatchObject({
        folderName: 'course',
        message: expect.stringContaining('it could not be read'),
      });
      expect([...parent.root.keys()]).toEqual(['course']);
      expect(await instance.getRecentProjects()).toEqual([]);
    },
  );

  it('keeps the original failure and the name of the unfinished folder', async () => {
    const parent = new TestFolder('projects');
    pick(parent);
    const cause = new Error('Offline');
    const creating = instance.createRepoInDir('course', async () => {
      parent.put('course/notes.md', 'Keep');
      throw cause;
    });
    await expect(creating).rejects.toMatchObject({
      folderName: 'course',
      cause,
      message:
        'Offline Check the folder "course" before trying again. It may contain unfinished files.',
    });
    await expect(creating).rejects.toBeInstanceOf(UnfinishedProjectError);
  });
});

it('does not clone over a folder that has the name already', async () => {
  const parent = new TestFolder('courses');
  parent.put('course/a.md', 'text');
  pick(parent);
  const { localFileSystem } = fsType;
  await expect(
    instance.createRepoInDir('course', async ({ folderKey }) => {
      await new GitOperations(instance).cloneRepo(
        'course',
        localFileSystem,
        'https://example.com/course.git',
        'main',
        '',
        '',
        false,
        folderKey,
      );
    }),
  ).rejects.toThrow(repoNameInUseMessage);
  expect(parent.files()).toEqual(['course/a.md']);
});

it('empties a deleted project and keeps its folder', async () => {
  const { folder, r } = await project();
  await instance.deleteRepo(r);
  expect(folder.files()).toEqual([]);
  expect(console.error).not.toHaveBeenCalled();
});

describe('a folder with an entry that the browser hides', () => {
  let folder: TestFolder;
  let r: Awaited<ReturnType<typeof open>>;
  beforeEach(async () => {
    ({ folder, r } = await project());
    folder.put('lesson/b.md', 'text');
    folder.put('lesson/link', 'elsewhere');
    folder.hidden.add('lesson/link');
  });

  it('is not moved', async () => {
    const before = folder.files().sort();
    await expect(
      instance.renameFileOrFolder(r, 'lesson', 'other'),
    ).rejects.toMatchObject({ code: 'ENOTEMPTY' });
    expect(folder.files().sort()).toEqual(before);
  });

  it('is deleted as a whole', async () => {
    await instance.deleteDir(r, 'lesson');
    expect(folder.files()).not.toContain('lesson/link');
    expect(folder.files()).toContain('a.md');
  });
});

it('writes nothing after the folders are given up', async () => {
  const { folder, r } = await project();
  await instance.closeStore('picked-folders');
  await expect(instance.createFile(r, 'a.md', 'late')).rejects.toThrow();
  expect(folder.text('a.md')).toBe('text');
});

const courseWithLessons = () => {
  const block = defaultCourseData.blocks[0];
  const lesson = block.aus[0];
  const aus = ['one', 'two'].map((auName) => ({
    ...lesson,
    auName,
    dirPath: 'c/' + auName,
    slides: [
      {
        ...lesson.slides[0],
        slideTitle: 'a',
        filepath: 'c/' + auName + '/a.md',
      },
    ],
  }));
  return {
    ...defaultCourseData,
    courseTitle: 'c',
    courseId: 'https://example.com/c',
    blocks: [{ ...block, blockName: 'c', aus }],
  };
};

it.each([
  ['belongs to the save when its file has the same text', 'first', true],
  ['stays out when another program changed its file', 'other text', false],
])('a slide whose edit was undone %s', async (_name, onDisk, isSaved) => {
  const { folder, r } = await project();
  const courseData = courseWithLessons();
  courseData.blocks[0].aus[0].slides[0].content = 'first';
  folder.put('c/RC5.yaml', YAML.stringify(courseData));
  folder.put('c/one/a.md', onDisk);
  folder.put('c/two/a.md', 'second');

  const { changedFiles } = await computeCourseFromJsonFs({
    r,
    fsInstance: instance,
    course: { basePath: 'c', courseData },
    courseOperationsSet: {},
    editedSlides: ['c/one/a.md'],
  });

  expect(changedFiles.includes('c/one/a.md')).toBe(isSaved);
  expect(changedFiles).not.toContain('c/two/a.md');
  expect(folder.text('c/one/a.md')).toBe(onDisk);
});

describe('deleting a lesson after reopening', () => {
  let folder: TestFolder;
  let r: RepoAccessObject;
  let data: CourseData;
  const save = async (courseOperationsSet: Record<string, Operation>) => {
    const result = await computeCourseFromJsonFs({
      r,
      fsInstance: instance,
      course: { basePath: 'c', courseData: data },
      courseOperationsSet,
    });
    data = result.courseData;
    return result;
  };
  const removeFirst = async () => {
    const [lesson] = data.blocks[0].aus.splice(0, 1);
    const result = await save({ [lesson.dirPath]: Operation.Delete });
    expect(folder.text('c/RC5.yaml')).not.toContain(
      'dirPath: ' + lesson.dirPath + '\n',
    );
    return result;
  };
  const addLesson = async (auName: string) => {
    data = await createLesson({
      r,
      fsInstance: instance,
      courseData: data,
      blockIndex: 0,
      auName,
      coursePath: 'c',
    });
    const lesson = data.blocks[0].aus[1];
    await save({ [lesson.slides[0].filepath]: Operation.Add });
  };

  beforeEach(async () => {
    ({ folder, r } = await project());
    data = courseWithLessons();
    folder.put('c/RC5.yaml', YAML.stringify(data));
    folder.put('c/two/a.md', 'second');
  });

  it.each([
    'delete immediately',
    'add a slide',
    'edit the empty slide',
    'replace the empty slide',
    'rename the slide again',
    'rename the lesson',
    'delete the other lesson and add one',
  ])('keeps the only text after a slide rename and %s', async (order) => {
    folder.put('c/one/z.md', 'ONLY REVISION');
    folder.put('c/one/photo.jpg', 'photo');
    const [one] = data.blocks[0].aus;
    const [slide] = one.slides;
    slide.content = '';
    const operations: Record<string, Operation> = {
      [slide.filepath]: Operation.Edit,
    };
    if (order === 'add a slide' || order === 'replace the empty slide') {
      one.slides.push({
        slideTitle: 'b',
        filepath: 'c/one/b.md',
        content: 'new',
      });
      operations['c/one/b.md'] = Operation.Add;
      if (order === 'replace the empty slide') {
        one.slides.shift();
        operations[slide.filepath] = Operation.Delete;
      }
    } else if (order === 'edit the empty slide') slide.content = 'later text';
    else if (order === 'rename the slide again') slide.slideTitle = 'Z';
    else if (order === 'rename the lesson') one.auName = 'Renamed';
    else if (order === 'delete the other lesson and add one') {
      data.blocks[0].aus.pop();
      operations['c/two'] = Operation.Delete;
    }
    if (order !== 'delete immediately') await save(operations);
    if (order === 'delete the other lesson and add one')
      await addLesson('Third');
    const path = data.blocks[0].aus[0].dirPath;
    await removeFirst();
    expect(
      folder.files().filter((name) => folder.text(name) === 'ONLY REVISION'),
    ).toEqual([path + '/z.md']);
    expect(
      folder
        .files()
        .filter((name) => name.startsWith(path + '/'))
        .sort(),
    ).toEqual([path + '/photo.jpg', path + '/z.md']);
    expect(folder.text(path + '/photo.jpg')).toBe('photo');
  });

  it('leaves the only copy at the destination of an interrupted lesson move', async () => {
    folder.put('c/other/a.md', 'ONLY REVISION');
    await removeFirst();
    await addLesson('Other');
    expect(data.blocks[0].aus[1].dirPath).toBe('c/other-1');
    expect(
      folder.files().filter((name) => folder.text(name) === 'ONLY REVISION'),
    ).toEqual(['c/other/a.md']);
  });

  it('gives a new lesson its own folder after keeping a README and images', async () => {
    folder.put('c/one/a.md', 'original');
    folder.put('c/one/README.md', 'notes');
    folder.put('c/one/files/B.MD', 'more');
    folder.put('c/one/files/image.png', 'image');
    const saved = await removeFirst();
    expect(saved.keptSlides).toEqual(['README.md', 'files/B.MD']);
    expect(folder.files()).not.toContain('c/one/a.md');
    expect(saved.changedFiles).toContain('c/one/a.md');
    expect(saved.changedFiles).not.toContain('c/one');
    await addLesson('One');
    expect(data.blocks[0].aus[1].dirPath).toBe('c/one-1');
    expect(folder.text('c/one/README.md')).toBe('notes');
    expect(folder.text('c/one/files/B.MD')).toBe('more');
    expect(folder.text('c/one/files/image.png')).toBe('image');
  });

  it.each([true, false])(
    'removes the whole folder without extra slides, missing slide %s',
    async (missing) => {
      if (!missing) folder.put('c/one/a.md', 'original');
      folder.put('c/one/photo.jpg', 'photo');
      await removeFirst();
      expect(folder.files().some((path) => path.startsWith('c/one/'))).toBe(
        false,
      );
      expect(folder.text('c/two/a.md')).toBe('second');
    },
  );

  it.each(['disk', 'editor'])(
    'keeps another lesson’s slide listed only in the %s version',
    async (version) => {
      folder.put('c/one/a.md', 'original');
      folder.put('c/one/shared.md', 'shared');
      const other = data.blocks[0].aus[1];
      other.slides.push({ slideTitle: 'Shared', filepath: 'c/one/shared.md' });
      if (version === 'disk') {
        folder.put('c/RC5.yaml', YAML.stringify(data));
        other.slides.pop();
      }
      const result = await removeFirst();
      expect(result.keptSlides).toEqual([]);
      expect(folder.files()).not.toContain('c/one/a.md');
      const path = version === 'disk' ? 'c/one/shared.md' : 'c/two/shared.md';
      expect(folder.text(path)).toBe('shared');
    },
  );

  it('checks the folder before any removal even when all slides exist', async () => {
    folder.put('c/one/a.md', 'original');
    folder.put('c/notes.md', 'text');
    const before = folder.text('c/RC5.yaml');
    data.blocks[0].aus.shift();
    folder.beforeRead = (call, path) => {
      if (call === 'keys' && path === 'c/one')
        throw new DOMException('Refused', 'NotReadableError');
    };
    await expect(
      save({ 'c/notes.md': Operation.Delete, 'c/one': Operation.Delete }),
    ).rejects.toThrow('c/one');
    expect(folder.text('c/notes.md')).toBe('text');
    expect(folder.text('c/one/a.md')).toBe('original');
    expect(folder.text('c/RC5.yaml')).toBe(before);
  });
});

describe('a recent project', () => {
  let folder: TestFolder;
  let id: string;
  const recents = async () =>
    (await instance.getRecentProjects()).map((recent) => ({
      id: recent.id,
      name: recent.name,
    }));

  beforeEach(async () => {
    ({ folder } = await project());
    [{ id }] = await recents();
    await instance.closeStore('picked-folders');
    window.showDirectoryPicker = jest
      .fn()
      .mockRejectedValue(new Error('No folder may be asked for.'));
  });

  it('keeps the time when it was added', async () => {
    const [{ addedAt }] = await instance.getRecentProjects();
    expect(Date.parse(addedAt ?? '')).not.toBeNaN();
    await instance.openLocalRepo(id);
    expect(await instance.getRecentProjects()).toMatchObject([{ id, addedAt }]);
  });

  it('opens from its saved folder', async () => {
    const r = await instance.openLocalRepo(id);
    await instance.createFile(r, 'a.md', 'new');
    expect(folder.text('a.md')).toBe('new');
  });

  it('leaves the list for good, and the folders to other tabs', async () => {
    await instance.forgetRecentProject(id);
    expect(await recents()).toEqual([]);
    expect(folder.text('a.md')).toBe('text');
    expect(await isLockFree()).toBe(true);
  });

  it('stays in the list while another tab has a folder open', async () => {
    let close: () => void = () => undefined;
    const closed = new Promise<void>((resolve) => (close = resolve));
    const holding = navigator.locks.request(
      writerLockName('picked-folders'),
      () => closed,
    );
    await expect(instance.forgetRecentProject(id)).rejects.toThrow(
      'Close that tab, then remove this project.',
    );
    expect(await recents()).toEqual([{ id, name: 'course' }]);
    close();
    await holding;
    await instance.forgetRecentProject(id);
    expect(await recents()).toEqual([]);
  });

  it('gives the folders to other tabs when the picker is closed after a removal', async () => {
    let closePicker: () => void = () => undefined;
    const picker = jest.fn(
      () =>
        new Promise<FileSystemDirectoryHandle>((_, reject) => {
          closePicker = () => reject(new DOMException('Closed', 'AbortError'));
        }),
    );
    window.showDirectoryPicker = picker;
    const opening = instance.openLocalRepo().catch(() => 'not opened');
    await waitFor(() => expect(picker).toHaveBeenCalled());
    await instance.forgetRecentProject(id);
    closePicker();
    expect(await opening).toBe('not opened');
    expect(await isLockFree()).toBe(true);
  });

  it('leaves the list of the desktop app without the folders of a browser', async () => {
    const listed = new Set(['course']);
    Reflect.set(window, 'fsApi', {
      removeRecentProject: async (name: string) => {
        listed.delete(name);
      },
    });
    const desktop = new GitFS(true);
    try {
      await desktop.forgetRecentProject('course');
      expect([...listed]).toEqual([]);
      expect(await navigator.locks.query()).toMatchObject({ held: [] });
    } finally {
      await desktop.closeStore('picked-folders');
      Reflect.deleteProperty(window, 'fsApi');
    }
  });

  it('leaves a project alone that opens while it is removed', async () => {
    const other = new TestFolder('other');
    other.put('.rapid-git/HEAD', 'ref: refs/heads/main\n');
    other.put('.rapid-git/config', '[core]\n\trepositoryformatversion = 0\n');
    other.put('a.md', 'text');
    pick(other);
    const removal = instance.forgetRecentProject(id);
    const opening = instance.openLocalRepo();
    await removal;
    const r = await opening;
    expect(await isLockFree()).toBe(false);
    await instance.createFile(r, 'a.md', 'new');
    expect(other.text('a.md')).toBe('new');
    expect(await recents()).toEqual([
      { id: expect.any(String), name: 'other' },
    ]);
  });

  it.each(['denied', 'prompt'] as const)(
    'stays in the list when the permission is %s',
    async (permission) => {
      folder.permission = permission;
      await expect(instance.openLocalRepo(id)).rejects.toMatchObject({
        name: 'FolderPermissionError',
        folderName: 'course',
      });
      expect(await recents()).toEqual([{ id, name: 'course' }]);
    },
  );

  it('tells a missing folder from one that does not answer', async () => {
    folder.isMissing = true;
    await expect(instance.openLocalRepo(id)).rejects.toMatchObject({
      name: 'FolderUnavailableError',
      reason: 'missing',
    });

    jest.useFakeTimers();
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      folder.isSilent = true;
      const opening = expect(instance.openLocalRepo(id)).rejects.toMatchObject({
        reason: 'stalled',
      });
      await jest.advanceTimersByTimeAsync(2_000);
      await opening;
    } finally {
      jest.useRealTimers();
    }
  });

  it.each([
    ['its names are read', 'keys', ''],
    ['its Git folder is looked up', 'getDirectoryHandle', '.rapid-git'],
  ])(
    'asks for the permission that is taken back while %s',
    async (_, refused, at) => {
      const refuse = (call: string, path: string) => {
        if (call === refused && path === at)
          throw new DOMException('Refused', 'NotAllowedError');
      };
      folder.before = refuse;
      folder.beforeRead = refuse;
      await expect(instance.openLocalRepo(id)).rejects.toMatchObject({
        name: 'FolderPermissionError',
        folderName: 'course',
      });
      expect(await recents()).toEqual([{ id, name: 'course' }]);
    },
  );

  it('is found again in the same folder without a question', async () => {
    pick(folder);
    const confirm = jest.fn();
    await instance.locateLocalRepo(id, confirm);
    expect(confirm).not.toHaveBeenCalled();
    expect(await recents()).toEqual([{ id, name: 'course' }]);
  });

  it('does not pass its place on to a folder of the same name', async () => {
    // The browser cannot tell whether a folder that does not answer is this one.
    folder.isSilent = true;
    const other = new TestFolder('course');
    other.put('.rapid-git/HEAD', 'ref: refs/heads/main\n');
    other.put('.rapid-git/config', '[core]\n\trepositoryformatversion = 0\n');
    await open(other);
    expect(await recents()).toEqual([
      { id: expect.not.stringMatching(id), name: 'course' },
    ]);
  });

  describe('in another folder', () => {
    let other: TestFolder;
    beforeEach(() => {
      other = new TestFolder('moved');
      other.put('.git/HEAD', 'ref: refs/heads/main\n');
      other.put('.git/config', '[core]\n\trepositoryformatversion = 0\n');
      other.put('a.md', 'moved text');
      pick(other);
    });

    it('is not opened, and nothing is written, before the yes', async () => {
      const files = other.files();
      const confirm = jest.fn(async (r: RepoAccessObject) => {
        const path = `${getRepoPath(r)}/a.md`;
        expect(await instance.fs.promises.readFile(path, 'utf8')).toBe(
          'moved text',
        );
        expect(other.files()).toEqual(files);
        return false;
      });

      await expect(instance.locateLocalRepo(id, confirm)).rejects.toMatchObject(
        { name: 'AbortError' },
      );

      expect(confirm).toHaveBeenCalledTimes(1);
      expect(other.files()).toEqual(files);
      expect(await recents()).toEqual([{ id, name: 'course' }]);
    });

    it('is asked about when the browser cannot compare the two', async () => {
      folder.refusesCompare = true;
      const confirm = jest.fn(async () => false);
      await expect(instance.locateLocalRepo(id, confirm)).rejects.toMatchObject(
        { name: 'AbortError' },
      );
      expect(confirm).toHaveBeenCalledTimes(1);
    });

    it('leaves the old one in the list when it cannot be opened', async () => {
      other.root.delete('.git');
      await expect(
        instance.locateLocalRepo(id, async () => true),
      ).rejects.toThrow();
      expect(await recents()).toEqual([{ id, name: 'course' }]);
    });

    it.each([false, true])(
      'preserves both links on a late read failure with duplicate %s',
      async (duplicate) => {
        if (duplicate) await open(other);
        const before = await recents();
        const openCandidate = async (candidate: RepoAccessObject) => {
          other.beforeRead = (call, path) => {
            if (call === 'getFile' && path === 'a.md')
              throw new DOMException('Refused', 'NotReadableError');
          };
          await instance.fs.promises.readFile(getRepoPath(candidate) + '/a.md');
        };
        const result = instance.locateLocalRepo(
          id,
          async () => true,
          undefined,
          openCandidate,
        );
        await expect(result).rejects.toThrow('a.md');
        expect(await recents()).toEqual(before);
      },
    );

    it('takes the place of the old one after the yes', async () => {
      const r = await instance.locateLocalRepo(id, async () => true);
      await instance.createFile(r, 'a.md', 'new');
      expect(other.text('a.md')).toBe('new');
      expect(other.files()).toContain('.rapid-git/HEAD');
      expect(folder.text('a.md')).toBe('text');
      expect(await recents()).toEqual([
        { id: expect.not.stringMatching(id), name: 'moved' },
      ]);
    });

    it.each(['moved', 'course'])(
      'named %s is not opened by a list that still shows the old one',
      async (name) => {
        const chosen = new TestFolder(name);
        chosen.root.set('.git', other.root.get('.git') ?? new Map());
        pick(chosen);
        const otherTab = new GitFS(false);
        await otherTab.locateLocalRepo(id, async () => true);
        await otherTab.closeStore('picked-folders');

        const picker = jest.fn();
        window.showDirectoryPicker = picker;
        const onOpen = jest.fn();
        await expect(
          instance.openLocalRepo(id, undefined, onOpen),
        ).rejects.toThrow('This project is no longer in the list.');
        expect(onOpen).not.toHaveBeenCalled();
        expect(picker).not.toHaveBeenCalled();

        // Removing the old row leaves the project that took its place.
        await instance.forgetRecentProject(id);
        expect(await recents()).toEqual([
          { id: expect.not.stringMatching(id), name },
        ]);
      },
    );

    it('leaves one entry when that folder is in the list already', async () => {
      await open(other);
      expect(await recents()).toHaveLength(2);
      await instance.locateLocalRepo(id, async () => true);
      expect(await recents()).toEqual([
        { id: expect.not.stringMatching(id), name: 'moved' },
      ]);
    });
  });
});

it('reports a lost permission, and saves again after the author allows it', async () => {
  const { folder, r } = await project();
  const onTrouble = jest.fn();
  const stop = instance.onFolderTrouble(onTrouble);
  folder.permission = 'prompt';
  folder.before = (call) => {
    if (call === 'createWritable' && folder.permission !== 'granted')
      throw new DOMException('Refused', 'NotAllowedError');
  };

  await expect(instance.createFile(r, 'a.md', 'new')).rejects.toThrow(
    'needs permission to the folder "course" again',
  );
  expect(onTrouble).toHaveBeenCalledTimes(1);
  expect(await instance.restoreAccess(r)).toBe(false);

  folder.permission = 'granted';
  expect(await instance.restoreAccess(r)).toBe(true);
  await instance.createFile(r, 'a.md', 'new');
  expect(folder.text('a.md')).toBe('new');
  stop();
});

/** What a call ended with, so that a test can wait for it later. */
const ending = (call: Promise<unknown>) =>
  call.then(
    () => undefined,
    (error: unknown) => error,
  );

describe('the temporary copy of a rename that changes only the case', () => {
  let folder: TestFolder;
  let r: RepoAccessObject;
  let isRefusing: boolean;
  beforeEach(async () => {
    ({ folder, r } = await project());
    isRefusing = false;
    folder.before = (call) => {
      if (call === 'removeEntry' && isRefusing)
        throw new DOMException('Refused', 'NoModificationAllowedError');
    };
    folder.put('media/a.svg', 'image');
  });
  const files = () =>
    folder.files().filter((path) => !path.startsWith('.rapid'));
  /** Renames in a folder that refuses every removal, as after a crash. */
  const stopHalfway = async (path: string, newName: string) => {
    isRefusing = true;
    await expect(instance.renameFileOrFolder(r, path, newName)).rejects.toThrow(
      '.renaming',
    );
    isRefusing = false;
  };
  const warnings: string[] = [];
  const reopen = async () => {
    await instance.closeStore('picked-folders');
    instance = new GitFS(false);
    pick(folder);
    warnings.length = 0;
    r = await instance.openLocalRepo(
      undefined,
      undefined,
      async (_repo, messages) => {
        warnings.push(...messages);
      },
    );
  };

  it('is gone when the old file cannot be removed', async () => {
    folder.before = (call, path) => {
      if (call === 'removeEntry' && path === 'a.md')
        throw new DOMException('Refused', 'NoModificationAllowedError');
    };
    await expect(
      instance.renameFileOrFolder(r, 'a.md', 'A.md'),
    ).rejects.toThrow('"a.md"');
    expect(files()).toEqual(['a.md', 'media/a.svg']);
  });

  it.each([
    ['a.md', 'A.md', '.a.md.renaming'],
    ['media', 'Media', '.media.renaming/a.svg'],
  ])(
    'of %s is removed once when the two copies match',
    async (path, newName, copy) => {
      await stopHalfway(path, newName);
      expect(files()).toEqual(['a.md', 'media/a.svg', copy]);
      await reopen();
      expect(files()).toEqual(['a.md', 'media/a.svg']);
      expect(warnings).toEqual([]);
      folder.root.delete(path);
      await reopen();
      expect(files()).not.toContain(path);
      expect(files()).not.toContain(copy);
    },
  );

  it('stays and is shown when it is not the same as the file', async () => {
    await stopHalfway('a.md', 'A.md');
    folder.put('.a.md.renaming', 'newer text');
    await reopen();
    expect(folder.text('.a.md.renaming')).toBe('newer text');
    const tree = await instance.getFolderStructure(getRepoPath(r), '');
    expect(tree.map(({ name }) => name)).toContain('.a.md.renaming');
  });

  it('is put back when it is the only complete one', async () => {
    await stopHalfway('media', 'Media');
    folder.root.delete('media');
    await reopen();
    expect(files()).toEqual(['a.md', 'media/a.svg']);
    expect(folder.text('media/a.svg')).toBe('image');
  });

  it('keeps its project in the list until the project was opened again', async () => {
    await stopHalfway('a.md', 'A.md');
    folder.root.delete('a.md');
    const [{ id }] = await instance.getRecentProjects();
    await instance.closeStore('picked-folders');
    await expect(instance.forgetRecentProject(id)).rejects.toThrow(
      'reload this page and open the project to repair it',
    );
    expect(await isLockFree()).toBe(true);

    await reopen();
    expect(folder.text('a.md')).toBe('text');
    await instance.closeStore('picked-folders');
    await instance.forgetRecentProject(id);
    expect([...mockSaved.keys()]).toEqual([]);
  });

  it('says to reload while the tab still has the project open', async () => {
    await stopHalfway('a.md', 'A.md');
    const [{ id }] = await instance.getRecentProjects();
    // Opening it again in the same tab repairs nothing.
    await instance.openLocalRepo(id);
    expect(files()).toContain('.a.md.renaming');
    await expect(instance.forgetRecentProject(id)).rejects.toThrow(
      'Save your work, reload this page and open the project to repair it.',
    );

    await reopen();
    expect(files()).toEqual(['a.md', 'media/a.svg']);
    await instance.forgetRecentProject(id);
    expect(await instance.getRecentProjects()).toEqual([]);
  });

  it.each(['', 'later edit'])(
    'keeps an original containing %j and respects a later deletion',
    async (text) => {
      await stopHalfway('a.md', 'A.md');
      folder.put('a.md', text);
      await reopen();
      expect(folder.text('a.md')).toBe(text);
      expect(folder.text('.a.md.renaming')).toBe('text');
      expect(warnings).toEqual([
        'A rename was not finished. Both a.md and .a.md.renaming are kept. Keep the one you want and delete the other.',
      ]);
      folder.root.delete('a.md');
      await reopen();
      expect(files()).not.toContain('a.md');
      expect(folder.text('.a.md.renaming')).toBe('text');
      expect(warnings).toEqual([]);
    },
  );

  it.each(['during repair', 'while opening'])(
    'keeps the warning after a failure %s without repairing twice',
    async (when) => {
      await stopHalfway('a.md', 'A.md');
      folder.put('a.md', '');
      await instance.closeStore('picked-folders');
      const refused =
        when === 'during repair' ? '.a.md.renaming' : 'media/a.svg';
      folder.beforeRead = (call, path) => {
        if (call === 'getFile' && path === refused)
          throw new DOMException('Refused', 'NotReadableError');
      };
      await expect(
        instance.openLocalRepo(undefined, undefined, async (candidate) => {
          await instance.fs.promises.readFile(
            getRepoPath(candidate) + '/media/a.svg',
          );
        }),
      ).rejects.toThrow(refused);
      folder.beforeRead = () => undefined;
      // A second repair would take away the only remaining copy under this name.
      folder.root.delete('a.md');
      await reopen();
      expect(warnings).toEqual([
        'A rename was not finished. Check .a.md.renaming before renaming it to a.md.',
      ]);
      expect(files()).not.toContain('a.md');
      expect(folder.text('.a.md.renaming')).toBe('text');
      await reopen();
      expect(warnings).toEqual([]);
    },
  );

  it.each([
    [
      'present',
      ['a.md', 'media/a.svg', '.a.md.renaming'],
      'A rename was not finished. Both a.md and .a.md.renaming are kept. Keep the one you want and delete the other.',
    ],
    [
      'missing',
      ['media/a.svg', '.a.md.renaming'],
      'A rename was not finished. Check .a.md.renaming before renaming it to a.md.',
    ],
  ])(
    'stays and is shown when the attempt cannot be recorded and the original is %s',
    async (original, kept, warning) => {
      await stopHalfway('a.md', 'A.md');
      if (original === 'missing') folder.root.delete('a.md');
      const refusal = new DOMException('No space', 'QuotaExceededError');
      const store = jest.spyOn(mockSaved, 'set').mockImplementation(function (
        this: typeof mockSaved,
        key,
        value,
      ) {
        if (key.startsWith('temporary-names/')) throw refusal;
        return Map.prototype.set.call(this, key, value);
      });
      await reopen();
      expect(warnings).toEqual([warning]);
      expect(files()).toEqual(kept);
      expect(folder.text('.a.md.renaming')).toBe('text');
      expect(console.error).toHaveBeenCalledWith(expect.any(String), refusal);

      store.mockRestore();
      await reopen();
      expect(warnings).toEqual([]);
      expect(files()).toEqual(kept);
    },
  );

  it('does not restore a changed copy even when the original is absent', async () => {
    await stopHalfway('a.md', 'A.md');
    folder.put('.a.md.renaming', 'later');
    folder.root.delete('a.md');
    await reopen();
    expect(files()).not.toContain('a.md');
    expect(folder.text('.a.md.renaming')).toBe('later');
  });

  it('does not replay a repair in the replacement of a Recent folder', async () => {
    await stopHalfway('a.md', 'A.md');
    const [{ id }] = await instance.getRecentProjects();
    await instance.closeStore('picked-folders');
    const other = new TestFolder('course');
    other.put('.rapid-git/HEAD', 'ref: refs/heads/main\n');
    other.put('.rapid-git/config', '[core]\n\trepositoryformatversion = 0\n');
    other.put('a.md', '');
    other.put('.a.md.renaming', 'unrelated');
    pick(other);
    await instance.locateLocalRepo(id, async () => true);
    const replacement = (await instance.getRecentProjects()).find(
      (recent) => recent.id !== id,
    );
    expect(mockSaved.has(`temporary-names/${replacement?.id}`)).toBe(false);
    await instance.openLocalRepo(replacement?.id);
    expect(other.text('a.md')).toBe('');
    expect(other.text('.a.md.renaming')).toBe('unrelated');

    // The old folder stays listed, because only its record can repair it.
    folder.root.delete('a.md');
    await instance.closeStore('picked-folders');
    await instance.openLocalRepo(id);
    expect(folder.text('a.md')).toBe('text');
  });

  describe('in a full list', () => {
    let id: string;
    const listed = async () =>
      (await instance.getRecentProjects()).map(({ name }) => name);
    /** Stands for an unfinished rename whose folder is not looked at again. */
    const leaveUnfinished = (recentId: string) =>
      mockSaved.set(`temporary-names/${recentId}`, ['a rename']);

    beforeEach(async () => {
      await stopHalfway('a.md', 'A.md');
      folder.root.delete('a.md');
      [{ id }] = await instance.getRecentProjects();
      const key = `courses/${id}`;
      const lastAccessed = '2026-01-01T00:00:00.000Z';
      mockSaved.set(key, { ...(mockSaved.get(key) as object), lastAccessed });
      for (let n = 1; n <= 9; n++) await project(`other-${n}`);
    });

    it.each(['course', 'other-9'])(
      'keeps the repair of the oldest project when %s is replaced',
      async (name) => {
        const replaced = (await instance.getRecentProjects()).find(
          (recent) => recent.name === name,
        );
        // The oldest one has a record already, which its repair needs.
        if (replaced?.id !== id) leaveUnfinished(replaced?.id ?? '');
        await instance.closeStore('picked-folders');
        const other = new TestFolder('moved');
        other.put('.rapid-git/HEAD', 'ref: refs/heads/main\n');
        other.put(
          '.rapid-git/config',
          '[core]\n\trepositoryformatversion = 0\n',
        );
        pick(other);
        await instance.locateLocalRepo(replaced?.id ?? '', async () => true);

        const names = await listed();
        expect(names).toHaveLength(10);
        expect(names).toEqual(
          expect.arrayContaining(['course', name, 'moved']),
        );
        expect(names).not.toContain('other-1');

        await instance.closeStore('picked-folders');
        instance = new GitFS(false);
        await instance.openLocalRepo(id);
        expect(folder.text('a.md')).toBe('text');
      },
    );

    it('keeps one more when every older project has an unfinished rename', async () => {
      for (const recent of await instance.getRecentProjects())
        leaveUnfinished(recent.id);
      await project('new');
      expect(await listed()).toHaveLength(11);
      expect(await listed()).toContain('new');
    });
  });

  it('leaves the files alone when the saved folder is invalid', async () => {
    await stopHalfway('a.md', 'A.md');
    const [{ id }] = await instance.getRecentProjects();
    const key = `temporary-names/${id}`;
    const [record] = mockSaved.get(key) as object[];
    mockSaved.set(key, [{ ...record, folder: {} }]);
    await reopen();
    expect(folder.text('.a.md.renaming')).toBe('text');
    expect(folder.text('a.md')).toBe('text');
    expect(mockSaved.has(key)).toBe(false);
  });

  it('is told from a file of the author by its record alone', async () => {
    folder.put('.a.md.renaming', 'text');
    await reopen();
    expect(folder.text('.a.md.renaming')).toBe('text');
  });

  it.each([
    ['a.md', 'A.md', '.a.md.renaming', 'A.md'],
    ['media', 'Media', '.media.renaming/a.svg', 'Media/a.svg'],
  ])(
    'of %s goes, and not the new name, once its slow removal ends',
    async (path, newName, copy, renamed) => {
      jest.useFakeTimers();
      jest.spyOn(console, 'warn').mockImplementation(() => undefined);
      try {
        const removal = folder.pause('removeEntry', copy);
        const renaming = ending(instance.renameFileOrFolder(r, path, newName));
        await removal.started;
        await jest.advanceTimersByTimeAsync(61_000);
        expect(await renaming).toMatchObject({
          name: 'StalledMoveError',
          message: expect.stringContaining(`"${newName}" is complete`),
        });
        removal.resume();
        await jest.runAllTimersAsync();
        expect(files()).toContain(renamed);
        expect(files()).not.toContain(copy);
      } finally {
        jest.useRealTimers();
      }
    },
  );

  describe.each([
    ['a.md', 'A.md', 'a.md'],
    ['media', 'Media', 'media/a.svg'],
    ['media', 'Media', 'media'],
  ])(
    'when the rename of %s to %s stops at the removal of %s',
    (path, newName, at) => {
      let answer: () => void;
      beforeEach(async () => {
        jest.useFakeTimers();
        jest.spyOn(console, 'warn').mockImplementation(() => undefined);
        const waiting = new Promise<void>((resolve) => (answer = resolve));
        folder.afterRemove = (removed) =>
          removed === at ? waiting : undefined;
        const renaming = ending(instance.renameFileOrFolder(r, path, newName));
        await jest.advanceTimersByTimeAsync(61_000);
        expect(await renaming).toMatchObject({
          name: 'StalledMoveError',
          message: expect.stringContaining('.renaming" is complete'),
        });
      });
      afterEach(() => jest.useRealTimers());

      it('is put back once the browser answers', async () => {
        answer();
        await jest.runAllTimersAsync();
        expect(files().sort()).toEqual(['a.md', 'media/a.svg']);
        expect(folder.text('a.md')).toBe('text');
        expect(folder.text('media/a.svg')).toBe('image');
      });

      it('is put back when the project is opened again without an answer', async () => {
        instance = new GitFS(false);
        r = await open(folder);
        expect(files().sort()).toEqual(['a.md', 'media/a.svg']);
        expect(folder.text('a.md')).toBe('text');
        expect(folder.text('media/a.svg')).toBe('image');
        answer();
        await jest.runAllTimersAsync();
        expect(files().sort()).toEqual(['a.md', 'media/a.svg']);
      });
    },
  );

  describe.each([
    ['tells case apart', false],
    ['ignores case', true],
  ])('on a disk that %s', (_, ignoresCase) => {
    beforeEach(async () => {
      folder = new TestFolder('course', ignoresCase);
      folder.put('.rapid-git/HEAD', 'ref: refs/heads/main\n');
      folder.put('.rapid-git/config', '[core]\n');
      folder.put('a.md', 'text');
      folder.put('media/a.svg', 'image');
      folder.put('media/b.svg', 'image of b');
      r = await open(folder);
      jest.useFakeTimers();
      jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    });
    afterEach(() => jest.useRealTimers());

    it.each([
      ['a.md', 'A.md', 'a.md'],
      ['media', 'Media', 'media/a.svg'],
      ['media', 'Media', 'media/b.svg'],
      ['media', 'Media', 'media'],
    ])(
      'keeps the text of %s, renamed to %s, when the old page removes %s after the project was opened again',
      async (path, newName, at) => {
        const removal = folder.pause('removeEntry', at);
        const renaming = ending(instance.renameFileOrFolder(r, path, newName));
        await removal.started;
        await jest.advanceTimersByTimeAsync(61_000);
        const error = await renaming;

        const openAgain = async () => {
          instance = new GitFS(false);
          r = await open(folder);
        };
        await openAgain();
        // The browser carries out what the closed tab asked for.
        removal.resume();
        await jest.advanceTimersByTimeAsync(0);
        await openAgain();
        expect(folder.text('a.md')).toBe('text');
        expect(folder.text('media/a.svg')).toBe('image');
        expect(folder.text('media/b.svg')).toBe('image of b');
        expect(error).toMatchObject({
          message: expect.stringContaining('gets its old name back'),
        });
      },
    );
  });
});

it('keeps links and executables of a clone when they are edited', async () => {
  const parent = new TestFolder('courses');
  pick(parent);
  const author = { name: 'Author', email: 'author@example.com' };
  const repoAt = (dir: string) => ({
    fs: instance.getFs(),
    dir,
    gitdir: `${dir}/.rapid-git`,
  });
  const r = await instance.createRepoInDir('course', async (place) => {
    await new GitOperations(instance).initGitRepo(place);
    const repo = repoAt(getRepoPath(place));
    for (const [filepath, mode] of [
      ['link', 0o120000],
      ['run.sh', 0o100755],
    ] as const) {
      const blob = new TextEncoder().encode(filepath);
      const oid = await git.writeBlob({ ...repo, blob });
      await git.updateIndex({ ...repo, filepath, oid, mode, add: true });
    }
    await git.commit({ ...repo, message: 'First', author });
    await git.checkout({ ...repo, force: true });
  });

  const operations = new GitOperations(instance);
  await instance.updateFile(r, 'run.sh', 'changed');
  await operations.gitAddAllModified(r, await operations.gitRepoStatus(r));
  await operations.gitCommit(r, 'Second', author.email, author.name);

  const modes = await git.walk({
    ...repoAt(getRepoPath(r)),
    trees: [git.TREE({ ref: 'HEAD' })],
    map: async (path, [entry]) =>
      entry && (await entry.type()) === 'blob'
        ? [path, (await entry.mode()).toString(8)]
        : undefined,
  });
  expect(modes).toEqual([
    ['link', '120000'],
    ['run.sh', '100755'],
  ]);
});

describe('a clone that fails', () => {
  const failingHttp = {
    request: async () => {
      throw new Error('The server is down.');
    },
  };
  const clone = (parent: TestFolder, http: typeof httpPlugin = failingHttp) => {
    pick(parent);
    return instance.createRepoInDir('course', async ({ folderKey }) => {
      await new GitOperations(instance, http).cloneRepo(
        'course',
        fsType.localFileSystem,
        'https://example.com/course.git',
        'work',
        '',
        '',
        false,
        folderKey,
      );
    });
  };

  it.each(['NotReadableError', 'NotAllowedError'])(
    'removes nothing when the browser cannot tell what is there: %s',
    async (name) => {
      const parent = new TestFolder('courses');
      parent.put('course/my-work.md', 'text');
      let isRefused = false;
      parent.before = (call, path) => {
        if (isRefused || call !== 'getFileHandle' || path !== 'course') return;
        isRefused = true;
        throw new DOMException('Refused', name);
      };
      await expect(clone(parent)).rejects.toThrow();
      expect(parent.files()).toEqual(['course/my-work.md']);
    },
  );

  it('keeps new files in the Git folder and names the remaining project', async () => {
    const parent = new TestFolder('projects');
    const request = async () => {
      parent.put('course/.rapid-git/notes', 'Original');
      throw new Error('Offline');
    };
    await expect(clone(parent, { request })).rejects.toThrow(/Offline.*course/);
    expect(parent.text('course/.rapid-git/notes')).toBe('Original');
  });

  it('refuses a clone when the parent cannot be listed', async () => {
    const parent = new TestFolder('projects');
    parent.beforeRead = (call, path) => {
      if (call === 'keys' && !path)
        throw new DOMException('Unreadable', 'NotReadableError');
    };
    await expect(clone(parent)).rejects.toThrow(/read/i);
    expect(parent.root.size).toBe(0);
  });

  it.each(['network', 'sign-in'])(
    'can clone with the same name after a %s failure',
    async (reason) => {
      const parent = new TestFolder('projects');
      const denied: typeof httpPlugin = {
        request: async ({ url }) => ({
          url,
          statusCode: 401,
          statusMessage: 'Unauthorized',
          headers: {},
        }),
      };
      await expect(
        clone(parent, reason === 'network' ? failingHttp : denied),
      ).rejects.toThrow();
      const request = async () => ({
        url: 'https://example.com/course.git',
        statusCode: 200,
        statusMessage: 'OK',
        headers: {
          'content-type': 'application/x-git-upload-pack-advertisement',
        },
        body: (async function* () {
          yield new TextEncoder().encode(
            '001e# service=git-upload-pack\n00000000',
          );
        })(),
      });
      await clone(parent, { request });
      expect(parent.text('course/.rapid-git/config')).toContain(
        'example.com/course.git',
      );
    },
  );

  it('removes what it made', async () => {
    const parent = new TestFolder('courses');
    await expect(clone(parent)).rejects.toThrow('The server is down.');
    expect([...parent.root.keys()]).toEqual([]);
  });

  it('keeps what another program put in its folder', async () => {
    const parent = new TestFolder('courses');
    const request = async () => {
      parent.put('course/notes.md', 'text');
      throw new Error('The server is down.');
    };
    await expect(clone(parent, { request })).rejects.toThrow('server');
    expect(parent.files()).toEqual(['course/notes.md']);
  });
});

describe('files that a save is still writing', () => {
  let folder: TestFolder;
  let r: RepoAccessObject;
  let operations: GitOperations;
  const repo = () => {
    const dir = getRepoPath(r);
    return { fs: instance.getFs(), dir, gitdir: `${dir}/.rapid-git` };
  };
  /** Adds a file to Git as another Git client does. */
  const track = (filepath: string) => git.add({ ...repo(), filepath });
  const commitAll = async () => {
    const changes = await operations.gitRepoStatus(r);
    await operations.gitAddAllModified(r, changes);
    await operations.gitCommit(r, 'Change', 'author@example.com', 'Author');
  };
  const committed = () => git.listFiles({ ...repo(), ref: 'HEAD' });
  const names = async (path = getRepoPath(r)) => {
    const list = (nodes: FolderStruct[]): string[] =>
      nodes.flatMap(({ id, children }) => [id, ...list(children ?? [])]);
    return list(await instance.getFolderStructure(path, ''));
  };

  beforeEach(async () => {
    const parent = new TestFolder('courses');
    pick(parent);
    operations = new GitOperations(instance);
    r = await instance.createRepoInDir('course', async (place) =>
      operations.initGitRepo(place),
    );
    folder = parent;
    folder.put('course/lesson/a.md', 'text');
    folder.put('course/lesson/a.md.crswap', 'part');
    folder.put(`course/lesson/.rc5-tmp-a.md-${'0a'.repeat(16)}`, 'part');
  });

  it('are in no tree, archive, copy or Git status', async () => {
    expect(await names()).toEqual(['lesson', 'lesson/a.md']);
    expect(await operations.gitRepoStatus(r)).toEqual([
      { name: 'lesson/a.md', status: 'untracked' },
    ]);

    const zip = new JSZip();
    await instance.getFolderStructure(getRepoPath(r), '', false, zip);
    expect(Object.keys(zip.files)).toEqual(['lesson/', 'lesson/a.md']);

    await instance.fs.promises.mkdir(`${getRepoPath(r)}/other`);
    await instance.copyToDir(r, 'lesson', 'other');
    expect(folder.files()).toContain('course/other/lesson/a.md');
    expect(folder.files()).not.toContain('course/other/lesson/a.md.crswap');

    // The browser or its author still owns them, so none is removed.
    expect(folder.text('course/lesson/a.md.crswap')).toBe('part');
  });

  it('are no reason to remove a file that came into a paste that failed', async () => {
    folder.put('course/lesson/b.md', 'more text');
    await instance.fs.promises.mkdir(`${getRepoPath(r)}/other`);
    folder.before = (call, path) => {
      if (call !== 'createWritable' || path !== 'course/other/lesson/b.md')
        return;
      folder.put('course/other/lesson/work.md', 'of another program');
      throw new DOMException('Refused', 'NoModificationAllowedError');
    };

    await expect(instance.copyToDir(r, 'lesson', 'other')).rejects.toThrow(
      'a part of the copy is left in "other/lesson"',
    );
    expect(
      folder.files().filter((file) => file.startsWith('course/other')),
    ).toEqual(['course/other/lesson/work.md']);
    expect(folder.text('course/other/lesson/work.md')).toBe(
      'of another program',
    );
  });

  it('are told from a file of the author with a similar name', async () => {
    folder.put('course/lesson/.rc5-tmp-notes', 'of the author');
    expect(await names()).toContain('lesson/.rc5-tmp-notes');
    expect(await operations.gitRepoStatus(r)).toContainEqual({
      name: 'lesson/.rc5-tmp-notes',
      status: 'untracked',
    });
  });

  it('are shown once they were committed', async () => {
    await track('lesson/a.md.crswap');
    expect(await names()).toEqual([
      'lesson',
      'lesson/a.md',
      'lesson/a.md.crswap',
    ]);
    expect(await operations.gitRepoStatus(r)).toContainEqual({
      name: 'lesson/a.md.crswap',
      status: expect.stringContaining('added'),
    });
  });

  describe('when the Git index cannot be read', () => {
    beforeEach(() => folder.put('course/.rapid-git/index', 'damaged'));

    it('do not hide the other files', async () => {
      expect(await names()).toContain('lesson/a.md');
    });

    it('do not hide the courses of a folder that is picked again', async () => {
      folder.put('course/safety/RC5.yaml', YAML.stringify(defaultCourseData));
      folder.put('course/safety/RC5.yaml.crswap', 'part');
      expect(await findAllCourses({ r, fsInstance: instance })).toEqual([
        { basePath: 'safety', courseTitle: defaultCourseData.courseTitle },
      ]);
    });

    it('stop an archive that could miss a file of the author', async () => {
      await expect(
        instance.generateZip(getRepoPath(r), 'course'),
      ).rejects.toThrow('archive');
      folder.root.delete('course');
      folder.put('course/lesson/a.md', 'text');
      folder.put('course/.rapid-git/index', 'damaged');
      const zip = await instance.generateZip(getRepoPath(r), 'course');
      expect(Object.keys(zip.files)).toContain('course/lesson/a.md');
    });
  });

  it('stay in the history when their folder is moved', async () => {
    folder.put('course/lesson/author.crswap', 'of the author');
    await track('lesson/author.crswap');
    await commitAll();
    await instance.renameFileOrFolder(r, 'lesson', 'renamed');
    await commitAll();
    expect(await committed()).toEqual([
      'renamed/a.md',
      'renamed/author.crswap',
    ]);
  });

  it('stay in the history when they are moved alone', async () => {
    folder.put('course/lesson/author.crswap', 'of the author');
    await track('lesson/author.crswap');
    await commitAll();
    const root = getRepoPath(r).slice(1);
    await instance.mvFile(root, 'lesson/author.crswap', 'other/author.crswap');
    await commitAll();
    expect(await committed()).toEqual(['lesson/a.md', 'other/author.crswap']);
  });

  it('keep their place in Git when the move of their folder fails', async () => {
    folder.put('course/lesson/author.crswap', 'of the author');
    await track('lesson/author.crswap');
    await commitAll();
    folder.before = (call, path) => {
      if (call === 'removeEntry' && path === 'course/lesson/a.md')
        throw new DOMException('Refused', 'NoModificationAllowedError');
    };
    await expect(
      instance.renameFileOrFolder(r, 'lesson', 'renamed'),
    ).rejects.toThrow();
    expect(await operations.gitRepoStatus(r)).toEqual([]);
  });

  it('are staged only once they belong to the project', async () => {
    await expect(
      operations.gitStageFile(r, 'lesson/a.md.crswap'),
    ).rejects.toThrow(hiddenName('lesson/a.md.crswap'));
    await commitAll();
    expect(await committed()).toEqual(['lesson/a.md']);
  });

  it('are not offered as media, and not taken as an upload', async () => {
    expect(await instance.listDirectoryFiles(r, 'lesson')).toEqual(['a.md']);
    await expect(
      instance.createFile(r, 'lesson/b.png.crswap', 'image'),
    ).rejects.toThrow(hiddenName('lesson/b.png.crswap'));
    expect(folder.files()).not.toContain('course/lesson/b.png.crswap');
  });

  const hiddenName = (path: string) =>
    path +
    ' has a name the app uses for temporary files. Rename it and try again.';

  it('stop an import before creating the first directory', async () => {
    const zip = new JSZip();
    const course = zip.folder(COMPILED_COURSE_PREFIX + '/original');
    course?.file(
      'RC5.yaml',
      YAML.stringify({ ...defaultCourseData, rc5Version: '0.0.1' }),
    );
    course?.file('lesson/author.crswap', 'of the author');
    const before = folder.files();
    await expect(
      instance.importCmi5CourseZip(zip, r, {
        folder: 'safety',
        title: 'safety',
        id: 'https://example.com/safety',
        description: '',
      }),
    ).rejects.toThrow(hiddenName('safety/lesson/author.crswap'));
    expect(folder.files()).toEqual(before);
    expect(await instance.dirExists(getRepoPath(r) + '/safety')).toBe(false);
  });

  it('stop an import of a slide text before creating the first directory', async () => {
    const zip = new JSZip();
    const slide = {
      slideTitle: 'Author',
      filepath: 'lesson/author.crswap',
      content: 'of the author',
    };
    const lesson = { auName: 'Lesson', dirPath: 'lesson', slides: [slide] };
    zip.file(
      COMPILED_COURSE_PREFIX + '/RC5.yaml',
      YAML.stringify({
        ...defaultCourseData,
        rc5Version: '0.0.1',
        blocks: [{ blockName: 'Safety', aus: [lesson] }],
      }),
    );
    const onFolderMade = jest.fn();
    await expect(
      instance.importCmi5CourseZip(
        zip,
        r,
        {
          folder: 'safety',
          title: 'safety',
          id: 'https://example.com/safety',
          description: '',
        },
        onFolderMade,
      ),
    ).rejects.toThrow(hiddenName('safety/lesson/author.crswap'));
    expect(onFolderMade).not.toHaveBeenCalled();
    expect(await instance.dirExists(getRepoPath(r) + '/safety')).toBe(false);
  });

  it.each(['lesson', 'lesson/a.md.crswap'])(
    'refuse an invisible copy of %s before creating anything',
    async (source) => {
      await track('lesson/a.md.crswap');
      await commitAll();
      const dest = source === 'lesson' ? 'other/lesson' : 'other';
      await expect(instance.copyToDir(r, source, 'other')).rejects.toThrow(
        hiddenName(dest + '/a.md.crswap'),
      );
      expect(await instance.dirExists(getRepoPath(r) + '/other')).toBe(false);
      expect(folder.text('course/lesson/a.md.crswap')).toBe('part');
    },
  );

  it('do not hide a directory or prevent giving it the name of a swap file', async () => {
    folder.put('course/box.crswap/item.txt', 'mine');
    const zip = await instance.generateZip(getRepoPath(r), 'course');
    expect(await zip.file('course/box.crswap/item.txt')?.async('string')).toBe(
      'mine',
    );
    await instance.renameFileOrFolder(r, 'box.crswap', 'files.crswap');
    expect(await names()).toContain('files.crswap/item.txt');
  });

  it('keep committed files visible after removing the staging entry', async () => {
    await track('lesson/a.md.crswap');
    await commitAll();
    await git.remove({ ...repo(), filepath: 'lesson/a.md.crswap' });
    expect(await names()).toContain('lesson/a.md.crswap');
    await instance.createFile(r, 'lesson/a.md.crswap', 'edited');
    expect(folder.text('course/lesson/a.md.crswap')).toBe('edited');
  });

  it.each(['readable', 'damaged', 'damaged during copy'])(
    'checks the compiled player archive with the index %s',
    async (state) => {
      const build = '/build-' + state;
      const fs = instance.fs.promises;
      await fs.mkdir(build, { recursive: true });
      for (const name of ['index.html', 'cfg.json', 'favicon.ico'])
        await fs.writeFile(build + '/' + name, 'content');
      folder.put('course/c/RC5.yaml', YAML.stringify(courseWithLessons()));
      folder.put('course/c/one/a.md', 'slide');
      folder.put('course/c/two/a.md', 'second');
      folder.put('course/c/one/Assets/media.crswap', 'swap');
      folder.put('course/c/one/Assets/author.crswap', 'mine');
      await track('c/one/Assets/author.crswap');
      const damage = () => folder.put('course/.rapid-git/index', 'damaged');
      if (state === 'damaged') damage();
      let visits = 0;
      folder.beforeRead = (call, path) => {
        if (
          state === 'damaged during copy' &&
          call === 'keys' &&
          path === 'course/c/one/Assets' &&
          ++visits === 2
        )
          damage();
      };
      const result = instance.buildCmi5CourseBlob(r, 'c', build);
      if (state !== 'readable') {
        await expect(result).rejects.toThrow('No archive was made');
        return;
      }
      const archive = await JSZip.loadAsync(await result);
      const prefix = COMPILED_COURSE_PREFIX + '/c/one/Assets/';
      expect(archive.file(prefix + 'media.crswap')).toBeNull();
      expect(
        await archive.file(prefix + 'author.crswap')?.async('string'),
      ).toBe('mine');
    },
  );

  it('give their names to no file of the author', async () => {
    await expect(
      instance.renameFileOrFolder(r, 'lesson/a.md', 'b.crswap'),
    ).rejects.toThrow(hiddenName('lesson/b.crswap'));
    expect(folder.text('course/lesson/a.md')).toBe('text');
    // A file that has such a name already can still be saved.
    await track('lesson/a.md.crswap');
    await instance.createFile(r, 'lesson/a.md.crswap', 'new');
    expect(folder.text('course/lesson/a.md.crswap')).toBe('new');
  });

  it('leave no file out of an archive without saying so', async () => {
    folder.beforeRead = (call, path) => {
      if (call === 'getFile' && path === 'course/lesson/a.md')
        throw new DOMException('Refused', 'NotReadableError');
    };
    await expect(
      instance.generateZip(getRepoPath(r), 'course'),
    ).rejects.toThrow('"lesson/a.md"');
  });

  it('go along with a folder that is moved', async () => {
    await instance.renameFileOrFolder(r, 'lesson', 'renamed');
    expect(folder.text('course/renamed/a.md.crswap')).toBe('part');
    expect(folder.files()).not.toContain('course/lesson/a.md.crswap');
  });
});

describe('a file that is saved while it is moved', () => {
  let folder: TestFolder;
  let r: RepoAccessObject;
  beforeEach(async () => {
    ({ folder, r } = await project());
    folder.put('lesson/a.md', 'text');
    folder.put('lesson/z.svg', 'image');
  });
  const inEditor = () => instance.createFile(r, 'lesson/a.md', 'newer');
  const elsewhere = async () => folder.put('lesson/a.md', 'newer');

  it.each([
    ['in the editor', inEditor],
    ['by another program', elsewhere],
  ])('stays with its folder, and is named: %s', async (_, save) => {
    const copying = folder.pause('close', 'other/z.svg');
    const moving = ending(instance.renameFileOrFolder(r, 'lesson', 'other'));
    await copying.started;
    await save();
    copying.resume();

    expect(await moving).toMatchObject({
      message: expect.stringContaining('"lesson/a.md"'),
    });
    expect(folder.text('lesson/a.md')).toBe('newer');
    expect(folder.text('other/z.svg')).toBe('image');
  });

  it('stays when its save ends right before the removal', async () => {
    const saving = folder.pause('close', 'lesson/a.md');
    const saved = inEditor();
    await saving.started;
    const copied = folder.pause('close', 'other/z.svg');
    const moving = ending(instance.renameFileOrFolder(r, 'lesson', 'other'));
    await copied.started;
    copied.resume();
    // The move now waits for the save of the first file that it removes.
    await new Promise((resolve) => setTimeout(resolve, 20));
    saving.resume();
    await saved;
    expect(await moving).toMatchObject({
      message: expect.stringContaining('"lesson/a.md"'),
    });
    expect(folder.text('lesson/a.md')).toBe('newer');
  });

  it('stays when only the file is renamed', async () => {
    const copying = folder.pause('close', 'lesson/b.md');
    const moving = ending(
      instance.renameFileOrFolder(r, 'lesson/a.md', 'b.md'),
    );
    await copying.started;
    await inEditor();
    copying.resume();
    expect(await moving).toMatchObject({
      message: expect.stringContaining('"lesson/a.md"'),
    });
    expect(folder.text('lesson/a.md')).toBe('newer');
  });

  it('stays in the new folder when the copying is refused', async () => {
    folder.before = async (call, path) => {
      if (call !== 'close' || path !== 'other/z.svg') return;
      await instance.createFile(r, 'other/a.md', 'newer');
      throw new DOMException('Refused', 'QuotaExceededError');
    };
    await expect(
      instance.renameFileOrFolder(r, 'lesson', 'other'),
    ).rejects.toThrow('"other/a.md"');
    expect(folder.text('other/a.md')).toBe('newer');
    expect(folder.text('lesson/a.md')).toBe('text');
    expect(folder.files()).not.toContain('other/z.svg');
  });

  it('stays in the new folder when the move is undone', async () => {
    let isRefused = false;
    folder.before = (call, path) => {
      if (call === 'removeEntry' && path === 'lesson') {
        isRefused = true;
        throw new DOMException('Refused', 'NoModificationAllowedError');
      }
      // The first file is back in its old folder by now.
      if (isRefused && call === 'close' && path === 'lesson/z.svg')
        folder.put('other/a.md', 'newer');
    };
    await expect(
      instance.renameFileOrFolder(r, 'lesson', 'other'),
    ).rejects.toThrow('"other/a.md"');
    expect(folder.text('other/a.md')).toBe('newer');
    expect(folder.text('lesson/a.md')).toBe('text');
    expect(folder.text('lesson/z.svg')).toBe('image');
  });
});

describe('a folder that stops answering', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => jest.useRealTimers());

  describe('while a lesson is moved', () => {
    let folder: TestFolder;
    let r: RepoAccessObject;
    let root: string;
    const own = () =>
      Object.fromEntries(
        folder
          .files()
          .filter((path) => !path.startsWith('.rapid'))
          .map((path) => [path, folder.text(path)]),
      );
    /** Lets the removal of a path reach the disk, and holds its answer back. */
    const answerLate = (path: string) => {
      let answer = () => undefined as void;
      const waiting = new Promise<void>((resolve) => (answer = resolve));
      folder.afterRemove = (removed) =>
        removed === path ? waiting : undefined;
      return answer;
    };
    const move = () => ending(instance.mvFile(root, 'lesson', 'other'));

    beforeEach(async () => {
      folder = new TestFolder();
      folder.put('.rapid-git/HEAD', 'ref: refs/heads/main\n');
      folder.put('.rapid-git/config', '[core]\n');
      folder.put('lesson/a.md', 'text');
      folder.put('lesson/images/b.svg', 'image');
      r = await open(folder);
      root = getRepoPath(r).slice(1);
    });

    it('ends with the new folder that the author was told to keep', async () => {
      const removal = folder.pause('removeEntry', 'lesson/images/b.svg');
      const moving = move();
      await removal.started;
      await jest.advanceTimersByTimeAsync(61_000);
      expect(await moving).toMatchObject({
        name: 'StalledMoveError',
        message: expect.stringContaining('"other" is complete'),
      });
      const moved = { 'other/a.md': 'text', 'other/images/b.svg': 'image' };
      expect(own()).toMatchObject(moved);

      removal.resume();
      await jest.runAllTimersAsync();
      expect(own()).toEqual(moved);
      expect([...folder.root.keys()]).not.toContain('lesson');
    });

    it('keeps what is saved in the new folder before the late answer', async () => {
      const answer = answerLate('lesson');
      const moving = move();
      await jest.advanceTimersByTimeAsync(61_000);
      expect(await moving).toMatchObject({ name: 'StalledMoveError' });
      await instance.createFile(r, 'other/a.md', 'newer');

      answer();
      await jest.runAllTimersAsync();
      expect(own()).toEqual({
        'other/a.md': 'newer',
        'other/images/b.svg': 'image',
      });
    });

    it('keeps a file that is not the same as its copy, and names it', async () => {
      const onTrouble = jest.fn();
      const stop = instance.onFolderTrouble(onTrouble);
      const removal = folder.pause('removeEntry', 'lesson/a.md');
      const moving = move();
      await removal.started;
      await jest.advanceTimersByTimeAsync(61_000);
      await moving;
      await expect(
        instance.createFile(r, 'lesson/images/b.svg', 'newer'),
      ).rejects.toMatchObject({ name: 'StalledWriteError' });
      await instance.createFile(r, 'other/images/b.svg', 'newer');

      removal.resume();
      await jest.runAllTimersAsync();
      expect(own()).toEqual({
        'lesson/images/b.svg': 'image',
        'other/a.md': 'text',
        'other/images/b.svg': 'newer',
      });
      expect(onTrouble).toHaveBeenLastCalledWith(
        expect.objectContaining({
          message: expect.stringContaining('"lesson/images/b.svg"'),
        }),
        getRepoPath(r),
      );
      stop();
    });

    it('stays whole when the project is opened again without an answer', async () => {
      const removal = folder.pause('removeEntry', 'lesson/images/b.svg');
      const moving = move();
      await jest.advanceTimersByTimeAsync(61_000);
      await moving;

      // A new page knows nothing of the move.
      instance = new GitFS(false);
      const reopened = await open(folder);
      await jest.runAllTimersAsync();
      expect(own()).toEqual({
        'lesson/images/b.svg': 'image',
        'other/a.md': 'text',
        'other/images/b.svg': 'image',
      });
      await instance.createFile(reopened, 'other/a.md', 'newer');
      await instance.deleteDir(reopened, 'lesson');
      const moved = { 'other/a.md': 'newer', 'other/images/b.svg': 'image' };
      expect(own()).toEqual(moved);

      // The browser can still remove what it was asked to.
      removal.resume();
      await jest.runAllTimersAsync();
      expect(own()).toEqual(moved);
    });

    it('keeps what is saved in the new folder while the copying stalls', async () => {
      const onTrouble = jest.fn();
      const stop = instance.onFolderTrouble(onTrouble);
      const copying = folder.pause('close', 'other/images/b.svg');
      const moving = move();
      await copying.started;
      await instance.createFile(r, 'other/a.md', 'newer');
      await jest.advanceTimersByTimeAsync(61_000);
      expect(await moving).toMatchObject({
        name: 'StalledMoveError',
        message: expect.stringContaining('"lesson" is complete'),
      });

      copying.resume();
      await jest.runAllTimersAsync();
      expect(own()).toEqual({
        'lesson/a.md': 'text',
        'lesson/images/b.svg': 'image',
        'other/a.md': 'newer',
      });
      expect(onTrouble).toHaveBeenLastCalledWith(
        expect.objectContaining({
          message: expect.stringContaining('"other/a.md"'),
        }),
        getRepoPath(r),
      );
      stop();
    });

    it('ends in the old folder when the way back is slow', async () => {
      const removal = folder.pause('removeEntry', 'other/a.md');
      const { before } = folder;
      folder.before = (call, path) => {
        if (call === 'removeEntry' && path === 'lesson')
          throw new DOMException('Refused', 'NoModificationAllowedError');
        return before(call, path);
      };
      const moving = move();
      await jest.advanceTimersByTimeAsync(61_000);
      expect(await moving).toMatchObject({
        message: expect.stringContaining('"lesson" is complete'),
      });
      removal.resume();
      await jest.runAllTimersAsync();
      expect(own()).toEqual({
        'lesson/a.md': 'text',
        'lesson/images/b.svg': 'image',
      });
    });

    it.each([
      ['was moved on', () => instance.mvFile(root, 'other', 'third')],
      ['was deleted', () => instance.deleteDir(r, 'other')],
    ])('says nothing untrue about a new folder that %s', async (_, change) => {
      const onTrouble = jest.fn();
      const stop = instance.onFolderTrouble(onTrouble);
      const removal = folder.pause('removeEntry', 'lesson/a.md');
      const moving = move();
      await removal.started;
      await jest.advanceTimersByTimeAsync(61_000);
      await moving;
      await change();
      removal.resume();
      await jest.runAllTimersAsync();
      expect(own()['lesson/images/b.svg']).toBe('image');
      expect(onTrouble).toHaveBeenLastCalledWith(
        expect.objectContaining({
          message:
            '"lesson/images/b.svg": kept, because "other" does not hold the same any more. Look for a newer version before you remove one.',
        }),
        getRepoPath(r),
      );
      stop();
    });

    it('is not moved again before the first move has ended', async () => {
      const removal = folder.pause('removeEntry', 'lesson/images/b.svg');
      const moving = move();
      await removal.started;
      await jest.advanceTimersByTimeAsync(61_000);
      await moving;
      const again = ending(instance.mvFile(root, 'lesson', 'third'));
      const inside = ending(
        instance.renameFileOrFolder(r, 'lesson/images', 'media'),
      );
      await jest.advanceTimersByTimeAsync(61_000);
      // A copy of what is left would not be complete.
      for (const error of [await again, await inside])
        expect(error).toMatchObject({
          name: 'StalledWriteError',
          message: expect.stringContaining('"lesson/images/b.svg"'),
        });
      expect([...folder.root.keys()]).not.toContain('third');

      removal.resume();
      await jest.runAllTimersAsync();
      expect(own()).toEqual({
        'other/a.md': 'text',
        'other/images/b.svg': 'image',
      });
    });

    it('leaves the course with the folder that is there', async () => {
      folder.put('course/lesson/a.md', 'text');
      const answer = answerLate('course/lesson');
      const slide = {
        ...defaultCourseData.blocks[0].aus[0].slides[0],
        slideTitle: 'a',
        filepath: 'course/lesson/a.md',
        content: 'text',
      };
      const au = {
        ...defaultCourseData.blocks[0].aus[0],
        auName: 'other',
        dirPath: 'course/lesson',
        slides: [slide],
      };
      const block = { ...defaultCourseData.blocks[0], aus: [au] };
      const run: Parameters<typeof updatePaths>[0] = {
        editor: {
          courseData: { ...defaultCourseData, blocks: [block] },
          courseOperations: {},
        },
        repo: root,
        fsInstance: instance,
        progress: { steps: [], changedFiles: [] },
      };
      const saving = ending(updatePaths(run));
      await jest.advanceTimersByTimeAsync(61_000);
      expect(await saving).toBeUndefined();
      // The save goes on, and reports this once the course names the new folder.
      expect(String(run.leftover)).toContain('"other" is complete');
      expect([au.dirPath, slide.filepath]).toEqual([
        'course/other',
        'course/other/a.md',
      ]);

      // The next save follows, before the browser answers and after it.
      await updatePaths(run);
      await instance.updateFile(r, slide.filepath, 'newer');
      answer();
      await jest.runAllTimersAsync();
      await updatePaths(run);
      expect(folder.text(slide.filepath)).toBe('newer');
      expect(folder.files()).not.toContain('course/lesson/a.md');
    });
  });

  it('gives Git the time that a large file needs', async () => {
    const { folder, r } = await project();
    folder.put('video.mp4', new Uint8Array(9 * 1024 * 1024));
    // Three parts take longer than a folder may stay silent.
    folder.beforeRead = (call, path) =>
      call === 'part' && path === 'video.mp4'
        ? new Promise((resolve) => setTimeout(resolve, 40_000))
        : undefined;
    const reading = ending(
      instance.getFs().promises.readFile(`${getRepoPath(r)}/video.mp4`),
    );
    await jest.advanceTimersByTimeAsync(121_000);
    expect(await reading).toBeUndefined();
  });

  it('refuses the newer text of a file until its older write has ended', async () => {
    const { folder, r } = await project();
    const lookup = folder.pause('getFileHandle', 'a.md');
    const saving = ending(instance.createFile(r, 'a.md', 'older'));
    await lookup.started;
    await jest.advanceTimersByTimeAsync(61_000);
    expect(await saving).toMatchObject({ name: 'StalledWriteError' });

    const reopened = await open(folder);
    expect(reopened).toEqual(r);
    await expect(
      instance.createFile(reopened, 'a.md', 'newer'),
    ).rejects.toMatchObject({ name: 'StalledWriteError' });

    lookup.resume();
    await jest.runAllTimersAsync();
    await instance.createFile(reopened, 'a.md', 'newer');
    await jest.runAllTimersAsync();
    expect(folder.text('a.md')).toBe('newer');
  });

  it('opens nothing that may be the folder of a write that has not ended', async () => {
    const { folder, r } = await project();
    const closing = folder.pause('close', 'a.md');
    const saving = ending(instance.createFile(r, 'a.md', 'older'));
    await closing.started;
    await jest.advanceTimersByTimeAsync(61_000);
    await saving;

    const other = new TestFolder('course');
    other.put('.rapid-git/HEAD', 'ref: refs/heads/main\n');
    other.put('.rapid-git/config', '[core]\n');
    folder.isSilent = true;
    const opening = ending(open(other));
    await jest.advanceTimersByTimeAsync(10_000);
    expect(await opening).toMatchObject({
      name: 'FolderUnavailableError',
      reason: 'busy',
    });

    folder.isSilent = false;
    closing.resume();
    await jest.runAllTimersAsync();
    await open(other);
  });

  it('opens no project in a folder that a stopped clone still writes', async () => {
    // Without another open project, the lock alone would make it wait.
    await project('other');
    const parent = new TestFolder('courses');
    pick(parent);
    const writing = parent.pause('close', 'course/a.md');
    const cloning = ending(
      instance.createRepoInDir('course', async (place) => {
        await new GitOperations(instance).initGitRepo(place, 'work');
        await instance.createFile(place, 'a.md', 'older');
      }),
    );
    await writing.started;
    await jest.advanceTimersByTimeAsync(61_000);
    expect(await cloning).toMatchObject({
      name: 'StalledWriteError',
      folderName: 'course',
    });

    window.showDirectoryPicker = async () => parent.handle('course');
    await expect(instance.openLocalRepo()).rejects.toMatchObject({
      reason: 'busy',
    });
    writing.resume();
    await jest.runAllTimersAsync();
    await instance.openLocalRepo();
  });

  it.each([
    ['getDirectoryHandle', 'lesson'],
    ['getFileHandle', 'lesson/a.md'],
  ] as const)(
    'does not wait for ever when %s of %s hangs',
    async (call, path) => {
      const { folder, r } = await project();
      folder.put('lesson/a.md', 'text');
      let answer = () => undefined as void;
      const waiting = new Promise<void>((resolve) => (answer = resolve));
      folder.before = (made, at) =>
        made === call && at === path ? waiting : undefined;
      const results = [
        instance.createFile(r, 'lesson/a.md', 'new'),
        instance.readFileContent(r, 'lesson/a.md'),
        instance.getFileContent(r, 'lesson/a.md'),
        instance.fileExists(r, 'lesson/a.md'),
        instance.getFolderStructure(getRepoPath(r), ''),
        instance.generateZip(getRepoPath(r), 'course'),
        getCourseDataInFs({ r, fsInstance: instance, coursePath: 'lesson' }),
        findAllCourses({ r, fsInstance: instance }),
      ].map(ending);
      await jest.advanceTimersByTimeAsync(200_000);
      for (const error of await Promise.all(results))
        expect(error).toMatchObject({
          name: expect.stringMatching(/^Stalled(Read|Write)Error$/),
        });
      // The save was given up, so it writes nothing after the answer either.
      answer();
      await jest.runAllTimersAsync();
      expect(folder.text('lesson/a.md')).toBe('text');
    },
  );
});

it('explains which folder to choose when the course has no Git project', async () => {
  const folder = new TestFolder('field');
  folder.put('field/RC5.yaml', 'courseTitle: Field');
  await expect(open(folder)).rejects.toThrow(
    'Choose a RapidCMI5 project folder that uses Git.',
  );
  expect(folder.files()).toEqual(['field/RC5.yaml']);
});
