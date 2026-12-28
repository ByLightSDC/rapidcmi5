import { CourseData, FolderStruct } from '@rapid-cmi5/cmi5-build-common';
import { createFsFromVolume, Volume } from 'memfs';
import YAML from 'yaml';
import { GitFS } from '../storage/fileSystem';
import { getRepoPath, fsType, RepoAccessObject } from '../storage/repository';
import { TestFolder } from '../storage/test/folderHandle';
import { createWebLocks, setWebLocks } from '../storage/test/webLocks';
import { AuthorError } from './authorError';
import { createNewCourseFS } from './useCourseOperationsUtils';

// The package's test setup replaces the storage libraries with stand-ins, so
// this spec loads the real ones through Node, outside Jest's module registry.
jest.mock('@zenfs/core', () =>
  process.getBuiltinModule('node:module').createRequire(__filename)(
    '@zenfs/core',
  ),
);
jest.mock('@zenfs/dom', () =>
  process.getBuiltinModule('node:module').createRequire(__filename)(
    '@zenfs/dom',
  ),
);

const fakeIndexedDb: typeof import('fake-indexeddb') = process
  .getBuiltinModule('node:module')
  .createRequire(__filename)('fake-indexeddb');
// The real storage libraries run in Node's own realm and use its IndexedDB.
const nodeGlobal: typeof globalThis = process
  .getBuiltinModule('node:vm')
  .runInThisContext('globalThis');
const nodeIndexedDb = Object.getOwnPropertyDescriptor(nodeGlobal, 'indexedDB');
const pageIndexedDb = window.indexedDB;
const pageLocks = navigator.locks;
const originalGetDirectory = navigator.storage.getDirectory;
const originalPicker = window.showDirectoryPicker;
const originalApi = window.fsApi;

/** A project of one kind of storage, as the test sees it from outside. */
interface Project {
  r: RepoAccessObject;
  storage: GitFS;
  /** Writes a file, or makes an empty folder when there is no text. */
  put: (path: string, text?: string) => Promise<unknown>;
  /** Every file with its bytes, and every folder. */
  contents: () => Promise<Record<string, string>>;
}

const makeCourse = (courseTitle: string, text: string): CourseData => ({
  courseTitle,
  courseId: 'https://example.com/training',
  rc5Version: '0.0.1',
  blocks: [
    {
      blockName: 'one',
      aus: ['Intro', text].map((auName) => ({
        auName,
        dirPath: '',
        slides: ['Start', 'End'].map((slideTitle) => ({
          slideTitle,
          filepath: '',
          content: `# ${text} ${auName} ${slideTitle} é\n`,
        })),
      })),
    },
  ],
});

const create = ({ r, storage }: Project, title: string, text = 'New') =>
  createNewCourseFS({
    r,
    fsInstance: storage,
    course: makeCourse(title, text),
  });

/** The error that the assistant is told, which is the text of an AuthorError. */
const refusalOf = (creation: Promise<unknown>) =>
  creation.then(
    () => 'The course was created.',
    (error: unknown) => {
      if (error instanceof AuthorError) return error.message;
      throw error;
    },
  );

async function browserProject(): Promise<Project> {
  const r = { repoName: 'library', fileSystemType: fsType.inBrowser };
  const root = getRepoPath(r);
  const start = async () => {
    const storage = new GitFS(false);
    await storage.init();
    return storage;
  };
  const project: Project = {
    r,
    storage: await start(),
    put: (path, text) =>
      text === undefined
        ? project.storage.createDir(r, path)
        : project.storage.createFile(r, path, text),
    contents: async () => {
      // Only what was stored is left when the page is loaded again.
      await project.storage.closeStore('browser-store');
      project.storage = await start();
      const { promises: disk } = project.storage.fs;
      const found: Record<string, string> = {};
      const walk = async (folder: string) => {
        for (const name of (await disk.readdir(folder)).map(String)) {
          const path = `${folder}/${name}`;
          const isFolder = (await disk.stat(path)).isDirectory();
          found[path] = isFolder
            ? 'folder'
            : Buffer.from(await disk.readFile(path)).toString('hex');
          if (isFolder) await walk(path);
        }
      };
      await walk(root);
      return found;
    },
  };
  await project.storage.createDir(r, '');
  return project;
}

