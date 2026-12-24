import { bindContext } from '@zenfs/core';
import { IndexedDB } from '@zenfs/dom';
import { readFileSync } from 'fs';
import { join } from 'path';
import {
  browserProjects,
  BrowserStore,
  DraftFs,
  OpenedInAnotherTabError,
  PROJECT_DATABASE,
  StorageChangedError,
  StorageFullError,
  StorageStoppedError,
  WRITER_RECORD,
} from './browserStore';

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

const nodeRequire = process
  .getBuiltinModule('node:module')
  .createRequire(__filename);
const fakeIndexedDb: typeof import('fake-indexeddb') =
  nodeRequire('fake-indexeddb');
// The real storage libraries run in Node's own realm and use its IndexedDB.
const nodeGlobal: typeof globalThis = process
  .getBuiltinModule('node:vm')
  .runInThisContext('globalThis');
const nodeIndexedDb = Object.getOwnPropertyDescriptor(nodeGlobal, 'indexedDB');
const pageIndexedDb = window.indexedDB;
const { prototype: records } = fakeIndexedDb.IDBObjectStore;
const { prototype: transactions } = fakeIndexedDb.IDBTransaction;
const originalPut = records.put;

const course = '/inBrowser/course';
const slide = `${course}/lesson/slide.md`;
const manifest = `${course}/RC5.yaml`;
const media = `${course}/lesson/Assets/clip.mp4`;
const oldMedia = new Uint8Array(100_003).fill(1);
const newMedia = new Uint8Array(200_005).fill(2);

// The editor recorded this project with an older version of its storage library.
const olderProject: Record<string, string> = JSON.parse(
  readFileSync(
    join(
      __dirname,
      '../../../../../../apps/rapid-cmi5-electron-frontend/e2e/smoke/fixtures/project-from-zenfs-2.8.3.json',
    ),
    'utf8',
  ),
);

const stores: BrowserStore[] = [];

async function open() {
  const store = await BrowserStore.open();
  stores.push(store);
  return store;
}

/** Reads the mounted projects of a store, as the editor does. */
function reader(store: BrowserStore) {
  const { fs } = bindContext({ mounts: { '/inBrowser': store.mount } });
  return fs.promises;
}

/** Opens the projects as a page does that was just loaded, with stock ZenFS. */
async function openStock() {
  const mount = await IndexedDB.create({ storeName: PROJECT_DATABASE });
  // Reading would otherwise write the time of the read.
  mount.attributes.set('no_atime');
  await mount.ready();
  return bindContext({ mounts: { '/inBrowser': mount } }).fs.promises;
}

async function coldRead(paths: string[]) {
  const files = await openStock();
  return Promise.all(
    paths.map(async (path) => {
      const content = await files.readFile(path).catch(() => null);
      return content && Buffer.from(content).toString('latin1');
    }),
  );
}

const text = (data: string | Uint8Array) =>
  Buffer.from(data).toString('latin1');
const oldFiles = ['old slide', 'old manifest', oldMedia].map(text);
const newFiles = ['new slide', 'new manifest', newMedia].map(text);

async function writeCourse(fs: DraftFs) {
  await fs.promises.mkdir(`${course}/lesson/Assets`, { recursive: true });
  await fs.promises.writeFile(slide, 'old slide');
  await fs.promises.writeFile(manifest, 'old manifest');
  await fs.promises.writeFile(media, oldMedia);
}

async function changeCourse(fs: DraftFs) {
  await Promise.all([
    fs.promises.writeFile(slide, 'new slide'),
    fs.promises.writeFile(manifest, 'new manifest'),
    fs.promises.writeFile(media, newMedia),
  ]);
}

const readCourse = () => coldRead([slide, manifest, media]);

/** Opens a store that has one course in it. */
async function openCourse() {
  const store = await open();
  await store.save(writeCourse);
  return store;
}

/** Changes the database through a connection of its own. */
async function fromOutside(change: (store: IDBObjectStore) => void) {
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(PROJECT_DATABASE);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(PROJECT_DATABASE, 'readwrite');
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
    change(transaction.objectStore(PROJECT_DATABASE));
  });
  database.close();
}

