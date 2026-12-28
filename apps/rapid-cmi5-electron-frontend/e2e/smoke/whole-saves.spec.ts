import { Browser, BrowserContext, expect, Page, test } from '@playwright/test';
import { build } from 'esbuild';
import { join } from 'node:path';
import { submitCourse } from './support/project';
import { openTutorial } from '../screens';

// These tests end the page, or open a second one, around a save of a project
// in the browser's own storage, and then check which files were stored.

const slide = '/inBrowser/sandbox/sandbox/intro/slide-1.md';
const manifest = '/inBrowser/sandbox/sandbox/RC5.yaml';
const marker = 'Written before the page ended';

async function launchSandbox(page: Page) {
  await openTutorial(page);
  await expect(
    page.getByRole('button', { name: 'Save Files', exact: true }),
  ).toBeVisible({ timeout: 30_000 });
}

async function openSource(page: Page) {
  await page
    .getByRole('button', { name: 'Edit Markdown', exact: true })
    .click();
  return page.locator('.cm-content').first();
}

async function submitSave(page: Page) {
  await page.getByRole('button', { name: 'Save Files', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox').uncheck();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
}

declare const reader: Pick<typeof import('@zenfs/core'), 'configure' | 'fs'> &
  Pick<typeof import('@zenfs/dom'), 'IndexedDB'> & {
    browserProjects: () => Promise<string[]>;
  };

/** Adds the editor's project list and the original file system library. */
async function addReader(page: Page) {
  const store = join(
    __dirname,
    '../../../../packages/rapid-cmi5/src/lib/services/storage/browserStore.ts',
  );
  const bundle = await build({
    stdin: {
      contents: `
        export { configure, fs } from '@zenfs/core';
        export { IndexedDB } from '@zenfs/dom';
        export { browserProjects } from ${JSON.stringify(store)};
      `,
      resolveDir: __dirname,
    },
    bundle: true,
    globalName: 'reader',
    write: false,
  });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
}

/** Opens the stored projects as a page of an older editor does. */
async function mountOriginal(page: Page) {
  await addReader(page);
  await page.evaluate(async () => {
    const { IndexedDB, configure } = reader;
    const projects = await IndexedDB.create({ storeName: 'rc5DB' });
    projects.attributes.set('no_atime', undefined);
    await configure({ mounts: { '/inBrowser': projects } });
  });
}

/** Reads stored files without the editor. */
async function readStoredFiles(page: Page, paths = [slide, manifest]) {
  await mountOriginal(page);
  return page.evaluate(
    (paths) =>
      Promise.all(
        paths.map((path) => reader.fs.promises.readFile(path, 'utf8')),
      ),
    paths,
  );
}

/** Every stored record, as one text for each key. */
const storedRecords = (page: Page) =>
  page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('rc5DB');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const store = database.transaction('rc5DB').objectStore('rc5DB');
    const [keys, values] = await Promise.all(
      [store.getAllKeys(), store.getAll()].map(
        (request) =>
          new Promise<unknown[]>((resolve, reject) => {
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
          }),
      ),
    );
    database.close();
    return keys.map((key, i) => `${key}: ${values[i]}`);
  });

/** The process IDs of every open page. */
async function pageProcesses(browser: Browser) {
  const devTools = await browser.newBrowserCDPSession();
  const { processInfo } = await devTools.send('SystemInfo.getProcessInfo');
  await devTools.detach();
  return processInfo
    .filter(({ type }) => type === 'renderer')
    .map(({ id }) => id);
}

