import { test, expect, Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// These tests make the browser's own database fail, below the editor and its
// file system library, and then check what the author sees and can still open.

const marker = 'Storage test marker text';

async function launchSandbox(page: Page) {
  await page.getByRole('button', { name: 'Launch Sandbox' }).click();
  await expect(page.getByRole('tree', { name: 'directory tree' })).toBeVisible({
    timeout: 30_000,
  });
  // The save button replaces its spinner once Git has loaded the project.
  await expect(
    page.getByRole('button', { name: 'Save Files', exact: true }),
  ).toBeVisible({ timeout: 30_000 });
}

test('a failed write while creating a course leaves the sandbox readable', async ({
  page,
}) => {
  await page.goto('/');
  await launchSandbox(page);
  await page.getByRole('button', { name: 'create new course' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Course Name' }).fill('Lost');
  await dialog
    .getByRole('textbox', { name: 'Course ID' })
    .fill('https://example.com/lost');

  // The project folder's listing is the only record that names the new course
  // and the existing one. Its write becomes a request that the database rejects.
  await page.evaluate(() => {
    const store = IDBObjectStore.prototype;
    const put = store.put;
    store.put = function (value, key) {
      const text =
        value instanceof Uint8Array ? new TextDecoder().decode(value) : '';
      if (!text.includes('lost') || !text.includes('sandbox')) {
        return put.call(this, value, key);
      }
      store.put = put;
      document.documentElement.dataset.failedWrite = 'true';
      return this.add(value, 0);
    };
  });
  await dialog.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute(
    'data-failed-write',
    'true',
  );
  await expect(page.getByText('Submit Error')).toBeVisible();

  await page.reload();
  await launchSandbox(page);
  await expect(
    page.getByRole('combobox', { name: 'Course Directory' }),
  ).toHaveValue('sandbox');
});

test('a save that does not fit in the browser storage is reported', async ({
  page,
  baseURL,
}) => {
  await page.goto('/');
  // The browser remembers the free space for a while, so the limit is set
  // before the editor opens its storage.
  const devTools = await page.context().newCDPSession(page);
  await devTools.send('Storage.overrideQuotaForOrigin', {
    origin: new URL(baseURL ?? page.url()).origin,
    quotaSize: 4_000_000,
  });
  await launchSandbox(page);

  await page
    .getByRole('button', { name: 'Edit Markdown', exact: true })
    .click();
  await page.locator('.cm-content').first().fill(`# Edited\n\n${marker}\n`);
  await page.evaluate(fillStorage);

  const save = page.getByRole('button', { name: 'Save Files', exact: true });
  await save.click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox').uncheck();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();

  await expect(page.getByText(/no space left|storage is full/i)).toBeVisible();
  await expect(
    page.getByText('Do not reload the page until a save succeeds'),
  ).toBeVisible();
  await expect(page.getByText('Files Saved Locally')).toHaveCount(0);
  await expect(page.locator('.cm-content').first()).toContainText(marker);
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(save).toBeEnabled();

  // The project can still be read while the storage is full. The refused text was
  // only in the tab, so the slide has its old text again.
  await page.reload();
  await launchSandbox(page);
  await expect(
    page.getByRole('textbox', { name: 'editable markdown' }),
  ).toContainText('Rapid CMI5');
});

/** Opens the start page with a project that an older version stored. */
async function restoreOlderProject(page: Page) {
  // The editor recorded this project with ZenFS 2.8.3, which kept its folder
  // listings as JSON. Each record is its length and its bytes without the
  // zeros at the end.
  const records: Record<string, string> = JSON.parse(
    readFileSync(
      join(__dirname, 'fixtures', 'project-from-zenfs-2.8.3.json'),
      'utf8',
    ),
  );
  await page.goto('/');
  await page.evaluate(restoreRecords, records);
}

test('a project stored by the older file system library still opens', async ({
  page,
}) => {
  await restoreOlderProject(page);

  const courses = page.getByRole('combobox', { name: 'Course Directory' });
  const slide = page.getByRole('textbox', { name: 'editable markdown' });
  // The second launch reads the listings that the first one converted.
  for (const launch of ['converted', 'reopened']) {
    await test.step(`the project is ${launch}`, async () => {
      await page.reload();
      await launchSandbox(page);
      await courses.click();
      await expect(page.getByRole('option')).toHaveText([
        'older-course',
        'sandbox',
      ]);
      await page.getByRole('option', { name: 'older-course' }).click();
      await expect(slide.getByRole('heading', { name: 'Élan' })).toBeVisible();
      await expect(slide).toContainText('Written by the older version ünï');
    });
  }
});

/** The stored listing of the top folder, which older versions wrote as JSON. */
const topListing = (page: Page) =>
  page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('rc5DB');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const data = await new Promise<Uint8Array>((resolve, reject) => {
      const request = database.transaction('rc5DB').objectStore('rc5DB').get(1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    database.close();
    return new TextDecoder().decode(data);
  });

test('a project of an older version opens in a full storage and is converted by the first save with room', async ({
  page,
  baseURL,
}) => {
  await page.goto('/');
  const devTools = await page.context().newCDPSession(page);
  const limitStorage = (quotaSize: number) =>
    devTools.send('Storage.overrideQuotaForOrigin', {
      origin: new URL(baseURL ?? page.url()).origin,
      quotaSize,
    });
  // The browser remembers the free space for a while, so the limit is set
  // before anything is stored.
  await limitStorage(4_000_000);
  await restoreOlderProject(page);
  await page.evaluate(fillStorage);
  await page.reload();

  await launchSandbox(page);
  await page.getByRole('combobox', { name: 'Course Directory' }).click();
  await page.getByRole('option', { name: 'older-course' }).click();
  await expect(
    page.getByRole('textbox', { name: 'editable markdown' }),
  ).toContainText('Written by the older version ünï');
  expect(await topListing(page)).toMatch(/^{/);

  await limitStorage(400_000_000);
  await page
    .getByRole('button', { name: 'Edit Markdown', exact: true })
    .click();
  await page.locator('.cm-content').first().fill(`# Edited\n\n${marker}\n`);
  await page.getByRole('button', { name: 'Save Files', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox').uncheck();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Files Saved Locally')).toBeVisible();
  expect(await topListing(page)).not.toMatch(/^{/);

  await page.reload();
  await launchSandbox(page);
  await page.getByRole('combobox', { name: 'Course Directory' }).click();
  await page.getByRole('option', { name: 'older-course' }).click();
  await expect(
    page.getByRole('textbox', { name: 'editable markdown' }),
  ).toContainText(marker);
});

/** Creates the editor's database with the given records. */
async function restoreRecords(records: Record<string, string>) {
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('rc5DB');
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore('rc5DB');
      for (const [key, record] of Object.entries(records)) {
        const [length, text] = record.split(':');
        const data = new Uint8Array(Number(length));
        data.set(Uint8Array.from(atob(text), (char) => char.charCodeAt(0)));
        store.put(data, Number(key));
      }
    };
    request.onsuccess = () => {
      request.result.close();
      resolve();
    };
    request.onerror = () => reject(request.error);
  });
}

/** Uses up the remaining quota with random data, which does not compress. */
async function fillStorage() {
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('storage-test-filler');
    request.onupgradeneeded = () => request.result.createObjectStore('data');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  let key = 0;
  for (let size = 1_000_000; size > 500; ) {
    const data = new Uint8Array(size);
    for (let start = 0; start < size; start += 65_536) {
      crypto.getRandomValues(data.subarray(start, start + 65_536));
    }
    const stored = await new Promise<boolean>((resolve) => {
      const transaction = database.transaction('data', 'readwrite');
      transaction.objectStore('data').put(data, key++);
      transaction.oncomplete = () => resolve(true);
      transaction.onabort = () => resolve(false);
    });
    if (!stored) size = Math.floor(size / 2);
  }
  database.close();
}
