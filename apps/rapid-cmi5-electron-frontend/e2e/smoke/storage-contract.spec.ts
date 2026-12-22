// The picked folder reader lists folders with their async iterators.
/// <reference lib="dom.asynciterable" />
import {
  BrowserContext,
  chromium,
  expect,
  Locator,
  Page,
  test,
} from '@playwright/test';
import { build } from 'esbuild';
import git from 'isomorphic-git';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  completedSaveProblems,
  ContractRun,
  describeInjection,
  fixtureAuthor,
  fixtureBranch,
  fixtureFiles,
  fixturePaths,
  Injection,
  MatrixPoint,
  Outcome,
  outcomes,
  pastedImage,
  pointName,
  ProjectFiles,
  ProjectSnapshot,
  receiptProblems,
  requiredInjections,
  Revisions,
  saveTime,
  SaveReceipt,
  Scenario,
  ScenarioId,
  scenarios,
  snapshotProject,
  stableReopenProblems,
  StorageStep,
} from '@rapid-cmi5/storage-contract';

// Each backend seeds the shared contract's fixture course, the editor
// performs a scenario and saves it, the backend's own storage layer refuses
// one step of the save or the page is killed right after one, and then the
// project is reopened in a new browser context twice and read cold each time
// by a reader that is not the editor. The picked folder's Git objects are
// written several at once, so its harness numbers them by path and matches
// each call of an interrupted run to the control's call of the same kind,
// path and size.
//
// Cases that other specs already mark are not repeated here: an empty slide
// after a refused larger save and its full disk message
// (bug-near-full-slide.spec.ts), a damaged Git object reused by a retry
// (bug-near-full-git.spec.ts), two tabs that save the same project
// (bug-concurrent-tabs.spec.ts), a tab closed during a save and a storage call
// that never answers (bug-interrupted-save.spec.ts), a refused folder creation
// in a picked folder (bug-picked-folder.spec.ts), a second tab that erases an
// export cache (bug-export-cache.spec.ts) and a mount that never finishes
// (packages/rapid-cmi5/src/lib/bugCases/mountRecovery.spec.tsx). The slide
// emptied here is the same loss as the first of them, met at every write of
// every scenario rather than once.

const readerPath = '/__storage-contract-reader';

