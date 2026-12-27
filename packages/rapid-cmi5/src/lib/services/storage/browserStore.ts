import {
  bindContext,
  boundContexts,
  fs as pageFs,
  isDirectory,
  mounts,
  Store,
  StoreFS,
  Sync,
  SyncTransaction,
  umount,
  WrappedTransaction,
} from '@zenfs/core';
import { AuthorError } from '../course/authorError';
import { sandBoxSetupName } from '../course/messages';
import { hasErrorCode, hasErrorName } from '../git/gitErrors';
import { StorageAccessError, WriterLease } from './writerLock';

// The projects of this browser are one ZenFS file system in one IndexedDB
// object store. ZenFS itself writes every step of a file change in its own
// transaction, so a refused step leaves a file half written. Here a save works
// on a draft in memory, and one transaction stores all of its records or none.

/** The database, and the object store in it, that hold the projects. */
export const PROJECT_DATABASE = 'rc5DB';
const PROJECT_RECORDS = 'rc5DB';

/** Where every part of the editor finds the projects of this browser. */
export const PROJECTS_MOUNT = '/inBrowser';

/**
 * The record that counts the tabs that have opened the store to write it. Its
 * key is text, because ZenFS uses the numbers for its own records.
 */
export const WRITER_RECORD = 'writer';

/** The record that describes the root folder of the projects. */
const ROOT_RECORD = 0;

/** The highest record number that fits the inode format of ZenFS. */
const MAX_RECORD_ID = 0xffffffff;

/** The storage of the browser has no room for a change. */
export class StorageFullError extends AuthorError {
  readonly code = 'ENOSPC';

  constructor() {
    super(
      'There is no space left in the storage of this browser, so nothing was saved. Free some space, then try again.',
    );
    this.name = 'StorageFullError';
  }
}

/** Another tab has become the writer of the store. */
export class OpenedInAnotherTabError extends StorageAccessError {
  constructor() {
    super(
      'Opened in another tab. This tab may no longer write the projects, so nothing was saved.',
    );
    this.name = 'OpenedInAnotherTabError';
  }
}

/** The stored files are not the ones that a change was based on. */
export class StorageChangedError extends AuthorError {
  constructor() {
    super(
      'The project files were changed outside this tab, so nothing was saved. Check the project, then try again.',
    );
    this.name = 'StorageChangedError';
  }
}

/** The browser gave a transaction up without telling a reason. */
export class StorageStoppedError extends AuthorError {
  constructor() {
    super(
      'The browser stopped writing the project storage, so nothing was saved. Try again.',
    );
    this.name = 'StorageStoppedError';
  }
}

/** The browser reported a save as stored, but it does not read back. */
export class SaveNotConfirmedError extends AuthorError {
  constructor() {
    super(
      'The browser could not confirm what was saved. Copy your edits before reloading the page to check the project.',
    );
    this.name = 'SaveNotConfirmedError';
  }
}

/** The new content of each changed record, or nothing for a removed one. */
type Changes = Map<number, Uint8Array | undefined>;

/** The changes of a save, in the order in which they are stored. */
type Delta = [id: number, data: Uint8Array | undefined][];

/** The bytes of a stored value. A value of another type counts as missing. */
function asBytes(value: unknown): Uint8Array | undefined {
  return ArrayBuffer.isView(value)
    ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
    : undefined;
}

const WORD = BigUint64Array.BYTES_PER_ELEMENT;

/** Compares two records, eight bytes at a time because media can be large. */
function sameBytes(
  left: Uint8Array | undefined,
  right: Uint8Array | undefined,
) {
  if (!left || !right) return left === right;
  if (left.byteLength !== right.byteLength) return false;
  const aligned = left.byteOffset % WORD === 0 && right.byteOffset % WORD === 0;
  const words = aligned ? Math.floor(left.byteLength / WORD) : 0;
  if (words) {
    const leftWords = new BigUint64Array(left.buffer, left.byteOffset, words);
    const rightWords = new BigUint64Array(
      right.buffer,
      right.byteOffset,
      words,
    );
    for (let i = 0; i < words; i++) {
      if (leftWords[i] !== rightWords[i]) return false;
    }
  }
  for (let i = words * WORD; i < left.byteLength; i++) {
    if (left[i] !== right[i]) return false;
  }
  return true;
}

