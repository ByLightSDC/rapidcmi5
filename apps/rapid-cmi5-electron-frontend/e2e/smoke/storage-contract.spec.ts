// The picked folder reader lists folders with their async iterators.
/// <reference lib="dom.asynciterable" />
import {
  BrowserContext,
  chromium,
  expect as playwrightExpect,
  failOnPageError,
  Locator,
  Page,
  test,
  TestInfo,
} from './support/test';
import { workspaceRoot } from '@nx/devkit';
import { build } from 'esbuild';
import git from 'isomorphic-git';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import zlib from 'node:zlib';
import {
  completedSaveProblems,
  cutShortObjects,
  ContractRun,
  dialogFailure,
  fixtureAuthor,
  fixtureBranch,
  fixtureFiles,
  fixturePaths,
  hungAfter,
  Injection,
  Marks,
  objectSubjects,
  Outcome,
  outcomes,
  parsePoint,
  pastedImage,
  pointName,
  Problem,
  ProjectFiles,
  ProjectSnapshot,
  reachProblems,
  receiptProblems,
  requiredInjections,
  Revisions,
  savedObjects,
  saveTime,
  SaveReceipt,
  Scenario,
  ScenarioId,
  scenarios,
  settleOpening,
  snapshotProject,
  stableReopenProblems,
  stepName,
  StorageStep,
  wrongOutcomes,
} from '@rapid-cmi5/storage-contract';
import {
  browserMatrix,
  emptyObject,
  pickedMatrix,
  swapFileLeft,
} from './storage-contract.marks';
import {
  chooseMoreTool,
  confirmSlideDeletion,
  expandFileFolder,
  folderButton,
  slideNavigation,
  openSample,
  pickFolder,
  savedLine,
  expectSaved,
  submitVersion,
  showTool,
  tutorialButton,
} from '../screens';

// Each backend seeds the shared contract's fixture course, the editor
// performs a scenario and saves it, the backend's own storage layer refuses
// one step of the save or the page is killed right after one, and then the
// project is reopened in a new browser context twice and read cold each time
// by a reader that is not the editor. Git writes several objects at once, so
// both harnesses number the steps by action and path. Each step also records
// its requests, and the contract compares those of an interrupted run with the
// control's step of the same name: in the database the number of requests, the
// record each one changes and the size of what it stores, and in the picked
// folder the size of each write.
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

const expect = playwrightExpect.configure({ timeout: hungAfter });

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

const inflate = (bytes: Uint8Array) => new Uint8Array(zlib.inflateSync(bytes));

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
 * Waits for the button that opens a project. A dialog that is there before any
 * project is open is part of what the author sees, so it is named, and closed
 * as the author would close it.
 */
async function reachStartScreen(page: Page, button: Locator) {
  const seen: string[] = [];
  const dialog = page.getByRole('dialog');
  await expect
    .poll(
      async () => {
        if (await dialog.count()) {
          const title = await dialog.getByRole('heading').first().innerText();
          seen.push(`the start screen showed the dialog "${title}"`);
          await dialog
            .getByRole('button', { name: 'Close', exact: true })
            .last()
            .click();
          await expect(dialog).toHaveCount(0);
        }
        return button.isVisible();
      },
      { message: 'the start screen is ready' },
    )
    .toBe(true);
  return seen;
}

/** Adds what the start screen showed to what the opening itself came to. */
const openingAfter = (seen: string[], opening: string | null) =>
  [...seen, ...(opening ? [opening] : [])].join(' and ') || null;

/** What a backend needs to name its steps: for the database, whose record each key is. */
type StepNames = Record<
  string,
  { path: string; part: 'inode' | 'data' | 'listing' }
>;

declare global {
  interface Window {
    /** The storage steps the page took since it was instrumented, in the order they took effect. */
    storageLog?: StorageStep[];
    /** What the instrumentation could not account for, which fails the run outside any mark. */
    storageFaults?: string[];
    /** The steps on Git objects: whether new ones are held, and how many have started and not settled. */
    objectSteps?: { held: boolean; underWay: number };
  }
}