async function pickedProject(ignoresCase = false) {
  const folder = new TestFolder('library', ignoresCase);
  folder.put('.rapid-git/HEAD', 'ref: refs/heads/work\n');
  folder.put('.rapid-git/config', '[core]\n\trepositoryformatversion = 0\n');
  window.showDirectoryPicker = async () => folder.handle();
  const storage = new GitFS(false);
  const r = await storage.openLocalRepo();
  const project: Project = {
    r,
    storage,
    put: async (path, text) =>
      text === undefined
        ? folder.root.set(path, new Map())
        : folder.put(path, text),
    contents: async () => {
      const found: Record<string, string> = {};
      const walk = (entries: typeof folder.root, prefix: string) => {
        for (const [name, entry] of entries) {
          const isFolder = entry instanceof Map;
          found[prefix + name] = isFolder
            ? 'folder'
            : Buffer.from(entry.bytes).toString('hex');
          if (isFolder) walk(entry, `${prefix}${name}/`);
        }
      };
      walk(folder.root, '');
      return found;
    },
  };
  return { ...project, folder };
}

async function desktopProject() {
  const r = { repoName: 'library', fileSystemType: fsType.localFileSystem };
  const root = getRepoPath(r);
  const volume = new Volume();
  const { promises: disk } = createFsFromVolume(volume);
  volume.mkdirSync(root, { recursive: true });
  const listFolder = (folder: string, prefix: string): FolderStruct[] =>
    volume.readdirSync(folder).map((entry) => {
      const name = String(entry);
      const id = `${prefix}${name}`;
      const isBranch = volume.lstatSync(`${folder}/${name}`).isDirectory();
      return {
        id,
        name,
        isBranch,
        children: isBranch ? listFolder(`${folder}/${name}`, `${id}/`) : [],
      };
    });
  // This answers like the main process of the desktop app.
  const api = {
    getFolderStructure: async (path: string) => listFolder(path, ''),
    readFile: (path: string, encoding: 'utf8') => disk.readFile(path, encoding),
    stat: async (path: string) => {
      const stat = await disk.stat(path).catch(() => null);
      return stat && { isFile: stat.isFile(), isDirectory: stat.isDirectory() };
    },
    readdir: async (path: string) =>
      (await disk.readdir(path)).map((name) => ({ name: String(name) })),
    mkdir: (path: string, recursive: boolean) =>
      disk.mkdir(path, { recursive }),
    writeFile: (path: string, data: string | Uint8Array) =>
      disk.writeFile(path, data),
    rm: (path: string, recursive?: boolean) => disk.rm(path, { recursive }),
    listRepoRemotes: async () => [],
    getCurrentBranch: async () => 'work',
  };
  Object.assign(window, { fsApi: api });
  const project: Project = {
    r,
    storage: new GitFS(true),
    put: async (path, text) => {
      const isFolder = text === undefined;
      const folder = isFolder ? path : path.split('/').slice(0, -1).join('/');
      volume.mkdirSync(`${root}/${folder}`, { recursive: true });
      if (!isFolder) volume.writeFileSync(`${root}/${path}`, text);
    },
    contents: async () => {
      const found: Record<string, string> = {};
      const walk = (folder: string) => {
        for (const name of volume.readdirSync(folder).map(String)) {
          const path = `${folder}/${name}`;
          const stat = volume.lstatSync(path);
          if (stat.isSymbolicLink()) {
            found[path] = `link to ${volume.readlinkSync(path)}`;
          } else if (stat.isDirectory()) {
            found[path] = 'folder';
            walk(path);
          } else {
            found[path] = Buffer.from(volume.readFileSync(path)).toString(
              'hex',
            );
          }
        }
      };
      walk(root);
      return found;
    },
  };
  return { ...project, api, root, volume };
}