/** Every stored key with its bytes. */
async function rawRecords() {
  const found = new Map<IDBValidKey, string>();
  await fromOutside((store) => {
    const request = store.openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      found.set(cursor.key, text(cursor.value));
      cursor.continue();
    };
  });
  return found;
}

const quotaError = () =>
  Object.assign(new Error('The quota has been exceeded.'), {
    name: 'QuotaExceededError',
  });

/** Refuses the writes that match, as a browser without free space does. */
function refusePuts(matches: (key: IDBValidKey | undefined) => boolean) {
  return jest.spyOn(records, 'put').mockImplementation(function (
    this: IDBObjectStore,
    value,
    key,
  ) {
    if (matches(key)) throw quotaError();
    return originalPut.call(this, value, key);
  });
}

beforeEach(() => {
  nodeGlobal.indexedDB = new fakeIndexedDb.IDBFactory();
  window.indexedDB = nodeGlobal.indexedDB;
});

afterEach(() => {
  jest.restoreAllMocks();
  stores.splice(0).forEach((store) => store.close());
  window.indexedDB = pageIndexedDb;
  if (nodeIndexedDb) {
    Object.defineProperty(nodeGlobal, 'indexedDB', nodeIndexedDb);
  } else {
    Reflect.deleteProperty(nodeGlobal, 'indexedDB');
  }
});

describe('a save that is refused', () => {
  it('leaves every old byte, whichever write fails', async () => {
    const store = await openCourse();
    const before = await rawRecords();
    let puts = 0;
    const count = refusePuts(() => {
      puts++;
      return false;
    });
    // The first run tells how many writes the save has.
    await store.save(changeCourse);
    const writes = puts;
    count.mockRestore();
    expect(writes).toBeGreaterThanOrEqual(6);
    await store.save(writeCourse);

    for (let failing = 1; failing <= writes; failing++) {
      let seen = 0;
      const refused = refusePuts(() => ++seen === failing);
      await expect(store.save(changeCourse)).rejects.toThrow(StorageFullError);
      refused.mockRestore();
      expect(await readCourse()).toEqual(oldFiles);
    }
    expect((await rawRecords()).size).toBe(before.size);
  });

  it('leaves every old byte when the browser aborts the commit', async () => {
    const store = await openCourse();
    const before = await rawRecords();
    const commit = jest
      .spyOn(transactions, 'commit')
      .mockImplementationOnce(function (this: IDBTransaction) {
        this.abort();
      });

    await expect(store.save(changeCourse)).rejects.toThrow();

    expect(commit).toHaveBeenCalled();
    expect(await rawRecords()).toEqual(before);
    expect(await readCourse()).toEqual(oldFiles);
    expect(await reader(store).readFile(slide, 'utf8')).toBe('old slide');
  });

  it('names the reason when the browser aborts between two writes', async () => {
    const store = await openCourse();
    const before = await rawRecords();
    jest.spyOn(records, 'put').mockImplementationOnce(function (
      this: IDBObjectStore,
      value,
      key,
    ) {
      const request = originalPut.call(this, value, key);
      this.transaction.abort();
      return request;
    });

    await expect(store.save(changeCourse)).rejects.toThrow(
      'so nothing was saved',
    );

    expect(await rawRecords()).toEqual(before);
    await store.save(changeCourse);
    expect(await readCourse()).toEqual(newFiles);
  });

  it('stores nothing when the work fails after some of its writes', async () => {
    const store = await openCourse();
    const before = await rawRecords();

    await expect(
      store.save(async (fs) => {
        await fs.promises.writeFile(slide, 'new slide');
        throw new Error('The second file is missing.');
      }),
    ).rejects.toThrow('The second file is missing.');

    expect(await rawRecords()).toEqual(before);
    expect(await reader(store).readFile(slide, 'utf8')).toBe('old slide');
  });

  it('can be repeated without a reload', async () => {
    const store = await openCourse();
    const refused = refusePuts((key) => key !== WRITER_RECORD);
    await expect(store.save(changeCourse)).rejects.toThrow(/no space left/i);
    refused.mockRestore();

    await store.save(changeCourse);

    expect(await readCourse()).toEqual(newFiles);
    expect(await reader(store).readFile(slide, 'utf8')).toBe('new slide');
  });
});

