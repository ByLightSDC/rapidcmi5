import { expect, Locator, Page, test } from './support/test';
import { openTutorial, showTool } from '../screens';
import {
  courseDirectory,
  pasteImage,
  readProjectFile,
  saveFiles,
  submitCourse,
} from './support/project';
import {
  openCourse,
  otherSlidePath,
  richText,
  saveButton,
  slidePath,
  typeAfter,
  writeFiles,
} from './support/slides';

const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name });

async function openChanges(page: Page) {
  await showTool(page, 'changes');
  await expect(
    page.getByRole('heading', { name: 'Changes', level: 1 }),
  ).toBeVisible();
}

/** Commits what the screen lists. */
async function commit(page: Page, message: string, whileOpen?: () => unknown) {
  await button(page, 'Commit').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Commit Message' }).fill(message);
  await whileOpen?.();
  await dialog.getByRole('button', { name: 'Commit' }).click();
  return dialog;
}

async function dropCommitMessage(page: Page, dialog: Locator) {
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await button(page, 'Drop changes').click();
  await expect(dialog).toBeHidden();
}

/** Stages every file in Source Control as it is on disk now. */
async function stageAll(page: Page) {
  await showTool(page, 'git');
  await expect(
    page.getByRole('heading', { name: 'Source Control' }),
  ).toBeVisible({ timeout: 3000 });
  await expect(page.getByRole('group', { name: 'Current branch' })).toBeVisible(
    { timeout: 3000 },
  );
  const all = page.getByRole('checkbox').first();
  await all.click();
  await expect(all).toBeEnabled();
  await expect(all).toBeChecked();
}

test('shows the changes since a commit and opens a changed slide', async ({
  page,
}) => {
  await openCourse(page, ['Robin', 'Wren', 'Swift'], 'Heron');
  await openChanges(page);
  await expect(page.getByText(/^\d+ changes?$/)).toBeVisible();
  // The app staged the new course before the slides were written past it.
  const refused = await commit(page, 'Birds');
  await expect(refused).toContainText('Tick');
  await dropCommitMessage(page, refused);
  await stageAll(page);
  await openChanges(page);
  await expect(await commit(page, 'Birds')).toBeHidden();
  await expect(page.getByText('No new course changes')).toBeVisible();

  // Two slides change places, one gets another text and a file is new.
  const manifest = (await readProjectFile(page, 'first/RC5.yaml')) ?? '';
  const entry = (number: number) =>
    `          - slideTitle: Slide ${number}\n            filepath: ${slidePath(number)}\n`;
  const pair = entry(2) + entry(3);
  expect(manifest).toContain(pair);
  await writeFiles(page, {
    'first/RC5.yaml': manifest.replace(pair, entry(3) + entry(2)),
    [otherSlidePath]: 'Heron and egret',
    'notes.txt': 'Notes',
  });
  await button(page, 'Check again').click();
  await expect(page.getByText('3 changes', { exact: true })).toBeVisible();
  await expect(button(page, /Slide \d.*Order changed/)).toHaveCount(1);
  await expect(
    page.getByRole('listitem').filter({ hasText: 'notes.txt' }),
  ).toContainText('Added');

  await button(page, /Other.*Edited/).click();
  await expect(page.getByRole('region', { name: 'Before' })).toContainText(
    'Heron',
  );
  await expect(page.getByRole('region', { name: 'Current' })).toContainText(
    'Heron and egret',
  );
  await button(page, 'Open slide').click();
  await expect(richText(page)).toHaveText('Heron and egret');

  // The open course does not know a slide that another program added.
  await writeFiles(page, {
    'first/RC5.yaml': manifest.replace(pair, pair + entry(4)),
    [slidePath(4)]: 'Dove',
  });
  await openChanges(page);
  await button(page, /Slide 4.*Added/).click();
  await button(page, 'Open slide').click();
  await expect(richText(page)).toHaveText('Dove');
});