/** The parts of a contract run that differ between backends. */
interface Backend {
  name: string;
  gitDirectory: string;
  /** Whether an open stream keeps its bytes in a swap file beside the file. */
  swapFiles: boolean;
  /** Writes the fixture repository where the editor will look for it. */
  seed(context: BrowserContext, files: EncodedFiles): Promise<void>;
  /** Reads the whole project cold, without the editor. */
  read(
    context: BrowserContext,
  ): Promise<{ snapshot: ProjectSnapshot; names: StepNames }>;
  /**
   * Opens the project in the editor and waits until it is ready to save or
   * shows why it is not. Returns null when it opened, or what the author saw.
   */
  open(page: Page): Promise<string | null>;
  /**
   * Starts logging storage steps by name and arms the injection. `names` are
   * the records of the project before the save, for a backend whose steps do
   * not carry their paths.
   */
  instrument(
    page: Page,
    injection: Injection | null,
    names: StepNames,
  ): Promise<void>;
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
 * A refusal makes the step's requests and then aborts its transaction, so the
 * database keeps none of it, and the step counts as refused only once the
 * database reports the abort. A kill waits for the step's transaction
 * to complete, then holds the database with a transaction of its own so that
 * no later step can start, and the browser process is killed.
 */
const browserStorage: Backend = {
  name: 'browser storage',
  gitDirectory: '.rapid-git',
  swapFiles: false,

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
      const names: Record<
        string,
        { path: string; part: 'inode' | 'data' | 'listing' }
      > = {};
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
      snapshot: snapshotProject(decodeFiles(files), this.gitDirectory, inflate),
      names,
    };
  },

  async open(page) {
    await page.goto('/');
    const seen = await reachStartScreen(page, tutorialButton(page));
    await openSample(page);
    return openingAfter(seen, await settleOpening(page, expect));
  },

  async instrument(page, injection, names) {
    await page.evaluate(
      ({ injection, names, objects }) => {
        const steps: StorageStep[] = [];
        const faults: string[] = [];
        const objectSteps = { held: false, underWay: 0 };
        window.storageLog = steps;
        window.storageFaults = faults;
        window.objectSteps = objectSteps;
        const known = { ...names };
        const named = (step: StorageStep) => `${step.action} ${step.path}`;
        const counts = new Map<string, number>();
        let killed = false;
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
        // bytes, a type byte, a name length of two bytes and the name. The
        // type of a folder is 4.
        const readListing = (data: Uint8Array) => {
          const view = new DataView(data.buffer, data.byteOffset, data.length);
          const text = new TextDecoder('utf-8', { fatal: true });
          const entries: Record<string, { inode: number; folder: boolean }> =
            {};
          // File data that only begins like a listing fails to read as one.
          try {
            if (data[0] !== 0xd1) return undefined;
            let offset = 5;
            for (let i = 0; i < view.getUint32(1, true); i++) {
              const length = view.getUint16(offset + 9, true);
              const end = offset + 11 + length;
              if (end > data.length) return undefined;
              entries[text.decode(data.subarray(offset + 11, end))] = {
                inode: view.getUint32(offset, true),
                folder: data[offset + 8] === 4,
              };
              offset = end;
            }
            return entries;
          } catch {
            return undefined;
          }
        };
        interface Change {
          kind: 'put' | 'delete';
          key: string;
          size: number;
          listing?: ReturnType<typeof readListing>;
          /** The first number of the record, which in an inode is the key of its data. */
          head?: number;
        }
        const folders = new Set<string>();
        for (const { path, part } of Object.values(known))
          if (part === 'listing') folders.add(path);
        // A transaction is named after its first change to file data or a
        // listing, or else its first change. Records the save creates are
        // found through the listings it stores and the inodes that point at
        // their data.
        const nameOf = (changes: Change[]): StorageStep => {
          for (const { key, listing } of changes) {
            const folder = known[key];
            if (!listing || folder?.part !== 'listing') continue;
            for (const [name, entry] of Object.entries(listing)) {
              const path = folder.path ? `${folder.path}/${name}` : name;
              known[entry.inode] ??= { path, part: 'inode' };
              if (entry.folder) folders.add(path);
            }
          }
          for (const { key, head } of changes) {
            const owner = known[key];
            if (head !== undefined && owner?.part === 'inode')
              known[head] ??= {
                path: owner.path,
                part: folders.has(owner.path) ? 'listing' : 'data',
              };
          }
          const requests = changes.map(({ kind, key, size }) => {
            const owner = known[key];
            const target = owner
              ? `the ${owner.part} of ${owner.path || 'the project'}`
              : `record ${key}`;
            // Git adds the folders of several objects at once, so how many
            // the objects folder lists by then is up to the run.
            const shared =
              owner?.part === 'listing' && `${owner.path}/` === objects;
            return kind === 'delete' || shared
              ? `${kind} ${target}`
              : `${kind} ${target} with ${size} bytes`;
          });
          const steps = changes.map(({ kind, key, size }): StorageStep => {
            const owner = known[key];
            return {
              requests,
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
              path: owner?.path ?? `record ${key}`,
            };
          });
          return steps.find((step) => step.action !== 'metadata') ?? steps[0];
        };
        const changes = new Map<IDBTransaction, Change[]>();
        const hooked = new WeakSet<IDBTransaction>();
        const record = (
          store: IDBObjectStore,
          kind: Change['kind'],
          key: IDBValidKey | IDBKeyRange | undefined,
          value?: unknown,
        ) => {
          const transaction = store.transaction;
          if (
            transaction.db.name !== 'rc5DB' ||
            transaction.mode !== 'readwrite'
          )
            return;
          let list = changes.get(transaction);
          if (!list) {
            list = [];
            changes.set(transaction, list);
            transaction.addEventListener('abort', () =>
              changes.delete(transaction),
            );
            transaction.addEventListener('complete', () => {
              if (!hooked.has(transaction))
                faults.push(
                  'A transaction with changes committed without calling commit, so it was not named.',
                );
            });
          }
          const change: Change = {
            kind,
            key: String(key),
            size: value instanceof Uint8Array ? value.length : -1,
          };
          if (value instanceof Uint8Array && value.length >= 4) {
            change.head = new DataView(
              value.buffer,
              value.byteOffset,
            ).getUint32(0, true);
            change.listing = readListing(value);
          }
          list.push(change);
        };
        const stores = IDBObjectStore.prototype;
        const { put, delete: remove } = stores;
        stores.put = function (value, key) {
          record(this, 'put', key, value);
          return put.call(this, value, key);
        };
        stores.delete = function (key) {
          record(this, 'delete', key);
          return remove.call(this, key);
        };
        // The file system commits each transaction itself. A refusal aborts
        // the named transaction instead, so the database keeps none of it. A
        // kill waits for the named transaction to complete, then aborts every
        // transaction that has not committed and holds the database so that
        // no later one can start, and the browser process is killed.
        const transactions = IDBTransaction.prototype;
        const { commit } = transactions;
        transactions.commit = function () {
          const list = changes.get(this);
          if (!list) return commit.call(this);
          hooked.add(this);
          changes.delete(this);
          if (killed) return this.abort();
          const step = nameOf(list);
          const isObject = step.path.startsWith(objects);
          if (isObject && objectSteps.held) return this.abort();
          const name = named(step);
          const occurrence = (counts.get(name) ?? 0) + 1;
          counts.set(name, occurrence);
          const hit = (how: Injection['how']) =>
            injection?.how === how &&
            injection.step === name &&
            injection.occurrence === occurrence;
          const refuse = hit('refuse');
          if (isObject) {
            objectSteps.underWay++;
            for (const end of ['complete', 'abort'])
              this.addEventListener(end, () => objectSteps.underWay--);
          }
          // The log holds what the database reports the transaction came to,
          // not what the harness asked of it.
          const settle = (taken: StorageStep) => {
            steps.push(taken);
            if (refuse)
              document.documentElement.dataset.refused = `${name} #${occurrence}`;
          };
          this.addEventListener('abort', () => {
            settle({ ...step, refused: true });
            if (!refuse)
              faults.push(`The transaction of ${name} aborted on its own.`);
          });
          this.addEventListener('complete', () => {
            settle(step);
            if (refuse)
              faults.push(`The refused transaction of ${name} completed.`);
            if (!hit('kill')) return;
            killed = true;
            for (const other of changes.keys()) {
              // One that committed on its own has finished and cannot abort.
              try {
                other.abort();
              } catch {
                faults.push(
                  'A transaction that was not named could not be aborted.',
                );
              }
            }
            holdDatabase(this.db);
            document.documentElement.dataset.killAfter = `${name} #${occurrence}`;
          });
          return refuse ? this.abort() : commit.call(this);
        };
      },
      { injection, names, objects: `${this.gitDirectory}/objects/` },
    );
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
  swapFiles: true,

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
      snapshot: snapshotProject(decodeFiles(files), this.gitDirectory, inflate),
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
    const seen = await reachStartScreen(page, folderButton(page));
    await pickFolder(page);
    return openingAfter(seen, await settleOpening(page, expect));
  },

  async instrument(page, injection) {
    await page.evaluate(
      async ({ injection, project, objects }) => {
        const steps: StorageStep[] = [];
        const objectSteps = { held: false, underWay: 0 };
        window.storageLog = steps;
        window.storageFaults = [];
        window.objectSteps = objectSteps;
        const root = await (
          await navigator.storage.getDirectory()
        ).getDirectoryHandle(project);
        const pathOf = async (handle: FileSystemHandle, name?: string) =>
          [...((await root.resolve(handle)) ?? ['outside']), name ?? '']
            .filter(Boolean)
            .join('/');
        // Holding each stream here keeps it open until it is closed or the
        // browser is killed, because Chromium removes the swap file of a
        // stream that nothing refers to.
        const streams = new Map<FileSystemWritableFileStream, string>();
        const counts = new Map<string, number>();
        let killed = false;
        // Runs one changing call as its step, named by its action and path
        // and counted by how often a call of that name started before it.
        // Git writes the objects of several files at once, so their calls
        // interleave differently from run to run, but each object has a path
        // of its own. A call that starts after the kill is held.
        const step = async <T>(
          action: StorageStep['action'],
          path: string,
          run: () => Promise<T>,
          details: Pick<StorageStep, 'buffered' | 'requests'> = {},
        ): Promise<T> => {
          const isObject = path.startsWith(objects);
          if (killed || (isObject && objectSteps.held))
            return new Promise(() => {
              // The browser is killed or closed while this call waits.
            });
          const name = `${action} ${path}`;
          const occurrence = (counts.get(name) ?? 0) + 1;
          counts.set(name, occurrence);
          const taken: StorageStep = { action, path, ...details };
          const hit = (how: Injection['how']) =>
            injection?.how === how &&
            injection.step === name &&
            injection.occurrence === occurrence;
          if (hit('refuse')) {
            steps.push({ ...taken, refused: true });
            document.documentElement.dataset.refused = `${name} #${occurrence}`;
            throw new DOMException(
              'The storage refused the request.',
              'QuotaExceededError',
            );
          }
          if (isObject) objectSteps.underWay++;
          const result = await run().finally(() => {
            if (isObject) objectSteps.underWay--;
          });
          steps.push(taken);
          if (hit('kill')) {
            killed = true;
            document.documentElement.dataset.killAfter = `${name} #${occurrence}`;
          }
          return result;
        };
        const folders = FileSystemDirectoryHandle.prototype;
        const { getFileHandle, getDirectoryHandle, removeEntry } = folders;
        // Only a call that creates the entry changes the folder.
        folders.getFileHandle = async function (entry, options) {
          const existing = await getFileHandle
            .call(this, entry)
            .catch(() => null);
          if (!options?.create || existing)
            return getFileHandle.call(this, entry);
          return step('listing', await pathOf(this, entry), () =>
            getFileHandle.call(this, entry, options),
          );
        };
        folders.getDirectoryHandle = async function (entry, options) {
          const existing = await getDirectoryHandle
            .call(this, entry)
            .catch(() => null);
          if (!options?.create || existing)
            return getDirectoryHandle.call(this, entry);
          return step('listing', await pathOf(this, entry), () =>
            getDirectoryHandle.call(this, entry, options),
          );
        };
        folders.removeEntry = async function (entry, options) {
          return step('delete', await pathOf(this, entry), () =>
            removeEntry.call(this, entry, options),
          );
        };
        const files = FileSystemFileHandle.prototype;
        const { createWritable } = files;
        files.createWritable = async function (options) {
          const path = await pathOf(this);
          const stream = await step('open', path, () =>
            createWritable.call(this, options),
          );
          streams.set(stream, path);
          return stream;
        };
        // A writable stream keeps its bytes apart until it is committed, so
        // its writes and cuts change nothing that a kill could leave behind.
        const writables = FileSystemWritableFileStream.prototype;
        const { write, truncate, close } = writables;
        const sizeOf = (data: FileSystemWriteChunkType): number => {
          if (typeof data === 'string') return new Blob([data]).size;
          if (data instanceof Blob) return data.size;
          if ('byteLength' in data) return data.byteLength;
          return data.data ? sizeOf(data.data) : 0;
        };
        writables.write = async function (data) {
          const path = streams.get(this) ?? 'unknown stream';
          if (typeof data === 'object' && 'type' in data) {
            if (data.type === 'seek') return write.call(this, data);
            if (data.type === 'truncate')
              return step('truncate', path, () => write.call(this, data), {
                buffered: true,
                requests: [`cut to ${data.size} bytes`],
              });
          }
          return step('write', path, () => write.call(this, data), {
            buffered: true,
            requests: [`write ${sizeOf(data)} bytes`],
          });
        };
        writables.truncate = async function (size) {
          return step(
            'truncate',
            streams.get(this) ?? 'unknown stream',
            () => truncate.call(this, size),
            { buffered: true, requests: [`cut to ${size} bytes`] },
          );
        };
        writables.close = async function () {
          return step('commit', streams.get(this) ?? 'unknown stream', () =>
            close.call(this),
          );
        };
      },
      {
        injection,
        project: pickedProject,
        objects: `${this.gitDirectory}/objects/`,
      },
    );
  },
};

