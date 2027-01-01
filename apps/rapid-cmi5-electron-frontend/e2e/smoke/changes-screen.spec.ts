import {
  openProjectMenu,
  openSample,
  openTutorial,
  showTool,
  waitForCourseSave,
} from '../screens';
import { expect, Locator, Page, test } from './support/test';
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
    page.getByRole('heading', { name: 'Changes', level: 2 }),
  ).toBeVisible();
}

/** Commits what the screen lists. */
async function commit(page: Page, message: string, whileOpen?: () => unknown) {
  await expect(button(page, 'Commit')).toBeEnabled();
  await page.getByRole('textbox', { name: 'Commit message' }).fill(message);
  await whileOpen?.();
  await button(page, 'Commit').click();
  return page.getByRole('form', { name: 'Commit changes' }).getByRole('alert');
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
  await expect(
    page.getByRole('status').filter({ hasText: /^\d+ changes?$/ }),
  ).toBeVisible();
  // The app staged the new course before the slides were written past it.
  const refused = await commit(page, 'Birds');
  await expect(refused).toContainText('Tick');
  await expect(
    page.getByRole('textbox', { name: 'Commit message' }),
  ).toHaveValue('Birds');
  await stageAll(page);
  await openChanges(page);
  const confirm = button(page, 'Commit');
  await expect(confirm).toBeEnabled();
  await confirm.press('Enter');
  await expect(
    page.getByText('No changes since your last commit.'),
  ).toBeVisible();
  await expect(
    page.getByRole('textbox', { name: 'Commit message' }),
  ).toHaveValue('');

  await expect(confirm).toBeFocused();
  await expect(confirm).toBeDisabled();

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
  await expect(button(page, /Slide \d.*Moved/)).toHaveCount(1);
  await expect(
    page.getByRole('listitem').filter({ hasText: 'notes.txt' }),
  ).toContainText('New');

  await button(page, /Other.*Edited/).click();
  await expect(page.getByRole('region', { name: 'Last commit' })).toContainText(
    'Heron',
  );
  await expect(page.getByRole('region', { name: 'Now' })).toContainText(
    /Heron.*and egret/,
  );
  const message = page.getByRole('textbox', { name: 'Commit message' });
  await message.fill('Describe water birds');
  await button(page, 'Open slide').click();
  await expect(richText(page)).toHaveText('Heron and egret');

  // The open course does not know a slide that another program added.
  await writeFiles(page, {
    'first/RC5.yaml': manifest.replace(pair, pair + entry(4)),
    [slidePath(4)]: 'Dove',
  });
  await openChanges(page);
  await button(page, /Slide 4.*New/).click();
  await expect(message).toHaveValue('Describe water birds');
  await button(page, 'Open slide').click();
  await expect(richText(page)).toHaveText('Dove');
});

test('keeps the message after a failed commit and retries only what the author was shown', async ({
  page,
}) => {
  await openCourse(page, ['Robin', 'Wren', 'Swift']);
  await stageAll(page);
  await writeFiles(page, { 'notes.txt': 'Notes' });
  await openChanges(page);
  const dialog = await commit(page, 'Birds', () =>
    writeFiles(page, { 'late.txt': 'Late', 'notes.txt': 'Other' }),
  );
  await expect(dialog).toContainText(/notes\.txt.*Nothing was committed/);
  await expect(
    page.getByRole('textbox', { name: 'Commit message' }),
  ).toHaveValue('Birds');
  await expect(
    page.getByRole('listitem').filter({ hasText: 'late.txt' }),
  ).toContainText('New');

  await expect(
    await commit(page, 'Birds', () =>
      writeFiles(page, { 'later.txt': 'Later' }),
    ),
  ).toBeHidden();
  await expect(
    page.getByRole('status').filter({ hasText: /^1 change$/ }),
  ).toBeVisible();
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
  ).toContainText('New');
  const dialog = await commit(page, 'Birds', async () => {
    // The sandbox has no author yet.
    const field = (name: string) => page.getByRole('textbox', { name });
    await field('Email').fill('author@example.com');
    await field('Author Name').fill('Author');
  });
  await expect(dialog).toBeHidden();
  await expect(
    page.getByText('No changes since your last commit.'),
  ).toBeVisible();
});