/** Resolves with the result of a request, inside its transaction. */
function resultOf<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Aborts a transaction, unless the browser has already ended it. */
function abort(transaction: IDBTransaction) {
  try {
    transaction.abort();
  } catch (error) {
    if (!hasErrorName(error, 'InvalidStateError')) throw error;
  }
}

function startTransaction(database: IDBDatabase, mode: IDBTransactionMode) {
  try {
    return database.transaction(PROJECT_RECORDS, mode, {
      // The browser must have written the files before the author hears of it.
      durability: 'strict',
    });
  } catch (error) {
    // The browser can close a connection at any time, and says so only here.
    throw hasErrorName(error, 'InvalidStateError')
      ? new StorageStoppedError()
      : error;
  }
}

/**
 * Runs work in one transaction and resolves once the browser has completed it.
 * Any failure aborts the transaction, so that none of its writes stay. The work
 * may only wait for requests of this transaction.
 */
async function inTransaction<T>(
  database: IDBDatabase,
  mode: IDBTransactionMode,
  work: (records: IDBObjectStore) => Promise<T>,
): Promise<T> {
  const transaction = startTransaction(database, mode);
  const finished = new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () =>
      reject(transaction.error ?? new StorageStoppedError());
  });
  const run = async () => {
    const result = await work(transaction.objectStore(PROJECT_RECORDS));
    transaction.commit();
    return result;
  };
  try {
    const [result] = await Promise.all([run(), finished]);
    return result;
  } catch (error) {
    abort(transaction);
    await Promise.allSettled([finished]);
    // Requests of an aborted transaction fail with errors that say nothing.
    const isAfterAbort =
      hasErrorName(error, 'AbortError') ||
      hasErrorName(error, 'TransactionInactiveError');
    const cause =
      transaction.error ?? (isAfterAbort ? new StorageStoppedError() : error);
    throw hasErrorName(cause, 'QuotaExceededError')
      ? new StorageFullError()
      : cause;
  }
}

function openVersion(version?: number): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(PROJECT_DATABASE, version);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(PROJECT_RECORDS)) {
        database.createObjectStore(PROJECT_RECORDS);
      }
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const database = request.result;
      // Another page can only upgrade or delete the database once this closes.
      database.onversionchange = () => database.close();
      resolve(database);
    };
  });
}

async function openDatabase(): Promise<IDBDatabase> {
  const database = await openVersion();
  if (database.objectStoreNames.contains(PROJECT_RECORDS)) return database;
  // A start that was cut short can leave a database without its object store.
  const next = database.version + 1;
  database.close();
  return openVersion(next);
}

/** Everything that the store held at one moment. */
interface Snapshot {
  records: Map<number, Uint8Array>;
  writer: Uint8Array | undefined;
}

/** Reads every record. Both requests return them in the order of the keys. */
async function readSnapshot(store: IDBObjectStore): Promise<Snapshot> {
  const keyRequest = store.getAllKeys();
  const valueRequest = store.getAll();
  const [keys, values] = await Promise.all([
    resultOf(keyRequest),
    resultOf<unknown[]>(valueRequest),
  ]);
  const records = new Map<number, Uint8Array>();
  let writer: Uint8Array | undefined;
  keys.forEach((key, index) => {
    const bytes = asBytes(values[index]);
    if (key === WRITER_RECORD) writer = bytes;
    if (typeof key === 'number' && bytes) records.set(key, bytes);
  });
  return { records, writer };
}

/** The writer number that follows the stored one. */
function nextWriter(current: Uint8Array | undefined): Uint8Array {
  const next = new Uint8Array(WORD);
  const stored =
    current?.byteLength === WORD
      ? new DataView(current.buffer, current.byteOffset).getBigUint64(0)
      : 0n;
  new DataView(next.buffer).setBigUint64(0, stored + 1n);
  return next;
}