/** A browser profile kept in a folder, so that each phase of a run starts a new context on the same storage. */
async function withProfile<T>(
  profile: string,
  baseURL: string,
  act: (context: BrowserContext) => Promise<T>,
  expectedPageErrors: string[] = [],
) {
  const context = await chromium.launchPersistentContext(profile, {
    baseURL,
    viewport: { width: 1440, height: 1000 },
  });
  failOnPageError(context, expectedPageErrors);
  // Every action of a run has a limit of its own, so that a run that hangs
  // fails alone instead of using up the time of its scenario.
  context.setDefaultTimeout(hungAfter);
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
  await chooseMoreTool(page, 'Edit Markdown');
  await page.locator('.cm-content').first().fill(text(markdown));
}

function slideItem(page: Page, title: string) {
  return page.getByRole('treeitem', { name: new RegExp(`^${title} `) });
}

/** A save followed by a separate version only in the commit scenario. */
function savedWith(
  change: (page: Page, scenario: Scenario) => Promise<void>,
  commit: boolean,
): Driver {
  return {
    async prepare(page, scenario) {
      await expect(slideItem(page, 'Opening')).toBeVisible();
      await change(page, scenario);
    },
    async start(page) {
      await page
        .getByRole('button', { name: 'Save Files', exact: true })
        .click();
      if (!commit) return;
      // An interruption can freeze the editor before it can offer a version.
      const saved = savedLine(page);
      await expect(
        saved
          .or(page.getByRole('dialog'))
          .or(page.locator('html[data-kill-after]'))
          .first(),
      ).toBeVisible();
      if (await saved.isVisible()) {
        await expectSaved(page, 'line');
        await submitVersion(page, 'Save the slide');
      }
    },
    async receipt(page) {
      const saved = commit
        ? page.getByText('Changes committed.', { exact: true })
        : savedLine(page);
      const failed = page
        .getByRole('dialog')
        .or(page.getByRole('form', { name: 'Commit changes' }))
        .getByRole('alert')
        .filter({ hasNotText: 'Do not reload the page' });
      await expect(saved.or(failed).first()).toBeVisible();
      if (!commit && (await saved.isVisible())) await expectSaved(page, 'line');
      return (await saved.isVisible())
        ? {
            state: 'saved',
            message: commit ? await saved.innerText() : 'Saved',
          }
        : dialogFailure(await failed.innerText());
    },
  };
}