test('marks only the words that were added to the tutorial', async ({
  page,
}) => {
  await page.goto('/');
  await openSample(page);
  await expect(saveButton(page)).toBeVisible({ timeout: 30_000 });
  await openChanges(page);
  const dialog = await commit(page, 'Tutorial', async () => {
    const field = (name: string) => page.getByRole('textbox', { name });
    await field('Email').fill('author@example.com');
    await field('Author Name').fill('Author');
  });
  await expect(dialog).toBeHidden();
  await expect(
    page.getByText('No changes since your last commit.'),
  ).toBeVisible();
  await showTool(page, 'design');
  const added = 'Every stop decides. ';
  await richText(page)
    .getByText(/^A single click/)
    .click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' ');
  await richText(page)
    .getByText(/^A single click/)
    .click({ position: { x: 2, y: 8 } });
  await page.keyboard.press('Home');
  await page.keyboard.type(added);
  await expect(await saveFiles(page)).toBeHidden();
  await openChanges(page);
  await button(page, /The journey of a packet.*Edited/).click();
  const old = page.getByRole('region', { name: 'Last commit' });
  const now = page.getByRole('region', { name: 'Now' });
  await expect(now.locator('mark')).toHaveText('Added ' + added.trim());
  await expect(old.locator('del')).toHaveCount(0);
  await expect(page.getByText('1 change', { exact: true })).toHaveCount(2);
  await expect(page.locator('details')).not.toHaveAttribute('open');
  await expect(old.getByText(/^A single click/).locator('..')).toHaveCSS(
    'background-color',
    'rgba(0, 0, 0, 0)',
  );
  for (const side of [old, now])
    await expect(
      side.locator('svg').filter({ hasText: 'Router' }),
    ).toBeVisible();
});

test('opens a slide with the edit that the author saved on the way', async ({
  page,
}) => {
  await openCourse(page, ['Robin', 'Wren', 'Swift']);
  await typeAfter(page, 'Robin', ' and wagtail');
  await showTool(page, 'changes');
  const dialog = page.getByRole('dialog');
  await waitForCourseSave(page);
  await expect(dialog).toBeHidden();
  await button(page, /Slide 1.*New/).click();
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
  await button(page, /Slide 3.*New/).click();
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
  await expect(
    page.getByText('No changes since your last commit.'),
  ).toBeVisible();
  await showTool(page, 'design');
  await page
    .getByTestId('course-tree')
    .getByText('Slide 2', { exact: true })
    .click();
  await typeAfter(page, 'Wren', ' and robin');
  await expect(await saveFiles(page)).toBeHidden();
  await openChanges(page);
  await button(page, /Slide 2.*Edited/).click();
  await page.locator('summary').filter({ hasText: 'View slide text' }).click();
  for (const name of ['Last commit', 'Now']) {
    await expect(
      page.getByLabel(name + ' text', { exact: true }),
    ).toContainText(comment);
  }
});

