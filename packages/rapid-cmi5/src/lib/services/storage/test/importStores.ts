import { fs as zenFs } from '@zenfs/core';
import { createFsFromVolume, Volume } from 'memfs';
import { dirname, join } from 'path-browserify';
import { GitFS } from '../fileSystem';
import { fsType, RepoAccessObject } from '../repository';
import { TestFolder } from './folderHandle';
import { createWebLocks, setWebLocks } from './webLocks';

export type Files = Record<string, string>;

/** A project named "library" in one kind of storage, beside a project named "other". */
export interface ImportStore {
  fsInstance: GitFS;
  r: RepoAccessObject;
  /** Writes a file of a project as another program does. */
  put: (path: string, text: string) => Promise<void>;
  /** Everything that the storage holds without Git data, folders included. */
  all: () => Promise<Files>;
  /**
   * Makes the storage refuse to list the project, or a folder in it, until the
   * returned function is called. Browser storage then refuses every listing.
   */
  refuseList: (folder?: string) => () => void;
  /** Makes the storage refuse to store lessons, and optionally to remove anything. */
  refuseLessons: (options?: { andRemoval: boolean }) => void;
  /** Lets another program make a folder at the call that makes it for the import. */
  makeFirst?: (folder: string, file: string, text: string) => void;
  close: () => Promise<void>;
}

interface Reader {
  readdir: (path: string) => Promise<unknown[]>;
  stat: (path: string) => Promise<{ isDirectory: () => boolean }>;
  readFile: (path: string) => Promise<unknown>;
}

/** Lists a folder with the bytes of its files as latin1 text. */
async function contents(reader: Reader, folder: string, below = '') {
  const files: Files = {};
  for (const name of (await reader.readdir(folder + below)).map(String)) {
    if (/^\.(rapid-)?git$/.test(name)) continue;
    const path = `${below}/${name}`;
    if ((await reader.stat(folder + path)).isDirectory()) {
      Object.assign(files, { [`${path}/`]: '' });
      Object.assign(files, await contents(reader, folder, path));
    } else {
      const bytes = await reader.readFile(folder + path);
      files[path] = Buffer.from(Object(bytes)).toString('latin1');
    }
  }
  return files;
}

const refused = async () => {
  throw new Error('Refused by the storage.');
};

// The real storage library runs in Node's own realm and uses its IndexedDB.
const nodeGlobal: typeof globalThis = process
  .getBuiltinModule('node:vm')
  .runInThisContext('globalThis');

async function openBrowserStorage(): Promise<ImportStore> {
  const fakeIndexedDb: typeof import('fake-indexeddb') = process
    .getBuiltinModule('node:module')
    .createRequire(__filename)('fake-indexeddb');
  nodeGlobal.indexedDB = new fakeIndexedDb.IDBFactory();
  window.indexedDB = nodeGlobal.indexedDB;
  // The build cache is kept in the page's memory when it is refused.
  navigator.storage.getDirectory = refused;
  const fsInstance = new GitFS(false);
  await fsInstance.init();
  const root = '/inBrowser';
  return {
    fsInstance,
    r: { repoName: 'library', fileSystemType: fsType.inBrowser },
    put: (path, text) =>
      fsInstance.inOneSave(`${root}/library`, async (files) => {
        await files.createDirRecursive(dirname(`${root}/${path}`));
        await files.fs.promises.writeFile(`${root}/${path}`, text);
      }),
    all: () => contents(zenFs.promises, root),
    refuseList: () => {
      const { inOneSave } = fsInstance;
      fsInstance.inOneSave = (path, work) =>
        inOneSave(path, (files) => {
          const promises = new Proxy(files.fs.promises, {
            get: (calls, name) =>
              name === 'readdir' ? refused : Reflect.get(calls, name),
          });
          files.fs = new Proxy(files.fs, {
            get: (calls, name) =>
              name === 'promises' ? promises : Reflect.get(calls, name),
          });
          return work(files);
        });
      return () => {
        fsInstance.inOneSave = inOneSave;
      };
    },
    refuseLessons: () => {
      jest
        .spyOn(fakeIndexedDb.IDBObjectStore.prototype, 'put')
        .mockImplementation(() => {
          throw new Error('Refused by the storage.');
        });
    },
    close: () => fsInstance.closeStore('browser-store'),
  };
}