/** What the Changes screen says once a commit has settled. */
async function commitReceipt(page: Page): Promise<SaveReceipt> {
  const done = page.getByText('Changes committed.', { exact: true });
  const failed = page
    .getByRole('form', { name: 'Commit changes' })
    .getByRole('alert');
  await expect(done.or(failed).first()).toBeVisible();
  return (await done.isVisible())
    ? { state: 'saved', message: await done.innerText() }
    : { state: 'failed', message: await failed.innerText() };
}

const editFirstSlide = (page: Page, scenario: Scenario) =>
  editOpenSlide(page, scenario.written[fixturePaths.firstSlide]);

const pastedName = fixturePaths.pastedImage.split('/').pop() ?? '';
const renamedImage = fixturePaths.imageRenamed.split('/').pop() ?? '';
const originalImage = fixturePaths.image.split('/').pop() ?? '';
const temporaryImage = `.${originalImage}.renaming`;

const drivers: Record<ScenarioId, Driver> = {
  'slide-edit': savedWith(editFirstSlide, false),
  'slide-rename': savedWith(async (page, scenario) => {
    await page.getByRole('button', { name: 'slide options' }).first().click();
    await page.getByRole('menuitem', { name: 'Rename Slide' }).click();
    const field = page.getByRole('textbox', { name: 'Name', exact: true });
    await field.fill('Revised');
    await field.press('Enter');
    await page.keyboard.press('Escape');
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
    await expect(slideNavigation(page, 2, 2)).toBeVisible();
    await chooseMoreTool(page, 'Delete Slide');
    await confirmSlideDeletion(page);
    await expect(slideItem(page, 'Closing')).toBeHidden();
  }, false),
  commit: savedWith(editFirstSlide, true),
  'commit-unstaged': {
    async prepare(page) {
      await expect(slideItem(page, 'Opening')).toBeVisible();
      await showTool(page, 'changes');
    },
    async start(page) {
      await submitVersion(page, 'Take the changes of another program');
    },
    receipt: commitReceipt,
  },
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
      await showTool(page, 'files');
      const tree = page.getByRole('tree');
      for (const folder of fixturePaths.image.split('/').slice(0, -1))
        await expandFileFolder(tree.getByText(folder, { exact: true }));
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
      const tree = page.getByRole('tree');
      const renamed = tree.getByText(renamedImage, { exact: true });
      // The tree shows the old name or the temporary one until the rename
      // is complete, and keeps showing it when the rename stopped.
      const unfinished = tree
        .getByText(originalImage, { exact: true })
        .or(tree.getByText(temporaryImage, { exact: true }));
      // A rename that stopped between its two moves says where the files are,
      // and browser storage says that a refused one changed nothing.
      const failed = page.getByText(
        /did not finish|stopped halfway|nothing was saved|the disk is full/,
      );
      // The tree is refreshed before a failure is reported, so the new name
      // beside an unfinished one still has its report to come. The rename has
      // settled once the editor reports a failure or the tree shows the new
      // name alone.
      await expect
        .poll(
          async () =>
            (await failed.isVisible()) ||
            ((await renamed.isVisible()) && !(await unfinished.count())),
        )
        .toBe(true);
      return (await failed.isVisible())
        ? { state: 'failed', message: await failed.innerText() }
        : { state: 'saved', message: 'the tree shows the new name' };
    },
  },
};