/** What a ZenFS store needs from the records behind it. */
interface RecordSource {
  get(id: number): Uint8Array | undefined;
  apply(changes: Changes): void;
  allocate(): [ino: number, data: number];
}

/** One file system call. ZenFS commits its changes together or drops them. */
class RecordTransaction extends SyncTransaction<RecordStore> {
  private readonly changes: Changes = new Map();

  private current(id: number) {
    return this.changes.has(id)
      ? this.changes.get(id)
      : this.store.records.get(id);
  }

  override async keys(): Promise<Iterable<number>> {
    throw new Error('The records of a store cannot be listed in a call.');
  }

  /** Returns a copy, because ZenFS changes what it has read in place. */
  override getSync(id: number, offset: number, end?: number) {
    return this.current(id)?.slice(offset, end);
  }

  override setSync(id: number, data: Uint8Array, offset?: number) {
    const old = offset === undefined ? undefined : this.current(id);
    const start = offset ?? 0;
    const end = start + data.byteLength;
    const next = new Uint8Array(Math.max(old?.byteLength ?? 0, end));
    if (old && (start > 0 || end < old.byteLength)) next.set(old);
    next.set(data, start);
    this.changes.set(id, next);
  }

  override removeSync(id: number) {
    this.changes.set(id, undefined);
  }

  override commitSync() {
    if (this.changes.size) this.store.records.apply(this.changes);
  }

  override abortSync() {
    this.changes.clear();
  }
}

class RecordStore implements Store {
  readonly name = PROJECT_DATABASE;
  readonly flags = ['partial', 'atomic'] as const;

  constructor(readonly records: RecordSource) {}

  sync() {
    return Promise.resolve();
  }

  transaction() {
    return new RecordTransaction(this);
  }

  allocId() {
    return this.records.allocate();
  }
}

/**
 * The file system over a set of records. Every call runs in one step, so calls
 * that are started together cannot overwrite each other's folder listing.
 */
class RecordFS extends Sync(StoreFS)<RecordStore> {
  constructor(records: RecordSource) {
    super(new RecordStore(records));
    this.attributes.set('no_atime');
    // Without its own tables, ZenFS reads each folder above a path. A save then
    // also compares those folders, and notices one that was renamed meanwhile.
    this.attributes.set('no_id_tables', true);
  }

  /** Mounting needs no preparation, because a store is ready once it is open. */
  override ready = async () => undefined;

  /** Reports an entry without its record as missing, as with the tables. */
  protected override findInodeSync(tx: WrappedTransaction, path: string) {
    try {
      return super.findInodeSync(tx, path);
    } catch (error) {
      if (!hasErrorCode(error, 'ENODATA')) throw error;
      throw Object.assign(new Error(`ENOENT: no such file, '${path}'`), {
        code: 'ENOENT',
      });
    }
  }
}

/** The changes of one save, over records that stay as they are. */
class Draft implements RecordSource {
  readonly changes: Changes = new Map();
  /** Every stored record that the save has relied on, also a missing one. */
  readonly used = new Set<number>();
  /** The folder listings that were only rewritten from an older format. */
  private converted: Changes = new Map();
  private isClosed = false;

  constructor(
    private readonly base: ReadonlyMap<number, Uint8Array>,
    readonly allocate: () => [ino: number, data: number],
  ) {}

  get(id: number) {
    if (this.changes.has(id)) return this.changes.get(id);
    this.used.add(id);
    return this.base.get(id);
  }

  apply(changes: Changes) {
    // A write that nobody waited for would be lost without a word.
    if (this.isClosed) throw new Error('This save has already ended.');
    changes.forEach((data, id) => {
      this.used.add(id);
      this.changes.set(id, data);
    });
  }

  /** Rewrites the folder listings of an older version, before the save's work. */
  convert(mount: StoreFS) {
    mount.readySync();
    this.converted = new Map(this.changes);
  }

  close() {
    this.isClosed = true;
  }

  /** What to store, in a fixed order and without what the save made and undid. */
  delta(): Delta {
    return [...this.changes]
      .filter(([id, data]) => data || this.base.has(id))
      .sort(([left], [right]) => left - right);
  }