async function openPickedFolder(ignoresCase: boolean): Promise<ImportStore> {
  setWebLocks(createWebLocks());
  const fsInstance = new GitFS(false);
  const folder = new TestFolder('library', ignoresCase);
  folder.put('.rapid-git/HEAD', 'ref: refs/heads/work\n');
  folder.put('.rapid-git/config', '[core]\n\trepositoryformatversion = 0\n');
  window.showDirectoryPicker = async () => folder.handle();
  const r = await fsInstance.openLocalRepo();
  // Only the picked folder can be reached, so there is no project beside it.
  const inProject = (path: string) => /^library\/(.+)/.exec(path)?.[1];
  const list = async (handle = folder.handle(), below = '/library') => {
    const files: Files = {};
    for await (const name of handle.keys()) {
      if (/^\.(rapid-)?git$/.test(name)) continue;
      const path = `${below}/${name}`;
      const child = await handle.getDirectoryHandle(name).catch(() => null);
      if (child)
        Object.assign(files, { [`${path}/`]: '' }, await list(child, path));
      else {
        const file = await (await handle.getFileHandle(name)).getFile();
        files[path] = Buffer.from(await file.arrayBuffer()).toString('latin1');
      }
    }
    return files;
  };
  return {
    fsInstance,
    r,
    put: async (path, text) => {
      const file = inProject(path);
      if (file) folder.put(file, text);
    },
    all: async () => ({
      ...(await list()),
      // The picked folder holds every file, so this place stays empty.
      ...(await contents(zenFs.promises, '/localFileSystem').catch(() => ({}))),
    }),
    refuseList: (below = '') => {
      folder.beforeRead = (call, path) =>
        call === 'keys' && path === below ? refused() : undefined;
      return () => {
        folder.beforeRead = () => undefined;
      };
    },
    refuseLessons: ({ andRemoval } = { andRemoval: false }) => {
      const { before } = folder;
      folder.before = (call, path, isCreation) =>
        (call === 'createWritable' && path.endsWith('.md')) ||
        (call === 'removeEntry' && andRemoval)
          ? refused()
          : before(call, path, isCreation);
    },
    makeFirst: (name, file, text) => {
      let isMade = false;
      folder.before = (call, path, isCreation) => {
        if (isMade || call !== 'getDirectoryHandle' || path !== name) return;
        if (!isCreation) return;
        isMade = true;
        folder.put(`${name}/${file}`, text);
      };
    },
    close: () => fsInstance.closeStore('picked-folders'),
  };
}

/** The calls of the desktop app that an import makes, on a disk in memory. */
async function openDesktop(): Promise<ImportStore> {
  const root = '/localFileSystem';
  const disk = createFsFromVolume(new Volume());
  const { promises } = disk;
  await promises.mkdir(`${root}/library`, { recursive: true });
  const reader = new GitFS(false);
  reader.fs = disk;
  const put = async (path: string, text: string | Uint8Array) => {
    await promises.mkdir(dirname(path), { recursive: true });
    await promises.writeFile(path, text);
  };
  const calls = {
    stat: async (path: string) => {
      const found = await promises.stat(path).catch(() => null);
      return (
        found && {
          isFile: found.isFile(),
          isDirectory: found.isDirectory(),
          isSymbolicLink: false,
          mtimeMs: found.mtimeMs,
          ctimeMs: found.ctimeMs,
          size: found.size,
          mode: found.mode,
        }
      );
    },
    exists: async (path: string) => disk.existsSync(path),
    readdir: async (path: string) =>
      (await promises.readdir(path)).map((name) => ({ name: String(name) })),
    mkdir: async (path: string, recursive: boolean) => {
      await promises.mkdir(path, { recursive });
    },
    readFile: async (path: string) =>
      Uint8Array.from(Object(await promises.readFile(path))),
    writeFile: put,
    rm: (path: string, recursive = false) =>
      promises.rm(path, { recursive, force: true }),
    getFolderStructure: reader.getFolderStructure,
  };
  Reflect.set(window, 'fsApi', calls);
  return {
    fsInstance: new GitFS(true),
    r: { repoName: 'library', fileSystemType: fsType.localFileSystem },
    put: (path, text) => put(`${root}/${path}`, text),
    all: () => contents(promises, root),
    refuseList: (below) => {
      const { readdir } = calls;
      const refusedPath = join(root, 'library', below ?? '');
      calls.readdir = (path) =>
        path === refusedPath ? refused() : readdir(path);
      return () => {
        calls.readdir = readdir;
      };
    },
    refuseLessons: ({ andRemoval } = { andRemoval: false }) => {
      const { writeFile } = calls;
      calls.writeFile = (path, text) =>
        path.endsWith('.md') ? refused() : writeFile(path, text);
      if (andRemoval) calls.rm = refused;
    },
    makeFirst: (name, file, text) => {
      const { mkdir } = calls;
      calls.mkdir = async (path, recursive) => {
        if (path === `${root}/library/${name}`)
          await put(`${path}/${file}`, text);
        await mkdir(path, recursive);
      };
    },
    close: async () => {
      Reflect.deleteProperty(window, 'fsApi');
    },
  };
}

export const importStores = {
  'browser storage': openBrowserStorage,
  'a picked folder': () => openPickedFolder(false),
  'a picked folder that ignores case': () => openPickedFolder(true),
  'the desktop app': openDesktop,
};
