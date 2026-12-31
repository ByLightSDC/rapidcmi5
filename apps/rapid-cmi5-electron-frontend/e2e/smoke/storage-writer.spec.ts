import {
  askToDiscardCourseEdits,
  startNewCourse,
  openSample,
  chooseGettingStarted,
  projectMessage,
  toRecentProjects,
  tutorialButton,
} from '../screens';
import { readFile } from 'node:fs/promises';
import { BrowserContext, expect, Page, test } from './support/test';
import {
  askOtherTab,
  chooseProject,
  courseDirectory,
  createFirstCourse,
  endNotice,
  imageFolder,
  openProject,
  pasteImage,
  pauseCreation,
  readProjectFile,
  saveFiles,
  submitCourse,
  waitingPanel,
} from './support/project';

const lockName = 'rapidcmi5:browser-store';

const editor = (page: Page) =>
  page.getByRole('textbox', { name: 'editable markdown' });

async function sandboxIsReady(page: Page) {
  // The save button replaces its spinner once Git has loaded the project.
  await expect(
    page.getByRole('button', { name: 'Save Files', exact: true }),
  ).toBeVisible({ timeout: 30_000 });
  await chooseGettingStarted(page);
  await expect(editor(page)).toBeVisible();
}

async function launchSandbox(page: Page) {
  await page.goto('/');
  await openSample(page);
  await sandboxIsReady(page);
}

async function typeText(page: Page, text: string) {
  await editor(page).click();
  await page.keyboard.press('ControlOrMeta+Home');
  await page.keyboard.type(text);
}

/** A page on the editor's origin that does not start the editor. */
async function blankPage(context: BrowserContext) {
  const page = await context.newPage();
  await page.goto('/assets/plugins.json');
  return page;
}

const heldLocks = (page: Page) =>
  page.evaluate(async () =>
    ((await navigator.locks.query()).held ?? []).map(({ name }) => name),
  );

test('a waiting tab opens what the other tab saved once that has closed', async ({
  page,
  context,
}) => {
  await launchSandbox(page);
  const other = await context.newPage();
  await other.goto('/');
  await other.evaluate(() => {
    document.documentElement.dataset.loaded = 'once';
  });
  await openSample(other);
  await expect(waitingPanel(other)).toContainText(
    'The list of these projects is in the other tab.',
  );

  await page.bringToFront();
  await typeText(page, 'Saved by the first tab ');
  await expect(await saveFiles(page)).toBeHidden();
  await other.bringToFront();
  await waitingPanel(other).getByRole('button', { name: 'Retry' }).click();
  await expect(waitingPanel(other).getByRole('alert')).toContainText(
    'still has it open',
  );

  await page.close();
  // Chromium releases the lock of a closed tab a moment after it has closed.
  await expect.poll(() => heldLocks(other)).not.toContain(lockName);
  await waitingPanel(other).getByRole('button', { name: 'Retry' }).click();
  await sandboxIsReady(other);
  await expect(editor(other)).toContainText('Saved by the first tab');
  // The tab did not have to be reloaded.
  await expect(other.locator('html')).toHaveAttribute('data-loaded', 'once');
});

test('a handover waits for the write that is running', async ({
  page,
  context,
}) => {
  await createFirstCourse(page);
  const gate = await pauseCreation(page, 'second', 'folder');
  await submitCourse(page, 'Second', 'second');
  await gate.wait();
  const other = await context.newPage();
  await openProject(other);
  await askOtherTab(other);
  await expect(
    waitingPanel(other).getByRole('button', {
      name: 'Waiting for the other tab',
    }),
  ).toBeVisible();
  // The write stays paused for a while, and the tab must still be waiting.
  await other.waitForTimeout(1_000);
  await expect(waitingPanel(other)).toHaveAttribute('aria-busy', 'true');
  await expect(endNotice(page)).toBeHidden();

  await gate.resume();
  await expect(waitingPanel(other)).toBeHidden();
  await expect(endNotice(page)).toContainText('moved to another tab');
  await chooseProject(other);
  await expect(courseDirectory(other)).toHaveAccessibleDescription(
    /first|second/,
  );
  expect(await readProjectFile(other, 'second/RC5.yaml')).toContain(
    'https://example.com/second/',
  );
});

test('a handover waits for the image that is being stored', async ({
  page,
  context,
}) => {
  await createFirstCourse(page);
  const other = await context.newPage();
  await openProject(other);
  await expect(waitingPanel(other)).toBeVisible();
  // The upload first looks whether the name is free, which writes nothing. The
  // folder of the images does not exist before the first one.
  const gate = await pauseCreation(page, 'Assets', 'lookup');
  const image = await pasteImage(page, 'map.svg', 'red');
  await gate.wait();
  await other.bringToFront();
  await askOtherTab(other);
  // The upload stays paused for a while, and the tab must still be waiting.
  await other.waitForTimeout(1_000);
  await expect(waitingPanel(other)).toHaveAttribute('aria-busy', 'true');
  await expect(endNotice(page)).toBeHidden();

  await gate.resume();
  // The slide with the new image is not saved yet, so the project stays.
  await expect(waitingPanel(other).getByRole('alert')).toContainText(
    'The other tab has unsaved changes',
  );
  await expect(editor(page).locator('img')).toBeVisible();
  expect(await readProjectFile(page, imageFolder + 'map.svg')).toBe(image);
});

