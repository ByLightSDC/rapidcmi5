import * as git from 'isomorphic-git';
import { dirname } from 'path-browserify';
import YAML from 'yaml';
import { GitOperations } from '../git/gitOperations';
import { getRepoPath, GitFS } from '../storage/fileSystem';
import type { RepoAccessObject } from '../storage/repository';
import { UnfinishedProjectError } from '../storage/reserveRoot';
import { desktopProjects, desktopRoot } from '../storage/test/desktopProjects';
import { TestFolder } from '../storage/test/folderHandle';
import { createWebLocks, setWebLocks } from '../storage/test/webLocks';
import { repoNameInUseMessage } from './messages';
import { courseNotCreatedMessage } from './useCourseOperationsUtils';
import { type NewProject, writeNewProject } from './writeNewProject';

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
const originalApi = window.fsApi;

const project: NewProject = {
  name: 'harbor',
  branch: 'work',
  author: { name: 'Ada', email: 'ada@example.com' },
  remoteUrl: 'https://example.com/harbor.git',
  course: {
    name: 'Harbor Basics',
    id: 'https://example.com/harbor',
    description: 'Ships and tides',
    lessonName: 'Lesson 1',
  },
};
const courseFiles = [
  'harbor-basics/RC5.yaml',
  'harbor-basics/lesson-1/slide-1.md',
];

/** What another program can put in a project while it is made. */
const otherFiles = ['notes.txt', 'harbor-basics/draft.md'];

let instance: GitFS;
let steps: string[];

beforeEach(() => {
  steps = [];
  mockSaved.clear();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
});

const create = (
  changes: Partial<NewProject> = {},
  onStep: (step: string) => void = () => undefined,
) => {
  const wanted = { ...project, ...changes };
  let written: { stagingError?: unknown } = {};
  return instance
    .createRepoInDir(wanted.name, async (place) => {
      written = await writeNewProject(place, wanted, {
        fsInstance: instance,
        git: new GitOperations(instance),
        onStep: (step) => {
          steps.push(step);
          onStep(step);
        },
      });
    })
    .then((r) => ({ r, ...written }));
};

/** What Git and the course file say about a project that was made. */
async function facts(
  fs: Parameters<typeof git.log>[0]['fs'],
  r: RepoAccessObject,
  gitdir: string,
) {
  const repo = { fs, dir: getRepoPath(r), gitdir };
  const course = await instance.fs.promises.readFile(
    `${repo.dir}/${courseFiles[0]}`,
    { encoding: 'utf8' },
  );
  return {
    branch: await git.currentBranch({ ...repo, test: false }),
    author: [
      await git.getConfig({ ...repo, path: 'user.name' }),
      await git.getConfig({ ...repo, path: 'user.email' }),
    ],
    remotes: await git.listRemotes(repo),
    staged: await git.listFiles(repo),
    commits: await git.log(repo).then(
      ({ length }) => length,
      () => 0,
    ),
    course: YAML.parse(String(course)),
  };
}

const complete = {
  branch: 'work',
  author: ['Ada', 'ada@example.com'],
  remotes: [{ remote: 'origin', url: 'https://example.com/harbor.git' }],
  staged: courseFiles,
  commits: 0,
  course: {
    courseTitle: 'Harbor Basics',
    courseId: 'https://example.com/harbor',
    courseDescription: 'Ships and tides',
    gitBranch: 'work',
    remoteGitUrl: 'https://example.com/harbor.git',
    blocks: [{ aus: [{ auName: 'Lesson 1' }] }],
  },
};