test('a tab that loses the lock after the last draft write keeps the edit without publishing it', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await launchSandbox(page);
  const other = await context.newPage();
  await other.goto('/assets/plugins.json');
  const before = await storedRecords(other);
  await page.bringToFront();
  const editor = await openSource(page);
  await editor.fill(marker);

  // Keep a read open ahead of the save. Its write transaction starts only
  // after the draft is complete and cannot commit until the read ends.
  const release = await other.evaluateHandle(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open('rc5DB');
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    const store = db.transaction('rc5DB').objectStore('rc5DB');
    let held = true;
    const read = () => {
      if (held) store.get('writer').onsuccess = read;
    };
    read();
    return () => {
      held = false;
      db.close();
    };
  });
  await page.evaluate(() => {
    const get = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get = function (key) {
      if (
        this.name === 'rc5DB' &&
        this.transaction.mode === 'readwrite' &&
        key === 'writer'
      ) {
        document.documentElement.dataset.draft = 'complete';
      }
      return get.call(this, key);
    };
  });
  await submitSave(page);
  await expect(page.locator('html')).toHaveAttribute('data-draft', 'complete');
  await other.evaluate(() =>
    navigator.locks.request(
      'rapidcmi5:browser-store',
      { steal: true },
      () => undefined,
    ),
  );
  await expect(page.getByTestId('storage-lost-notice')).toContainText(
    'This tab can no longer save',
  );
  await release.evaluate((finish) => finish());
  await expect(
    page.getByRole('dialog').getByRole('button', { name: 'Cancel' }),
  ).toBeEnabled();
  expect(await storedRecords(other)).toEqual(before);
  expect((await readStoredFiles(other))[0]).not.toContain(marker);
  await expect(editor).toContainText(marker);
  await expect(
    page.getByRole('dialog').getByText(/nothing was saved/),
  ).toBeVisible();
});

test('a page that ends before commit leaves every old file', async ({
  page,
  context,
  browser,
}) => {
  await interruptSave(page, context, browser, true);
});

test('a page that ends during a save leaves all of the old files or all of the new ones', async ({
  page,
  context,
  browser,
}) => {
  await interruptSave(page, context, browser, false);
});

async function interruptSave(
  page: Page,
  context: BrowserContext,
  browser: Browser,
  beforeCommit: boolean,
) {
  await page.goto('/');
  await launchSandbox(page);
  // A normal save gives the course its persistent ID. The next edit changes
  // only the slide and the time in the manifest.
  const source = await openSource(page);
  await source.fill('# Rapid CMI5\n\nEarlier slide\n');
  await submitSave(page);
  await expect(page.getByRole('dialog')).toBeHidden();
  const before = await context.newPage();
  await before.goto('/');
  const [oldSlide, oldManifest] = await readStoredFiles(before);
  await before.close();

  await page.bringToFront();
  const revision = `# Edited\n\n${marker}\n\nEnd of slide\n`;
  await source.fill(revision);
  const time = new Date('2025-01-01T12:00:00Z');
  await page.clock.setFixedTime(time);
  const expected = [
    revision,
    oldManifest.replace(/^buildTime: .*$/m, `buildTime: ${time.toISOString()}`),
  ];
  expect(expected[1]).not.toBe(oldManifest);

  // Wait until both files have been submitted in the same transaction.
  const stopped = page.waitForEvent('console', {
    predicate: (message) => message.text() === 'The save was sent.',
  });
  await page.evaluate(
    ({ beforeCommit, marker, buildTime }) => {
      const changes = new WeakMap<IDBTransaction, Set<string>>();
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (value, key) {
        const request = put.call(this, value, key);
        if (this.name === 'rc5DB' && value instanceof Uint8Array) {
          const text = new TextDecoder().decode(value);
          const files = changes.get(this.transaction) ?? new Set<string>();
          if (text.includes(marker)) files.add('slide');
          if (text.includes(buildTime)) files.add('manifest');
          changes.set(this.transaction, files);
        }
        return request;
      };
      const commit = IDBTransaction.prototype.commit;
      IDBTransaction.prototype.commit = function () {
        if (changes.get(this)?.size !== 2) return commit.call(this);
        if (beforeCommit) {
          // Keep a request outstanding so IndexedDB cannot commit on its own.
          const store = this.objectStore('rc5DB');
          const hold = () => {
            store.get('writer').onsuccess = hold;
          };
          hold();
        } else {
          commit.call(this);
          this.oncomplete = null;
        }
        console.log('The save was sent.');
      };
    },
    { beforeCommit, marker, buildTime: `buildTime: ${time.toISOString()}` },
  );
  let hasEnded = false;
  page.once('crash', () => (hasEnded = true));
  await submitSave(page);
  const processes = await pageProcesses(browser);
  await stopped;
  // The DevTools command Page.crash raises a fatal signal instead. Where the
  // system handles crashes slowly, the page then does not count as ended until
  // that has finished.
  for (const id of processes) process.kill(id, 'SIGKILL');
  await expect
    .poll(() => hasEnded, { message: 'The killed page did not end.' })
    .toBe(true);

  const next = await context.newPage();
  await next.goto('/');
  const [newSlide, newManifest] = await readStoredFiles(next);
  const isNew = !beforeCommit && newSlide !== oldSlide;
  expect([newSlide, newManifest]).toEqual(
    isNew ? expected : [oldSlide, oldManifest],
  );
  await launchSandbox(next);
  await expect(
    next.getByRole('textbox', { name: 'editable markdown' }),
  ).toContainText(isNew ? marker : 'Earlier slide');
}

