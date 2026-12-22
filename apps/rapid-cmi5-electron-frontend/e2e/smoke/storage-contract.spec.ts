import { Browser, BrowserContext, expect, Page, test } from '@playwright/test';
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
  Injection,
  ProjectFiles,
  ProjectSnapshot,
  receiptProblems,
  Revisions,
  saveTime,
  SaveReceipt,
  Scenario,
  scenarios,
  snapshotProject,
  StorageStep,
  wholeRevisionProblems,
} from '@rapid-cmi5/storage-contract';

// The editor keeps the sandbox project in its own IndexedDB database. These
// cases seed the shared contract's fixture course there, perform a scenario
// through the editor, refuse one database transaction of the save, and then
// read the database cold with a separate file system reader.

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

async function launchSandbox(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Launch Sandbox' }).click();
  await expect(
    page.getByRole('button', { name: 'Save Files', exact: true }),
  ).toBeVisible({ timeout: 30_000 });
}

/** One operation on the project database: a put or a delete inside a numbered transaction. */
type StoreOperation = [
  transaction: number,
  kind: 'put' | 'delete',
  key: number,
  size: number,
];

/**
 * Numbers each read-write transaction on the project database from now on and
 * records its puts and deletes. The transaction numbered `refuse` is aborted by
 * the database itself at its first request, so none of its changes are kept.
 */
async function traceStore(page: Page, refuse: number | null) {
  await page.evaluate((refuse) => {
    const operations: StoreOperation[] = [];
    const numbers = new Map<IDBTransaction, number>();
    Object.assign(window, { storeOperations: operations });
    const record = (
      store: IDBObjectStore,
      kind: 'put' | 'delete',
      key: IDBValidKey | IDBKeyRange,
      size: number,
    ) => {
      const transaction = store.transaction;
      if (transaction.db.name !== 'rc5DB' || transaction.mode !== 'readwrite')
        return false;
      let number = numbers.get(transaction);
      if (number === undefined) {
        number = numbers.size + 1;
        numbers.set(transaction, number);
        if (number === refuse) {
          document.documentElement.dataset.refusedStep = String(number);
          return true;
        }
      }
      operations.push([number, kind, Number(key), size]);
      return false;
    };
    const prototype = IDBObjectStore.prototype;
    const put = prototype.put;
    const remove = prototype.delete;
    prototype.put = function (value, key) {
      const size = value instanceof Uint8Array ? value.length : -1;
      const refused = key !== undefined && record(this, 'put', key, size);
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

/** Names each transaction by what it did to which file. */
function storageSteps(operations: StoreOperation[], keys: StoreKeys) {
  const steps: StorageStep[] = [];
  for (const [number, kind, key, size] of operations) {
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
    const current = steps[number - 1];
    // A transaction is named after its first change to file data.
    if (
      !current ||
      (current.action === 'metadata' && step.action !== 'metadata')
    )
      steps[number - 1] = step;
  }
  return steps;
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
  steps: StorageStep[];
}

async function runScenario(
  browser: Browser,
  scenario: Scenario,
  injection: Injection | null,
): Promise<ContractRun> {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  try {
    await seedProject(context, encodeFiles(await fixtureRepository()));
    const page = await context.newPage();
    await page.clock.setFixedTime(saveTime);
    await launchSandbox(page);
    const before = await readProject(context);

    const [path, bytes] = Object.entries(scenario.written)[0];
    await expect(page.getByRole('treeitem', { name: /Opening/ })).toBeVisible();
    expect(path).toContain('opening.md');
    await page
      .getByRole('button', { name: 'Edit Markdown', exact: true })
      .click();
    await page
      .locator('.cm-content')
      .first()
      .fill(new TextDecoder().decode(bytes));

    await traceStore(page, injection?.refuse ?? null);
    await page.getByRole('button', { name: 'Save Files', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('checkbox').uncheck();
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    if (injection) {
      await expect(page.locator('html')).toHaveAttribute(
        'data-refused-step',
        String(injection.refuse),
      );
    }
    const receipt = await readReceipt(page);
    const operations: StoreOperation[] = await page.evaluate(
      () =>
        (window as unknown as { storeOperations: StoreOperation[] })
          .storeOperations,
    );
    await page.close();

    const reopened: ProjectSnapshot[] = [];
    let keys = before.keys;
    for (let i = 0; i < 2; i++) {
      const author = await context.newPage();
      await launchSandbox(author);
      await author.close();
      const read = await readProject(context);
      reopened.push(read.snapshot);
      keys = { ...keys, ...read.keys };
    }
    return {
      before: before.snapshot,
      receipt,
      reopened,
      steps: storageSteps(operations, keys),
    };
  } finally {
    await context.close();
  }
}

test.describe('browser storage', () => {
  const scenario = scenarios['slide-edit'];
  // The slide's file is cut to nothing in one transaction and refilled in the next.
  const refusedWrite: Injection = { refuse: 2 };
  let control: ContractRun;
  let refused: ContractRun;
  let revisions: Revisions;

  test.beforeAll(async ({ browser }) => {
    test.setTimeout(240_000);
    control = await runScenario(browser, scenario, null);
    revisions = { before: control.before, after: control.reopened[0] };
    refused = await runScenario(browser, scenario, refusedWrite);
  });

  test(`${scenario.title} completes and reopens the saved revision`, () => {
    expect(control.receipt.state).toBe('saved');
    expect(completedSaveProblems(scenario, revisions, gitDirectory)).toEqual(
      [],
    );
    expect(wholeRevisionProblems(control.reopened, revisions)).toEqual([]);
  });

  test(`the refused second write of ${scenario.title} is the slide's text`, () => {
    expect(describeStep(control.steps[refusedWrite.refuse - 1])).toBe(
      'write ' + Object.keys(scenario.written)[0],
    );
    expect(
      refused.steps.slice(0, refusedWrite.refuse - 1).map(describeStep),
    ).toEqual(
      control.steps.slice(0, refusedWrite.refuse - 1).map(describeStep),
    );
  });

  test(`${scenario.title} reopens whole after its second write is refused`, () => {
    // The slide was cut to nothing before its text was refused, so it reopens empty.
    test.fail(true, 'A refused write leaves the slide empty after reopening.');
    expect(wholeRevisionProblems(refused.reopened, revisions)).toEqual([]);
  });

  test(`${scenario.title} is not reported saved after its second write is refused`, () => {
    expect(
      receiptProblems(refused.receipt, refused.reopened, revisions),
    ).toEqual([]);
  });
});
