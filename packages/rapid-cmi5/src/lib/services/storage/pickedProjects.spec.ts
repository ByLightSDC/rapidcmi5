import { repoNameInUseMessage } from '../course/messages';
import { GitOperations } from '../git/gitOperations';
import { getRepoPath, GitFS } from './fileSystem';
import { fsType } from './repository';
import { TestFolder } from './test/folderHandle';
import { createWebLocks, setWebLocks } from './test/webLocks';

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
const project = async () => {
  const folder = new TestFolder();
  folder.put('.rapid-git/HEAD', 'ref: refs/heads/main\n');
  folder.put('.rapid-git/config', '[core]\n\trepositoryformatversion = 0\n');
  folder.put('a.md', 'text');
  return { folder, r: await open(folder) };
};

beforeEach(() => {
  setWebLocks(createWebLocks());
  instance = new GitFS(false);
  jest.spyOn(instance, 'setDirHandle').mockResolvedValue(undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(async () => {
  await instance.closeStore('picked-folders');
  window.showDirectoryPicker = originalPicker;
  setWebLocks(pageLocks);
  jest.restoreAllMocks();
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

it('keeps the place of a project that is opened again', async () => {
  const { folder, r } = await project();
  expect(await open(folder)).toEqual(r);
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
