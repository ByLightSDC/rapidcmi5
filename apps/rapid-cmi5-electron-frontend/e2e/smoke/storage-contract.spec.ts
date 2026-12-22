import { BrowserContext, chromium, expect, Page, test } from '@playwright/test';
import { build } from 'esbuild';
import git from 'isomorphic-git';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import {
  completedSaveProblems,
  describeStep,
  fixtureAuthor,
  fixtureBranch,
  fixtureFiles,
  fixturePaths,
  indexProblems,
  oneRevisionProblems,
  ProjectFiles,
  ProjectSnapshot,
  receiptProblems,
  Revisions,
  saveTime,
  SaveReceipt,
  Scenario,
  ScenarioId,
  scenarios,
  snapshotProject,
  stableReopenProblems,
  StorageStep,
  touchedFileProblems,
  untouchedProblems,
} from '@rapid-cmi5/storage-contract';

// The editor keeps the sandbox project in its own IndexedDB database. These
// cases seed the shared contract's fixture course there, perform a scenario
// through the editor, have the database refuse one transaction of the save,
// and then reopen the project in a new browser context twice, each time
// reading the database cold with a separate file system reader.

const project = 'sandbox';
const gitDirectory = '.rapid-git';
const readerPath = '/__storage-contract-reader';

/** The fixture course committed once by Git in a temporary folder, as its files. */
async function fixtureRepository(): Promise<ProjectFiles> {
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

/** A record of the project database, by key: whose inode or whose data it holds. */
type StoreKeys = Record<
  number,
  { path: string; part: 'inode' | 'data' | 'listing' }
>;

declare const reader: Pick<typeof import('@zenfs/core'), 'configure' | 'fs'> &
  Pick<typeof import('@zenfs/dom'), 'IndexedDB'>;

let readerScript: Promise<string> | undefined;

/** A page of the editor's origin that holds no editor, with a file system reader of its own. */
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
  const page = await context.newPage();
  await page.route('**' + readerPath, (route) =>
    route.fulfill({ contentType: 'text/html', body: '<title>reader</title>' }),
  );
  await page.goto(readerPath);
  await page.addScriptTag({ content: await readerScript });
  await page.evaluate(async () => {
    const store = await reader.IndexedDB.create({ storeName: 'rc5DB' });
    // Recording read times would write to the database being inspected.
    store.attributes.set('no_atime', undefined);
    await reader.configure({ mounts: { '/inBrowser': store } });
  });
  return page;
}

async function seedProject(context: BrowserContext, files: EncodedFiles) {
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
    { root: '/inBrowser/' + project, files },
  );
  await page.close();
}