  /** What to store when there is no room for the conversion. */
  deltaOfWork(): Delta {
    return this.delta().filter(
      ([id, data]) => !data || this.converted.get(id) !== data,
    );
  }
}

/** The file system calls of a save, which only that save can use. */
export type DraftFs = typeof pageFs;

/** Runs work on a draft, through a mount table that only the work can see. */
async function onDraft<T>(
  draft: Draft,
  work: (fs: DraftFs, mount: StoreFS) => Promise<T>,
): Promise<T> {
  const mount = new RecordFS(draft);
  const context = bindContext({
    mounts: { ...Object.fromEntries(mounts), [PROJECTS_MOUNT]: mount },
  });
  try {
    // A bound context has every call except the ones that change the mounts.
    return await work({ ...pageFs, ...context.fs }, mount);
  } finally {
    // This also writes what ZenFS still keeps for open files to the draft.
    umount.call(context, PROJECTS_MOUNT);
    boundContexts.delete(context.id);
    draft.close();
  }
}

/**
 * The projects of this browser, opened by the one tab that may write them. It
 * keeps every record in memory, as ZenFS did. Readers see the last save that
 * was stored, never a part of one.
 */
export class BrowserStore {
  private records = new Map<number, Uint8Array>();
  /** The stored writer number that this tab expects to find in every save. */
  private writer: Uint8Array | undefined;
  /** Whether this tab has raised the writer number yet. */
  private isCounted = false;
  private isLost = false;
  private writing?: IDBTransaction;
  private unconfirmed?: SaveNotConfirmedError;
  /** Whether the records in memory may differ from the stored ones. */
  private isStale = false;
  /** Whether folder listings may still have the format of an older version. */
  private isUnconverted = true;
  private nextId = 2;

  /** Settles when every save that was started so far has ended. */
  running: Promise<unknown> | undefined;
  private reads = 0;
  private onReadsDone: () => void = () => undefined;
  private publishing: Promise<void> | undefined;

  /** The stored projects, for reading only. */
  readonly mount: StoreFS = new RecordFS({
    get: (id) => this.records.get(id),
    apply: () => {
      throw new Error('Browser projects can only be changed by a save.');
    },
    allocate: () => this.allocate(),
  });

  private constructor(private database: IDBDatabase) {}

  /**
   * Opens the store for writing. The tab must hold the writer lock.
   * It also opens when the storage is full, so that projects can be read and
   * exported. The first save with room then raises the writer number and
   * converts the folder listings of an older version.
   */
  static async open(lease?: WriterLease): Promise<BrowserStore> {
    const store = new BrowserStore(await openDatabase());
    try {
      if (lease && !lease.canWrite) throw new OpenedInAnotherTabError();
      lease?.onLost(() => {
        store.isLost = true;
        if (store.writing) abort(store.writing);
      });
      await store.load();
      // The first save creates the root folder of a new store.
      await store.save(async () => undefined);
      return store;
    } catch (error) {
      store.close();
      throw error;
    }
  }

  /** A lock loss must also stop a draft that has already finished its work. */
  private async write<T>(work: (records: IDBObjectStore) => Promise<T>) {
    if (this.isLost) throw new OpenedInAnotherTabError();
    try {
      return await inTransaction(this.database, 'readwrite', (records) => {
        this.writing = records.transaction;
        return work(records);
      });
    } catch (error) {
      if (this.isLost) throw new OpenedInAnotherTabError();
      throw error;
    } finally {
      this.writing = undefined;
    }
  }

  private async load() {
    let snapshot: Snapshot;
    try {
      snapshot = await this.write(async (records) => {
        const found = await readSnapshot(records);
        found.writer = nextWriter(found.writer);
        records.put(found.writer, WRITER_RECORD);
        return found;
      });
      this.isCounted = true;
    } catch (error) {
      if (!(error instanceof StorageFullError)) throw error;
      snapshot = await inTransaction(this.database, 'readonly', readSnapshot);
    }
    this.writer = snapshot.writer;
    this.show(snapshot.records);
  }

