import { test, expect, Dialog, Page } from '@playwright/test';
import { openTutorial } from '../screens';
import { openCourse, openSlide, save } from './support/slides';

// Every test gets a fresh browser context, so each one starts from an empty
// sandbox. The page clock only moves by hand once the sandbox is open, so an
// edit stays inside the editor's one second delay before it counts as unsaved
// however slow the machine is.

const typed = 'Typed before leaving';

function saveButton(page: Page) {
  return page.getByRole('button', { name: 'Save Files', exact: true });
}

function slideEditor(page: Page) {
  return page.getByRole('textbox', { name: 'editable markdown' });
}

async function launchWithPausedClock(page: Page) {
  await page.clock.install();
  await page.goto('/');
  await openTutorial(page);
  await expect(page.getByRole('tree', { name: 'directory tree' })).toBeVisible({
    timeout: 60_000,
  });
  // The save button replaces its spinner once Git has loaded the project.
  await expect(saveButton(page)).toBeVisible({ timeout: 60_000 });
  // The clock starts a minute ahead, so that it is never in the past.
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 60_000);
  await expect(saveButton(page)).toBeDisabled();
}

/** Types at the end of the open slide, as an author does. */
async function typeOnSlide(page: Page) {
  await slideEditor(page).click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(typed);
  await expect(slideEditor(page)).toContainText(typed);
}

/** Saves through the toolbar without committing. */
async function saveWithoutCommit(page: Page) {
  await saveButton(page).click();
  const dialog = page.getByRole('dialog');
  await expect(
    dialog.getByRole('heading', { name: 'Save Course?' }),
  ).toBeVisible();
  await dialog.getByRole('checkbox').uncheck();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  // The dialog's closing animation runs on timers.
  await page.clock.runFor(400);
  await expect(dialog).toBeHidden();
  await page.clock.runFor(1_500);
  await expect(saveButton(page)).toBeDisabled();
}

type Exit = 'reload' | 'close';

/**
 * Reloads or closes the tab and tells whether the browser asked first. A
 * question is answered with Cancel, which keeps the page open.
 */
async function tryToLeave(page: Page, exit: Exit) {
  let answered = (): void => undefined;
  let left = (): void => undefined;
  const outcome = new Promise<'asked' | 'left'>((resolve) => {
    answered = () => resolve('asked');
    left = () => resolve('left');
  });
  const onDialog = async (dialog: Dialog) => {
    if (dialog.type() !== 'beforeunload') return;
    await dialog.dismiss();
    answered();
  };
  page.on('dialog', onDialog);
  try {
    if (exit === 'reload') {
      page.once('load', left);
      // The script waits while the browser asks, and returns once it is answered.
      await page.evaluate(() => window.location.reload());
    } else {
      page.once('close', left);
      await page.close({ runBeforeUnload: true });
    }
    return await outcome;
  } finally {
    page.off('dialog', onDialog);
    page.off('load', left);
    page.off('close', left);
  }
}

test('typing on a saved slide makes Save available at once', async ({
  page,
}) => {
  await launchWithPausedClock(page);
  await typeOnSlide(page);
  await page.clock.runFor(100);

  // The author who wants to save at once finds Save turned off for a second.
  test.fail(true, 'Save stays off for a second after the first edit.');
  // The paused clock cannot reach the delay, so a longer wait shows nothing new.
  await expect(saveButton(page)).toBeEnabled({ timeout: 1_000 });
});

test('an edit makes Save available once the delay has passed', async ({
  page,
}) => {
  await launchWithPausedClock(page);
  await typeOnSlide(page);
  await page.clock.runFor(1_500);
  await expect(saveButton(page)).toBeEnabled();
});

for (const exit of ['reload', 'close'] as const) {
  test(`${exit} with an edit inside the delay asks first`, async ({ page }) => {
    await launchWithPausedClock(page);
    // The clock does not move, so the tab is left within the delay.
    await typeOnSlide(page);
    const outcome = await tryToLeave(page, exit);

    expect(outcome).toBe('asked');
    await expect(slideEditor(page)).toContainText(typed);
  });

  test(`${exit} with an unsaved edit asks first`, async ({ page }) => {
    await launchWithPausedClock(page);
    await typeOnSlide(page);
    await page.clock.runFor(1_500);
    await expect(saveButton(page)).toBeEnabled();
    const outcome = await tryToLeave(page, exit);

    expect(outcome).toBe('asked');
    await expect(slideEditor(page)).toContainText(typed);
  });
}