it('explains a connection that the browser has closed, and saves again', async () => {
  const store = await openCourse();
  // The browser asks for the connection to be closed before it upgrades.
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.open(PROJECT_DATABASE, 2);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      request.result.close();
      resolve();
    };
  });

  await expect(store.save(changeCourse)).rejects.toThrow(StorageStoppedError);

  await store.save(changeCourse);
  expect(await readCourse()).toEqual(newFiles);
});

describe('a save that is stored', () => {
  it('is readable by stock ZenFS, together with the writer number', async () => {
    const store = await openCourse();
    await store.save(changeCourse);

    expect(await readCourse()).toEqual(newFiles);
    const keys = [...(await rawRecords()).keys()];
    expect(keys.filter((key) => typeof key !== 'number')).toEqual([
      WRITER_RECORD,
    ]);
  });

  it('keeps every file that is created at the same time', async () => {
    const store = await openCourse();
    const names = Array.from({ length: 300 }, (_, i) => `file-${i}.md`);
    await store.save((fs) =>
      Promise.all(
        names.map((name) => fs.promises.writeFile(`${course}/${name}`, name)),
      ),
    );

    expect(await coldRead(names.map((name) => `${course}/${name}`))).toEqual(
      names,
    );
  });

  it('removes and renames files together', async () => {
    const store = await openCourse();
    await store.save(async (fs) => {
      await fs.promises.rm(media);
      await fs.promises.rename(`${course}/lesson`, `${course}/unit`);
    });

    expect(await coldRead([slide, media, `${course}/unit/slide.md`])).toEqual([
      null,
      null,
      'old slide',
    ]);
  });

  it('refuses a write that comes after the save has ended', async () => {
    const store = await openCourse();
    const fs = await store.save(async (draft) => draft);

    await expect(fs.promises.writeFile(slide, 'late')).rejects.toThrow();
    expect(await reader(store).readFile(slide, 'utf8')).toBe('old slide');
  });

  it.each(['none', 'some'])(
    'detects when %s of the changes reached storage',
    async (stored) => {
      const store = await openCourse();
      // Replace omitted writes with reads so the transaction still completes.
      const put = jest.spyOn(records, 'put').mockImplementation(function (
        this: IDBObjectStore,
        value,
        key,
      ) {
        if (
          stored === 'some' &&
          Buffer.from(value).toString() === 'new slide'
        ) {
          return originalPut.call(this, value, key);
        }
        return this.get(key ?? 0);
      });
      await expect(store.save(changeCourse)).rejects.toThrow(
        stored === 'none' ? /nothing was saved/ : /could not confirm/,
      );
      put.mockRestore();
      if (stored === 'none') {
        expect(await readCourse()).toEqual(oldFiles);
        await store.save(changeCourse);
        expect(await readCourse()).toEqual(newFiles);
      } else {
        await expect(store.save(changeCourse)).rejects.toThrow(
          /could not confirm/,
        );
        expect(await reader(store).readFile(slide, 'utf8')).toBe('old slide');
        expect(await readCourse()).toEqual([newFiles[0], ...oldFiles.slice(1)]);
      }
    },
  );

  it('returns the original result when a cold read confirms every change', async () => {
    const store = await openCourse();
    const originalGet = records.get;
    const get = jest.spyOn(records, 'get').mockImplementation(function (
      this: IDBObjectStore,
      key,
    ) {
      if (this.transaction.mode === 'readonly') throw new Error('Read error');
      return originalGet.call(this, key);
    });

    await expect(
      store.save(async (fs) => {
        await changeCourse(fs);
        return 'saved';
      }),
    ).resolves.toBe('saved');
    get.mockRestore();

    // The files were stored, so the store shows them after it was read again.
    expect(await reader(store).readFile(slide, 'utf8')).toBe('new slide');
  });
});

