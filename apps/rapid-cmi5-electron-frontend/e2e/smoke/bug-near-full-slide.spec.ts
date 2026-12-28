import { expect, Page, test } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';

async function launchSandbox(page: Page) {
  await page.getByRole('button', { name: 'Launch Sandbox' }).click();
  await expect(
    page.getByRole('button', { name: 'Save Files', exact: true }),
  ).toBeVisible({ timeout: 30_000 });
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  const devTools = await page.context().newCDPSession(page);
  await devTools.send('Storage.overrideQuotaForOrigin', {
    origin: new URL(page.url()).origin,
    quotaSize: 4_000_000,
  });
  await launchSandbox(page);
});

// Keep the filler separate from the project and measure available space before
// writing. Deleting filler does not immediately give its space back to Chromium.
async function fillStorage(space: 'full' | 'near') {
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('storage-test-filler');
    request.onupgradeneeded = () => request.result.createObjectStore('data');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const write = (key: number, size: number) =>
    new Promise<boolean>((resolve, reject) => {
      const tx = database.transaction('data', 'readwrite');
      const data = new Uint8Array(size);
      for (let i = 0; i < size; i += 65_536) {
        crypto.getRandomValues(data.subarray(i, i + 65_536));
      }
      tx.objectStore('data').put(data, key);
      tx.oncomplete = () => resolve(true);
      tx.onabort = () => {
        if (tx.error?.name === 'QuotaExceededError') resolve(false);
        else reject(tx.error);
      };
    });
  try {
    if (space === 'near') {
      const { quota, usage } = await navigator.storage.estimate();
      if (
        !quota ||
        usage === undefined ||
        !(await write(0, quota - usage - 95_000))
      ) {
        throw new Error('Could not prepare the nearly full store.');
      }
      // Chromium can report the usage from before a write for a moment after
      // the write completes, so read again until the filler is counted.
      const readRemaining = async () => {
        const deadline = performance.now() + 15_000;
        let remaining: number;
        do {
          const { usage: filled } = await navigator.storage.estimate();
          remaining = quota - (filled ?? 0);
        } while (remaining > 150_000 && performance.now() < deadline);
        return remaining;
      };
      let remaining = await readRemaining();
      // Chromium can also count too much before the write and give that space
      // back during it, so a second filler takes what was given back.
      if (remaining > 150_000 && (await write(1, remaining - 95_000))) {
        remaining = await readRemaining();
      }
      if (remaining < 30_000 || remaining > 150_000) {
        throw new Error('Unexpected free space: ' + remaining);
      }
    } else {
      let key = 0;
      for (let size = 1_000_000; size > 500; ) {
        if (!(await write(key++, size))) size = Math.floor(size / 2);
      }
    }
  } finally {
    database.close();
  }
}

async function openSource(page: Page) {
  await page
    .getByRole('button', { name: 'Edit Markdown', exact: true })
    .click();
  const source = page.locator('.cm-content').first();
  await expect(source).toBeVisible();
  return source;
}

async function refuseSave(page: Page, space: 'near' | 'full') {
  const source = await openSource(page);
  await expect(source).toContainText('Rapid CMI5');
  const original = await source.innerText();
  const edit = '# Larger revision';
  await source.fill(`${edit}\n\n${randomBytes(175_000).toString('base64')}\n`);
  await page.evaluate(fillStorage, space);
  await page.getByRole('button', { name: 'Save Files', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox').uncheck();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  const error = dialog.getByText(/no space left|storage is full/i);
  await expect(error).toBeVisible();
  await expect(dialog).toContainText(
    'Do not reload the page until a save succeeds',
  );
  await expect(source).toContainText(edit);
  return { original, message: await error.innerText() };
}

async function reopenSlide(page: Page) {
  await page.reload();
  await launchSandbox(page);
  return (await openSource(page)).innerText();
}

test('a full store leaves the saved slide intact and warns about the unsaved edit', async ({
  page,
}) => {
  const { original } = await refuseSave(page, 'full');
  expect(await reopenSlide(page)).toBe(original);
});

test('a larger edit that does not fit leaves the saved slide intact', async ({
  page,
}) => {
  const { original } = await refuseSave(page, 'near');
  expect(await reopenSlide(page)).toBe(original);
});

test('the storage warning omits an undefined file path', async ({ page }) => {
  const { message } = await refuseSave(page, 'full');
  expect(message).not.toContain('undefined');
});

test('the storage warning gives the author a clear way to make room', async ({
  page,
}) => {
  const { message } = await refuseSave(page, 'full');
  // The author gets no advice on making room for the unsaved edit.
  test.fail(
    true,
    'The storage warning does not explain how to get room to save.',
  );
  expect(message).toMatch(/\b(free (up )?space|make room|delete)\b/i);
});

async function openFiles(page: Page) {
  await page.getByRole('button', { name: 'select-files' }).click();
  const tree = page.getByRole('tree');
  const folder = tree.getByText('sandbox', { exact: true });
  await folder.click();
  await expect(tree.getByText('RC5.yaml')).toBeVisible();
  return { tree, folder };
}

async function removeSpareFile(page: Page, space: 'near' | 'full') {
  // Serve the file viewer's scripts from the installed editor so this test
  // does not depend on a public server being reachable.
  await page.route('**/vs/**', async (route) => {
    const file = new URL(route.request().url()).pathname.split('/vs/')[1];
    if (!/^(loader\.js|editor\/editor\.main\.(js|css))$/.test(file)) {
      return route.abort();
    }
    return route.fulfill({
      path: join('node_modules/monaco-editor/min/vs', file),
    });
  });
  const { tree, folder } = await openFiles(page);
  await folder.evaluate((element) => {
    const dataTransfer = new DataTransfer();
    const data = crypto.getRandomValues(new Uint8Array(45_000));
    dataTransfer.items.add(new File([data], 'spare.txt'));
    element.dispatchEvent(
      new DragEvent('drop', { bubbles: true, dataTransfer }),
    );
  });
  const spare = tree.getByText('spare.txt', { exact: true });
  await expect(spare).toBeVisible();
  await page.evaluate(fillStorage, space);
  await spare.click({ button: 'right' });
  const item = page.getByRole('menuitem').filter({ hasText: 'Delete' });
  await item.getByRole('button').click();
  await item.getByTestId('CheckIcon').click();
  // The open menu hides the tree from role queries, so the file would count as
  // gone before the delete has run.
  await expect(item).toBeHidden();
  const failure = page.getByText(/Deleting "spare.txt"/);
  await expect
    .poll(async () => (await failure.isVisible()) || !(await spare.isVisible()))
    .toBe(true);
  await page.reload();
  await launchSandbox(page);
  await expect(
    page.getByRole('textbox', { name: 'editable markdown' }),
  ).toContainText('Rapid CMI5');
  const reopened = await openFiles(page);
  return reopened.tree.getByText('spare.txt', { exact: true }).count();
}

test('an author can remove a spare file when storage is nearly full', async ({
  page,
}) => {
  const remaining = await removeSpareFile(page, 'near');
  expect(remaining).toBe(0);
});

test('an author can remove a spare file when storage is full', async ({
  page,
}) => {
  const remaining = await removeSpareFile(page, 'full');
  // The author still sees the unwanted file after reopening the project.
  test.fail(true, 'The spare file remains on disk when storage is full.');
  expect(remaining).toBe(0);
});