test('reload and close notice when the page asks first', async ({ page }) => {
  await launchWithPausedClock(page);
  await typeOnSlide(page);
  // A page that always asks shows that both exits run the question.
  await page.evaluate(() =>
    window.addEventListener('beforeunload', (event) => event.preventDefault()),
  );
  expect(await tryToLeave(page, 'reload')).toBe('asked');
  await expect(slideEditor(page)).toContainText(typed);
  expect(await tryToLeave(page, 'close')).toBe('asked');
  await expect(slideEditor(page)).toContainText(typed);
});

test('reload and close without unsaved text do not ask', async ({ page }) => {
  await launchWithPausedClock(page);
  await typeOnSlide(page);
  await page.clock.runFor(1_500);
  await expect(saveButton(page)).toBeEnabled();
  await saveWithoutCommit(page);
  // Nothing is timed from here on, and the reloaded page loads at its own pace.
  await page.clock.resume();

  expect(await tryToLeave(page, 'reload')).toBe('left');
  await openTutorial(page);
  await expect(slideEditor(page)).toContainText(typed, { timeout: 60_000 });

  // The reloaded page has had no user gesture, which a browser needs before
  // it asks, so a click in the editor gives it one.
  await slideEditor(page).click();
  expect(await tryToLeave(page, 'close')).toBe('left');
});

test('reload asks while invalid source prevents a save', async ({ page }) => {
  await launchWithPausedClock(page);
  await page.clock.resume();
  await page
    .getByRole('button', { name: 'Edit Markdown', exact: true })
    .click();
  const source = page.locator('.cm-content').first();
  await source.fill('---\ntitle: one: two\n---\n\nUnsaved text');
  await expect(saveButton(page)).toBeEnabled();
  await saveButton(page).click();
  const warning = page.getByRole('dialog');
  await expect(warning).toContainText('Invalid YAML Frontmatter');
  expect(await tryToLeave(page, 'reload')).toBe('asked');
  await expect(source).toContainText('Unsaved text');
  await warning.getByRole('button', { name: /^Discard all/ }).click();
  await expect(warning).toBeHidden();
  await expect(saveButton(page)).toBeDisabled();
  expect(await tryToLeave(page, 'reload')).toBe('left');
});

test('reload asks about a title only while the author can still see it', async ({
  page,
}) => {
  await openCourse(page, ['Lake', 'Bridge', 'Tower']);
  await page
    .getByRole('button', { name: 'Edit Markdown', exact: true })
    .click();
  await page
    .locator('.cm-content')
    .first()
    .fill(':::tip{title="Note"}\nLake\n:::\n');
  await page
    .getByRole('button', { name: 'Edit Rich Text', exact: true })
    .click();
  await save(page);
  await expect(saveButton(page)).toBeDisabled();

  // A title holds one paragraph, so the second one never reaches the slide.
  await page.getByRole('textbox', { name: 'Admonition Title' }).click();
  // Enter inside the word would shorten the title, which is an edit to save.
  await expect
    .poll(async () => {
      await page.keyboard.press('End');
      return page.evaluate(() => window.getSelection()?.focusOffset);
    })
    .toBe('Note'.length);
  await page.keyboard.press('Enter');
  expect(await tryToLeave(page, 'reload')).toBe('asked');

  // The title closes with its slide, so the author first decides about it.
  await page.getByTestId('course-tree').getByText('Slide 2').click();
  const question = page.getByRole('dialog');
  await expect(question).toContainText('Changes Not Saved');
  await question.getByRole('button', { name: 'Discard this text' }).click();
  await expect(question).toBeHidden();
  await openSlide(page, 2);
  await expect(saveButton(page)).toBeDisabled();
  expect(await tryToLeave(page, 'reload')).toBe('left');
});

test('reload does not ask about a slide that was only opened', async ({
  page,
}) => {
  // The editor puts these footnotes in order by itself after the slide opens.
  const footnotes =
    'Intro\n\nLake[^b] and shore[^a]\n\nOutro\n\n[^a]: Sand\n\n[^b]: Water\n';
  await openCourse(page, ['Lake', footnotes, 'Tower']);
  await openSlide(page, 2);
  // The browser asks only after the author has used the page.
  await slideEditor(page).getByText('Outro', { exact: true }).click();
  await expect(saveButton(page)).toBeDisabled();
  expect(await tryToLeave(page, 'reload')).toBe('left');
});
