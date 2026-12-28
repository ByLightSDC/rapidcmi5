import { expect, Page, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { openTutorial, projectMessage, tutorialButton } from '../screens';

// The editor converts a project that an older version stored when it first
// opens the sandbox. These tests interrupt that conversion in the browser's own
// database and check what the author is told and can still open.

// Each fact the author needs is one whole sentence of the message. A fix that
// words them differently changes these sentences together with the message.
const interrupted = 'Converting your stored projects was interrupted.';
const safe = 'Your projects are safe.';

/** Splits a message into its trimmed sentences and the label before a colon. */
const sentences = (message: string) =>
  message.split(/(?<=[.!?:])\s+/).map((sentence) => sentence.trim());

/**
 * Restores the older project, aborts the first write of the next launch, which
 * converts the project's top folder listing, and returns the message shown.
 */
async function interruptConversion(page: Page) {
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
  await page.reload();

  // Aborting the transaction is what the browser does when the tab closes or
  // the disk fails while the write is pending.
  await page.evaluate(() => {
    const store = IDBObjectStore.prototype;
    const put = store.put;
    store.put = function (value, key) {
      const request = put.call(this, value, key);
      // Records of files have numbers. The editor also counts its tabs here.
      if (
        this.name === 'rc5DB' &&
        this.transaction.mode === 'readwrite' &&
        typeof key === 'number'
      ) {
        store.put = put;
        document.documentElement.dataset.abortedRecord = String(key);
        this.transaction.abort();
      }
      return request;
    };
  });
  await openTutorial(page);
  // Record 1 holds the listing of the top folder, which the fixture stores as JSON.
  await expect(page.locator('html')).toHaveAttribute(
    'data-aborted-record',
    '1',
  );
  const message = projectMessage(page, /^Couldn't open RapidCMI5 tutorial: /);
  await expect(message).toBeVisible({ timeout: 30_000 });
  await expect(tutorialButton(page)).toBeEnabled();
  return message.innerText();
}

test('an interrupted conversion can be retried and opens the older project', async ({
  page,
}) => {
  await interruptConversion(page);

  await openTutorial(page);
  await expect(
    page.getByRole('button', { name: 'Save Files', exact: true }),
  ).toBeVisible({ timeout: 30_000 });
  await page.getByRole('combobox', { name: 'Course Directory' }).click();
  await page.getByRole('option', { name: 'older-course' }).click();
  const slide = page.getByRole('textbox', { name: 'editable markdown' });
  await expect(slide.getByRole('heading', { name: 'Élan' })).toBeVisible();
  await expect(slide).toContainText('Written by the older version ünï');
});

test('an interrupted conversion is explained to the author', async ({
  page,
}) => {
  const message = await interruptConversion(page);

  // The author sees an internal disposal error instead of learning that updating the stored projects was interrupted.
  test.fail(true, 'The message names an internal error, not the conversion.');
  expect(sentences(message)).toContain(interrupted);
});

test('an interrupted conversion tells the author the projects are safe', async ({
  page,
}) => {
  const message = await interruptConversion(page);

  // The author is not told that the projects are unharmed and may fear that the work is lost.
  test.fail(true, 'The message does not say whether the projects are safe.');
  expect(sentences(message)).toContain(safe);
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