test('selects and refreshes a change, aligns both sides and remembers inline view', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await openCourse(page, ['Robin', 'Wren', 'Swift']);
  await stageAll(page);
  await openChanges(page);
  await commit(page, 'First slides');
  await expect(
    page.getByText('No changes since your last commit.'),
  ).toBeVisible();
  await writeFiles(page, {
    [slidePath(1)]: 'Birds',
    [slidePath(2)]: 'Wren and swift',
  });
  await button(page, 'Check again').click();
  const first = button(page, /^Slide 1.*Edited/);
  const second = button(page, /^Slide 2.*Edited/);
  await expect(first).toHaveAttribute('aria-current', 'true');
  await second.press('Enter');
  await button(page, 'Check again').click();
  await expect(button(page, 'Check again')).toBeEnabled();
  await expect(second).toHaveAttribute('aria-current', 'true');
  const bounds = async (locator: Locator) => {
    const box = await locator.boundingBox();
    if (!box) throw new Error('The comparison is missing.');
    return box;
  };
  const title = page.getByRole('heading', { name: 'Slide 2', level: 1 });
  const left = page.getByRole('region', { name: 'Last commit' });
  const right = page.getByRole('region', { name: 'Now' });
  const panel = page.locator('[data-region="panel"]');
  await expect(right).toBeVisible();
  const [list, heading, a, b] = await Promise.all(
    [panel, title, left, right].map(bounds),
  );
  expect(heading.x).toBeCloseTo(a.x, 0);
  expect(a.y).toBeCloseTo(b.y, 0);
  expect(a.width).toBeCloseTo(b.width, 0);
  expect(
    Math.abs(a.x - list.x - list.width - (1366 - b.x - b.width)),
  ).toBeLessThanOrEqual(2);
  await button(page, 'Inline').click();
  await first.click();
  await expect(button(page, 'Inline')).toHaveAttribute('aria-pressed', 'true');
  await button(page, 'Side by side').click();
  for (const width of [768, 683, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await button(page, 'Back to Changes').click();
    await expect(second).toBeVisible();
    await second.press('Enter');
    await expect(title).toBeVisible();
    await expect(
      page.getByRole('region', { name: 'Inline comparison' }),
    ).toBeVisible();
    await expect(button(page, 'Side by side')).toHaveCount(0);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
  await page.setViewportSize({ width: 1366, height: 900 });
  await expect(button(page, 'Side by side')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

for (const { width, height, scale } of [
  { width: 390, height: 844, scale: 1 },
  { width: 683, height: 450, scale: 2 },
]) {
  test.describe(
    'with ' + width + ' CSS pixels at ' + scale + 'x density',
    () => {
      test.use({ deviceScaleFactor: scale });
      test('opens the narrow list first and brings keyboard focus back from a long title', async ({
        page,
      }) => {
        await openCourse(page, ['Robin', 'Wren']);
        const title = 'A very long slide title ' + 'word'.repeat(25);
        const manifest = await readProjectFile(page, 'first/RC5.yaml');
        if (!manifest) throw new Error('The course has no manifest.');
        await writeFiles(page, {
          'first/RC5.yaml': manifest.replace('Slide 2', title),
        });
        await page.setViewportSize({ width, height });
        await openProjectMenu(page);
        expect(await page.evaluate(() => window.devicePixelRatio)).toBe(scale);
        await page
          .getByRole('menuitemcheckbox', { name: 'Changes' })
          .press('Enter');
        const row = button(page, /^A very long slide title/);
        await expect(row).toBeVisible();
        await expect(button(page, 'Back to Changes')).toBeHidden();
        await row.press('Enter');
        await expect(page.getByRole('heading', { name: title })).toBeVisible();
        await expect(button(page, 'Open slide')).toBeInViewport({ ratio: 1 });
        await button(page, 'Back to Changes').press('Enter');
        await expect(
          page.getByRole('heading', { name: 'Changes', level: 2 }),
        ).toBeFocused();
        await expect(row).toHaveAttribute('aria-current', 'true');
        await expect(button(page, 'Commit')).toBeInViewport({ ratio: 1 });
      });
    },
  );
}

test('keeps diagram addresses offline when comparing slides', async ({
  page,
}) => {
  const requested: string[] = [];
  await page.route(/^https?:\/\/example\.com\//, async (route) => {
    requested.push(route.request().url());
    await route.abort();
  });
  const diagram = [
    '```mermaid',
    'graph TD',
    `A["Bird <img src='/%%{init: {}}%%/example.com/bird.png'>"]`,
    '```',
    '',
    '```mermaid',
    'graph TD',
    `A["Bird <img srcset=', #47;/example.com/bird.png 1x'>"]`,
    '```',
    '',
    '```mermaid',
    '%% The first weeks',
    'graph TD',
    'Egg["R&D #1: “~10 eggs” … 5 €"] --> Chick',
    'style Egg fill:#fff,background:https:example.com/tree.png',
    '```',
  ].join('\n');
  await openCourse(page, ['Birds', diagram]);
  await openChanges(page);
  await button(page, /Slide 2.*New/).click();
  const preview = page.getByRole('region', { name: /New slide/ });
  await expect(preview.locator('pre code')).toHaveCount(2);
  await expect(preview.getByRole('img', { name: 'Diagram' })).toContainText(
    'R&D #1: “~10 eggs” … 5 €',
  );
  expect(requested).toEqual([]);
});