  private show(records: Map<number, Uint8Array>) {
    let last = 1;
    for (const id of records.keys()) last = Math.max(last, id);
    // A file has two records, and ZenFS gives the first one an even number.
    this.nextId = last + 1 + ((last + 1) % 2);
    this.records = records;
  }

  private allocate(): [ino: number, data: number] {
    const id = this.nextId;
    if (id >= MAX_RECORD_ID) throw new StorageFullError();
    this.nextId += 2;
    return [id, id + 1];
  }

  /**
   * Runs work on a draft and stores all of its changes, or none when anything
   * fails. Saves run one after another, so the work must only use the file
   * system it is given and never start another save.
   */
  save<T>(work: (fs: DraftFs, mount: StoreFS) => Promise<T>): Promise<T> {
    const save = Promise.resolve(this.running).then(() => this.runSave(work));
    const running = Promise.allSettled([save]).then(() => {
      if (this.running === running) this.running = undefined;
    });
    this.running = running;
    return save;
  }

  private async runSave<T>(
    work: (fs: DraftFs, mount: StoreFS) => Promise<T>,
  ): Promise<T> {
    if (this.isLost) throw new OpenedInAnotherTabError();
    if (this.unconfirmed) throw this.unconfirmed;
    if (this.isStale) await this.reopen();
    const draft = new Draft(this.records, () => this.allocate());
    const result = await onDraft(draft, async (fs, mount) => {
      if (this.isUnconverted) draft.convert(mount);
      return work(fs, mount);
    });
    if (this.isLost) throw new OpenedInAnotherTabError();
    let delta: Delta;
    try {
      delta = await this.storeDraft(draft);
    } catch (error) {
      await this.recover(error);
      throw error;
    }
    if (!delta.length) return result;
    await this.publish(() => {
      delta.forEach(([id, data]) => {
        if (data) this.records.set(id, data);
        else this.records.delete(id);
      });
    });
    return result;
  }

  /** Stores a draft and returns what was stored. */
  private async storeDraft(draft: Draft): Promise<Delta> {
    const delta = draft.delta();
    try {
      if (delta.length) await this.store(delta, draft.used);
      this.isUnconverted = false;
      return delta;
    } catch (error) {
      const canWait = this.isUnconverted && this.records.has(ROOT_RECORD);
      if (!canWait || !(error instanceof StorageFullError)) throw error;
    }
    // Older listings can still be read, so the conversion waits for a save that
    // has room for it.
    const needed = draft.deltaOfWork();
    if (needed.length) await this.store(needed, draft.used);
    return needed;
  }

  private async store(delta: Delta, used: Set<number>) {
    const writer = this.isCounted ? this.writer : nextWriter(this.writer);
    await this.write(async (records) => {
      const stored = asBytes(await resultOf(records.get(WRITER_RECORD)));
      if (!sameBytes(stored, this.writer)) throw new OpenedInAnotherTabError();
      await Promise.all(
        [...used].map(async (id) => {
          const data = asBytes(await resultOf(records.get(id)));
          if (!sameBytes(data, this.records.get(id))) {
            throw new StorageChangedError();
          }
        }),
      );
      if (!this.isCounted) records.put(writer, WRITER_RECORD);
      delta.forEach(([id, data]) => {
        if (data) records.put(data, id);
        else records.delete(id);
      });
    });
    this.writer = writer;
    this.isCounted = true;
    await this.confirm(delta);
  }

  /** Reads a save back, because only what can be read again is saved. */
  private async confirm(delta: Delta) {
    const isStored = await inTransaction(
      this.database,
      'readonly',
      async (records) => {
        const matches = await Promise.all(
          delta.map(async ([id, data]) =>
            sameBytes(asBytes(await resultOf(records.get(id))), data),
          ),
        );
        return matches.every(Boolean);
      },
    ).catch(() => false);
    if (isStored) return;

    // A failed read can follow a successful commit. Only a complete rollback
    // is safe to repeat, because a second move can separate slides from media.
    const stored = await this.readCold().catch(() => {
      throw new SaveNotConfirmedError();
    });
    if (delta.every(([id, data]) => sameBytes(stored.get(id), data))) return;
    if (
      delta.every(([id]) => sameBytes(stored.get(id), this.records.get(id)))
    ) {
      throw new StorageStoppedError();
    }
    throw new SaveNotConfirmedError();
  }