/**
 * Kills the browser that holds the profile with SIGKILL, so that no unload
 * handler runs and nothing is flushed beyond what the storage had committed.
 * The browser's own process ID comes from the browser over its DevTools
 * protocol.
 */
async function killBrowser(context: BrowserContext) {
  const browser = context.browser();
  if (!browser) throw new Error('The context has no browser to kill.');
  const session = await browser.newBrowserCDPSession();
  const { processInfo } = await session.send('SystemInfo.getProcessInfo');
  const main = processInfo.filter(({ type }) => type === 'browser');
  expect(main).toHaveLength(1);
  const closed = new Promise((resolve) => context.once('close', resolve));
  process.kill(main[0].id, 'SIGKILL');
  await closed;
}

interface BrowserRun extends ContractRun {
  faults: string[];
}

/**
 * What the page logged, which has to be there once the page is instrumented.
 * Git can still be writing other objects when a save is interrupted. No new
 * step on them starts from here on, and those under way finish first, so that
 * the log tells exactly which objects were cut short.
 */
async function readLog(page: Page) {
  await page.evaluate(() => {
    if (window.objectSteps) window.objectSteps.held = true;
  });
  await page.waitForFunction(() => !window.objectSteps?.underWay);
  const { steps, faults } = await page.evaluate(() => ({
    steps: window.storageLog,
    faults: window.storageFaults,
  }));
  if (!steps || !faults) throw new Error('The page holds no storage log.');
  return { steps, faults };
}