beforeEach(() => {
  nodeGlobal.indexedDB = new fakeIndexedDb.IDBFactory();
  window.indexedDB = nodeGlobal.indexedDB;
  setWebLocks(createWebLocks());
  // The build cache is kept in the page's memory when it is refused.
  navigator.storage.getDirectory = jest
    .fn()
    .mockRejectedValue(new DOMException('No private file system', 'NotFound'));
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

let opened: Project | undefined;

afterEach(async () => {
  await opened?.storage.closeStore('browser-store');
  await opened?.storage.closeStore('picked-folders');
  opened = undefined;
  navigator.storage.getDirectory = originalGetDirectory;
  window.showDirectoryPicker = originalPicker;
  window.fsApi = originalApi;
  window.indexedDB = pageIndexedDb;
  setWebLocks(pageLocks);
  if (nodeIndexedDb) {
    Object.defineProperty(nodeGlobal, 'indexedDB', nodeIndexedDb);
  } else {
    Reflect.deleteProperty(nodeGlobal, 'indexedDB');
  }
  jest.restoreAllMocks();
});

const inUse = (name: string) =>
  `"${name}" already exists in this project. Choose another name.`;
const unreadable =
  'The project could not be read, so the course was not created. Try again.';
const untitled = 'The course needs a title.';

describe.each([
  ['browser storage', browserProject],
  ['a picked folder', () => pickedProject()],
  ['a picked folder on a disk that ignores case', () => pickedProject(true)],
  ['the desktop app', desktopProject],
])('A course that the assistant creates in %s', (_storage, open) => {
  let project: Project;

  beforeEach(async () => {
    opened = project = await open();
  });

  /** Creates a course that has to be refused, and compares every byte. */
  const expectRefusal = async (title: string, message: string) => {
    const before = await project.contents();
    const refusal = await refusalOf(create(project, title));
    expect(await project.contents()).toEqual(before);
    expect(refusal).toBe(message);
  };

  it('leaves an existing course of that name as it is', async () => {
    await create(project, 'My Training', 'Old');
    await project.put('my-training/notes.txt', 'My notes');
    const files = Object.keys(await project.contents());
    expect(
      files.filter((path) => /my-training\/.*\.md$/.test(path)),
    ).toHaveLength(4);

    await expectRefusal('My Training', inUse('my-training'));
    // Another title can still belong to the same folder.
    await expectRefusal('my training!', inUse('my-training'));
  });

  it.each([
    ['a folder without a course', 'training/intro/start.md', '# My draft'],
    ['an empty folder', 'training', undefined],
    ['a file', 'training', 'My notes'],
  ])('leaves %s of that name as it is', async (_entry, path, text) => {
    await project.put(path, text);
    await expectRefusal('Training', inUse('training'));
  });

  it('leaves a folder as it is when only the letter case differs', async () => {
    await project.put('Training/intro/start.md', '# My draft');
    await expectRefusal('training', inUse('Training'));
  });

  it('leaves a name as it is when letters of the title fold to it', async () => {
    await project.put('straße/notes.txt', 'My notes');
    await expectRefusal('Strasse', inUse('straße'));
  });

  it('needs a title, also when a course is at the top of the project', async () => {
    await project.put('RC5.yaml', 'courseTitle: My course\n');
    await project.put('intro/start.md', '# My draft');
    await expectRefusal('', untitled);
  });

  it('is stored completely beside other work', async () => {
    await project.put('training/notes.txt', 'My notes');
    const before = await project.contents();

    await create(project, 'Training 2');

    const after = await project.contents();
    expect(after).toMatchObject(before);
    const added = Object.keys(after).filter((path) => !(path in before));
    expect(
      added.map((path) => path.replace(/^.*library\//, '')).sort(),
    ).toEqual([
      'training-2',
      'training-2/RC5.yaml',
      'training-2/intro',
      'training-2/intro/end.md',
      'training-2/intro/start.md',
      'training-2/new',
      'training-2/new/end.md',
      'training-2/new/start.md',
    ]);
    const metadata = added.find((path) => path.endsWith('RC5.yaml')) ?? '';
    expect(
      YAML.parse(Buffer.from(after[metadata], 'hex').toString()).courseTitle,
    ).toBe('Training 2');
  });
});

it('refuses a course when the picked folder cannot be listed', async () => {
  const project = await pickedProject();
  opened = project;
  await create(project, 'Training', 'Old');
  const before = await project.contents();
  const { beforeRead } = project.folder;
  project.folder.beforeRead = (call, path) => {
    if (call === 'keys' && path === '')
      throw new DOMException('Refused', 'NotReadableError');
  };

  expect(await refusalOf(create(project, 'Training'))).toBe(unreadable);
  expect(await refusalOf(create(project, 'Other'))).toBe(unreadable);
  expect(await project.contents()).toEqual(before);

  project.folder.beforeRead = beforeRead;
  await create(project, 'Other');
  expect(project.folder.files()).toContain('other/RC5.yaml');
});

it('keeps a course that the picked folder shows after the listing', async () => {
  const project = await pickedProject();
  opened = project;
  const { before } = project.folder;
  project.folder.before = (call, path) => {
    if (path === 'training' && !project.folder.root.has('training'))
      project.folder.put('training/RC5.yaml', 'courseTitle: Training\n');
    return before(call, path);
  };

  expect(await refusalOf(create(project, 'Training'))).toBe(inUse('training'));
  expect(
    project.folder.files().filter((path) => !path.startsWith('.')),
  ).toEqual(['training/RC5.yaml']);
  expect(project.folder.text('training/RC5.yaml')).toBe(
    'courseTitle: Training\n',
  );
});

it('refuses a course when its place in the picked folder cannot be inspected', async () => {
  const project = await pickedProject();
  opened = project;
  const before = await project.contents();
  const allow = project.folder.before;
  let isRefused = false;
  project.folder.before = (call, path) => {
    if (path === 'training' && !isRefused) {
      isRefused = true;
      throw new DOMException('Refused', 'NotReadableError');
    }
    return allow(call, path);
  };

  expect(await refusalOf(create(project, 'Training'))).toBe(unreadable);
  expect(isRefused).toBe(true);
  expect(await project.contents()).toEqual(before);

  await create(project, 'Training');
  expect(project.folder.files()).toContain('training/RC5.yaml');
});

describe('On the disk of the desktop app', () => {
  let project: Awaited<ReturnType<typeof desktopProject>>;

  beforeEach(async () => {
    opened = project = await desktopProject();
  });

  it('refuses a course when the project cannot be listed', async () => {
    await create(project, 'Training', 'Old');
    const before = await project.contents();
    jest
      .spyOn(project.api, 'readdir')
      .mockRejectedValue(new Error(`EACCES: scandir '${project.root}'`));

    expect(await refusalOf(create(project, 'Training'))).toBe(unreadable);
    expect(await refusalOf(create(project, 'Other'))).toBe(unreadable);
    expect(await project.contents()).toEqual(before);
  });

  it('refuses a course when its place cannot be inspected', async () => {
    const before = await project.contents();
    const { stat } = project.api;
    const place = `${project.root}/training`;
    let looks = 0;
    jest.spyOn(project.api, 'stat').mockImplementation(async (path) => {
      if (path === place && ++looks === 1)
        throw new Error(`EACCES: permission denied, stat '${path}'`);
      return stat(path);
    });

    expect(await refusalOf(create(project, 'Training'))).toBe(unreadable);
    expect(looks).toBe(1);
    expect(await project.contents()).toEqual(before);

    await create(project, 'Training');
    expect(Object.keys(await project.contents())).toContain(
      `${place}/RC5.yaml`,
    );
  });

  it('leaves nothing of a failed creation when a later look fails', async () => {
    const before = await project.contents();
    const { stat, writeFile } = project.api;
    const place = `${project.root}/training`;
    let looks = 0;
    jest.spyOn(project.api, 'stat').mockImplementation(async (path) => {
      if (path === place && ++looks === 2)
        throw new Error(`EACCES: permission denied, stat '${path}'`);
      return stat(path);
    });
    jest
      .spyOn(project.api, 'writeFile')
      .mockImplementationOnce(async () => {
        throw new Error('EIO: write');
      })
      .mockImplementation(writeFile);

    await expect(create(project, 'Training')).rejects.toThrow('EIO');
    expect(looks).toBeGreaterThan(1);
    expect(await project.contents()).toEqual(before);
    await create(project, 'Training');
    expect(Object.keys(await project.contents())).toContain(
      `${place}/RC5.yaml`,
    );
  });

  it('keeps a course that another program makes after the listing', async () => {
    const { readdir } = project.api;
    jest.spyOn(project.api, 'readdir').mockImplementationOnce(async (path) => {
      const names = await readdir(path);
      await project.put('training/RC5.yaml', 'courseTitle: Training\n');
      return names;
    });

    expect(await refusalOf(create(project, 'Training'))).toBe(
      inUse('training'),
    );
    expect(Object.keys(await project.contents())).toEqual([
      `${project.root}/training`,
      `${project.root}/training/RC5.yaml`,
    ]);
    expect(
      project.volume.readFileSync(`${project.root}/training/RC5.yaml`, 'utf8'),
    ).toBe('courseTitle: Training\n');
  });

  it('has the given id with a UUID, unless another course uses it', async () => {
    const courseId =
      'https://example.com/training/0b5c1f8e-4a9e-4a57-9a7e-2f1d3c4b5a69';
    const createPublished = (title: string) =>
      createNewCourseFS({
        r: project.r,
        fsInstance: project.storage,
        course: { ...makeCourse(title, 'New'), courseId },
      });

    expect(await createPublished('Training')).toBe(courseId);
    const id = await createPublished('Other');

    expect(id).toMatch(new RegExp(`^${courseId}/[0-9a-f-]{36}$`));
    const idOf = (folder: string) =>
      YAML.parse(
        String(
          project.volume.readFileSync(`${project.root}/${folder}/RC5.yaml`),
        ),
      ).courseId;
    expect(idOf('training')).toBe(courseId);
    expect(idOf('other')).toBe(id);
  });

  it('leaves a link that leads nowhere as it is', async () => {
    project.volume.symlinkSync('/gone', `${project.root}/training`);
    const before = await project.contents();

    expect(await refusalOf(create(project, 'Training'))).toBe(
      inUse('training'),
    );
    expect(await project.contents()).toEqual(before);
  });

  it('keeps a folder that another program makes during the check', async () => {
    const { readdir } = project.api;
    jest.spyOn(project.api, 'readdir').mockImplementationOnce(async (path) => {
      await project.put('training/notes.txt', 'My notes');
      return readdir(path);
    });

    expect(await refusalOf(create(project, 'Training'))).toBe(
      inUse('training'),
    );
    expect(
      project.volume.readFileSync(`${project.root}/training/notes.txt`, 'utf8'),
    ).toBe('My notes');
  });
});
