import {
  saveCourse,
  commitSavedFiles,
  chooseMoreTool,
  cloneProject,
  openRecent,
  openTutorial,
  showTool,
} from '../screens';
import { expect, type Page, test } from './support/test';
import { createGitRemote } from '../git-remote';
import { readProjectFile } from './support/project';

const remoteUrl = 'https://git.example.org/course.git';
const project = 'local-project';
const [one, two] = ['course/lesson/one.md', 'course/lesson/two.md'];
// The course as the app itself saves it.
const courseFile = (day: number) => `courseTitle: Course
courseId: https://example.com/course
buildTime: 2026-01-0${day}T00:00:00.000Z
blocks:
  - blockName: course
    aus:
      - auName: Lesson
        dirPath: course/lesson
        slides:
          - slideTitle: One
            type: slide
            filepath: ${one}
            content: ""
          - slideTitle: Two
            type: slide
            filepath: ${two}
            content: ""
        teamSSOEnabled: false
        ksats: []
`;
const theirs = 'The text of the teammate\n';

let remote: ReturnType<typeof createGitRemote>;
test.beforeEach(() => {
  remote = createGitRemote();
  remote.commit({
    'course/RC5.yaml': courseFile(1),
    [one]: 'The first text\n',
    [two]: 'The second text\n',
  });
});
test.afterEach(() => remote.remove());

const outOfApply = {
  'Apply again': { first: theirs, second: 'New second text\n' },
  'Go back to my version': { first: null, second: 'The second text\n' },
};

const signIn = async (page: Page) => {
  const dialog = page.getByRole('dialog');
  await dialog.getByTestId('field-repoUsername').fill('author');
  await dialog.getByTestId('field-repoPassword').fill('test');
  return dialog;
};

/** Clones the course, and saves and commits a change of the first slide. */
async function changeFirstSlide(page: Page, allowPush = false) {
  await page.route(`${remoteUrl}/**`, (route) => {
    const request = route.request();
    const answer = remote.answer(
      request.url(),
      request.postDataBuffer(),
      allowPush,
    );
    return route.fulfill({
      ...(answer ?? { status: 403 }),
      headers: { 'access-control-allow-origin': '*' },
    });
  });
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showDirectoryPicker', {
      value: () => navigator.storage.getDirectory(),
    });
  });
  await page.goto('/');
  await cloneProject(page, {
    url: remoteUrl,
    name: project,
    branch: 'work',
    user: 'author',
    password: 'test',
  });
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeHidden({ timeout: 30_000 });

  await showTool(page, 'design');
  const editor = page.getByRole('textbox', { name: 'editable markdown' });
  await editor.getByText('The first text').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' of the author');
  await saveCourse(page);
  await commitSavedFiles(page, 'Own change');
  await expect(dialog).toBeHidden();
  expect(await readProjectFile(page, one)).toContain('of the author');
}

const pull = async (page: Page) => {
  await page.getByRole('button', { name: 'Pull', exact: true }).click();
  const dialog = await signIn(page);
  await dialog.getByTestId('submit-button').click();
  await expect(dialog).toBeHidden();
};

test('a slide that both sides changed is decided with the keyboard, also after a reload', async ({
  page,
}) => {
  await changeFirstSlide(page);
  const own = await readProjectFile(page, one);
  remote.commit({
    'course/RC5.yaml': courseFile(9),
    [one]: theirs,
    [two]: 'New second text\n',
  });
  await showTool(page, 'changes');
  await pull(page);

  const start = page.getByRole('button', { name: 'Review 1 decision' });
  await expect(start).toBeVisible();
  expect(await readProjectFile(page, one)).toBe(own);
  expect(await readProjectFile(page, two)).toBe('The second text\n');

  await page.reload();
  await openRecent(page, project);
  await page.getByRole('button', { name: 'Open Changes' }).click();

  // The two versions stand below each other on a narrow screen.
  await page.setViewportSize({ width: 390, height: 844 });
  await start.focus();
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('heading', { name: 'One', level: 1 }),
  ).toBeFocused();
  const [mine, other] = await Promise.all(
    ['Your version', "Teammate's version"].map((name) =>
      page.getByRole('region', { name }).boundingBox(),
    ),
  );
  if (!mine || !other) throw new Error('A version is not on the screen.');
  expect(other.y).toBeGreaterThanOrEqual(mine.y + mine.height);
  for (const { x, width } of [mine, other]) {
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x + width).toBeLessThanOrEqual(390);
  }
  const theirVersion = page.getByRole('radio', { name: 'Use theirs' });
  const next = page.getByRole('button', { name: 'Next', exact: true });
  await expect(theirVersion).not.toBeChecked();
  await expect(next).toBeDisabled();
  await page.getByRole('radio', { name: 'Keep mine' }).focus();
  await page.keyboard.press('ArrowDown');
  await expect(theirVersion).toBeChecked();
  await next.focus();
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('heading', { name: 'Final review' }),
  ).toBeFocused();
  const apply = page.getByRole('button', {
    name: 'Apply decisions',
    exact: true,
  });
  await expect(apply).toBeEnabled();
  await apply.press('Enter');

  await expect(page.getByText(/applied and committed/)).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Back to Changes' }),
  ).toBeFocused();
  expect(await readProjectFile(page, one)).toBe(theirs);
  expect(await readProjectFile(page, two)).toBe('New second text\n');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(
    page.getByText('No changes since your last commit.'),
  ).toBeVisible();
  await expect(start).toBeHidden();
  await showTool(page, 'design');
  await expect(
    page.getByRole('textbox', { name: 'editable markdown' }),
  ).toContainText('The text of the teammate');
});

