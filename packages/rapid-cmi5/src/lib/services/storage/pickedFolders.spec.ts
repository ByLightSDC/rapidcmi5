import { createFsFromVolume, Volume } from 'memfs';
import type { FileSystemObject } from './fileSystem';
import { FolderStore } from './folderStore';
import { PickedFolders } from './pickedFolders';
import { TestFolder } from './test/folderHandle';

const storeOf = (folder: TestFolder) =>
  new FolderStore(folder.handle(), () => undefined);

let volume: InstanceType<typeof Volume>;
let folders: PickedFolders;
let fs: FileSystemObject['promises'];

beforeEach(() => {
  volume = new Volume();
  folders = new PickedFolders();
  fs = folders.route(createFsFromVolume(volume)).promises;
});

afterEach(() => jest.useRealTimers());

it('keeps two folders of the same name apart', async () => {
  const [first, second] = [new TestFolder(), new TestFolder()];
  folders.mount('/localFileSystem/1/course', storeOf(first));
  folders.mount('/localFileSystem/2/course', storeOf(second));

  await fs.writeFile('/localFileSystem/2/course/a.md', 'second');

  expect(first.files()).toEqual([]);
  expect(second.text('a.md')).toBe('second');
});

it('writes nothing to memory when no folder is open', async () => {
  await expect(
    fs.writeFile('/localFileSystem/1/course/a.md', 'text'),
  ).rejects.toMatchObject({ code: 'ENOENT' });
  await expect(fs.mkdir('/localFileSystem')).rejects.toThrow();
  await fs.writeFile('/elsewhere', 'text');
  expect(volume.toJSON()).toEqual({ '/elsewhere': 'text' });
});

it('goes by the path of a file, and not by its text', async () => {
  const text = '/localFileSystem/1/course/a.md';
  await fs.writeFile('/elsewhere', text);
  await fs.symlink(text, '/link');
  expect(volume.readFileSync('/elsewhere', 'utf8')).toBe(text);
  expect(volume.readlinkSync('/link')).toBe(text);
});

it('uses the project in place of the folder it was made in', async () => {
  const parent = new TestFolder('courses');
  parent.put('course/a.md', 'text');
  folders.mount('/localFileSystem/1', storeOf(parent));
  const child = new TestFolder();
  folders.mount('/localFileSystem/1/course', storeOf(child));
  await fs.writeFile('/localFileSystem/1/course/a.md', 'new');
  expect(child.text('a.md')).toBe('new');
  expect(parent.text('course/a.md')).toBe('text');

  folders.unmount('/localFileSystem/1');
  await expect(fs.readdir('/localFileSystem/1')).rejects.toMatchObject({
    code: 'ENOENT',
  });
  await expect(fs.mkdir('/localFileSystem/1')).rejects.toMatchObject({
    code: 'EEXIST',
  });
});

it('moves a file only within its project', async () => {
  const [first, second] = [new TestFolder(), new TestFolder()];
  folders.mount('/localFileSystem/1/course', storeOf(first));
  folders.mount('/localFileSystem/2/course', storeOf(second));
  first.put('a.md', 'text');

  await expect(
    fs.rename('/localFileSystem/1/course/a.md', '/localFileSystem/2/course/a'),
  ).rejects.toThrow('another project');
  await expect(
    fs.rename('/localFileSystem/1/course/a.md', '/elsewhere'),
  ).rejects.toMatchObject({ code: 'ENOENT' });
  await fs.rename(
    '/localFileSystem/1/course/a.md',
    '/localFileSystem/1/course/b.md',
  );

  expect(first.files()).toEqual(['b.md']);
  expect(volume.toJSON()).toEqual({});
});

it('gives a folder that is open already the same key', async () => {
  const folder = new TestFolder();
  const key = await folders.keyFor(folder.handle());
  folders.mount(`/localFileSystem/${key}/course`, storeOf(folder));

  expect(await folders.keyFor(folder.handle())).toBe(key);
  expect(await folders.keyFor(new TestFolder().handle())).not.toBe(key);
});

it('opens another folder although one that is open does not answer', async () => {
  jest.useFakeTimers();
  const silent = new TestFolder();
  silent.isSilent = true;
  folders.mount('/localFileSystem/1/course', storeOf(silent));

  const key = folders.keyFor(new TestFolder().handle());
  await jest.advanceTimersByTimeAsync(2_000);

  expect(await key).not.toBe('1');
});

it('asks for the permission to write', async () => {
  folders.mount('/localFileSystem/1/course', storeOf(new TestFolder()));
  const path = '/localFileSystem/1/course';
  expect(await folders.requestPermission(path)).toBe(true);
});

it('stops writes for good when the folders are given up', async () => {
  const folder = new TestFolder();
  folder.put('a.md', 'old');
  folders.mount('/localFileSystem/1/course', storeOf(folder));
  // The tab loses its lock after the bytes went to the browser.
  folder.before = (call) => {
    if (call === 'close') throw new Error('The file was published.');
    if (call === 'write') folders.refuseWrites();
  };

  await expect(
    fs.writeFile('/localFileSystem/1/course/a.md', 'new'),
  ).rejects.toMatchObject({ name: 'StorageNotOwnedError' });
  await expect(
    fs.unlink('/localFileSystem/1/course/a.md'),
  ).rejects.toMatchObject({ name: 'StorageNotOwnedError' });
  expect(await fs.readFile('/localFileSystem/1/course/a.md', 'utf8')).toBe(
    'old',
  );
});