test('a second tab lists the projects while the first one writes them', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await launchSandbox(page);
  const second = await context.newPage();
  await second.goto('/');
  await addReader(second);
  const before = await storedRecords(second);

  expect(await second.evaluate(() => reader.browserProjects())).toEqual([
    'sandbox',
  ]);

  expect(await storedRecords(second)).toEqual(before);
  await (await openSource(page)).fill(`# Edited\n\n${marker}\n`);
  await submitSave(page);
  await expect(page.getByText('Files Saved Locally')).toBeVisible();
});

test('a refused new course leaves the course that an older tab stored under its name', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await launchSandbox(page);
  // An older editor takes no lock, so it can still write beside this one.
  const older = await context.newPage();
  await older.goto('/');
  await mountOriginal(older);
  const files = ['RC5.yaml', 'work.md'].map(
    (name) => `/inBrowser/sandbox/second/${name}`,
  );
  const work = files.map((path) => `The older tab wrote ${path}`);
  await older.evaluate(
    async ({ files, work }) => {
      const { promises } = reader.fs;
      await promises.mkdir('/inBrowser/sandbox/second');
      for (const [i, path] of files.entries()) {
        await promises.writeFile(path, work[i]);
      }
    },
    { files, work },
  );
  await page.bringToFront();
  await submitCourse(page, 'Second', 'second');
  await expect(
    page.getByText('The project files were changed outside this tab'),
  ).toBeVisible();

  const readBack = async () => {
    const reading = await context.newPage();
    await reading.goto('/');
    const stored = await readStoredFiles(reading, files);
    await reading.close();
    return stored;
  };
  expect(await readBack()).toEqual(work);

  // The message asks the author to try again, which must not replace it either.
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Create', exact: true })
    .click();
  await expect(page.getByText(/already in use/)).toBeVisible();
  expect(await readBack()).toEqual(work);
});

test('Project Settings keeps the form open if the remote cannot be stored', async ({
  page,
}) => {
  await page.goto('/');
  await launchSandbox(page);
  await page.getByRole('button', { name: 'options-menu', exact: true }).click();
  await page.getByText('Project Settings', { exact: true }).click();
  const dialog = page.getByRole('dialog');
  const remote = 'https://example.com/course.git';
  await dialog.getByTestId('field-authorName').fill('Author');
  await dialog.getByTestId('field-authorEmail').fill('author@example.com');
  await dialog
    .getByRole('textbox', { name: 'Remote Repository URL' })
    .fill(remote);
  await page.evaluate((url) => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (
        this.name === 'rc5DB' &&
        value instanceof Uint8Array &&
        new TextDecoder().decode(value).includes(url)
      ) {
        document.documentElement.dataset.refused = 'true';
        throw new DOMException('Full', 'QuotaExceededError');
      }
      return put.call(this, value, key);
    };
  }, remote);
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-refused', 'true');
  await expect(dialog.getByText(/no space left/)).toBeVisible();
  await expect(dialog.getByTestId('field-authorName')).toHaveValue('Author');
});