for (const [width, end] of [
  [1366, 'Check again'],
  [390, 'Back to Changes'],
] as const)
  test(`keyboard focus stays in the review and after it at ${width} pixels`, async ({
    page,
  }) => {
    await changeFirstSlide(page);
    remote.commit({ 'course/RC5.yaml': courseFile(9), [one]: theirs });
    await showTool(page, 'changes');
    await pull(page);
    const start = page.getByRole('button', { name: 'Review 1 decision' });
    await expect(start).toBeVisible();
    await page.setViewportSize({ width, height: 844 });
    await start.press('Enter');
    if (width === 390)
      await page
        .getByRole('button', { name: 'Back to Changes' })
        .press('Enter');
    await page.getByRole('button', { name: 'Finish later' }).press('Enter');
    await expect(start).toBeFocused();
    await page.keyboard.press('Enter');
    await page.getByRole('radio', { name: 'Use theirs' }).check();
    await page
      .getByRole('button', { name: 'Next', exact: true })
      .press('Enter');
    const apply = page.getByRole('button', { name: 'Apply decisions' });
    await expect(apply).toBeEnabled();
    await apply.press('Enter');
    await expect(page.getByText(/applied and committed/)).toBeVisible();
    await expect(page.getByRole('button', { name: end })).toBeFocused();
  });

test('text typed while a pull waits is saved by ending the pull', async ({
  page,
}) => {
  await changeFirstSlide(page);
  remote.commit({ 'course/RC5.yaml': courseFile(9), [one]: theirs });
  await showTool(page, 'changes');
  await pull(page);
  const start = page.getByRole('button', { name: 'Review 1 decision' });
  await expect(start).toBeVisible();
  const before = await readProjectFile(page, one);

  await showTool(page, 'design');
  await expect(
    page.getByText(/saving waits until it is finished/),
  ).toBeVisible();
  const editor = page.getByRole('textbox', { name: 'editable markdown' });
  await editor.getByText('The first text').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' and more');
  await page.getByRole('button', { name: 'Save Files', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText(/nothing was saved/)).toBeVisible();
  expect(await readProjectFile(page, one)).toBe(before);
  await dialog.getByRole('button', { name: 'End the pull' }).click();
  await expect(dialog).toBeHidden();
  await expect(editor).toContainText('of the author and more');
  expect(await readProjectFile(page, one)).toContain('of the author and more');

  // The same pull is there again once the text is committed.
  await commitSavedFiles(page, 'More');
  await showTool(page, 'changes');
  await pull(page);
  await expect(start).toBeVisible();
});

test('different slides are combined without a question', async ({ page }) => {
  await changeFirstSlide(page);
  const own = await readProjectFile(page, one);
  remote.commit({ 'course/RC5.yaml': courseFile(9), [two]: theirs });
  await showTool(page, 'changes');
  await pull(page);

  await expect(page.getByText('Changes pulled')).toBeVisible();
  expect(await readProjectFile(page, one)).toBe(own);
  expect(await readProjectFile(page, two)).toBe(theirs);
});

