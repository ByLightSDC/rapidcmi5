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
  describeInjection,
  fixtureAuthor,
  fixtureBranch,
  fixtureFiles,
  fixturePaths,
  indexProblems,
  Injection,
  oneRevisionProblems,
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
  touchedFileProblems,
  untouchedProblems,
} from '@rapid-cmi5/storage-contract';

// Each backend seeds the shared contract's fixture course, the editor
// performs a scenario and saves it, the backend's own storage layer refuses
// one step of the save or the page is killed right after one, and then the
// project is reopened in a new browser context twice and read cold each time
// by a reader that is not the editor. Cases already marked elsewhere are not
// repeated here: an empty slide after a refused larger save (F10,
// bug-near-full-slide), a damaged Git object reused by a retry (F11,
// bug-near-full-git), a closed tab during a picked folder save with a rename
// (F19, bug-interrupted-save) and the rest of batches 6 to 8.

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
  kind: string;
  target: string;
  size: number;
  refused: boolean;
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
  /** Starts logging storage calls and arms the injection. */
  instrument(page: Page, injection: Injection | null): Promise<void>;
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
      const record = (
        store: IDBObjectStore,
        kind: 'put' | 'delete',
        key: IDBValidKey | IDBKeyRange | undefined,
        size: number,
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
        log.calls.push({
          ordinal: log.calls.length + 1,
          step,
          kind,
          target: String(key),
          size,
          refused,
        });
        if (refused) document.documentElement.dataset.refused = String(step);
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
    }, injection);
  },

  /** Names each transaction after its first change to file data, or else its first change. */
  steps(log, names) {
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

interface ContractRun {
  before: ProjectSnapshot;
  /** What the author was told, or null when the page was killed first. */
  receipt: SaveReceipt | null;
  /** For each reopen, null when the editor opened the project, or what the author saw instead. */
  openings: (string | null)[];
  reopened: ProjectSnapshot[];
  log: StorageLog;
  steps: StorageStep[];
}

async function runScenario(
  backend: Backend,
  baseURL: string,
  scenario: Scenario,
  injection: Injection | null,
): Promise<ContractRun> {
  const profile = fs.mkdtempSync(join(tmpdir(), 'rc5-contract-profile-'));
  try {
    const files = encodeFiles(await fixtureRepository(backend.gitDirectory));
    const saved = await withProfile(profile, baseURL, async (context) => {
      await backend.seed(context, files);
      const page = await context.newPage();
      await page.clock.setFixedTime(saveTime);
      expect(await backend.open(page)).toBeNull();
      const before = await backend.read(context);
      await perform[scenario.id](page, scenario);
      await backend.instrument(page, injection);
      await submitSave(page);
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
        receipt = await readReceipt(page);
      }
      const log: StorageLog = await page.evaluate(
        () => (window as unknown as { storageLog: StorageLog }).storageLog,
      );
      if (injection?.how === 'kill') await killBrowser(context, profile);
      return { before, receipt, log };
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
 * run it names: the same calls came first, a refusal refused exactly the
 * first call of that step and the step was rolled back, and a kill came after
 * the step completed with no later step completing.
 */
function expectInjectionReached(
  control: ContractRun,
  run: ContractRun,
  injection: Injection,
) {
  const earlier = (calls: StorageCall[]) =>
    calls.filter((call) => call.step < injection.step);
  expect(earlier(run.log.calls)).toEqual(earlier(control.log.calls));
  expect(run.steps.slice(0, injection.step - 1)).toEqual(
    control.steps.slice(0, injection.step - 1),
  );
  const refused = run.log.calls.filter((call) => call.refused);
  if (injection.how === 'refuse') {
    const target = control.log.calls.find(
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
      run.log.calls.filter((call) => call.step === injection.step),
    ).toEqual(control.log.calls.filter((call) => call.step === injection.step));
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

type Outcome =
  | 'opens'
  | 'touched files'
  | 'one revision'
  | 'index'
  | 'untouched'
  | 'stable'
  | 'receipt';

/** An injection of the matrix, the step it has to hit, and its expected failures with the loss each one means. */
interface MatrixPoint extends Injection {
  hits: string;
  marks?: Partial<Record<Outcome, string>>;
}

const outcomes: Record<
  Outcome,
  {
    title: string;
    problems: (
      scenario: Scenario,
      run: ContractRun,
      revisions: Revisions,
      gitDirectory: string,
    ) => string[];
  }
> = {
  opens: {
    title: 'the editor opens the project on both reopens',
    problems: (_scenario, run) =>
      run.openings.flatMap((opening, i) =>
        opening ? [`reopen ${i + 1}: ${opening}`] : [],
      ),
  },
  'touched files': {
    title: 'each file the save touches reopens whole',
    problems: (scenario, run, revisions) =>
      touchedFileProblems(scenario, run.reopened, revisions),
  },
  'one revision': {
    title: 'the touched files and the index reopen from one revision',
    problems: (scenario, run, revisions) =>
      oneRevisionProblems(scenario, run.reopened, revisions),
  },
  index: {
    title: 'the Git index reopens whole',
    problems: (_scenario, run) => indexProblems(run.reopened),
  },
  untouched: {
    title: 'everything the save does not touch reopens unchanged',
    problems: (scenario, run, revisions, gitDirectory) =>
      untouchedProblems(scenario, run.reopened, revisions, gitDirectory),
  },
  stable: {
    title: 'the second reopen finds what the first found',
    problems: (_scenario, run) => stableReopenProblems(run.reopened),
  },
  receipt: {
    title: 'the author is not told saved unless the save reopens',
    problems: (_scenario, run, revisions) =>
      run.receipt ? receiptProblems(run.receipt, run.reopened, revisions) : [],
  },
};

function pointName({ how, step, hits }: MatrixPoint) {
  return `${how === 'refuse' ? 'refusing' : 'killing after'} step ${step}, ${hits}`;
}

function describeMatrix(
  backend: Backend,
  scenario: Scenario,
  points: MatrixPoint[],
) {
  test.describe(`${backend.name}, ${scenario.title}`, () => {
    let control: ContractRun;
    let revisions: Revisions;
    const runs = new Map<MatrixPoint, ContractRun>();

    test.beforeAll(async () => {
      const info = test.info();
      // A run takes about twenty-five seconds alone and three share the machine.
      info.setTimeout(60_000 + points.length * 40_000);
      const baseURL = String(info.project.use.baseURL);
      control = await runScenario(backend, baseURL, scenario, null);
      revisions = { before: control.before, after: control.reopened[0] };
      const done = await inParallel(points, 3, (point) =>
        runScenario(backend, baseURL, scenario, point),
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

// Losses that more than one point of the matrix shows.
const unstaged =
  'The new slide reopens beside the old copy in the Git index, because the save stopped before staging it.';
const emptySlide = 'A refused write leaves the slide empty after reopening.';
const emptyManifest =
  'A refused write leaves the course manifest empty after reopening.';
const unopenable =
  'An emptied course manifest keeps the editor from opening the project.';

const slideBlob =
  '.rapid-git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5';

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
      hits: `write ${slideBlob}`,
      marks: { 'one revision': unstaged },
    },
    { how: 'refuse', step: 11, hits: 'truncate .rapid-git/index' },
    { how: 'refuse', step: 12, hits: 'write .rapid-git/index' },
    {
      how: 'kill',
      step: 6,
      hits: 'metadata contract/RC5.yaml',
      marks: { 'one revision': unstaged },
    },
    {
      how: 'kill',
      step: 10,
      hits: `metadata ${slideBlob}`,
      marks: { 'one revision': unstaged },
    },
    { how: 'kill', step: 13, hits: 'metadata .rapid-git/index' },
  ],
};

for (const scenario of Object.values(scenarios)) {
  describeMatrix(browserStorage, scenario, browserMatrix[scenario.id]);
}