/** Reads the project cold, with every byte and the database key of each inode and its data. */
async function readProject(context: BrowserContext) {
  const page = await openReader(context);
  const { files, keys } = await page.evaluate(async (root) => {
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
    const keys: Record<
      number,
      { path: string; part: 'inode' | 'data' | 'listing' }
    > = {};
    for (const [ino, path] of Object.entries(inodes)) {
      const record = await new Promise<unknown>((resolve, reject) => {
        const request = records.get(Number(ino));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      keys[Number(ino)] = { path, part: 'inode' };
      if (record instanceof Uint8Array) {
        const data = new DataView(record.buffer, record.byteOffset).getUint32(
          0,
          true,
        );
        keys[data] = {
          path,
          part: files[path] === null ? 'listing' : 'data',
        };
      }
    }
    database.close();
    return { files, keys };
  }, '/inBrowser/' + project);
  await page.close();
  return {
    snapshot: snapshotProject(decodeFiles(files), gitDirectory),
    keys: keys as StoreKeys,
  };
}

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

async function launchSandbox(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Launch Sandbox' }).click();
  await expect(
    page.getByRole('button', { name: 'Save Files', exact: true }),
  ).toBeVisible({ timeout: 30_000 });
}

/** One native request to the project database, numbered in the order the page made it. */
interface StoreRequest {
  ordinal: number;
  transaction: number;
  kind: 'put' | 'delete';
  key: number;
  size: number;
  refused: boolean;
}

interface StoreLog {
  requests: StoreRequest[];
  endings: { transaction: number; ending: 'complete' | 'abort' }[];
}

/**
 * Numbers each read-write transaction on the project database from now on and
 * logs every put and delete with its transaction, key and size, and how each
 * transaction ended. The first request of the transaction numbered `refuse`
 * is made and its transaction then aborted, so the database keeps none of
 * that transaction's changes.
 */
async function traceStore(page: Page, refuse: number | null) {
  await page.evaluate((refuse) => {
    const log: StoreLog = { requests: [], endings: [] };
    Object.assign(window, { storeLog: log });
    const numbers = new Map<IDBTransaction, number>();
    const record = (
      store: IDBObjectStore,
      kind: 'put' | 'delete',
      key: IDBValidKey | IDBKeyRange | undefined,
      size: number,
    ) => {
      const transaction = store.transaction;
      if (transaction.db.name !== 'rc5DB' || transaction.mode !== 'readwrite')
        return false;
      let number = numbers.get(transaction);
      const first = number === undefined;
      if (number === undefined) {
        number = numbers.size + 1;
        numbers.set(transaction, number);
        for (const ending of ['complete', 'abort'] as const) {
          transaction.addEventListener(ending, () =>
            log.endings.push({
              transaction: numbers.get(transaction) ?? 0,
              ending,
            }),
          );
        }
      }
      const refused = first && number === refuse;
      log.requests.push({
        ordinal: log.requests.length + 1,
        transaction: number,
        kind,
        key: Number(key),
        size,
        refused,
      });
      if (refused)
        document.documentElement.dataset.refusedRequest = String(
          log.requests.length,
        );
      return refused;
    };
    const prototype = IDBObjectStore.prototype;
    const put = prototype.put;
    const remove = prototype.delete;
    prototype.put = function (value, key) {
      const size = value instanceof Uint8Array ? value.length : -1;
      const refused = record(this, 'put', key, size);
      const request = put.call(this, value, key);
      if (refused) this.transaction.abort();
      return request;
    };
    prototype.delete = function (key) {
      const refused = record(this, 'delete', key, 0);
      const request = remove.call(this, key);
      if (refused) this.transaction.abort();
      return request;
    };
  }, refuse);
}

/** Names each transaction after its first change to file data, or else its first change. */
function storageSteps(log: StoreLog, keys: StoreKeys) {
  const steps: StorageStep[] = [];
  for (const { transaction, kind, key, size } of log.requests) {
    const owner = keys[key];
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
      path: owner?.path ?? `record ${key}`,
    };
    const current = steps[transaction - 1];
    if (
      !current ||
      (current.action === 'metadata' && step.action !== 'metadata')
    )
      steps[transaction - 1] = step;
  }
  return steps;
}

/** Performs a scenario through the editor, up to the point where it is saved. */
const perform: Record<
  ScenarioId,
  (page: Page, scenario: Scenario) => Promise<void>
> = {
  'slide-edit': async (page, scenario) => {
    await expect(page.getByRole('treeitem', { name: /Opening/ })).toBeVisible();
    const text = scenario.written[fixturePaths.firstSlide];
    await page
      .getByRole('button', { name: 'Edit Markdown', exact: true })
      .click();
    await page
      .locator('.cm-content')
      .first()
      .fill(new TextDecoder().decode(text));
  },
};

async function submitSave(page: Page) {
  await page.getByRole('button', { name: 'Save Files', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox').uncheck();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
}

/** Waits until the save settles and returns what the author was told. */
async function readReceipt(page: Page): Promise<SaveReceipt> {
  const saved = page.getByText(/^Files Saved/);
  const failed = page
    .getByRole('dialog')
    .getByRole('alert')
    .filter({ hasNotText: 'Do not reload the page' });
  await expect(saved.or(failed).first()).toBeVisible();
  return (await saved.isVisible())
    ? { state: 'saved', message: await saved.innerText() }
    : { state: 'failed', message: await failed.innerText() };
}

interface ContractRun {
  before: ProjectSnapshot;
  receipt: SaveReceipt;
  reopened: ProjectSnapshot[];
  log: StoreLog;
  keys: StoreKeys;
}

async function runScenario(
  baseURL: string,
  scenario: Scenario,
  refuse: number | null,
): Promise<ContractRun> {
  const profile = fs.mkdtempSync(join(tmpdir(), 'rc5-contract-profile-'));
  try {
    const files = encodeFiles(await fixtureRepository());
    const saved = await withProfile(profile, baseURL, async (context) => {
      await seedProject(context, files);
      const page = await context.newPage();
      await page.clock.setFixedTime(saveTime);
      await launchSandbox(page);
      const before = await readProject(context);
      await perform[scenario.id](page, scenario);
      await traceStore(page, refuse);
      await submitSave(page);
      if (refuse !== null) {
        await expect(page.locator('html')).toHaveAttribute(
          'data-refused-request',
          /\d+/,
        );
      }
      const receipt = await readReceipt(page);
      const log: StoreLog = await page.evaluate(
        () => (window as unknown as { storeLog: StoreLog }).storeLog,
      );
      return { before, receipt, log };
    });
    const reopened: ProjectSnapshot[] = [];
    let keys = saved.before.keys;
    for (let i = 0; i < 2; i++) {
      await withProfile(profile, baseURL, async (context) =>
        launchSandbox(await context.newPage()),
      );
      const read = await withProfile(profile, baseURL, readProject);
      reopened.push(read.snapshot);
      keys = { ...keys, ...read.keys };
    }
    return {
      before: saved.before.snapshot,
      receipt: saved.receipt,
      log: saved.log,
      reopened,
      keys,
    };
  } finally {
    fs.rmSync(profile, { recursive: true, force: true });
  }
}

/** Where a run refuses the save, and the step of the control run it has to hit. */
interface Refusal {
  refuse: number;
  step: StorageStep;
  /** Expected failures by outcome, each with the loss the author meets. */
  marks: Partial<Record<Outcome, string>>;
}

type Outcome =
  | 'touched files'
  | 'one revision'
  | 'index'
  | 'untouched'
  | 'stable'
  | 'receipt';

const refusals: Record<ScenarioId, Refusal[]> = {
  'slide-edit': [
    {
      refuse: 2,
      // The slide's file is cut to nothing in one transaction and refilled in the next.
      step: { action: 'write', path: 'contract/intro/opening.md' },
      marks: {
        'touched files':
          'A refused write leaves the slide empty after reopening.',
      },
    },
  ],
};

/** Gives each run its own time limit and returns the editor's address. */
function setupRun() {
  const info = test.info();
  info.setTimeout(150_000);
  return String(info.project.use.baseURL);
}

/** The control run of a scenario, shared by the cases of its refusals. */
interface Control {
  run: ContractRun;
  revisions: Revisions;
}

function describeRefusal(
  scenario: Scenario,
  refusal: Refusal,
  control: () => Control,
) {
  const point = `refusing ${describeStep(refusal.step)} (transaction ${refusal.refuse})`;
  test.describe(point, () => {
    let run: ContractRun;

    test.beforeAll(async () => {
      const baseURL = setupRun();
      const { log, keys } = control().run;
      run = await runScenario(baseURL, scenario, refusal.refuse);
      // The refused request is the first of the transaction that the control
      // run spent on the named step, made after the same requests.
      const target = log.requests.find(
        (request) => request.transaction === refusal.refuse,
      );
      expect(storageSteps(log, keys)[refusal.refuse - 1]).toEqual(refusal.step);
      expect(run.log.requests.filter((request) => request.refused)).toEqual([
        { ...target, refused: true },
      ]);
      const earlier = (requests: StoreRequest[]) =>
        requests.filter((request) => request.transaction < refusal.refuse);
      expect(earlier(run.log.requests)).toEqual(earlier(log.requests));
      expect(run.log.endings).toContainEqual({
        transaction: refusal.refuse,
        ending: 'abort',
      });
    });

    const outcomes: Record<Outcome, [string, () => string[]]> = {
      'touched files': [
        'each file the save touches reopens whole',
        () => touchedFileProblems(scenario, run.reopened, control().revisions),
      ],
      'one revision': [
        'the touched files and the index reopen from one revision',
        () => oneRevisionProblems(scenario, run.reopened, control().revisions),
      ],
      index: ['the Git index reopens whole', () => indexProblems(run.reopened)],
      untouched: [
        'everything the save does not touch reopens unchanged',
        () =>
          untouchedProblems(
            scenario,
            run.reopened,
            control().revisions,
            gitDirectory,
          ),
      ],
      stable: [
        'the second reopen finds what the first found',
        () => stableReopenProblems(run.reopened),
      ],
      receipt: [
        'the author is not told saved unless the save reopens',
        () => receiptProblems(run.receipt, run.reopened, control().revisions),
      ],
    };
    for (const [outcome, [title, problems]] of Object.entries(outcomes)) {
      const mark = refusal.marks[outcome as Outcome];
      test(title, () => {
        if (mark) test.fail(true, mark);
        expect(problems()).toEqual([]);
      });
    }
  });
}

function describeScenario(scenario: Scenario) {
  test.describe(`browser storage, ${scenario.title}`, () => {
    let control: Control;

    test.beforeAll(async () => {
      const run = await runScenario(setupRun(), scenario, null);
      control = {
        run,
        revisions: { before: run.before, after: run.reopened[0] },
      };
    });

    test('a completed save reopens the saved revision twice and says saved', () => {
      const { run, revisions } = control;
      expect(run.receipt.state).toBe('saved');
      expect(completedSaveProblems(scenario, revisions, gitDirectory)).toEqual(
        [],
      );
      expect(stableReopenProblems(run.reopened)).toEqual([]);
      expect(receiptProblems(run.receipt, run.reopened, revisions)).toEqual([]);
    });

    const shared = () => control;
    for (const refusal of refusals[scenario.id]) {
      describeRefusal(scenario, refusal, shared);
    }
  });
}

for (const scenario of Object.values(scenarios)) describeScenario(scenario);