test('text that cannot be saved during a review stays in the editor', async ({
  page,
}) => {
  await changeFirstSlide(page);
  const own = await readProjectFile(page, one);
  remote.commit({ 'course/RC5.yaml': courseFile(9), [one]: theirs });
  await showTool(page, 'changes');
  await pull(page);
  await showTool(page, 'design');
  const editor = page.getByRole('textbox', { name: 'editable markdown' });
  await editor.getByText('of the author').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' and more');
  await page.getByRole('button', { name: 'Save Files', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('A pull is waiting for your decisions');
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  expect(await readProjectFile(page, one)).toBe(own);

  const slides = page.getByRole('treeitem');
  await slides.filter({ hasText: 'Two' }).last().click();
  await expect(editor).toContainText('The second text');
  await slides.filter({ hasText: 'One' }).last().click();
  await expect(editor).toContainText('of the author and more');

  await page.getByRole('button', { name: 'Open Changes' }).click();
  await expect(
    page.getByRole('button', { name: 'Review 1 decision' }),
  ).toBeVisible();
  await showTool(page, 'design');
  await expect(editor).toContainText('of the author and more');
});

test('a slide that moved to another lesson is one decision that names the edit', async ({
  page,
}) => {
  const lesson = (name: string, slides: string[]) => `
      - auName: ${name}
        dirPath: course/${name.toLowerCase()}
        slides:${slides
          .map(
            (path) => `
          - slideTitle: ${path.split('/').pop()?.replace('.md', '')}
            type: slide
            filepath: ${path}
            content: ""`,
          )
          .join('')}
        teamSSOEnabled: false
        ksats: []`;
  const twoLessons = (near: string[], far: string[]) =>
    courseFile(1).split('      - auName')[0].trimEnd() +
    lesson('Lesson', near) +
    lesson('Far', far) +
    '\n';
  const [three, moved] = ['course/far/three.md', 'course/far/one.md'];
  remote.commit({
    'course/RC5.yaml': twoLessons([one, two], [three]),
    [three]: 'The third text\n',
  });
  await changeFirstSlide(page);
  const own = await readProjectFile(page, one);
  remote.git('mv', one, moved);
  remote.commit({ 'course/RC5.yaml': twoLessons([two], [three, moved]) });
  await showTool(page, 'changes');
  await pull(page);
  await page.getByRole('button', { name: 'Review 1 decision' }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Lesson, Far' }),
  ).toContainText('Far');
  await expect(
    page.getByRole('radio', { name: 'Use theirs' }),
  ).toHaveAccessibleName(/Replaces your edits of slide “one” of “Lesson”/);
  await page.getByRole('button', { name: one }).click();
  await expect(
    page.getByRole('region', { name: 'Your version' }),
  ).toContainText('of the author');

  await page.getByRole('radio', { name: 'Keep mine' }).check();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await page
    .getByRole('button', { name: 'Apply decisions', exact: true })
    .click();
  await expect(page.getByText(/applied and committed/)).toBeVisible();
  expect(await readProjectFile(page, one)).toBe(own);
  expect(await readProjectFile(page, moved)).toBeNull();
});

for (const [name, expected] of Object.entries(outOfApply))
  test(`a tab that was closed during Apply offers "${name}"`, async ({
    page,
  }) => {
    await changeFirstSlide(page);
    const own = await readProjectFile(page, one);
    remote.commit({
      'course/RC5.yaml': courseFile(9),
      [one]: theirs,
      [two]: 'New second text\n',
    });
    await showTool(page, 'changes');
    await pull(page);
    await page.getByRole('button', { name: 'Review 1 decision' }).click();
    await page.getByRole('radio', { name: 'Use theirs' }).check();
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    const apply = page.getByRole('button', {
      name: 'Apply decisions',
      exact: true,
    });
    await expect(apply).toBeEnabled();
    await page.evaluate(() => {
      const prototype = FileSystemFileHandle.prototype;
      const create = prototype.createWritable;
      prototype.createWritable = async function (options) {
        if (this.name === 'two.md') {
          document.documentElement.dataset.writing = this.name;
          await new Promise(() => {
            // Closing the tab abandons this storage request.
          });
        }
        return create.call(this, options);
      };
    });
    await apply.click();
    await expect(page.locator('html')).toHaveAttribute(
      'data-writing',
      'two.md',
    );
    const other = await page.context().newPage();
    await page.close();

    await other.goto('/');
    expect(await readProjectFile(other, one)).toBe(theirs);
    expect(await readProjectFile(other, two)).toBe('The second text\n');
    await openRecent(other, project);
    await showTool(other, 'changes');
    await expect(other.getByText(/^Not finished/)).toBeVisible();
    await other.getByRole('button', { name }).click();
    await expect(other.getByText(/^Not finished/)).toBeHidden();
    expect(await readProjectFile(other, one)).toBe(expected.first ?? own);
    expect(await readProjectFile(other, two)).toBe(expected.second);
  });

/** Adds a line to the open slide, and saves and commits it. */
async function addLine(page: Page, line: string) {
  await chooseMoreTool(page, 'Edit Markdown');
  await page.locator('.cm-content').first().fill(`# Slide\n\n${line}\n`);
  await saveCourse(page);
  await commitSavedFiles(page, 'Add a line');
}

test('a tab closed during Apply leaves browser storage as it was', async ({
  page,
}) => {
  const context = page.context();
  await context.route(`${remoteUrl}/**`, (route) => {
    const request = route.request();
    return route.fulfill({
      ...remote.answer(request.url(), request.postDataBuffer(), true),
      headers: { 'access-control-allow-origin': '*' },
    });
  });
  await page.goto('/');
  await openTutorial(page);
  await addLine(page, 'The first text');
  await showTool(page, 'changes');
  await page.getByRole('button', { name: 'Add Git remote' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByTestId('field-authorName').fill('Smoke Author');
  await dialog.getByTestId('field-authorEmail').fill('author@example.com');
  await dialog.getByTestId('field-remoteRepoUrl').fill(remoteUrl);
  await dialog.getByTestId('submit-button').click();
  await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: /^Push( \d+)?$/ }).click();
  await (await signIn(page)).getByTestId('submit-button').click();
  await expect(dialog).toBeHidden();
  remote.git('checkout', '--quiet', 'main');
  const slide = 'sandbox/intro/slide-1.md';
  remote.commit({ [slide]: theirs });

  await showTool(page, 'design');
  await addLine(page, 'The text of the author');
  await showTool(page, 'changes');
  await pull(page);
  await page.getByRole('button', { name: 'Review 1 decision' }).click();
  await page.getByRole('radio', { name: 'Use theirs' }).check();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  const apply = page.getByRole('button', {
    name: 'Apply decisions',
    exact: true,
  });
  await expect(apply).toBeEnabled();
  await page.evaluate(() => {
    // Every file is written by then, and the change stays open until the tab
    // is closed, because one request always follows another.
    IDBTransaction.prototype.commit = function () {
      const store = this.objectStore('rc5DB');
      const wait = () => {
        store.count().onsuccess = wait;
      };
      wait();
      document.documentElement.dataset.writing = this.db.name;
    };
  });
  await apply.click();
  await expect(page.locator('html')).toHaveAttribute('data-writing', /./);
  const other = await context.newPage();
  await page.close();

  await other.goto('/');
  await openTutorial(other);
  const editor = other.getByRole('textbox', { name: 'editable markdown' });
  await expect(editor).toContainText('The text of the author');
  await showTool(other, 'changes');
  // The decision is still known, so the review goes on at its end.
  await other.getByRole('button', { name: 'Review 1 decision' }).click();
  await other
    .getByRole('button', { name: 'Apply decisions', exact: true })
    .click();
  await expect(other.getByText(/applied and committed/)).toBeVisible();
  await showTool(other, 'design');
  await expect(editor).toContainText('The text of the teammate');
});

test('pushes a local commit and pulls a later update from the same remote', async ({
  page,
}) => {
  remote.git('config', 'receive.denyCurrentBranch', 'updateInstead');
  await changeFirstSlide(page, true);
  await showTool(page, 'changes');
  await expect(
    page.getByText('1 commit not pushed · origin/work'),
  ).toBeVisible();
  await expect(
    page.getByText('No changes since your last commit.'),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Commit', exact: true })
    .locator('..')
    .hover();
  const tooltip = page.getByRole('tooltip', {
    name: 'There are no changes to commit.',
  });
  await expect(tooltip).toBeVisible();
  const push = page.getByRole('button', { name: 'Push 1' });
  const buttonTop = await push.evaluate(
    (node) => node.getBoundingClientRect().top,
  );
  await expect
    .poll(() => tooltip.evaluate((node) => node.getBoundingClientRect().bottom))
    .toBeLessThanOrEqual(buttonTop);
  await push.click();
  const dialog = await signIn(page);
  await dialog.getByTestId('submit-button').click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole('button', { name: 'Push', exact: true }),
  ).toBeDisabled();
  expect(remote.git('show', 'HEAD:' + one)).toContain('of the author');
  remote.commit({ [two]: theirs });
  await pull(page);
  await expect.poll(() => readProjectFile(page, two)).toBe(theirs);
  await expect(
    page.getByText('No changes since your last commit.'),
  ).toBeVisible();
});