test('commits only what the author was shown', async ({ page }) => {
  await openCourse(page, ['Robin', 'Wren', 'Swift']);
  await stageAll(page);
  await writeFiles(page, { 'notes.txt': 'Notes' });
  await openChanges(page);
  const dialog = await commit(page, 'Birds', () =>
    writeFiles(page, { 'late.txt': 'Late', 'notes.txt': 'Other' }),
  );
  await expect(dialog).toContainText(/notes\.txt.*Nothing was committed/);
  await dropCommitMessage(page, dialog);
  await expect(
    page.getByRole('listitem').filter({ hasText: 'late.txt' }),
  ).toContainText('Added');

  await expect(
    await commit(page, 'Birds', () =>
      writeFiles(page, { 'later.txt': 'Later' }),
    ),
  ).toBeHidden();
  await expect(page.getByText('1 change', { exact: true })).toBeVisible();
  await expect(page.getByRole('listitem')).toContainText(['later.txt']);
});

test('commits a slide and its picture in browser storage', async ({ page }) => {
  await page.goto('/');
  await openTutorial(page);
  await expect(saveButton(page)).toBeVisible({ timeout: 30_000 });
  await pasteImage(page, 'bird.svg', 'red');
  await expect(richText(page).locator('img')).toBeVisible();
  await expect(await saveFiles(page)).toBeHidden();
  await openChanges(page);
  await expect(
    page.getByRole('listitem').filter({ hasText: 'bird.svg' }),
  ).toContainText('Added');
  const dialog = await commit(page, 'Birds', async () => {
    // The sandbox has no author yet.
    const field = (name: string) => page.getByRole('textbox', { name });
    await field('Email').fill('author@example.com');
    await field('Author Name').fill('Author');
  });
  await expect(dialog).toBeHidden();
  await expect(page.getByText('No new course changes')).toBeVisible();
});

test('opens a slide with the edit that the author saved on the way', async ({
  page,
}) => {
  await openCourse(page, ['Robin', 'Wren', 'Swift']);
  await typeAfter(page, 'Robin', ' and wagtail');
  await showTool(page, 'changes');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Save Changes First?');
  await dialog.getByRole('checkbox').uncheck();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
  await button(page, /Slide 1.*Added/).click();
  await button(page, 'Open slide').click();
  await expect(richText(page)).toHaveText('Robin and wagtail');
  await expect(dialog).toBeHidden();
  expect(await readProjectFile(page, slidePath(1))).toContain(
    'Robin and wagtail',
  );
});

test('opens a changed slide of another course', async ({ page }) => {
  await openCourse(page, ['Robin', 'Wren', 'Swift'], 'Heron');
  await submitCourse(page, 'Second', 'second');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(courseDirectory(page)).toHaveAccessibleDescription('second');
  await openChanges(page);
  await button(page, /Slide 3.*Added/).click();
  await button(page, 'Open slide').click();
  await expect(courseDirectory(page)).toHaveAccessibleDescription('first');
  await expect(richText(page)).toHaveText('Swift');
});

test('keeps a comment on both sides of a slide edit in Changes', async ({
  page,
}) => {
  const comment = '<!-- Check the times. -->';
  await openCourse(page, ['Robin', `Wren\n\n${comment}\n\nSwift`]);
  await stageAll(page);
  await openChanges(page);
  await expect(await commit(page, 'Birds')).toBeHidden();
  await showTool(page, 'design');
  await page
    .getByTestId('course-tree')
    .getByText('Slide 2', { exact: true })
    .click();
  await typeAfter(page, 'Wren', ' and robin');
  await expect(await saveFiles(page)).toBeHidden();
  await openChanges(page);
  await button(page, /Slide 2.*Edited/).click();
  for (const name of ['Before', 'Current']) {
    await expect(page.getByRole('region', { name })).toContainText(comment);
  }
});