async function runScenario(
  backend: Backend,
  baseURL: string,
  scenario: Scenario,
  injection: Injection | null,
): Promise<BrowserRun> {
  const profile = fs.mkdtempSync(join(tmpdir(), 'rc5-contract-profile-'));
  const point = injection ? pointName(injection) : 'the control';
  try {
    const repository = await fixtureRepository(backend.gitDirectory);
    if (scenario.isOnDisk) {
      for (const path of scenario.removed) delete repository[path];
      Object.assign(repository, scenario.written);
    }
    const files = encodeFiles(repository);
    const saved = await withProfile(profile, baseURL, async (context) => {
      await backend.seed(context, files);
      const page = await context.newPage();
      await page.clock.setFixedTime(saveTime);
      expect(await backend.open(page), 'the fixture opens').toBeNull();
      const before = await backend.read(context);
      const driver = drivers[scenario.id];
      await driver.prepare(page, scenario);
      await backend.instrument(page, injection, before.names);
      await driver.start(page);
      const html = page.locator('html');
      const target = injection && stepName(injection);
      if (injection?.how === 'refuse') {
        await expect(html).toHaveAttribute('data-refused', target ?? '');
      }
      let receipt: SaveReceipt | null = null;
      if (injection?.how === 'kill') {
        await expect(html).toHaveAttribute('data-kill-after', target ?? '');
      } else {
        receipt = await driver.receipt(page);
      }
      const log = await readLog(page);
      if (injection?.how === 'kill') await killBrowser(context);
      return { before, receipt, log };
    });
    const reopened: ProjectSnapshot[] = [];
    const openings: (string | null)[] = [];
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
                  `${scenario.id}-${point.replace(/\W+/g, '-')}-reopen-${i + 1}.png`,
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
    }
    return {
      before: saved.before.snapshot,
      receipt: saved.receipt,
      openings,
      reopened,
      steps: saved.log.steps,
      faults: saved.log.faults,
    };
  } catch (error) {
    // The harness failed for this point alone, so the error names the point.
    throw new Error(`The run ${point} failed in the harness: ${error}`);
  } finally {
    fs.rmSync(profile, { recursive: true, force: true });
  }
}