describe('a store that changed outside the tab', () => {
  it('is not overwritten when a file was changed', async () => {
    const store = await openCourse();
    await (await openStock()).writeFile(slide, 'other slide');

    await expect(store.save(changeCourse)).rejects.toThrow(StorageChangedError);

    expect(await readCourse()).toEqual(['other slide', ...oldFiles.slice(1)]);
    // The next save starts from the files that are stored now.
    expect(await reader(store).readFile(slide, 'utf8')).toBe('other slide');
    await store.save(changeCourse);
    expect(await readCourse()).toEqual(newFiles);
  });

  it('is not overwritten when a folder above the file was renamed', async () => {
    const store = await openCourse();
    await (await openStock()).rename(course, '/inBrowser/renamed');

    await expect(
      store.save((fs) => fs.promises.writeFile(slide, 'new slide')),
    ).rejects.toThrow(StorageChangedError);

    expect(await coldRead(['/inBrowser/renamed/lesson/slide.md'])).toEqual([
      'old slide',
    ]);
  });

  it('does not reuse the record of a file that was added', async () => {
    const store = await openCourse();
    const stock = await openStock();
    await stock.mkdir('/inBrowser/other');
    await stock.writeFile('/inBrowser/other/a.md', 'added');

    await expect(
      store.save((fs) => fs.promises.writeFile(`${course}/b.md`, 'new')),
    ).rejects.toThrow(StorageChangedError);

    expect(await coldRead(['/inBrowser/other/a.md'])).toEqual(['added']);
  });

  it('is never written again once another tab has opened it', async () => {
    const store = await openCourse();
    const second = await open();
    const before = await rawRecords();

    await expect(store.save(changeCourse)).rejects.toThrow(
      OpenedInAnotherTabError,
    );
    await expect(store.save(changeCourse)).rejects.toThrow(
      'Opened in another tab',
    );

    expect(await rawRecords()).toEqual(before);
    await second.save(changeCourse);
    expect(await readCourse()).toEqual(newFiles);
  });
});