  /** Prepares for the next attempt after a save that was not stored. */
  private async recover(error: unknown) {
    if (error instanceof SaveNotConfirmedError) {
      this.unconfirmed = error;
      return;
    }
    if (error instanceof OpenedInAnotherTabError) {
      this.isLost = true;
      return;
    }
    this.isStale = true;
    await this.reopen().catch((reason) => {
      // The next save tries again and then reports this reason.
      console.warn('[rc5] the project storage could not be reopened', reason);
    });
  }

  /** Reads the store again from a new connection. */
  private async readCold() {
    this.database.close();
    this.database = await openDatabase();
    const snapshot = await inTransaction(
      this.database,
      'readonly',
      readSnapshot,
    );
    if (!sameBytes(snapshot.writer, this.writer)) {
      this.isLost = true;
      throw new OpenedInAnotherTabError();
    }
    return snapshot.records;
  }

  private async reopen() {
    const records = await this.readCold();
    await this.publish(() => this.show(records));
    this.isStale = false;
  }

  /**
   * Runs one read of the mounted files. A read has several steps, and a save
   * must not change the files between them.
   */
  async read<T>(work: () => Promise<T>): Promise<T> {
    while (this.publishing) await this.publishing;
    this.reads++;
    try {
      return await work();
    } finally {
      this.reads--;
      if (!this.reads) this.onReadsDone();
    }
  }

  /** Changes the records once no read is running, and holds new reads. */
  private async publish(change: () => void) {
    let done: () => void = () => undefined;
    this.publishing = new Promise((resolve) => {
      done = resolve;
    });
    if (this.reads) {
      await new Promise<void>((resolve) => {
        this.onReadsDone = resolve;
      });
    }
    change();
    this.publishing = undefined;
    done();
  }

  close() {
    this.database.close();
  }
}

/** Opens the database only if there is one, because opening creates it. */
function openExisting(): Promise<IDBDatabase | undefined> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(PROJECT_DATABASE);
    let isMissing = false;
    request.onupgradeneeded = () => {
      isMissing = true;
      // The browser then removes the empty database again.
      request.transaction?.abort();
    };
    request.onerror = () => {
      if (isMissing) resolve(undefined);
      else reject(request.error);
    };
    request.onsuccess = () => resolve(request.result);
  });
}

/** The names of the folders at the top of the projects. */
function topFolders(projects: RecordFS): string[] {
  const read = <T>(call: () => T): T | undefined => {
    try {
      return call();
    } catch (error) {
      // The record of an entry can be missing from a damaged store.
      if (hasErrorCode(error, 'ENOENT')) return undefined;
      throw error;
    }
  };
  const names = read(() => projects.readdirSync('/')) ?? [];
  return names.filter((name) => {
    const entry = read(() => projects.statSync(`/${name}`));
    return entry && isDirectory(entry);
  });
}

/**
 * Lists the projects of this browser, also while another tab writes them. It
 * needs no lock, changes nothing and reads only the records of the list.
 */
export async function browserProjects(): Promise<string[]> {
  const database = await openExisting();
  if (!database) return [];
  try {
    if (!database.objectStoreNames.contains(PROJECT_RECORDS)) return [];
    return await inTransaction(database, 'readonly', async (stored) => {
      const records = new Map<number, Uint8Array>();
      const asked = new Set<number>();
      for (;;) {
        const draft = new Draft(records, () => {
          throw new Error('Listing the projects must not create a file.');
        });
        const folders = topFolders(new RecordFS(draft));
        // Each round finds the records that the next round needs.
        const missing = [...draft.used].filter((id) => !asked.has(id));
        if (!missing.length) {
          return folders.filter((name) => name !== sandBoxSetupName);
        }
        await Promise.all(
          missing.map(async (id) => {
            asked.add(id);
            const data = asBytes(await resultOf(stored.get(id)));
            if (data) records.set(id, data);
          }),
        );
      }
    });
  } finally {
    database.close();
  }
}