/** The runs of one scenario: the control, and by point each run or the harness failure it ended with. */
interface ScenarioRuns {
  control: BrowserRun;
  points: Record<string, BrowserRun | { failure: string }>;
}

/** Runs each task with at most `limit` running at once, keeping each one's error to itself. */
async function settleEach<T>(tasks: (() => Promise<T>)[], limit: number) {
  const results: (T | { failure: string })[] = [];
  let next = 0;
  const worker = async () => {
    while (next < tasks.length) {
      const i = next++;
      try {
        results[i] = await tasks[i]();
      } catch (error) {
        results[i] = {
          failure: String(error instanceof Error ? error.stack : error),
        };
      }
    }
  };
  await Promise.all(Array.from({ length: limit }, worker));
  return results;
}

/**
 * What the kept runs of a scenario belong to: this execution of the tests,
 * which the runner's configuration names, the commit that is checked out and
 * the contract's own sources. A later or a concurrent command is another
 * execution, and a commit or an edit made during one starts the runs again.
 */
function runsKey({ config }: TestInfo) {
  const execution: unknown = config.metadata['execution'];
  if (typeof execution !== 'string')
    throw new Error('The configuration does not name this execution.');
  // A copy without a repository has no commit, and its execution still tells.
  const head = spawnSync('git', ['rev-parse', 'HEAD'], {
    cwd: __dirname,
    encoding: 'utf8',
  });
  const key = createHash('sha256').update(`${execution} ${head.stdout}`);
  const library = join(workspaceRoot, 'libs/storage-contract/src/lib');
  for (const source of [
    __filename,
    join(__dirname, 'storage-contract.marks.ts'),
    ...fs.readdirSync(library).map((name) => join(library, name)),
  ])
    key.update(fs.readFileSync(source));
  return key.digest('hex').slice(0, 16);
}

// Runs of one scenario share the machine, three at a time unless set otherwise.
const parallelRuns = Number(process.env.STORAGE_CONTRACT_RUNS ?? 3);