/** The fixture course committed once by Git in a temporary folder, as its files. */
async function fixtureRepository(gitDirectory: string): Promise<ProjectFiles> {
  const dir = fs.mkdtempSync(join(tmpdir(), 'rc5-contract-'));
  try {
    const repo = { fs, dir, gitdir: join(dir, gitDirectory) };
    await git.init({ ...repo, defaultBranch: fixtureBranch });
    for (const [path, bytes] of Object.entries(fixtureFiles)) {
      fs.mkdirSync(join(dir, path, '..'), { recursive: true });
      fs.writeFileSync(join(dir, path), bytes);
      await git.add({ ...repo, filepath: path });
    }
    for (const [key, value] of [
      ['user.name', fixtureAuthor.name],
      ['user.email', fixtureAuthor.email],
    ]) {
      await git.setConfig({ ...repo, path: key, value });
    }
    await git.commit({
      ...repo,
      message: 'Fixture course',
      author: fixtureAuthor,
    });
    const files: ProjectFiles = {};
    for (const entry of fs.readdirSync(dir, {
      recursive: true,
      withFileTypes: true,
    })) {
      const path = relative(dir, join(entry.parentPath, entry.name));
      files[path] = entry.isDirectory()
        ? null
        : new Uint8Array(fs.readFileSync(join(dir, path)));
    }
    return files;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

type EncodedFiles = Record<string, string | null>;

function encodeFiles(files: ProjectFiles): EncodedFiles {
  return Object.fromEntries(
    Object.entries(files).map(([path, bytes]) => [
      path,
      bytes ? Buffer.from(bytes).toString('base64') : null,
    ]),
  );
}

function decodeFiles(files: EncodedFiles): ProjectFiles {
  return Object.fromEntries(
    Object.entries(files).map(([path, data]) => [
      path,
      data === null ? null : new Uint8Array(Buffer.from(data, 'base64')),
    ]),
  );
}

/**
 * One call a page made to its storage layer, numbered in the order it was
 * made. `step` is the storage step it belongs to: a database transaction or a
 * single handle call. `target` names what it acted on: a database key or a
 * path.
 */
interface StorageCall {
  ordinal: number;
  step: number;
  kind: 'put' | StorageStep['action'];
  target: string;
  size: number;
  refused: boolean;
  /** For the database: the entries of a folder listing the call stored. */
  listing?: Record<string, number>;
  /** For the database: the first number of the record, which in an inode is the key of its data. */
  head?: number;
}

interface StorageLog {
  calls: StorageCall[];
  /** How each step ended, in the order the page saw it. */
  endings: { step: number; ending: 'complete' | 'abort' }[];
}

/** What a backend needs to name its steps: for the database, whose record each key is. */
type StepNames = Record<string, { path: string; part: string }>;

/** The parts of a contract run that differ between backends. */
interface Backend {
  name: string;
  gitDirectory: string;
  /** Writes the fixture repository where the editor will look for it. */
  seed(context: BrowserContext, files: EncodedFiles): Promise<void>;
  /** Reads the whole project cold, without the editor. */
  read(
    context: BrowserContext,
  ): Promise<{ snapshot: ProjectSnapshot; names: StepNames }>;
  /**
   * Opens the project in the editor and waits until it is ready to save or
   * shows an error. Returns null when it opened, or what the author saw.
   */
  open(page: Page): Promise<string | null>;
  /**
   * Starts logging storage calls and arms the injection. `control` is the log
   * of the save that was not interrupted, for a backend whose calls can arrive
   * in a different order from run to run.
   */
  instrument(
    page: Page,
    injection: Injection | null,
    control: StorageLog | null,
  ): Promise<void>;
  /** Numbers the steps of a save that was not interrupted. */
  order(log: StorageLog): StorageLog;
  steps(log: StorageLog, names: StepNames): StorageStep[];
}

/**
 * Waits until the project is ready or the editor reports why it is not, and
 * returns null or that report. An editor that shows neither within the time
 * limit is reported as such, because a project that does not open is an
 * outcome of the contract and not a failure of the harness.
 */
async function settleOpening(page: Page, ready: Locator) {
  const failed = page.getByRole('alert').or(page.getByText(/^Failed to /));
  const settled = await ready
    .or(failed)
    .first()
    .waitFor({ timeout: 20_000 })
    .then(
      () => true,
      () => false,
    );
  if (await ready.isVisible()) return null;
  return settled
    ? `the editor showed "${await failed.first().innerText()}"`
    : 'the editor showed neither the project nor an error within 20 seconds';
}

/** A page of the editor's origin that holds no editor. */
async function openBlankPage(context: BrowserContext) {
  const page = await context.newPage();
  await page.route('**' + readerPath, (route) =>
    route.fulfill({ contentType: 'text/html', body: '<title>reader</title>' }),
  );
  await page.goto(readerPath);
  return page;
}

declare const reader: Pick<typeof import('@zenfs/core'), 'configure' | 'fs'> &
  Pick<typeof import('@zenfs/dom'), 'IndexedDB'>;

let readerScript: Promise<string> | undefined;

/** A blank page with a file system reader of its own over the editor's database. */
async function openReader(context: BrowserContext) {
  readerScript ??= build({
    stdin: {
      contents: `
        export { configure, fs } from '@zenfs/core';
        export { IndexedDB } from '@zenfs/dom';
      `,
      resolveDir: __dirname,
    },
    bundle: true,
    globalName: 'reader',
    write: false,
  }).then(({ outputFiles }) => outputFiles[0].text);
  const page = await openBlankPage(context);
  await page.addScriptTag({ content: await readerScript });
  await page.evaluate(async () => {
    const store = await reader.IndexedDB.create({ storeName: 'rc5DB' });
    // Recording read times would write to the database being inspected.
    store.attributes.set('no_atime', undefined);
    await reader.configure({ mounts: { '/inBrowser': store } });
  });
  return page;
}

const browserRoot = '/inBrowser/sandbox';

/**
 * The editor keeps the sandbox project in its own IndexedDB database, one
 * transaction per file system change. Each read-write transaction is a step.
 * A refusal makes the step's first request and then aborts its transaction,
 * so the database keeps none of it. A kill waits for the step's transaction
 * to complete, then holds the database with a transaction of its own so that
 * no later step can start, and the browser process is killed.
 */
const browserStorage: Backend = {
  name: 'browser storage',
  gitDirectory: '.rapid-git',

  async seed(context, files) {
    const page = await openReader(context);
    await page.evaluate(
      async ({ root, files }) => {
        const io = reader.fs.promises;
        await io.mkdir(root, { recursive: true });
        for (const [path, data] of Object.entries(files)) {
          if (data === null) await io.mkdir(root + '/' + path);
          else
            await io.writeFile(
              root + '/' + path,
              Uint8Array.from(atob(data), (char) => char.charCodeAt(0)),
            );
        }
      },
      { root: browserRoot, files },
    );
    await page.close();
  },

  async read(context) {
    const page = await openReader(context);
    const { files, names } = await page.evaluate(async (root) => {
      const io = reader.fs.promises;
      const files: Record<string, string | null> = {};
      const inodes: Record<number, string> = {};
      async function visit(relative: string) {
        for (const name of await io.readdir(root + relative)) {
          const path = relative + '/' + name;
          const stats = await io.stat(root + path);
          inodes[Number(stats.ino)] = path.slice(1);
          if (stats.isDirectory()) {
            files[path.slice(1)] = null;
            await visit(path);
          } else {
            const bytes: Uint8Array = await io.readFile(root + path);
            let binary = '';
            for (const byte of bytes) binary += String.fromCharCode(byte);
            files[path.slice(1)] = btoa(binary);
          }
        }
      }
      await visit('');
      // Each inode record begins with the key of the record that holds its data.
      const database = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open('rc5DB');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const records = database.transaction('rc5DB').objectStore('rc5DB');
      const names: Record<string, { path: string; part: string }> = {};
      for (const [ino, path] of Object.entries(inodes)) {
        const record = await new Promise<unknown>((resolve, reject) => {
          const request = records.get(Number(ino));
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        names[ino] = { path, part: 'inode' };
        if (record instanceof Uint8Array) {
          const data = new DataView(record.buffer, record.byteOffset).getUint32(
            0,
            true,
          );
          names[data] = {
            path,
            part: files[path] === null ? 'listing' : 'data',
          };
        }
      }
      database.close();
      return { files, names };
    }, browserRoot);
    await page.close();
    return {
      snapshot: snapshotProject(decodeFiles(files), this.gitDirectory),
      names,
    };
  },

  async open(page) {
    await page.goto('/');
    await page.getByRole('button', { name: 'Launch Sandbox' }).click();
    return settleOpening(
      page,
      page.getByRole('button', { name: 'Save Files', exact: true }),
    );
  },

  async instrument(page, injection) {
    await page.evaluate((injection) => {
      const log: StorageLog = { calls: [], endings: [] };
      Object.assign(window, { storageLog: log });
      const numbers = new Map<IDBTransaction, number>();
      const holdDatabase = (database: IDBDatabase) => {
        const store = database
          .transaction('rc5DB', 'readwrite')
          .objectStore('rc5DB');
        // A transaction with a request always pending stays active, and every
        // later read-write transaction on the store waits behind it.
        const spin = () => {
          store.get(0).onsuccess = spin;
        };
        spin();
      };
      // A folder's data is its listing. The file system writes it as a magic
      // byte and an entry count, then per entry an inode number of eight
      // bytes, a type byte, a name length of two bytes and the name. Older
      // versions wrote JSON from name to inode number.
      const readListing = (data: Uint8Array) => {
        const view = new DataView(data.buffer, data.byteOffset, data.length);
        const text = new TextDecoder('utf-8', { fatal: true });
        const entries: Record<string, number> = {};
        // File data that only begins like a listing fails to read as one.
        try {
          if (data[0] === 0x7b) return JSON.parse(text.decode(data));
          if (data[0] !== 0xd1) return undefined;
          let offset = 5;
          for (let i = 0; i < view.getUint32(1, true); i++) {
            const length = view.getUint16(offset + 9, true);
            const end = offset + 11 + length;
            if (end > data.length) return undefined;
            entries[text.decode(data.subarray(offset + 11, end))] =
              view.getUint32(offset, true);
            offset = end;
          }
          return entries;
        } catch {
          return undefined;
        }
      };
      const record = (
        store: IDBObjectStore,
        kind: 'put' | 'delete',
        key: IDBValidKey | IDBKeyRange | undefined,
        value?: unknown,
      ) => {
        const transaction = store.transaction;
        if (transaction.db.name !== 'rc5DB' || transaction.mode !== 'readwrite')
          return false;
        let step = numbers.get(transaction);
        const first = step === undefined;
        if (step === undefined) {
          const number = numbers.size + 1;
          step = number;
          numbers.set(transaction, number);
          for (const ending of ['complete', 'abort'] as const) {
            transaction.addEventListener(ending, () => {
              log.endings.push({ step: number, ending });
              if (
                ending === 'complete' &&
                injection?.how === 'kill' &&
                injection.step === number
              ) {
                holdDatabase(transaction.db);
                document.documentElement.dataset.killAfter = String(number);
              }
            });
          }
        }
        const refused =
          first && injection?.how === 'refuse' && injection.step === step;
        const call: StorageCall = {
          ordinal: log.calls.length + 1,
          step,
          kind,
          target: String(key),
          size: value instanceof Uint8Array ? value.length : -1,
          refused,
        };
        if (value instanceof Uint8Array && value.length >= 4) {
          call.head = new DataView(value.buffer, value.byteOffset).getUint32(
            0,
            true,
          );
          call.listing = readListing(value);
        }
        log.calls.push(call);
        if (refused) document.documentElement.dataset.refused = String(step);
        return refused;
      };
      const prototype = IDBObjectStore.prototype;
      const put = prototype.put;
      const remove = prototype.delete;
      prototype.put = function (value, key) {
        const refused = record(this, 'put', key, value);
        const request = put.call(this, value, key);
        if (refused) this.transaction.abort();
        return request;
      };
      prototype.delete = function (key) {
        const refused = record(this, 'delete', key);
        const request = remove.call(this, key);
        if (refused) this.transaction.abort();
        return request;
      };
    }, injection);
  },

  /**
   * Names each transaction after its first change to file data, or else its
   * first change. Paths that are gone by the time the project is read, such
   * as a temporary name, are found through the listings the save stored.
   */
  // The database runs one read-write transaction at a time, so the steps are
  // already in the order the page made them.
  order(log) {
    return log;
  },

  steps(log, names) {
    const known = { ...names };
    for (const { target, listing } of log.calls) {
      const folder = known[target];
      if (listing && folder?.part === 'listing') {
        for (const [name, inode] of Object.entries(listing)) {
          known[inode] ??= {
            path: folder.path ? `${folder.path}/${name}` : name,
            part: 'inode',
          };
        }
      }
    }
    for (const { target, head } of log.calls) {
      const owner = known[target];
      if (head !== undefined && owner?.part === 'inode')
        known[head] ??= { path: owner.path, part: 'data' };
    }
    names = known;
    const steps: StorageStep[] = [];
    for (const { step: number, kind, target, size } of log.calls) {
      const owner = names[target];
      const step: StorageStep = {
        action:
          kind === 'delete'
            ? 'delete'
            : owner?.part === 'listing'
              ? 'listing'
              : owner?.part !== 'data'
                ? 'metadata'
                : size === 0
                  ? 'truncate'
                  : 'write',
        path: owner?.path ?? `record ${target}`,
      };
      const current = steps[number - 1];
      if (
        !current ||
        (current.action === 'metadata' && step.action !== 'metadata')
      )
        steps[number - 1] = step;
    }
    return steps;
  },
};

const pickedProject = 'contract-project';

/**
 * A picked folder is a directory handle, here one in the origin private file
 * system, which the editor reaches through the same handle calls as a folder
 * on disk. Each handle call that changes the folder is a step: creating an
 * entry, removing one, and opening, writing to, cutting short and committing
 * a writable stream. A refusal rejects the call as a full disk does. A kill
 * waits for the step to settle, then holds every later call so that none
 * starts, and the browser process is killed.
 */
const pickedFolder: Backend = {
  name: 'picked folder',
  gitDirectory: '.rapid-git',

  async seed(context, files) {
    const page = await openBlankPage(context);
    await page.evaluate(
      async ({ project, files }) => {
        const root = await (
          await navigator.storage.getDirectory()
        ).getDirectoryHandle(project, { create: true });
        const folderOf = async (parts: string[]) => {
          let folder = root;
          for (const part of parts)
            folder = await folder.getDirectoryHandle(part, { create: true });
          return folder;
        };
        for (const [path, data] of Object.entries(files)) {
          const parts = path.split('/');
          if (data === null) {
            await folderOf(parts);
            continue;
          }
          const name = parts.pop() ?? '';
          const file = await (
            await folderOf(parts)
          ).getFileHandle(name, { create: true });
          const writer = await file.createWritable();
          await writer.write(
            Uint8Array.from(atob(data), (char) => char.charCodeAt(0)),
          );
          await writer.close();
        }
      },
      { project: pickedProject, files },
    );
    await page.close();
  },

  async read(context) {
    const page = await openBlankPage(context);
    const files = await page.evaluate(async (project) => {
      const files: Record<string, string | null> = {};
      const visit = async (
        folder: FileSystemDirectoryHandle,
        prefix: string,
      ) => {
        for await (const [name, handle] of folder.entries()) {
          const path = prefix + name;
          if (handle instanceof FileSystemDirectoryHandle) {
            files[path] = null;
            await visit(handle, path + '/');
          } else if (handle instanceof FileSystemFileHandle) {
            const bytes = new Uint8Array(
              await (await handle.getFile()).arrayBuffer(),
            );
            let binary = '';
            for (const byte of bytes) binary += String.fromCharCode(byte);
            files[path] = btoa(binary);
          }
        }
      };
      await visit(
        await (
          await navigator.storage.getDirectory()
        ).getDirectoryHandle(project),
        '',
      );
      return files;
    }, pickedProject);
    await page.close();
    return {
      snapshot: snapshotProject(decodeFiles(files), this.gitDirectory),
      names: {},
    };
  },

  async open(page) {
    await page.addInitScript((project) => {
      Object.defineProperty(window, 'showDirectoryPicker', {
        value: async () =>
          (await navigator.storage.getDirectory()).getDirectoryHandle(project),
      });
    }, pickedProject);
    await page.goto('/');
    await page.getByTestId('open-repo-button').first().click();
    return settleOpening(
      page,
      page.getByRole('button', { name: 'Save Files', exact: true }),
    );
  },

  async instrument(page, injection, control) {
    if (injection && !control)
      throw new Error('An injection needs the control to name its step.');
    await page.evaluate(
      async ({ injection, project, control }) => {
        const log: StorageLog = { calls: [], endings: [] };
        Object.assign(window, { storageLog: log });
        const root = await (
          await navigator.storage.getDirectory()
        ).getDirectoryHandle(project);
        const pathOf = async (handle: FileSystemHandle, name?: string) =>
          [...((await root.resolve(handle)) ?? ['outside']), name ?? '']
            .filter(Boolean)
            .join('/');
        const streams = new WeakMap<FileSystemWritableFileStream, string>();
        // Git writes the objects of several files at once, so their calls
        // interleave differently from run to run. A call takes the number of
        // the control's first unclaimed step with the same kind, path and
        // size, and a call the control did not make is numbered after them.
        const unclaimed = new Map<string, number[]>();
        for (const call of control?.calls ?? []) {
          const key = `${call.kind} ${call.target} ${call.size}`;
          unclaimed.set(key, [...(unclaimed.get(key) ?? []), call.step]);
        }
        let unmatched = control?.calls.length ?? 0;
        let completedBeforeKill = 0;
        // Runs one changing call as its step, or holds it when it comes after
        // the step a kill follows.
        const step = async <T>(
          kind: StorageStep['action'],
          target: string,
          size: number,
          run: () => Promise<T>,
        ): Promise<T> => {
          const ordinal = log.calls.length + 1;
          const number = control
            ? (unclaimed.get(`${kind} ${target} ${size}`)?.shift() ??
              ++unmatched)
            : ordinal;
          if (injection?.how === 'kill' && number > injection.step)
            return new Promise(() => {
              // The browser is killed while this call waits.
            });
          const refused =
            injection?.how === 'refuse' && injection.step === number;
          log.calls.push({
            ordinal,
            step: number,
            kind,
            target,
            size,
            refused,
          });
          if (refused) {
            log.endings.push({ step: number, ending: 'abort' });
            document.documentElement.dataset.refused = String(number);
            throw new DOMException(
              'The storage refused the request.',
              'QuotaExceededError',
            );
          }
          const result = await run();
          log.endings.push({ step: number, ending: 'complete' });
          if (
            injection?.how === 'kill' &&
            ++completedBeforeKill === injection.step
          )
            document.documentElement.dataset.killAfter = String(injection.step);
          return result;
        };
        const folders = FileSystemDirectoryHandle.prototype;
        for (const name of ['getFileHandle', 'getDirectoryHandle'] as const) {
          const get = folders[name] as (
            this: FileSystemDirectoryHandle,
            entry: string,
            options?: { create?: boolean },
          ) => Promise<FileSystemHandle>;
          Object.assign(folders, {
            async [name](
              this: FileSystemDirectoryHandle,
              entry: string,
              options?: { create?: boolean },
            ) {
              // Only a call that creates the entry changes the folder.
              const existing = await get.call(this, entry).catch(() => null);
              if (!options?.create || existing) return get.call(this, entry);
              return step('listing', await pathOf(this, entry), 0, () =>
                get.call(this, entry, options),
              );
            },
          });
        }
        const removeEntry = folders.removeEntry;
        folders.removeEntry = async function (entry, options) {
          return step('delete', await pathOf(this, entry), 0, () =>
            removeEntry.call(this, entry, options),
          );
        };
        const files = FileSystemFileHandle.prototype;
        const createWritable = files.createWritable;
        files.createWritable = async function (options) {
          const path = await pathOf(this);
          const stream = await step('open', path, 0, () =>
            createWritable.call(this, options),
          );
          streams.set(stream, path);
          return stream;
        };
        const writables = FileSystemWritableFileStream.prototype;
        const { write, truncate, close } = writables;
        writables.write = async function (data) {
          const path = streams.get(this) ?? 'unknown stream';
          if (typeof data === 'object' && 'type' in data) {
            if (data.type === 'seek') return write.call(this, data);
            if (data.type === 'truncate')
              return step('truncate', path, data.size ?? 0, () =>
                write.call(this, data),
              );
          }
          const size =
            data instanceof Blob
              ? data.size
              : typeof data === 'string'
                ? data.length
                : 'byteLength' in data
                  ? data.byteLength
                  : -1;
          return step('write', path, size, () => write.call(this, data));
        };
        writables.truncate = async function (size) {
          return step(
            'truncate',
            streams.get(this) ?? 'unknown stream',
            size,
            () => truncate.call(this, size),
          );
        };
        writables.close = async function () {
          return step('commit', streams.get(this) ?? 'unknown stream', 0, () =>
            close.call(this),
          );
        };
      },
      { injection, project: pickedProject, control },
    );
  },

  // The calls for Git objects arrive interleaved, so the control numbers that
  // group by path. Each object keeps the order of its own calls, because a
  // folder's path comes before the paths inside it.
  order(log) {
    const objects = `${this.gitDirectory}/objects/`;
    const calls = [...log.calls];
    for (let start = 0; start < calls.length; start++) {
      if (!calls[start].target.startsWith(objects)) continue;
      let end = start;
      while (calls[end + 1]?.target.startsWith(objects)) end++;
      const group = calls
        .slice(start, end + 1)
        .sort((a, b) =>
          a.target < b.target ? -1 : a.target > b.target ? 1 : 0,
        );
      calls.splice(start, group.length, ...group);
      start = end;
    }
    const renumbered = new Map(calls.map((call, i) => [call.step, i + 1]));
    return {
      calls: calls.map((call, i) => ({ ...call, step: i + 1 })),
      endings: log.endings.map(({ step, ending }) => ({
        step: renumbered.get(step) ?? step,
        ending,
      })),
    };
  },

  steps(log) {
    return log.calls.map(({ kind, target }) => ({
      action: kind === 'put' ? 'write' : kind,
      path: target,
    }));
  },
};

/** A browser profile kept in a folder, so that each phase of a run starts a new context on the same storage. */
async function withProfile<T>(
  profile: string,
  baseURL: string,
  act: (context: BrowserContext) => Promise<T>,
) {
  const context = await chromium.launchPersistentContext(profile, {
    baseURL,
    viewport: { width: 1440, height: 1000 },
  });
  try {
    return await act(context);
  } finally {
    await context.close();
  }
}

/**
 * How the editor performs a scenario. `prepare` changes the course up to the
 * action that writes and writes nothing itself, so the storage log starts
 * after it. `start` is that action, and `receipt` waits until it settles and
 * returns what the author was told.
 */
interface Driver {
  prepare(page: Page, scenario: Scenario): Promise<void>;
  start(page: Page): Promise<void>;
  receipt(page: Page): Promise<SaveReceipt>;
}

const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

async function editOpenSlide(page: Page, markdown: Uint8Array) {
  await page
    .getByRole('button', { name: 'Edit Markdown', exact: true })
    .click();
  await page.locator('.cm-content').first().fill(text(markdown));
}

function slideItem(page: Page, title: string) {
  return page.getByRole('treeitem', { name: new RegExp(`^${title} `) });
}

/** A scenario stored by the Save Files dialog, with or without its commit. */
function savedWith(
  change: (page: Page, scenario: Scenario) => Promise<void>,
  commit: boolean,
): Driver {
  return {
    async prepare(page, scenario) {
      await expect(slideItem(page, 'Opening')).toBeVisible();
      await change(page, scenario);
      await page
        .getByRole('button', { name: 'Save Files', exact: true })
        .click();
      await page.getByRole('dialog').getByRole('checkbox').setChecked(commit);
    },
    async start(page) {
      await page
        .getByRole('dialog')
        .getByRole('button', { name: 'Save', exact: true })
        .click();
    },
    async receipt(page) {
      const saved = page.getByText(/^Files Saved/);
      const failed = page
        .getByRole('dialog')
        .getByRole('alert')
        .filter({ hasNotText: 'Do not reload the page' });
      await expect(saved.or(failed).first()).toBeVisible();
      return (await saved.isVisible())
        ? { state: 'saved', message: await saved.innerText() }
        : { state: 'failed', message: await failed.innerText() };
    },
  };
}

const editFirstSlide = (page: Page, scenario: Scenario) =>
  editOpenSlide(page, scenario.written[fixturePaths.firstSlide]);

/**
 * Loads the code editor from the installed package, because the Files view
 * waits for it and the page would otherwise fetch it from the network.
 */
async function loadCodeEditor(page: Page) {
  const installed = join(
    require.resolve('monaco-editor/package.json'),
    '../min/vs',
  );
  await page.context().route('**/vs/**', (route) =>
    route.fulfill({
      path: join(
        installed,
        new URL(route.request().url()).pathname.split('/vs/')[1],
      ),
    }),
  );
  await page.addScriptTag({ url: '/vs/loader.js' });
  await page.addScriptTag({
    content: `
    require.config({ paths: { vs: '/vs' } });
    require(['vs/editor/editor.main'], () => {
      document.documentElement.dataset.codeEditor = 'ready';
    });
  `,
  });
  await expect(page.locator('html')).toHaveAttribute(
    'data-code-editor',
    'ready',
  );
}

const pastedName = fixturePaths.pastedImage.split('/').pop() ?? '';
const renamedImage = fixturePaths.imageRenamed.split('/').pop() ?? '';

const drivers: Record<ScenarioId, Driver> = {
  'slide-edit': savedWith(editFirstSlide, false),
  'slide-rename': savedWith(async (page, scenario) => {
    await page.getByRole('button', { name: 'slide options' }).first().click();
    await page.getByRole('button', { name: 'Rename Slide' }).click();
    const field = page.getByRole('menuitem').getByRole('textbox');
    await field.fill('Revised');
    await field.press('Enter');
    await expect(slideItem(page, 'Revised')).toBeVisible();
    await editOpenSlide(page, scenario.written[fixturePaths.revisedSlide]);
  }, false),
  'new-lesson': savedWith(async (page) => {
    await page.getByTestId('create-lesson').click();
    await page.getByTestId('field-auName').fill('Second');
    await page.getByTestId('submit-button').click();
    await expect(page.getByRole('dialog')).toBeHidden();
  }, false),
  'slide-delete': savedWith(async (page) => {
    await slideItem(page, 'Closing').click();
    await expect(page.getByText('2 / 2')).toBeVisible();
    await page
      .getByRole('button', { name: 'Delete Slide', exact: true })
      .click();
    await expect(slideItem(page, 'Closing')).toBeHidden();
  }, false),
  commit: savedWith(editFirstSlide, true),
  'image-paste': {
    async prepare(page) {
      await expect(slideItem(page, 'Opening')).toBeVisible();
      await page.getByRole('textbox', { name: 'editable markdown' }).click();
    },
    async start(page) {
      await page.getByRole('textbox', { name: 'editable markdown' }).evaluate(
        (element, { name, data }) => {
          const clipboardData = new DataTransfer();
          const bytes = Uint8Array.from(atob(data), (char) =>
            char.charCodeAt(0),
          );
          clipboardData.items.add(
            new File([bytes], name, { type: 'image/png' }),
          );
          element.dispatchEvent(
            new ClipboardEvent('paste', { bubbles: true, clipboardData }),
          );
        },
        {
          name: pastedName,
          data: Buffer.from(pastedImage).toString('base64'),
        },
      );
    },
    async receipt(page) {
      const shown = page
        .getByRole('textbox', { name: 'editable markdown' })
        .locator('img');
      const failed = page.getByText(/^Failed to upload/);
      await expect(shown.or(failed).first()).toBeVisible();
      return (await failed.isVisible())
        ? { state: 'failed', message: await failed.innerText() }
        : { state: 'saved', message: 'the image shows in the slide' };
    },
  },
  'case-rename': {
    async prepare(page) {
      await expect(slideItem(page, 'Opening')).toBeVisible();
      await loadCodeEditor(page);
      await page.getByRole('button', { name: 'select-files' }).click();
      const tree = page.getByRole('tree');
      for (const folder of fixturePaths.image.split('/').slice(0, -1))
        await tree.getByText(folder, { exact: true }).click();
      const name = fixturePaths.image.split('/').pop() ?? '';
      await tree.getByText(name, { exact: true }).click({ button: 'right' });
      await page
        .getByRole('menuitem', { name: `Rename "${name}"` })
        .getByRole('button')
        .click();
      await page.getByRole('menuitem').getByRole('textbox').fill(renamedImage);
    },
    async start(page) {
      await page.getByRole('menuitem').getByRole('textbox').press('Enter');
    },
    async receipt(page) {
      const renamed = page
        .getByRole('tree')
        .getByText(renamedImage, { exact: true });
      // A rename that stopped between its two moves says where the files are.
      const failed = page.getByText(/did not finish|stopped halfway/);
      await expect(renamed.or(failed).first()).toBeVisible();
      // The tree is refreshed before a failure is reported, so a failure
      // message can still follow the new name.
      const reported = await failed.waitFor({ timeout: 2_000 }).then(
        () => true,
        () => false,
      );
      return reported
        ? { state: 'failed', message: await failed.innerText() }
        : { state: 'saved', message: 'the tree shows the new name' };
    },
  },
};

/**
 * Kills the browser that holds the profile with SIGKILL, so that no unload
 * handler runs and nothing is flushed beyond what the storage had committed.
 * The browser is the one process started with this profile that is not a
 * child process of another type.
 */
async function killBrowser(context: BrowserContext, profile: string) {
  const processes = execFileSync('ps', ['-eo', 'pid=,args='], {
    encoding: 'utf8',
  })
    .split('\n')
    .filter(
      (line) =>
        line.includes(`--user-data-dir=${profile}`) &&
        !line.includes('--type='),
    );
  expect(processes).toHaveLength(1);
  const closed = new Promise((resolve) => context.once('close', resolve));
  process.kill(Number.parseInt(processes[0], 10), 'SIGKILL');
  await closed;
}

interface BrowserRun extends ContractRun {
  log: StorageLog;
}

async function runScenario(
  backend: Backend,
  baseURL: string,
  scenario: Scenario,
  injection: Injection | null,
  control: StorageLog | null,
): Promise<BrowserRun> {
  const profile = fs.mkdtempSync(join(tmpdir(), 'rc5-contract-profile-'));
  try {
    const files = encodeFiles(await fixtureRepository(backend.gitDirectory));
    const saved = await withProfile(profile, baseURL, async (context) => {
      await backend.seed(context, files);
      const page = await context.newPage();
      await page.clock.setFixedTime(saveTime);
      expect(await backend.open(page)).toBeNull();
      const before = await backend.read(context);
      const driver = drivers[scenario.id];
      await driver.prepare(page, scenario);
      await backend.instrument(page, injection, control);
      await driver.start(page);
      const html = page.locator('html');
      if (injection?.how === 'refuse') {
        await expect(html).toHaveAttribute(
          'data-refused',
          String(injection.step),
        );
      }
      let receipt: SaveReceipt | null = null;
      if (injection?.how === 'kill') {
        await expect(html).toHaveAttribute(
          'data-kill-after',
          String(injection.step),
        );
      } else {
        receipt = await driver.receipt(page);
      }
      const log: StorageLog = await page.evaluate(
        () => (window as unknown as { storageLog: StorageLog }).storageLog,
      );
      if (injection?.how === 'kill') await killBrowser(context, profile);
      return { before, receipt, log: injection ? log : backend.order(log) };
    });
    const reopened: ProjectSnapshot[] = [];
    const openings: (string | null)[] = [];
    let names = saved.before.names;
    for (let i = 0; i < 2; i++) {
      openings.push(
        await withProfile(profile, baseURL, async (context) => {
          const page = await context.newPage();
          const opening = await backend.open(page);
          if (opening) {
            await page.screenshot({
              path: test
                .info()
                .outputPath(
                  `${scenario.id}-${injection ? injection.how + '-' + injection.step : 'control'}-reopen-${i + 1}.png`,
                ),
            });
          }
          return opening;
        }),
      );
      const read = await withProfile(profile, baseURL, (context) =>
        backend.read(context),
      );
      reopened.push(read.snapshot);
      names = { ...names, ...read.names };
    }
    return {
      before: saved.before.snapshot,
      receipt: saved.receipt,
      openings,
      log: saved.log,
      reopened,
      steps: backend.steps(saved.log, names),
    };
  } finally {
    fs.rmSync(profile, { recursive: true, force: true });
  }
}

/**
 * Checks, outside any mark, that an injection hit the step of the control
 * run it names: the same calls on the same records came first, a refusal refused exactly the
 * first call of that step and the step was rolled back, and a kill came after
 * the step completed with no later step completing.
 */
function expectInjectionReached(
  control: BrowserRun,
  run: BrowserRun,
  injection: Injection,
) {
  // Calls are compared in step order and without the order they arrived in,
  // which differs between runs where a backend's calls overlap.
  const byStep = (calls: StorageCall[]) =>
    [...calls]
      .sort((a, b) => a.step - b.step)
      .map(({ step, kind, target, size, refused, listing, head }) => ({
        step,
        kind,
        target,
        size,
        refused,
        listing,
        head,
      }));
  const earlier = (calls: StorageCall[]) =>
    byStep(calls.filter((call) => call.step < injection.step));
  expect(earlier(run.log.calls)).toEqual(earlier(control.log.calls));
  const refused = byStep(run.log.calls.filter((call) => call.refused));
  if (injection.how === 'refuse') {
    const target = byStep(control.log.calls).find(
      (call) => call.step === injection.step,
    );
    expect(refused).toEqual([{ ...target, refused: true }]);
    expect(run.log.endings).toContainEqual({
      step: injection.step,
      ending: 'abort',
    });
  } else {
    expect(refused).toEqual([]);
    expect(
      byStep(run.log.calls.filter((call) => call.step === injection.step)),
    ).toEqual(
      byStep(control.log.calls.filter((call) => call.step === injection.step)),
    );
    expect(
      run.log.endings.filter(({ step }) => step >= injection.step),
    ).toEqual([{ step: injection.step, ending: 'complete' }]);
  }
}

/** Runs the given tasks with at most `limit` of them at once. */
async function inParallel<T, R>(
  items: T[],
  limit: number,
  task: (item: T) => Promise<R>,
) {
  const results: R[] = [];
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await task(items[i]);
    }
  };
  await Promise.all(Array.from({ length: limit }, worker));
  return results;
}

// Runs of one scenario share the machine, three at a time unless set otherwise.
const parallelRuns = Number(process.env.STORAGE_CONTRACT_RUNS ?? 3);

function describeMatrix(
  backend: Backend,
  scenario: Scenario,
  points: MatrixPoint[],
) {
  test.describe(`${backend.name}, ${scenario.title}`, () => {
    let control: BrowserRun;
    let revisions: Revisions;
    const runs = new Map<MatrixPoint, BrowserRun>();

    test.beforeAll(async () => {
      const info = test.info();
      // A run takes about twenty-five seconds alone and three share the machine.
      info.setTimeout(60_000 + points.length * 40_000);
      const baseURL = String(info.project.use.baseURL);
      control = await runScenario(backend, baseURL, scenario, null, null);
      revisions = { before: control.before, after: control.reopened[0] };
      const controlLog = control.log;
      const done = await inParallel(points, parallelRuns, (point) =>
        runScenario(backend, baseURL, scenario, point, controlLog),
      );
      points.forEach((point, i) => runs.set(point, done[i]));
      for (const point of points) {
        expect(describeInjection(point, control.steps)).toBe(pointName(point));
        expectInjectionReached(control, done[points.indexOf(point)], point);
      }
    });

    test('a completed save reopens the saved revision twice and says saved', () => {
      expect(control.receipt?.state).toBe('saved');
      expect(control.openings).toEqual([null, null]);
      expect(
        completedSaveProblems(scenario, revisions, backend.gitDirectory),
      ).toEqual([]);
      expect(stableReopenProblems(control.reopened)).toEqual([]);
      expect(
        control.receipt &&
          receiptProblems(control.receipt, control.reopened, revisions),
      ).toEqual([]);
    });

    test('the matrix interrupts the save at every point the contract requires', () => {
      const named = (injections: Injection[]) =>
        injections.map((injection) =>
          describeInjection(injection, control.steps),
        );
      expect(named(points)).toEqual(
        named(requiredInjections(control.steps, backend.gitDirectory)),
      );
    });

    const shared = () => ({ runs, revisions });
    for (const point of points) {
      const name = pointName(point);
      for (const [outcome, { title, problems }] of Object.entries(outcomes)) {
        if (outcome === 'receipt' && point.how === 'kill') continue;
        const mark = point.marks?.[outcome as Outcome];
        test(`${name}: ${title}`, () => {
          const { runs, revisions } = shared();
          const run = runs.get(point);
          if (!run) throw new Error('The run of this injection is missing.');
          if (mark) test.fail(true, mark);
          expect(
            problems(scenario, run, revisions, backend.gitDirectory),
          ).toEqual([]);
        });
      }
    }
  });
}

// The losses today's writers show, each named once and used by every point
// that shows it.
const emptied = (what: string) =>
  `A refused write leaves ${what} empty after reopening, because the save cuts the file short before writing it.`;
const emptySlide = emptied('the slide');
const emptyManifest = emptied('the course manifest');
const emptyNewSlide = emptied('the new slide');
const emptyPhoto = emptied('the pasted image');
const emptyRenamedImage = emptied('the renamed image');
const unopenable =
  'An emptied course manifest keeps the editor from opening the project.';
const courseVanishes =
  'An emptied course manifest reopens as a project with no course, while the editor says the repository opened successfully.';
const slideLost =
  'The slide is gone under both names, because the rename removes the old file before it creates the new one.';
const unstaged =
  'The saved files reopen with the Git index from before the save, because the save stopped before staging them.';
const editedUnderOldName =
  'The edited text reopens under the old file name, because the save writes the slide before it renames it.';
const renamedUnlisted =
  'The renamed slide reopens while the manifest still lists the old file, which is gone.';
const lessonUnlisted =
  "The new lesson's slide reopens while the manifest does not list the lesson.";
const deletedStillListed =
  'The deleted slide is gone while the manifest still lists it.';
const temporaryOnly =
  'The image reopens only under its temporary name, because the rename stopped after removing the old name.';

const browserMatrix: Record<ScenarioId, MatrixPoint[]> = {
  'slide-edit': [
    { how: 'refuse', step: 1, hits: 'truncate contract/intro/opening.md' },
    {
      how: 'refuse',
      step: 2,
      hits: 'write contract/intro/opening.md',
      marks: { 'touched files': emptySlide },
    },
    {
      how: 'refuse',
      step: 4,
      hits: 'truncate contract/RC5.yaml',
      marks: { 'one revision': unstaged },
    },
    {
      how: 'refuse',
      step: 5,
      hits: 'write contract/RC5.yaml',
      marks: {
        opens: unopenable,
        'touched files': emptyManifest,
        'one revision': unstaged,
      },
    },
    {
      how: 'refuse',
      step: 7,
      hits: 'listing .rapid-git/objects/1d',
      marks: { 'one revision': unstaged },
    },
    {
      how: 'refuse',
      step: 9,
      hits: 'write .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5',
      marks: { 'one revision': unstaged },
    },
    { how: 'refuse', step: 11, hits: 'truncate .rapid-git/index' },
    { how: 'refuse', step: 12, hits: 'write .rapid-git/index' },
    {
      how: 'kill',
      step: 3,
      hits: 'metadata contract/intro/opening.md',
      marks: { 'one revision': unstaged },
    },
    {
      how: 'kill',
      step: 6,
      hits: 'metadata contract/RC5.yaml',
      marks: { 'one revision': unstaged },
    },
    {
      how: 'kill',
      step: 10,
      hits: 'metadata .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5',
      marks: { 'one revision': unstaged },
    },
    { how: 'kill', step: 13, hits: 'metadata .rapid-git/index' },
  ],
  'slide-rename': [
    { how: 'refuse', step: 1, hits: 'truncate contract/intro/revised.md' },
    {
      how: 'refuse',
      step: 2,
      hits: 'write contract/intro/revised.md',
      marks: { 'touched files': emptySlide },
    },
    {
      how: 'refuse',
      step: 4,
      hits: 'listing contract/intro',
      marks: { 'touched files': editedUnderOldName },
    },
    {
      how: 'refuse',
      step: 5,
      hits: 'truncate contract/RC5.yaml',
      marks: { 'one revision': renamedUnlisted },
    },
    {
      how: 'refuse',
      step: 6,
      hits: 'write contract/RC5.yaml',
      marks: {
        opens: unopenable,
        'touched files': emptyManifest,
        'one revision': unstaged,
      },
    },
    {
      how: 'refuse',
      step: 8,
      hits: 'listing .rapid-git/objects/37',
      marks: { 'one revision': unstaged },
    },
    {
      how: 'refuse',
      step: 11,
      hits: 'write .rapid-git/objects/37/4fe9c53f880c75b7ca03cec3c4727ee9c6efca',
      marks: { 'one revision': unstaged },
    },
    { how: 'refuse', step: 16, hits: 'truncate .rapid-git/index' },
    { how: 'refuse', step: 17, hits: 'write .rapid-git/index' },
    {
      how: 'kill',
      step: 3,
      hits: 'metadata contract/intro/revised.md',
      marks: { 'touched files': editedUnderOldName },
    },
    {
      how: 'kill',
      step: 4,
      hits: 'listing contract/intro',
      marks: { 'one revision': renamedUnlisted },
    },
    {
      how: 'kill',
      step: 7,
      hits: 'metadata contract/RC5.yaml',
      marks: { 'one revision': unstaged },
    },
    {
      how: 'kill',
      step: 15,
      hits: 'metadata .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5',
      marks: { 'one revision': unstaged },
    },
    { how: 'kill', step: 21, hits: 'metadata .rapid-git/index' },
  ],
  'new-lesson': [
    { how: 'refuse', step: 1, hits: 'truncate contract/intro/opening.md' },
    {
      how: 'refuse',
      step: 2,
      hits: 'write contract/intro/opening.md',
      marks: { 'touched files': emptySlide },
    },
    { how: 'refuse', step: 4, hits: 'listing contract/second' },
    { how: 'refuse', step: 5, hits: 'truncate contract/second/slide-1.md' },
    {
      how: 'refuse',
      step: 6,
      hits: 'write contract/second/slide-1.md',
      marks: { 'touched files': emptyNewSlide },
    },
    {
      how: 'refuse',
      step: 8,
      hits: 'truncate contract/RC5.yaml',
      marks: { 'one revision': lessonUnlisted },
    },
    {
      how: 'refuse',
      step: 9,
      hits: 'write contract/RC5.yaml',
      marks: {
        opens: unopenable,
        'touched files': emptyManifest,
        'one revision': unstaged,
      },
    },
    {
      how: 'refuse',
      step: 11,
      hits: 'listing .rapid-git/objects/bd',
      marks: { 'one revision': unstaged },
    },
    {
      how: 'refuse',
      step: 14,
      hits: 'write .rapid-git/objects/bd/838ad4cac23a1232ff9f75b3f161ea3c40e533',
      marks: { 'one revision': unstaged },
    },
    { how: 'refuse', step: 19, hits: 'truncate .rapid-git/index' },
    { how: 'refuse', step: 20, hits: 'write .rapid-git/index' },
    { how: 'kill', step: 3, hits: 'metadata contract/intro/opening.md' },
    { how: 'kill', step: 4, hits: 'listing contract/second' },
    {
      how: 'kill',
      step: 7,
      hits: 'metadata contract/second/slide-1.md',
      marks: { 'one revision': lessonUnlisted },
    },
    {
      how: 'kill',
      step: 10,
      hits: 'metadata contract/RC5.yaml',
      marks: { 'one revision': unstaged },
    },
    {
      how: 'kill',
      step: 18,
      hits: 'metadata .rapid-git/objects/c1/2071833910e3c7535ad380e5e7141d7f4aeef8',
      marks: { 'one revision': unstaged },
    },
    { how: 'kill', step: 21, hits: 'metadata .rapid-git/index' },
  ],
  'image-paste': [
    {
      how: 'refuse',
      step: 1,
      hits: 'truncate contract/intro/Assets/Images/photo.png',
    },
    {
      how: 'refuse',
      step: 2,
      hits: 'write contract/intro/Assets/Images/photo.png',
      marks: { 'touched files': emptyPhoto },
    },
    { how: 'refuse', step: 4, hits: 'listing .rapid-git/objects/56' },
    {
      how: 'refuse',
      step: 6,
      hits: 'write .rapid-git/objects/56/83d6e129f74d8317f2bee302bbdb9ee69940f9',
    },
    { how: 'refuse', step: 8, hits: 'truncate .rapid-git/index' },
    { how: 'refuse', step: 9, hits: 'write .rapid-git/index' },
    {
      how: 'kill',
      step: 3,
      hits: 'metadata contract/intro/Assets/Images/photo.png',
      marks: { 'one revision': unstaged },
    },
    {
      how: 'kill',
      step: 7,
      hits: 'metadata .rapid-git/objects/56/83d6e129f74d8317f2bee302bbdb9ee69940f9',
      marks: { 'one revision': unstaged },
    },
    { how: 'kill', step: 13, hits: 'metadata .rapid-git/index' },
  ],
  'case-rename': [
    {
      how: 'refuse',
      step: 1,
      hits: 'truncate contract/intro/Assets/Images/.diagram.png.renaming',
    },
    {
      how: 'refuse',
      step: 2,
      hits: 'write contract/intro/Assets/Images/.diagram.png.renaming',
    },
    { how: 'refuse', step: 4, hits: 'listing contract/intro/Assets/Images' },
    {
      how: 'refuse',
      step: 5,
      hits: 'truncate contract/intro/Assets/Images/Diagram.png',
      marks: { 'one revision': temporaryOnly },
    },
    {
      how: 'refuse',
      step: 6,
      hits: 'write contract/intro/Assets/Images/Diagram.png',
      marks: { 'touched files': emptyRenamedImage },
    },
    { how: 'refuse', step: 8, hits: 'listing contract/intro/Assets/Images' },
    {
      how: 'kill',
      step: 3,
      hits: 'metadata contract/intro/Assets/Images/.diagram.png.renaming',
    },
    {
      how: 'kill',
      step: 4,
      hits: 'listing contract/intro/Assets/Images',
      marks: { 'one revision': temporaryOnly },
    },
    {
      how: 'kill',
      step: 7,
      hits: 'metadata contract/intro/Assets/Images/Diagram.png',
    },
    { how: 'kill', step: 8, hits: 'listing contract/intro/Assets/Images' },
  ],
  'slide-delete': [
    { how: 'refuse', step: 1, hits: 'truncate contract/intro/opening.md' },
    {
      how: 'refuse',
      step: 2,
      hits: 'write contract/intro/opening.md',
      marks: { 'touched files': emptySlide },
    },
    { how: 'refuse', step: 4, hits: 'listing contract/intro' },
    {
      how: 'refuse',
      step: 5,
      hits: 'truncate contract/RC5.yaml',
      marks: { 'one revision': deletedStillListed },
    },
    {
      how: 'refuse',
      step: 6,
      hits: 'write contract/RC5.yaml',
      marks: {
        opens: unopenable,
        'touched files': emptyManifest,
        'one revision': unstaged,
      },
    },
    {
      how: 'refuse',
      step: 8,
      hits: 'listing .rapid-git/objects/24',
      marks: { 'one revision': unstaged },
    },
    {
      how: 'refuse',
      step: 10,
      hits: 'write .rapid-git/objects/24/79cf59d8f28bdaaa66b416735dc02d30cbe0b2',
      marks: { 'one revision': unstaged },
    },
    { how: 'refuse', step: 12, hits: 'truncate .rapid-git/index' },
    { how: 'refuse', step: 13, hits: 'write .rapid-git/index' },
    { how: 'kill', step: 3, hits: 'metadata contract/intro/opening.md' },
    {
      how: 'kill',
      step: 4,
      hits: 'listing contract/intro',
      marks: { 'one revision': deletedStillListed },
    },
    {
      how: 'kill',
      step: 7,
      hits: 'metadata contract/RC5.yaml',
      marks: { 'one revision': unstaged },
    },
    {
      how: 'kill',
      step: 11,
      hits: 'metadata .rapid-git/objects/24/79cf59d8f28bdaaa66b416735dc02d30cbe0b2',
      marks: { 'one revision': unstaged },
    },
    { how: 'kill', step: 17, hits: 'metadata .rapid-git/index' },
  ],
  commit: [
    { how: 'refuse', step: 1, hits: 'truncate contract/intro/opening.md' },
    {
      how: 'refuse',
      step: 2,
      hits: 'write contract/intro/opening.md',
      marks: { 'touched files': emptySlide },
    },
    {
      how: 'refuse',
      step: 4,
      hits: 'truncate contract/RC5.yaml',
      marks: { 'one revision': unstaged },
    },
    {
      how: 'refuse',
      step: 5,
      hits: 'write contract/RC5.yaml',
      marks: {
        opens: unopenable,
        'touched files': emptyManifest,
        'one revision': unstaged,
      },
    },
    {
      how: 'refuse',
      step: 7,
      hits: 'listing .rapid-git/objects/1d',
      marks: { 'one revision': unstaged },
    },
    {
      how: 'refuse',
      step: 9,
      hits: 'write .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5',
      marks: { 'one revision': unstaged },
    },
    { how: 'refuse', step: 11, hits: 'truncate .rapid-git/index' },
    { how: 'refuse', step: 12, hits: 'write .rapid-git/index' },
    { how: 'refuse', step: 14, hits: 'truncate .rapid-git/config' },
    { how: 'refuse', step: 15, hits: 'write .rapid-git/config' },
    { how: 'refuse', step: 20, hits: 'listing .rapid-git/objects/28' },
    { how: 'refuse', step: 36, hits: 'truncate .rapid-git/refs/heads/main' },
    { how: 'refuse', step: 37, hits: 'write .rapid-git/refs/heads/main' },
    {
      how: 'kill',
      step: 3,
      hits: 'metadata contract/intro/opening.md',
      marks: { 'one revision': unstaged },
    },
    {
      how: 'kill',
      step: 6,
      hits: 'metadata contract/RC5.yaml',
      marks: { 'one revision': unstaged },
    },
    {
      how: 'kill',
      step: 10,
      hits: 'metadata .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5',
      marks: { 'one revision': unstaged },
    },
    { how: 'kill', step: 13, hits: 'metadata .rapid-git/index' },
    { how: 'kill', step: 19, hits: 'metadata .rapid-git/config' },
    {
      how: 'kill',
      step: 35,
      hits: 'metadata .rapid-git/objects/d1/aa5e3f7210aeb0207102f97ea7a68f737ec3e7',
    },
    { how: 'kill', step: 38, hits: 'metadata .rapid-git/refs/heads/main' },
  ],
};

const pickedMatrix: Record<ScenarioId, MatrixPoint[]> = {
  'slide-edit': [
    { how: 'refuse', step: 1, hits: 'open contract/intro/opening.md' },
    {
      how: 'refuse',
      step: 5,
      hits: 'write contract/intro/opening.md',
      marks: { 'touched files': emptySlide },
    },
    {
      how: 'refuse',
      step: 7,
      hits: 'open contract/RC5.yaml',
      marks: { 'one revision': unstaged },
    },
    {
      how: 'refuse',
      step: 11,
      hits: 'write contract/RC5.yaml',
      marks: {
        opens: courseVanishes,
        'touched files': emptyManifest,
        'one revision': unstaged,
      },
    },
    {
      how: 'refuse',
      step: 13,
      hits: 'listing .rapid-git/objects/1d',
      marks: { 'one revision': unstaged },
    },
    { how: 'refuse', step: 18, hits: 'open .rapid-git/index' },
    { how: 'refuse', step: 22, hits: 'write .rapid-git/index' },
    {
      how: 'kill',
      step: 6,
      hits: 'commit contract/intro/opening.md',
      marks: { 'one revision': unstaged },
    },
    {
      how: 'kill',
      step: 12,
      hits: 'commit contract/RC5.yaml',
      marks: { 'one revision': unstaged },
    },
    {
      how: 'kill',
      step: 17,
      hits: 'commit .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5',
      marks: { 'one revision': unstaged },
    },
    { how: 'kill', step: 23, hits: 'commit .rapid-git/index' },
  ],
  'slide-rename': [
    { how: 'refuse', step: 1, hits: 'open contract/intro/opening.md' },
    {
      how: 'refuse',
      step: 5,
      hits: 'write contract/intro/opening.md',
      marks: { 'touched files': emptySlide },
    },
    {
      how: 'refuse',
      step: 8,
      hits: 'listing contract/intro/revised.md',
      marks: { 'one revision': slideLost },
    },
    {
      how: 'refuse',
      step: 12,
      hits: 'open contract/RC5.yaml',
      marks: { 'one revision': renamedUnlisted },
    },
    {
      how: 'refuse',
      step: 16,
      hits: 'write contract/RC5.yaml',
      marks: {
        opens: courseVanishes,
        'touched files': emptyManifest,
        'one revision': unstaged,
      },
    },
    {
      how: 'refuse',
      step: 18,
      hits: 'listing .rapid-git/objects/1d',
      marks: { 'one revision': unstaged },
    },
    { how: 'refuse', step: 28, hits: 'open .rapid-git/index' },
    { how: 'refuse', step: 32, hits: 'write .rapid-git/index' },
    {
      how: 'kill',
      step: 7,
      hits: 'delete contract/intro/opening.md',
      marks: { 'one revision': slideLost },
    },
    {
      how: 'kill',
      step: 11,
      hits: 'commit contract/intro/revised.md',
      marks: { 'one revision': renamedUnlisted },
    },
    {
      how: 'kill',
      step: 17,
      hits: 'commit contract/RC5.yaml',
      marks: { 'one revision': unstaged },
    },
    {
      how: 'kill',
      step: 27,
      hits: 'commit .rapid-git/objects/37/4fe9c53f880c75b7ca03cec3c4727ee9c6efca',
      marks: { 'one revision': unstaged },
    },
    { how: 'kill', step: 39, hits: 'commit .rapid-git/index' },
  ],
  'new-lesson': [
    { how: 'refuse', step: 1, hits: 'open contract/intro/opening.md' },
    {
      how: 'refuse',
      step: 5,
      hits: 'write contract/intro/opening.md',
      marks: { 'touched files': emptySlide },
    },
    { how: 'refuse', step: 7, hits: 'listing contract/second' },
    { how: 'refuse', step: 8, hits: 'listing contract/second/slide-1.md' },
    {
      how: 'refuse',
      step: 12,
      hits: 'open contract/RC5.yaml',
      marks: { 'one revision': lessonUnlisted },
    },
    {
      how: 'refuse',
      step: 16,
      hits: 'write contract/RC5.yaml',
      marks: {
        opens: courseVanishes,
        'touched files': emptyManifest,
        'one revision': unstaged,
      },
    },
    {
      how: 'refuse',
      step: 18,
      hits: 'listing .rapid-git/objects/bd',
      marks: { 'one revision': unstaged },
    },
    { how: 'refuse', step: 28, hits: 'open .rapid-git/index' },
    { how: 'refuse', step: 32, hits: 'write .rapid-git/index' },
    { how: 'kill', step: 6, hits: 'commit contract/intro/opening.md' },
    { how: 'kill', step: 7, hits: 'listing contract/second' },
    {
      how: 'kill',
      step: 11,
      hits: 'commit contract/second/slide-1.md',
      marks: { 'one revision': lessonUnlisted },
    },
    {
      how: 'kill',
      step: 17,
      hits: 'commit contract/RC5.yaml',
      marks: { 'one revision': unstaged },
    },
    {
      how: 'kill',
      step: 27,
      hits: 'commit .rapid-git/objects/c1/2071833910e3c7535ad380e5e7141d7f4aeef8',
      marks: { 'one revision': unstaged },
    },
    { how: 'kill', step: 33, hits: 'commit .rapid-git/index' },
  ],
  'image-paste': [
    {
      how: 'refuse',
      step: 1,
      hits: 'listing contract/intro/Assets/Images/photo.png',
    },
    { how: 'refuse', step: 5, hits: 'listing .rapid-git/objects/56' },
    { how: 'refuse', step: 10, hits: 'open .rapid-git/index' },
    { how: 'refuse', step: 14, hits: 'write .rapid-git/index' },
    {
      how: 'kill',
      step: 4,
      hits: 'commit contract/intro/Assets/Images/photo.png',
      marks: { 'one revision': unstaged },
    },
    {
      how: 'kill',
      step: 9,
      hits: 'commit .rapid-git/objects/56/83d6e129f74d8317f2bee302bbdb9ee69940f9',
      marks: { 'one revision': unstaged },
    },
    { how: 'kill', step: 15, hits: 'commit .rapid-git/index' },
  ],
  'case-rename': [
    {
      how: 'refuse',
      step: 1,
      hits: 'listing contract/intro/Assets/Images/.diagram.png.renaming',
    },
    {
      how: 'refuse',
      step: 5,
      hits: 'delete contract/intro/Assets/Images/diagram.png',
    },
    {
      how: 'refuse',
      step: 6,
      hits: 'listing contract/intro/Assets/Images/Diagram.png',
      marks: { 'one revision': temporaryOnly },
    },
    {
      how: 'refuse',
      step: 10,
      hits: 'delete contract/intro/Assets/Images/.diagram.png.renaming',
    },
    {
      how: 'kill',
      step: 4,
      hits: 'commit contract/intro/Assets/Images/.diagram.png.renaming',
    },
    {
      how: 'kill',
      step: 5,
      hits: 'delete contract/intro/Assets/Images/diagram.png',
      marks: { 'one revision': temporaryOnly },
    },
    {
      how: 'kill',
      step: 9,
      hits: 'commit contract/intro/Assets/Images/Diagram.png',
    },
    {
      how: 'kill',
      step: 10,
      hits: 'delete contract/intro/Assets/Images/.diagram.png.renaming',
    },
  ],
  'slide-delete': [
    { how: 'refuse', step: 1, hits: 'open contract/intro/opening.md' },
    {
      how: 'refuse',
      step: 5,
      hits: 'write contract/intro/opening.md',
      marks: { 'touched files': emptySlide },
    },
    { how: 'refuse', step: 7, hits: 'delete contract/intro/closing.md' },
    {
      how: 'refuse',
      step: 8,
      hits: 'open contract/RC5.yaml',
      marks: { 'one revision': deletedStillListed },
    },
    {
      how: 'refuse',
      step: 12,
      hits: 'write contract/RC5.yaml',
      marks: {
        opens: courseVanishes,
        'touched files': emptyManifest,
        'one revision': unstaged,
      },
    },
    {
      how: 'refuse',
      step: 14,
      hits: 'listing .rapid-git/objects/24',
      marks: { 'one revision': unstaged },
    },
    { how: 'refuse', step: 19, hits: 'open .rapid-git/index' },
    { how: 'refuse', step: 23, hits: 'write .rapid-git/index' },
    { how: 'kill', step: 6, hits: 'commit contract/intro/opening.md' },
    {
      how: 'kill',
      step: 7,
      hits: 'delete contract/intro/closing.md',
      marks: { 'one revision': deletedStillListed },
    },
    {
      how: 'kill',
      step: 13,
      hits: 'commit contract/RC5.yaml',
      marks: { 'one revision': unstaged },
    },
    {
      how: 'kill',
      step: 18,
      hits: 'commit .rapid-git/objects/24/79cf59d8f28bdaaa66b416735dc02d30cbe0b2',
      marks: { 'one revision': unstaged },
    },
    { how: 'kill', step: 30, hits: 'commit .rapid-git/index' },
  ],
  commit: [
    { how: 'refuse', step: 1, hits: 'open contract/intro/opening.md' },
    {
      how: 'refuse',
      step: 5,
      hits: 'write contract/intro/opening.md',
      marks: { 'touched files': emptySlide },
    },
    {
      how: 'refuse',
      step: 7,
      hits: 'open contract/RC5.yaml',
      marks: { 'one revision': unstaged },
    },
    {
      how: 'refuse',
      step: 11,
      hits: 'write contract/RC5.yaml',
      marks: {
        opens: courseVanishes,
        'touched files': emptyManifest,
        'one revision': unstaged,
      },
    },
    {
      how: 'refuse',
      step: 13,
      hits: 'listing .rapid-git/objects/1d',
      marks: { 'one revision': unstaged },
    },
    { how: 'refuse', step: 18, hits: 'open .rapid-git/index' },
    { how: 'refuse', step: 22, hits: 'write .rapid-git/index' },
    { how: 'refuse', step: 24, hits: 'open .rapid-git/config' },
    { how: 'refuse', step: 28, hits: 'write .rapid-git/config' },
    { how: 'refuse', step: 36, hits: 'listing .rapid-git/objects/12' },
    { how: 'refuse', step: 56, hits: 'open .rapid-git/refs/heads/main' },
    { how: 'refuse', step: 60, hits: 'write .rapid-git/refs/heads/main' },
    {
      how: 'kill',
      step: 6,
      hits: 'commit contract/intro/opening.md',
      marks: { 'one revision': unstaged },
    },
    {
      how: 'kill',
      step: 12,
      hits: 'commit contract/RC5.yaml',
      marks: { 'one revision': unstaged },
    },
    {
      how: 'kill',
      step: 17,
      hits: 'commit .rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5',
      marks: { 'one revision': unstaged },
    },
    { how: 'kill', step: 23, hits: 'commit .rapid-git/index' },
    { how: 'kill', step: 35, hits: 'commit .rapid-git/config' },
    {
      how: 'kill',
      step: 55,
      hits: 'commit .rapid-git/objects/d1/aa5e3f7210aeb0207102f97ea7a68f737ec3e7',
    },
    { how: 'kill', step: 61, hits: 'commit .rapid-git/refs/heads/main' },
  ],
};

for (const [backend, matrix] of [
  [browserStorage, browserMatrix],
  [pickedFolder, pickedMatrix],
] as const) {
  for (const scenario of Object.values(scenarios))
    describeMatrix(backend, scenario, matrix[scenario.id]);
}