describe('a new project in a picked folder', () => {
  let parent: TestFolder;

  beforeEach(() => {
    setWebLocks(createWebLocks());
    instance = new GitFS(false);
    parent = new TestFolder('projects');
    parent.put('other/notes.md', 'Original');
    window.showDirectoryPicker = async () => parent.handle();
  });

  afterEach(async () => {
    await instance.closeStore('picked-folders');
    window.showDirectoryPicker = originalPicker;
    setWebLocks(pageLocks);
  });

  /** Everything else in the chosen folder has to stay as it was. */
  const expectNothingMade = () => {
    expect([...parent.root.keys()]).toEqual(['other']);
    expect(parent.text('other/notes.md')).toBe('Original');
  };
  const refuse = (call: string, end: string, name = 'QuotaExceededError') => {
    parent.before = (made, path) => {
      if (made === call && path.endsWith(end))
        throw new DOMException('Refused', name);
    };
  };

  it('has a course with a slide, staged and not committed', async () => {
    const { r, stagingError } = await create();

    expect(stagingError).toBeUndefined();
    expect(steps).toEqual(['folder', 'course']);
    expect(
      await facts(instance.getFs(), r, `${getRepoPath(r)}/.rapid-git`),
    ).toMatchObject(complete);
    expect(parent.files()).toEqual(
      expect.arrayContaining(courseFiles.map((file) => `harbor/${file}`)),
    );
  });

  it('has no remote when none was given', async () => {
    const { r } = await create({ remoteUrl: undefined });
    const { remotes, course } = await facts(
      instance.getFs(),
      r,
      `${getRepoPath(r)}/.rapid-git`,
    );
    expect(remotes).toEqual([]);
    expect(course.remoteGitUrl).toBeUndefined();
  });

  it.each([
    ['a project', 'harbor/.rapid-git/HEAD'],
    ['a file', 'harbor'],
    ['a folder in other case', 'HARBOR/notes.md'],
  ])('leaves %s with its name as it was', async (_, path) => {
    parent.put(path, 'Original');
    const before = parent.files();

    await expect(create()).rejects.toThrow(repoNameInUseMessage);

    expect(parent.files()).toEqual(before);
    expect(parent.text(path)).toBe('Original');
    expect(steps).toEqual([]);
  });

  it('leaves an empty folder with its name as it was', async () => {
    parent.root.set('harbor', new Map());
    await expect(create()).rejects.toThrow(repoNameInUseMessage);
    expect(parent.files()).toEqual(['other/notes.md']);
    expect([...parent.root.keys()]).toEqual(['other', 'harbor']);
  });

  it.each([
    ['the Git folder', '/HEAD'],
    ['the settings', '/.rapid-git/config'],
    ['the course', '/RC5.yaml'],
    ['the slide', '/slide-1.md'],
  ])('leaves nothing when %s cannot be written', async (_, end) => {
    refuse('close', end);
    await expect(create()).rejects.not.toBeInstanceOf(UnfinishedProjectError);
    expectNothingMade();
    expect(await instance.getRecentProjects()).toEqual([]);
  });

  it('leaves nothing when its course cannot be read back', async () => {
    parent.beforeRead = async (_call, path) => {
      // Each file is also read while it is written, and that read has to work.
      const isWritten = parent.files().includes(`harbor/${courseFiles[1]}`);
      if (isWritten && path.endsWith('/RC5.yaml'))
        throw new DOMException('Refused', 'NotReadableError');
    };
    await expect(create()).rejects.toThrow(courseNotCreatedMessage);
    expectNothingMade();
  });

  // A file is looked for, made, opened, written and then closed.
  const moments: [string, string, boolean][] = [
    ['is looked for', 'getFileHandle', false],
    ['is made', 'getFileHandle', true],
    ['is opened', 'createWritable', false],
    ['is written', 'write', false],
  ];
  it.each(
    courseFiles.flatMap((file) =>
      moments.map(([when, call, makes]) => ({ file, when, call, makes })),
    ),
  )(
    'keeps a "$file" that another program writes while it $when',
    async ({ file, call, makes }) => {
      const path = `harbor/${file}`;
      parent.before = (made, at, isMade) => {
        if (made === call && at === path && isMade === makes)
          parent.put(path, 'Original');
      };
      const failure = await create().catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(UnfinishedProjectError);
      expect(failure).toMatchObject({
        folderName: 'harbor',
        cause: { code: 'EEXIST' },
      });
      expect(parent.files()).toEqual(['other/notes.md', path]);
      expect(parent.text(path)).toBe('Original');
      expect(await instance.getRecentProjects()).toEqual([]);
    },
  );

  it('keeps a file of another program that holds the same text', async () => {
    const path = `harbor/${courseFiles[1]}`;
    await create();
    const text = parent.text(path);
    parent.root.delete('harbor');
    parent.before = (made, at) => {
      if (made === 'write' && at === path) parent.put(path, text);
    };
    await expect(create()).rejects.toBeInstanceOf(UnfinishedProjectError);
    expect(parent.files()).toEqual(['other/notes.md', path]);
  });

  it('stages only its own files', async () => {
    const { r } = await create({}, (step) => {
      if (step !== 'course') return;
      for (const file of otherFiles) parent.put(`harbor/${file}`, 'Original');
    });
    const { staged } = await facts(
      instance.getFs(),
      r,
      `${getRepoPath(r)}/.rapid-git`,
    );
    expect(staged).toEqual(courseFiles);
    for (const file of otherFiles)
      expect(parent.text(`harbor/${file}`)).toBe('Original');
  });

  it('leaves nothing when its slide is gone before it is read back', async () => {
    const path = `harbor/${courseFiles[1]}`;
    parent.beforeRead = (call, at) => {
      if (call !== 'keys' || !path.startsWith(`${at}/`)) return;
      const lesson = parent.root.get('harbor');
      const course = lesson instanceof Map && lesson.get('harbor-basics');
      const folder = course instanceof Map && course.get('lesson-1');
      if (folder instanceof Map) folder.delete('slide-1.md');
    };
    await expect(create()).rejects.toMatchObject({ code: 'ENOENT' });
    expectNothingMade();
    expect(await instance.getRecentProjects()).toEqual([]);
  });

  it('names the folder and the first reason when the clean up fails too', async () => {
    parent.before = (made, path) => {
      if (made === 'close' && path.endsWith('/slide-1.md'))
        throw new DOMException('Full', 'QuotaExceededError');
      if (made === 'removeEntry')
        throw new DOMException('Refused', 'NotAllowedError');
    };
    const failure = await create().catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(UnfinishedProjectError);
    expect(failure).toMatchObject({
      folderName: 'harbor',
      cause: { code: 'ENOSPC' },
    });
    expect(await instance.getRecentProjects()).toEqual([]);
  });

  it('is complete when only its files could not be staged', async () => {
    refuse('close', '/.rapid-git/index');
    const { r, stagingError } = await create();
    expect(stagingError).toBeInstanceOf(Error);
    expect(
      await instance.fs.promises.readFile(
        `${getRepoPath(r)}/${courseFiles[0]}`,
        'utf8',
      ),
    ).toContain('Harbor Basics');
  });
});