describe('opening', () => {
  it('works on a full store, and the first save raises the number', async () => {
    (await openCourse()).close();
    const before = await rawRecords();
    const refused = refusePuts(() => true);
    const store = await open();

    expect(await reader(store).readFile(slide, 'utf8')).toBe('old slide');
    expect(await rawRecords()).toEqual(before);
    refused.mockRestore();
    await store.save(changeCourse);

    expect(await readCourse()).toEqual(newFiles);
    expect((await rawRecords()).get(WRITER_RECORD)).not.toBe(
      before.get(WRITER_RECORD),
    );
  });

  it('shows a project of an older version on a full store, and converts it in the first save with room', async () => {
    await restoreOlderProject();
    const before = await rawRecords();
    const isOlder = (data = '') => data.startsWith('{');
    const olderListings = async () =>
      [...(await rawRecords()).values()].filter(isOlder).length;
    const refused = refusePuts(() => true);
    const store = await open();

    const files = await filesIn(reader(store));
    expect(Object.keys(files)).toContain(
      '/inBrowser/sandbox/older-course/RC5.yaml',
    );
    await expect(store.save(writeCourse)).rejects.toThrow(StorageFullError);
    expect(await filesIn(reader(store))).toEqual(files);
    expect(await rawRecords()).toEqual(before);
    refused.mockRestore();

    await store.save(writeCourse);

    expect(await olderListings()).toBe(0);
    expect(await filesIn(await openStock())).toEqual({
      ...files,
      ...Object.fromEntries(
        [slide, manifest, media].map((path, i) => [path, oldFiles[i]]),
      ),
    });
  });

  it('stores a change that fits when the conversion of an older version does not', async () => {
    await restoreOlderProject();
    const older = new Set(
      [...(await rawRecords())]
        .filter(([, data]) => data.startsWith('{'))
        .map(([key]) => key),
    );
    const removed = '/inBrowser/sandbox/older-course/RC5.yaml';
    // Only the listings of the top folder and of that course have room.
    const changed: (IDBValidKey | undefined)[] = [1, 69];
    const refused = refusePuts(
      (key = '') => older.has(key) && !changed.includes(key),
    );
    const store = await open();
    const { [removed]: _content, ...rest } = await filesIn(reader(store));

    await store.save((fs) => fs.promises.readdir('/inBrowser'));
    await store.save(async (fs) => {
      await writeCourse(fs);
      // An author removes files to make room.
      await fs.promises.rm(removed);
    });

    refused.mockRestore();
    const stored = await filesIn(await openStock());
    expect(stored).toMatchObject(rest);
    expect(stored[slide]).toBe('old slide');
    expect(Object.keys(stored)).not.toContain(removed);
    // The two records of the removed file no longer take any room.
    const keys = new Set((await rawRecords()).keys());
    expect([70, 71].filter((key) => keys.has(key))).toEqual([]);
  });

  it('fails on a full store that has no projects yet', async () => {
    refusePuts(() => true);

    await expect(open()).rejects.toThrow(StorageFullError);
  });

  it('creates an object store that is missing', async () => {
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open(PROJECT_DATABASE);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        request.result.close();
        resolve();
      };
    });

    const store = await openCourse();

    expect(await reader(store).readFile(slide, 'utf8')).toBe('old slide');
  });

  it('shows a damaged project in the same way as stock ZenFS', async () => {
    (await openCourse()).close();
    const mount = await IndexedDB.create({ storeName: PROJECT_DATABASE });
    await mount.ready();
    const slideInode = await mount.stat('/course/lesson/slide.md');
    const assets = await mount.stat('/course/lesson/Assets');
    await fromOutside((store) => {
      store.delete(slideInode.ino);
      store.delete(assets.data);
    });
    const outcome = async (files: DraftFs['promises']) => {
      const calls = [
        files.readFile(slide, 'utf8'),
        files.stat(slide).then((stats) => stats.size),
        files.readFile(media, 'utf8'),
        files.stat(media).then((stats) => stats.size),
        files.readFile(manifest, 'utf8'),
        files.readdir(`${course}/lesson`),
        files.readdir(`${course}/lesson/Assets`),
      ];
      const settled = await Promise.allSettled<unknown>(calls);
      return settled.map((result) =>
        result.status === 'fulfilled' ? result.value : result.reason.code,
      );
    };

    const expected = await outcome(await openStock());
    expect(expected).toEqual(
      expect.arrayContaining(['ENOENT', 'old manifest']),
    );
    expect(await outcome(reader(await open()))).toEqual(expected);
  });
});

it('changes no record when a file is read', async () => {
  const store = await openCourse();
  const before = await rawRecords();

  await reader(store).readFile(slide);
  await store.save((fs) => fs.promises.readFile(slide));

  expect(await rawRecords()).toEqual(before);
});

describe('reading while a save is stored', () => {
  it('never mixes the bytes of two saves', async () => {
    const store = await openCourse();
    const files = reader(store);
    const wrong: number[] = [];
    let isSaving = true;
    const readAll = async () => {
      while (isSaving) {
        const data = await store.read(() => files.readFile(media));
        const expected = data.byteLength === oldMedia.length ? 1 : 2;
        if (data.some((byte: number) => byte !== expected))
          wrong.push(data.byteLength);
        // Reading never leaves the current task, and the database needs one.
        await new Promise((resolve) => setTimeout(resolve));
      }
    };
    const readers = [readAll(), readAll(), readAll()];

    for (let i = 0; i < 10; i++) {
      await store.save((fs) =>
        fs.promises.writeFile(media, i % 2 ? oldMedia : newMedia),
      );
    }
    isSaving = false;
    await Promise.all(readers);

    expect(wrong).toEqual([]);
  });

  it('waits for the running reads, and holds the new ones', async () => {
    const store = await openCourse();
    const files = reader(store);
    let finishFirst: () => void = () => undefined;
    const pause = new Promise<void>((resolve) => {
      finishFirst = resolve;
    });
    const first = store.read(async () => {
      const start = await files.readFile(slide, 'utf8');
      await pause;
      return [start, await files.readFile(slide, 'utf8')];
    });
    const save = store.save(changeCourse);
    // By then the save is stored, and only waits for the first read.
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(await readCourse()).toEqual(newFiles);
    const late = store.read(() => files.readFile(slide, 'utf8'));
    finishFirst();

    expect(await first).toEqual(['old slide', 'old slide']);
    expect(await late).toBe('new slide');
    await save;
  });
});

