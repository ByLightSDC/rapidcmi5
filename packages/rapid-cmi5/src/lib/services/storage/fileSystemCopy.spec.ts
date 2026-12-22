import type { Dirent } from 'fs';
import { createFsFromVolume, vol } from 'memfs';

import { fsType, RepoAccessObject } from '../../state/store/repoManagerReducer';
import { GitFS } from './fileSystem';
import { createNewFsInstance } from './gitFsInstance';

const image = Uint8Array.of(0x89, 0x50, 0xff, 0x00, 0xfe);
const text = Uint8Array.from(Buffer.from('# Lesson é\n'));

const disk = createFsFromVolume(vol).promises;
// This answers like the main process: a listing has the type of each entry
// itself, and the other calls follow links.
const desktopApi = {
  stat: async (path: string) => {
    const stat = await disk.stat(path).catch(() => null);
    return stat && { isFile: stat.isFile(), isDirectory: stat.isDirectory() };
  },
  readdir: async (path: string) =>
    (vol.readdirSync(path, { withFileTypes: true }) as unknown as Dirent[]).map(
      (entry) => ({
        name: entry.name,
        isFile: entry.isFile(),
        isDirectory: entry.isDirectory(),
      }),
    ),
  mkdir: (path: string, recursive: boolean) => disk.mkdir(path, { recursive }),
  readFile: jest.fn((path: string) => disk.readFile(path)),
  writeFile: (path: string, data: Uint8Array) => disk.writeFile(path, data),
  copyFile: async (src: string, dest: string) =>
    disk.writeFile(dest, await disk.readFile(src)),
};

describe.each(['browser', 'desktop'])('copyToDir with a folder (%s)', (app) => {
  let instance: GitFS;
  const r: RepoAccessObject = {
    fileSystemType: fsType.inBrowser,
    repoName: 'repo',
  };
  const repoPath = '/inBrowser/repo';

  const write = async (file: string, content: Uint8Array) => {
    const fullPath = `${repoPath}/${file}`;
    const folder = fullPath.substring(0, fullPath.lastIndexOf('/'));
    await disk.mkdir(folder, { recursive: true });
    await disk.writeFile(fullPath, content);
  };

  const read = async (file: string) =>
    Array.from((await disk.readFile(`${repoPath}/${file}`)) as Uint8Array);

  const exists = (file: string) => vol.existsSync(`${repoPath}/${file}`);

  beforeEach(async () => {
    vol.reset();
    if (app === 'desktop') Object.assign(window, { fsApi: desktopApi });
    instance = createNewFsInstance();
    if (app === 'browser') instance.fs = createFsFromVolume(vol);
    await write('assets/img.png', image);
    await write('assets/sub/a.md', text);
  });

  afterEach(() => {
    Reflect.deleteProperty(window, 'fsApi');
  });

  it('copies every file byte for byte', async () => {
    desktopApi.readFile.mockClear();
    await instance.copyToDir(r, 'assets', 'dest');
    // The desktop app copies on disk, without loading the files.
    expect(desktopApi.readFile).not.toHaveBeenCalled();

    expect(await read('dest/assets/img.png')).toEqual(Array.from(image));
    expect(await read('dest/assets/sub/a.md')).toEqual(Array.from(text));
  });

  it('copies the content without the folder itself', async () => {
    await instance.copyToDir(r, 'assets', 'dest', false);

    expect(await read('dest/img.png')).toEqual(Array.from(image));
    expect(await read('dest/sub/a.md')).toEqual(Array.from(text));
    expect(exists('dest/assets')).toBe(false);
  });

  it('keeps empty files and empty folders', async () => {
    await write('assets/empty.txt', new Uint8Array());
    await instance.createDirRecursive(`${repoPath}/assets/none`);

    await instance.copyToDir(r, 'assets', 'dest');

    expect(await read('dest/assets/empty.txt')).toEqual([]);
    expect(exists('dest/assets/none')).toBe(true);
  });

  it('copies only regular files and folders', async () => {
    await write('other/note.md', text);
    const link = (target: string, name: string) =>
      vol.symlinkSync(`${repoPath}/${target}`, `${repoPath}/assets/${name}`);
    link('other/note.md', 'file-link.md');
    link('other', 'folder-link');
    link('missing', 'broken-link');
    link('assets', 'sub/parent-link');

    await instance.copyToDir(r, 'assets', 'dest');

    expect(vol.readdirSync(`${repoPath}/dest/assets`)).toEqual([
      'img.png',
      'sub',
    ]);
    expect(vol.readdirSync(`${repoPath}/dest/assets/sub`)).toEqual(['a.md']);
    expect(await read('dest/assets/img.png')).toEqual(Array.from(image));
  });

  it('leaves git metadata out at every level', async () => {
    await write('assets/.git/HEAD', text);
    await write('assets/sub/.rapid-git/HEAD', text);

    await instance.copyToDir(r, 'assets', 'dest');

    expect(exists('dest/assets/sub/a.md')).toBe(true);
    expect(exists('dest/assets/.git')).toBe(false);
    expect(exists('dest/assets/sub/.rapid-git')).toBe(false);
  });

  it.each(['assets', 'assets/sub'])(
    'copies the folder into %s only once',
    async (dest) => {
      await instance.copyToDir(r, 'assets', dest);

      expect(await read(`${dest}/assets/img.png`)).toEqual(Array.from(image));
      expect(await read(`${dest}/assets/sub/a.md`)).toEqual(Array.from(text));
      expect(exists(`${dest}/assets/${dest}/assets`)).toBe(false);
    },
  );

  it('refuses to replace an older copy inside the folder', async () => {
    await write('assets/assets/img.png', text);

    await expect(instance.copyToDir(r, 'assets', 'assets')).rejects.toThrow(
      'A file or folder named "assets" already exists there.',
    );

    expect(await read('assets/img.png')).toEqual(Array.from(image));
    expect(await read('assets/assets/img.png')).toEqual(Array.from(text));
  });

  it('refuses and keeps the bytes when the folder is pasted where it already is', async () => {
    await expect(instance.copyToDir(r, 'assets', '')).rejects.toThrow(
      'A file or folder named "assets" already exists there.',
    );

    expect(await read('assets/img.png')).toEqual(Array.from(image));
    expect(await read('assets/sub/a.md')).toEqual(Array.from(text));
  });
});