describe('a new project in the desktop app', () => {
  let desktop: ReturnType<typeof desktopProjects>;

  beforeEach(() => {
    desktop = desktopProjects();
    Reflect.set(window, 'fsApi', desktop.calls);
    instance = new GitFS(true);
  });

  afterEach(() => {
    window.fsApi = originalApi;
  });

  it('has a course with a slide, staged and not committed', async () => {
    const { r, stagingError } = await create();
    expect(stagingError).toBeUndefined();
    expect(
      await facts(desktop.disk, r, `${getRepoPath(r)}/.git`),
    ).toMatchObject(complete);
    expect(desktop.listed).toEqual(['harbor']);
  });

  const onDisk = (file: string) => `${desktopRoot}/harbor/${file}`;
  const putFiles = (files: string[]) => {
    for (const file of files) {
      desktop.disk.mkdirSync(dirname(onDisk(file)), { recursive: true });
      desktop.disk.writeFileSync(onDisk(file), 'Original');
    }
  };

  it.each(courseFiles)(
    'keeps a "%s" that another program writes first',
    async (file) => {
      const { writeFile } = desktop.calls;
      desktop.calls.writeFile = async (...args) => {
        if (args[0] === onDisk(file)) putFiles([file]);
        return writeFile(...args);
      };
      const failure = await create().catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(UnfinishedProjectError);
      expect(failure).toMatchObject({ folderName: 'harbor' });
      expect(desktop.disk.readFileSync(onDisk(file), 'utf8')).toBe('Original');
      expect(desktop.listed).toEqual([]);
    },
  );

  it('stages only its own files', async () => {
    const { r } = await create({}, (step) => {
      if (step === 'course') putFiles(otherFiles);
    });
    const { staged } = await facts(desktop.disk, r, `${getRepoPath(r)}/.git`);
    expect(staged).toEqual(courseFiles);
    for (const file of otherFiles)
      expect(desktop.disk.readFileSync(onDisk(file), 'utf8')).toBe('Original');
  });

  it('is not complete when its slide is gone before it is read back', async () => {
    const { getFolderStructure } = desktop.calls;
    desktop.calls.getFolderStructure = async (...args) => {
      desktop.disk.rmSync(onDisk(courseFiles[1]), { force: true });
      return getFolderStructure(...args);
    };
    const failure = await create().catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(UnfinishedProjectError);
    expect(failure).toMatchObject({ folderName: 'harbor' });
    expect(desktop.listed).toEqual([]);
  });

  const refuseSettings = () => {
    desktop.calls.setGitConfig = async () => {
      throw new Error('The disk is full.');
    };
  };
  const refuseSlide = () => {
    const { writeFile } = desktop.calls;
    desktop.calls.writeFile = async (path, data) => {
      if (path.endsWith('.md')) throw new Error('The disk is full.');
      return writeFile(path, data);
    };
  };

  it.each([
    ['settings', refuseSettings],
    ['slide', refuseSlide],
  ])(
    'names its folder and does not list it when its %s cannot be written',
    async (_, refuse) => {
      refuse();
      const failure = await create().catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(UnfinishedProjectError);
      expect(failure).toMatchObject({ folderName: 'harbor' });
      expect(desktop.listed).toEqual([]);
    },
  );
});
