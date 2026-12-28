import type { Dirent } from 'fs';
import { createFsFromVolume, vol } from 'memfs';
import { basename, dirname } from 'path';

import { fsType, RepoAccessObject } from './repository';
import { GitFS } from './fileSystem';
import { createNewFsInstance } from './gitFsInstance';

const image = Uint8Array.of(0x89, 0x50, 0xff, 0x00, 0xfe);
const text = Uint8Array.from(Buffer.from('# Lesson é\n'));

const volumeFs = createFsFromVolume(vol);
const disk = volumeFs.promises;
// This answers like the main process: a listing has the type of each entry
// itself, and the other calls follow links.
const desktopApi = {
  stat: async (path: string) => {
    const stat = await disk.stat(path).catch(() => null);
    return (
      stat && {
        isFile: stat.isFile(),
        isDirectory: stat.isDirectory(),
        size: stat.size,
        mtimeMs: stat.mtimeMs,
        ctimeMs: stat.ctimeMs,
      }
    );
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
  copyFile: async (
    src: string,
    dest: string,
    isOrdinary = false,
    isNew = false,
  ) => {
    await disk.mkdir(dirname(dest), { recursive: true });
    await disk.writeFile(dest, await disk.readFile(src), {
      flag: isNew ? 'wx' : 'w',
    });
    if (!isOrdinary)
      await disk.chmod(dest, Number((await disk.stat(src)).mode));
  },
  rm: (path: string, recursive: boolean) => disk.rm(path, { recursive }),
  removeEmptyFolder: (path: string) => disk.rmdir(path),
};

describe.each(['browser', 'desktop'])('copyToDir (%s)', (app) => {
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
    if (app === 'browser') instance.fs = volumeFs;
    await write('assets/img.png', image);
    await write('assets/sub/a.md', text);
  });

  afterEach(() => {
    jest.restoreAllMocks();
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

  it('copies one file byte for byte into a new folder', async () => {
    desktopApi.readFile.mockClear();
    await instance.copyToDir(r, 'assets/img.png', 'dest/new');
    // The desktop app copies a file of any size on disk.
    if (app === 'desktop') expect(desktopApi.readFile).not.toHaveBeenCalled();

    expect(await read('dest/new/img.png')).toEqual(Array.from(image));
    expect(await read('assets/img.png')).toEqual(Array.from(image));
  });

  it('makes an ordinary file from one that is read only', async () => {
    const mode = (file: string) =>
      Number(vol.statSync(`${repoPath}/${file}`).mode) & 0o777;
    const ordinary = mode('assets/img.png');
    vol.chmodSync(`${repoPath}/assets/img.png`, 0o444);

    await instance.copyToDir(r, 'assets/img.png', 'dest');

    expect(mode('dest/img.png')).toBe(ordinary);
    expect(mode('assets/img.png')).toBe(0o444);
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

  /**
   * Has the disk run full at the second file of a paste. A real one keeps no
   * part of a file that it could not write.
   * @param meanwhile What another program does just before that.
   */
  const failHalfway = (meanwhile?: () => void) => {
    const stopAt = (path: string) => {
      if (!path.endsWith('dest/assets/sub/a.md')) return;
      meanwhile?.();
      throw new Error('The disk is full.');
    };
    if (app === 'desktop') {
      const { copyFile } = desktopApi;
      return jest
        .spyOn(desktopApi, 'copyFile')
        .mockImplementation(async (src, dest, isOrdinary, isNew) => {
          stopAt(dest);
          return copyFile(src, dest, isOrdinary, isNew);
        });
    }
    const { writeFile } = disk;
    return jest
      .spyOn(disk, 'writeFile')
      .mockImplementation(async (path, data) => {
        stopAt(String(path));
        return writeFile.call(disk, path, data);
      });
  };

  it('leaves no part of a folder whose copy fails', async () => {
    await write('dest/kept.md', text);
    const before = vol.toJSON();
    const failing = failHalfway();

    await expect(instance.copyToDir(r, 'assets', 'dest')).rejects.toThrow(
      'The disk is full.',
    );
    expect(vol.toJSON()).toEqual(before);
    expect(exists('dest/assets')).toBe(false);

    failing.mockRestore();
    await instance.copyToDir(r, 'assets', 'dest');
    expect(await read('dest/assets/sub/a.md')).toEqual(Array.from(text));
  });

  it('names the folder when a part of a failed copy stays', async () => {
    failHalfway();
    const removing =
      app === 'desktop'
        ? jest.spyOn(desktopApi, 'rm')
        : jest.spyOn(disk, 'unlink');
    removing.mockRejectedValue(new Error('The disk does not answer.'));

    await expect(instance.copyToDir(r, 'assets', 'dest')).rejects.toThrow(
      '"assets" could not be copied, and a part of the copy is left in "dest/assets".',
    );
    expect(await read('dest/assets/img.png')).toEqual(Array.from(image));
  });

  describe('while another program writes', () => {
    const theirs = Uint8Array.from(Buffer.from('of another program'));
    const put = (file: string) => {
      const path = `${repoPath}/${file}`;
      vol.mkdirSync(dirname(path), { recursive: true });
      vol.writeFileSync(path, theirs);
    };
    /** Runs something when the paste lists the last folder of its source. */
    const whenListed = (run: () => void) => {
      if (app === 'desktop') {
        const { readdir } = desktopApi;
        jest.spyOn(desktopApi, 'readdir').mockImplementation(async (path) => {
          if (path.endsWith('assets/sub')) run();
          return readdir(path);
        });
        return;
      }
      const { readdir } = disk;
      jest.spyOn(disk, 'readdir').mockImplementation(async (path, options) => {
        if (String(path).endsWith('assets/sub')) run();
        return readdir.call(disk, path, options);
      });
    };

    it('leaves a folder that was made there before the first write', async () => {
      whenListed(() => {
        put('dest/assets/work.md');
        throw new Error('The folder cannot be read.');
      });

      await expect(instance.copyToDir(r, 'assets', 'dest')).rejects.toThrow(
        'The folder cannot be read.',
      );
      expect(vol.readdirSync(`${repoPath}/dest/assets`)).toEqual(['work.md']);
      expect(await read('dest/assets/work.md')).toEqual(Array.from(theirs));
    });

    it('refuses a folder name that was taken before the first write', async () => {
      whenListed(() => put('dest/assets/work.md'));

      await expect(instance.copyToDir(r, 'assets', 'dest')).rejects.toThrow(
        'A file or folder named "assets" already exists there. Nothing was changed.',
      );
      expect(vol.readdirSync(`${repoPath}/dest/assets`)).toEqual(['work.md']);
      expect(await read('dest/assets/work.md')).toEqual(Array.from(theirs));
    });

    it('refuses a file name that was taken before the first write', async () => {
      const taken = 'dest/img.png';
      if (app === 'desktop') {
        const { copyFile } = desktopApi;
        jest
          .spyOn(desktopApi, 'copyFile')
          .mockImplementation(async (...args) => {
            put(taken);
            return copyFile(...args);
          });
      } else {
        const { readFile } = disk;
        jest.spyOn(disk, 'readFile').mockImplementation(async (...args) => {
          const bytes = await readFile.apply(disk, args);
          put(taken);
          return bytes;
        });
      }

      await expect(
        instance.copyToDir(r, 'assets/img.png', 'dest'),
      ).rejects.toThrow(/already exists|EEXIST/);
      jest.restoreAllMocks();
      expect(await read(taken)).toEqual(Array.from(theirs));
    });

    it.each([
      ['a file that was added', 'dest/assets/sub/work.md', ['sub']],
      ['a file that was changed', 'dest/assets/img.png', ['img.png']],
      [
        'a file that took the next name',
        'dest/assets/sub/a.md',
        ['sub'],
        'no failure of the disk',
      ],
    ])(
      'keeps %s when the paste fails, and removes its own',
      async (_name, file, left, isTaken = '') => {
        const failing = failHalfway(() => put(file));
        if (isTaken) {
          // The name is taken once the source is listed and the folders are made.
          failing.mockRestore();
          const { mkdir } = disk;
          jest.spyOn(disk, 'mkdir').mockImplementation(async (path, mode) => {
            const made = await mkdir.call(disk, path, mode);
            if (String(path).endsWith('dest/assets/sub') && !exists(file))
              put(file);
            return made;
          });
        }

        await expect(instance.copyToDir(r, 'assets', 'dest')).rejects.toThrow(
          '"assets" could not be copied, and a part of the copy is left in "dest/assets".',
        );
        expect(await read(file)).toEqual(Array.from(theirs));
        expect(vol.readdirSync(`${repoPath}/dest/assets`)).toEqual(left);
      },
    );
  });
});

describe('a link in the tree (desktop)', () => {
  const r: RepoAccessObject = {
    fileSystemType: fsType.localFileSystem,
    repoName: 'repo',
  };
  const repoPath = '/localFileSystem/repo';
  const everything = () => vol.toJSON();

  beforeEach(() => {
    vol.reset();
    vol.fromJSON({
      '/elsewhere/note.md': 'a note',
      '/elsewhere/sub/deep.md': 'a deep note',
      [`${repoPath}/assets/a.md`]: 'text',
      [`${repoPath}/dest/kept.md`]: 'kept',
      [`${repoPath}/plain/sub/b.md`]: 'more text',
    });
    vol.symlinkSync('/elsewhere/note.md', `${repoPath}/assets/linked.md`);
    vol.symlinkSync('/elsewhere', `${repoPath}/assets/linked`);
    vol.symlinkSync('/removed.md', `${repoPath}/assets/broken.md`);
    Object.assign(window, { fsApi: desktopApi });
  });

  afterEach(() => {
    Reflect.deleteProperty(window, 'fsApi');
  });

  it.each([
    ['a linked file', 'assets/linked.md', 'assets/linked.md'],
    ['a linked folder', 'assets/linked', 'assets/linked'],
    ['a link to nothing', 'assets/broken.md', 'assets/broken.md'],
    ['a file in a linked folder', 'assets/linked/note.md', 'assets/linked'],
    ['a folder in a linked folder', 'assets/linked/sub', 'assets/linked'],
  ])('refuses to copy %s and writes nothing', async (_name, source, link) => {
    const before = everything();

    await expect(
      createNewFsInstance().copyToDir(r, source, 'dest/new'),
    ).rejects.toThrow(
      `"${link}" is a link to another place, so it cannot be copied. Nothing was changed.`,
    );

    expect(everything()).toEqual(before);
    expect(vol.existsSync(`${repoPath}/dest/new`)).toBe(false);
  });

  it.each([
    ['a linked file', 'assets/linked.md', 'assets/linked.md'],
    ['a linked folder', 'assets/linked', 'assets/linked'],
    ['a link to nothing', 'assets/broken.md', 'assets/broken.md'],
    ['a file in a linked folder', 'assets/linked/note.md', 'assets/linked'],
    ['a folder with a link in it', 'assets', 'assets/broken.md'],
    ['a folder with a link further down', 'outer', 'outer/sub/linked'],
  ])('refuses to rename %s and writes nothing', async (_name, path, link) => {
    vol.mkdirSync(`${repoPath}/outer/sub`, { recursive: true });
    vol.symlinkSync('/elsewhere', `${repoPath}/outer/sub/linked`);
    const before = everything();
    const rename = (newName: string) =>
      createNewFsInstance().renameFileOrFolder(r, path, newName);
    const refusal = `"${link}" is a link to another place, so it cannot be renamed. Nothing was changed.`;

    await expect(rename('renamed')).rejects.toThrow(refusal);
    // Only the case of the name changes, which takes another way.
    await expect(rename(basename(path).toUpperCase())).rejects.toThrow(refusal);

    expect(everything()).toEqual(before);
  });

  it('renames an ordinary file and folder next to a link', async () => {
    const instance = createNewFsInstance();

    await instance.renameFileOrFolder(r, 'assets/a.md', 'c.md');
    await instance.renameFileOrFolder(r, 'plain', 'other');

    expect(vol.readdirSync(`${repoPath}/assets`)).toEqual([
      'broken.md',
      'c.md',
      'linked',
      'linked.md',
    ]);
    expect(vol.readFileSync(`${repoPath}/assets/c.md`, 'utf8')).toBe('text');
    expect(vol.readFileSync(`${repoPath}/other/sub/b.md`, 'utf8')).toBe(
      'more text',
    );
    expect(vol.existsSync(`${repoPath}/plain`)).toBe(false);
  });
});