function describeMatrix(
  backend: Backend,
  scenario: Scenario,
  points: Record<string, Marks>,
) {
  test.describe(`${backend.name}, ${scenario.title}`, () => {
    let control: BrowserRun;
    let revisions: Revisions;
    let runs: ScenarioRuns['points'];

    test.beforeAll(async () => {
      const info = test.info();
      // Playwright starts a new worker after a failed case, which comes here
      // again. The first worker keeps the runs in a file, so that the cases
      // after a failure read the same runs as those before it. The file's
      // name holds what the runs belong to, so nothing else reads them.
      const kept = join(
        info.project.outputDir,
        `runs-${backend.name.replace(' ', '-')}-${scenario.id}-${info.repeatEachIndex}-${runsKey(info)}.json`,
      );
      if (!fs.existsSync(kept)) await runAll(kept);
      const stored: ScenarioRuns = JSON.parse(fs.readFileSync(kept, 'utf8'));
      control = stored.control;
      runs = stored.points;
      revisions = { before: control.before, after: control.reopened[0] };
    });

    /** Runs the control and every point, and keeps them in the file. */
    async function runAll(kept: string) {
      const info = test.info();
      const names = Object.keys(points);
      // A run takes about twenty-five seconds alone, and the runs share the
      // machine. Each run's own failure is kept for its point.
      info.setTimeout(
        120_000 + Math.ceil(names.length / parallelRuns) * 90_000,
      );
      const baseURL = String(info.project.use.baseURL);
      const control = await runScenario(backend, baseURL, scenario, null);
      const done = await settleEach(
        names.map(
          (name) => () =>
            runScenario(backend, baseURL, scenario, parsePoint(name)),
        ),
        parallelRuns,
      );
      const all: ScenarioRuns = {
        control,
        points: Object.fromEntries(names.map((name, i) => [name, done[i]])),
      };
      // The rename makes the file appear only once it is complete.
      fs.mkdirSync(info.project.outputDir, { recursive: true });
      fs.writeFileSync(`${kept}.part`, JSON.stringify(all));
      fs.renameSync(`${kept}.part`, kept);
    }

    /** The run of one point, or a harness failure that fails its case outside any mark. */
    const runOf = (name: string) => {
      const run = runs[name];
      if (!run) throw new Error('The run of this injection is missing.');
      if ('failure' in run) throw new Error(run.failure);
      return run;
    };

    test('a completed save reopens the saved revision twice and says saved', () => {
      expect(control.faults).toEqual([]);
      expect(control.receipt?.state).toBe('saved');
      expect(control.openings).toEqual([null, null]);
      expect(
        completedSaveProblems(scenario, revisions, backend.gitDirectory),
      ).toEqual([]);
      expect(stableReopenProblems(control.reopened)).toEqual([]);
      expect(
        receiptProblems(scenario, control, revisions, backend.gitDirectory),
      ).toEqual([]);
    });

    test('the matrix interrupts the save at every point the contract requires', () => {
      expect(Object.keys(points).sort()).toEqual(
        requiredInjections(control.steps).map(pointName).sort(),
      );
    });

    // Which objects a run cuts short is up to the run, because Git writes
    // them at once, so the run's own steps tell and no point lists them. Every
    // object the save writes is checked at every point, and so is the swap file
    // that an open stream keeps beside it, each expected to be lost exactly
    // when the run cut that object short or left that stream open, and only in
    // the state that the run's steps left it in.
    const objectLosses = Object.fromEntries(
      savedObjects(Object.keys(points), backend.gitDirectory).flatMap(
        (file) => {
          const { object, swap } = objectSubjects(file);
          return backend.swapFiles
            ? [
                [object, emptyObject],
                [swap, swapFileLeft],
              ]
            : [[object, emptyObject]];
        },
      ),
    );

    const isAbout = (object: string, { subject }: Problem) =>
      subject.startsWith(`${object} `);

    /** What is wrong with the objects the save writes, given what the run cut short. */
    const wrongObjects = (
      git: Problem[],
      cut: ReturnType<typeof cutShortObjects>,
    ) =>
      Object.entries(objectLosses).flatMap(([object, loss]) => {
        const problems = git.filter((problem) => isAbout(object, problem));
        const expected = cut.get(object);
        // Any other damage to the object is wrong, also where a loss is expected.
        const wrong = problems
          .filter(({ subject }) => subject !== expected)
          .map(
            ({ subject, text }) =>
              `${outcomes.git.title}: not expected, ${subject} (${text})`,
          );
        if (
          expected !== undefined &&
          !problems.some(({ subject }) => subject === expected)
        )
          wrong.push(
            `${outcomes.git.title}: expected but did not happen, ${expected} (${loss})`,
          );
        return wrong;
      });

    for (const [name, marks] of Object.entries(points)) {
      const injection = parsePoint(name);
      test(`${name}: hits that step and loses only what is marked`, () => {
        const run = runOf(name);
        const found = (outcome: Outcome) =>
          outcomes[outcome].problems(
            scenario,
            run,
            revisions,
            backend.gitDirectory,
          );
        const git = found('git');
        const unmarked = (outcome: Outcome) =>
          outcome === 'git'
            ? git.filter(
                (problem) =>
                  !Object.keys(objectLosses).some((object) =>
                    isAbout(object, problem),
                  ),
              )
            : found(outcome);
        const cut = cutShortObjects(
          run.steps,
          injection.how,
          revisions.after,
          backend.gitDirectory,
        );
        expect({
          faults: run.faults,
          reach: reachProblems(
            control.steps,
            run.steps,
            injection,
            backend.gitDirectory,
            { before: run.before.entries, reopened: run.reopened },
          ),
          outcomes: [
            ...wrongOutcomes(marks, injection.how, unmarked, found),
            ...wrongObjects(git, cut),
          ],
        }).toEqual({ faults: [], reach: [], outcomes: [] });
      });
    }
  });
}

test('an opening whose course cannot be read is not a clean one', async () => {
  const profile = fs.mkdtempSync(join(tmpdir(), 'rc5-contract-profile-'));
  try {
    const files = await fixtureRepository(browserStorage.gitDirectory);
    // The title of a slide has to be text, so the editor closes such a course and
    // says so in place of the lessons.
    const manifest = text(fixtureFiles[fixturePaths.manifest]);
    const broken = manifest.replace(
      /slideTitle: .+/,
      'slideTitle: { no: text }',
    );
    if (broken === manifest) throw new Error('The fixture has no slide.');
    files[fixturePaths.manifest] = new TextEncoder().encode(broken);
    const opening = await withProfile(
      profile,
      String(test.info().project.use.baseURL),
      async (context) => {
        await browserStorage.seed(context, encodeFiles(files));
        return browserStorage.open(await context.newPage());
      },
    );
    expect(opening).toContain('could not be read, so it is closed for now');
  } finally {
    fs.rmSync(profile, { recursive: true, force: true });
  }
});

for (const [backend, matrix] of [
  [browserStorage, browserMatrix],
  [pickedFolder, pickedMatrix],
] as const) {
  for (const scenario of Object.values(scenarios))
    describeMatrix(backend, scenario, matrix[scenario.id]);
}