/** Every file below a folder, with its bytes. */
async function filesIn(files: DraftFs['promises'], folder = '/inBrowser') {
  const found: Record<string, string> = {};
  for (const entry of await files.readdir(folder, { withFileTypes: true })) {
    const path = `${folder}/${entry.name}`;
    if (entry.isDirectory()) {
      Object.assign(found, await filesIn(files, path));
    } else {
      found[path] = text(await files.readFile(path));
    }
  }
  return found;
}

/** Fills the database with the records of the older project. */
async function restoreOlderProject() {
  (await open()).close();
  await fromOutside((store) => {
    store.clear();
    for (const [key, record] of Object.entries(olderProject)) {
      const [length, content] = record.split(':');
      const data = new Uint8Array(Number(length));
      data.set(Buffer.from(content, 'base64'));
      store.put(data, Number(key));
    }
  });
}

describe('the format of the stored files', () => {
  it('is the one of stock ZenFS, in both directions', async () => {
    const store = await openCourse();
    await store.save(changeCourse);
    const stock = await openStock();
    const stored = await filesIn(reader(store));
    expect(await filesIn(stock)).toEqual(stored);

    await stock.writeFile(`${course}/stock.md`, 'written by stock');
    await stock.rm(media);
    store.close();
    const reopened = await open();

    const { [media]: _removed, ...rest } = stored;
    expect(await filesIn(reader(reopened))).toEqual({
      ...rest,
      [`${course}/stock.md`]: 'written by stock',
    });
  });

  it('has the same records as stock ZenFS writes', async () => {
    const sizes = async () =>
      [...(await rawRecords())]
        .filter(([key]) => key !== WRITER_RECORD)
        .map(([, data]) => data.length)
        .sort((left, right) => left - right);
    await openCourse();
    const ours = await sizes();

    nodeGlobal.indexedDB = new fakeIndexedDb.IDBFactory();
    window.indexedDB = nodeGlobal.indexedDB;
    const stock = await openStock();
    await stock.mkdir(`${course}/lesson/Assets`, { recursive: true });
    await stock.writeFile(slide, 'old slide');
    await stock.writeFile(manifest, 'old manifest');
    await stock.writeFile(media, oldMedia);

    expect(ours).toEqual(await sizes());
  });

  it('is updated for a project of an older version', async () => {
    await restoreOlderProject();
    expect(await browserProjects()).toEqual(['sandbox']);

    const files = await filesIn(reader(await open()));

    expect(Object.keys(files)).toEqual(
      expect.arrayContaining(['/inBrowser/sandbox/older-course/RC5.yaml']),
    );
    expect(await filesIn(await openStock())).toEqual(files);
  });
});

describe('the list of projects', () => {
  it('is read while another tab writes, and changes nothing', async () => {
    const store = await openCourse();
    await store.save(async ({ promises }) => {
      await promises.mkdir('/inBrowser/sandbox');
      await promises.mkdir('/inBrowser/.sandbox-setup');
      await promises.writeFile('/inBrowser/notes.md', 'not a project');
      for (let i = 0; i < 50; i++) {
        await promises.writeFile(`${course}/file-${i}.md`, 'text');
      }
    });
    const before = await rawRecords();
    const start = jest.spyOn(
      fakeIndexedDb.IDBDatabase.prototype,
      'transaction',
    );
    const get = jest.spyOn(records, 'get');

    expect((await browserProjects()).sort()).toEqual(['course', 'sandbox']);

    expect(start.mock.calls.map(([, mode]) => mode)).toEqual(['readonly']);
    expect(get.mock.calls.length).toBeLessThan(10);
    expect(await rawRecords()).toEqual(before);
    // The other tab is still the writer.
    await store.save(changeCourse);
    expect(await readCourse()).toEqual(newFiles);
  });

  it('is empty without a database, and creates none', async () => {
    expect(await browserProjects()).toEqual([]);
    expect(await indexedDB.databases()).toEqual([]);
  });
});