test('a dialog that is being filled in keeps the project in its tab', async ({
  page,
  context,
}) => {
  await launchSandbox(page);
  await startNewCourse(page);
  await page.getByTestId('field-courseName').fill('Half a name');
  const other = await context.newPage();
  await other.goto('/');
  await openSample(other);
  await askOtherTab(other);

  await expect(waitingPanel(other).getByRole('alert')).toContainText(
    'an open dialog',
  );
  await page.bringToFront();
  await expect(page.getByTestId('field-courseName')).toHaveValue('Half a name');
  await expect(endNotice(page)).toBeHidden();

  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Cancel', exact: true })
    .click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await other.bringToFront();
  await askOtherTab(other);
  await sandboxIsReady(other);
  await expect(endNotice(page)).toContainText('moved to another tab');
});

const losses = {
  'takes the lock': (page: Page) =>
    page.evaluate(
      (name) =>
        new Promise<void>((resolve) => {
          navigator.locks
            .request(name, { steal: true }, () => {
              resolve();
              // The lock is held until this page closes.
              return new Promise(() => undefined);
            })
            .catch(() => undefined);
        }),
      lockName,
    ),
  'upgrades the database': (page: Page) =>
    page.evaluate(
      () =>
        new Promise<void>((resolve, reject) => {
          const request = indexedDB.open('rc5DB', 2);
          request.onsuccess = () => {
            request.result.close();
            resolve();
          };
          request.onerror = () => reject(request.error);
        }),
    ),
  'deletes the database': (page: Page) =>
    page.evaluate(
      () =>
        new Promise<void>((resolve, reject) => {
          const request = indexedDB.deleteDatabase('rc5DB');
          request.onsuccess = () => resolve();
          request.onerror = () => reject(request.error);
        }),
    ),
};

for (const [loss, cause] of Object.entries(losses)) {
  test(`the editor stops saving and keeps the text when another page ${loss}`, async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await launchSandbox(page);
    await typeText(page, 'Typed before the loss ');
    const other = await blankPage(context);
    await cause(other);

    await page.bringToFront();
    await expect(endNotice(page)).toContainText('This tab can no longer save');
    await expect(editor(page)).toContainText('Typed before the loss');
    await endNotice(page).getByRole('button', { name: 'Copy text' }).click();
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toContain('Typed before the loss');
    const download = page.waitForEvent('download');
    await endNotice(page)
      .getByRole('button', { name: 'Download text' })
      .click();
    expect((await download).suggestedFilename()).toMatch(/\.md$/);

    const dialog = await saveFiles(page);
    await expect(dialog.getByText(/nothing was saved/)).toBeVisible();
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    await askToDiscardCourseEdits(page);
    await dialog.getByRole('button', { name: 'Discard' }).click();
    await expect(dialog.getByText(/nothing was saved/)).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();

    // An upload gives the same reason, and not only that it failed.
    await pasteImage(page, 'map.svg', 'red');
    await expect(
      page.getByText(/Failed to upload map\.svg\..*nothing was saved/),
    ).toBeVisible();

    // The author can leave without saving, and the text goes along.
    await toRecentProjects(page);
    await expect(tutorialButton(page)).toBeVisible();
    await expect(endNotice(page)).toContainText('This tab can no longer save');
    const kept = page.waitForEvent('download');
    await endNotice(page)
      .getByRole('button', { name: 'Download text' })
      .click();
    expect(await readFile(await (await kept).path(), 'utf8')).toContain(
      'Typed before the loss',
    );

    await other.close();
    // The other page can hold the lock for a moment after it has closed.
    await expect.poll(() => heldLocks(page)).not.toContain(lockName);
    await openSample(page);
    await sandboxIsReady(page);
    await expect(endNotice(page)).toBeHidden();
    // The project was opened again from storage, where nothing was written.
    await expect(editor(page)).not.toContainText('Typed before the loss');
    await expect(
      page.getByRole('button', { name: 'Save Files', exact: true }),
    ).toBeDisabled();
    await typeText(page, 'Typed after the loss ');
    await expect(await saveFiles(page)).toBeHidden();
    await page.reload();
    await launchSandbox(page);
    await expect(editor(page)).toContainText('Typed after the loss');
  });
}

test('a stalled opening keeps the lock, and a retry opens the sandbox', async ({
  page,
  context,
}) => {
  // An old page that ignores a waiting upgrade makes every later open wait.
  const old = await blankPage(context);
  const release = await old.evaluateHandle(
    () =>
      new Promise<() => void>((resolve, reject) => {
        const request = indexedDB.open('rc5DB', 1);
        request.onupgradeneeded = () =>
          request.result.createObjectStore('rc5DB');
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const upgrade = indexedDB.open('rc5DB', 2);
          upgrade.onsuccess = () => upgrade.result.close();
          upgrade.onblocked = () => resolve(() => request.result.close());
        };
      }),
  );

  await page.goto('/');
  await openSample(page);
  await expect(
    projectMessage(
      page,
      /Timed out after 15s waiting for: opening the browser/,
    ),
  ).toBeVisible({ timeout: 20_000 });
  expect(await heldLocks(page)).toContain(lockName);

  await release.evaluate((close) => close());
  await openSample(page);
  await sandboxIsReady(page);
});

test('one tab saves a project folder while another saves the sandbox', async ({
  page,
  context,
}) => {
  await createFirstCourse(page);
  const other = await context.newPage();
  await launchSandbox(other);

  await typeText(other, 'Text of the sandbox ');
  await expect(await saveFiles(other)).toBeHidden();
  await page.bringToFront();
  await typeText(page, 'Text of the folder ');
  await expect(await saveFiles(page)).toBeHidden();

  await expect(endNotice(page)).toBeHidden();
  await expect(endNotice(other)).toBeHidden();
  await page.close();
  await other.close();
  const next = await context.newPage();
  await openProject(next);
  await expect(editor(next)).toContainText('Text of the folder');
  await launchSandbox(next);
  await expect(editor(next)).toContainText('Text of the sandbox');
});
