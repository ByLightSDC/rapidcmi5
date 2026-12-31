import {
  openCourseList,
  startNewCourse,
  saveCourse as saveFilesDirectly,
  commitSavedFiles,
  expandFileFolder,
  courseInFolder,
  chooseMoreTool,
  cloneProject,
  showTool,
} from '../screens';
import { expect, Locator, Page, test } from './support/test';
import { join } from 'node:path';
import { createGitRemote } from '../git-remote';
import {
  courseDirectory,
  createFirstCourse,
  pauseCreation,
  readProjectFile,
  renameCourse,
  submitCourse,
} from './support/project';
import { moveToEnd, pasteSecondLine } from './support/slides';

// Each case opens a course whose files a slow disk has not given yet, and does
// something else before they arrive.

const slideOf = (course: string) => `${course}/introduction/slide-1.md`;
const welcome = (course: string) => `Welcome to ${course}`;
const typed = ' Typed meanwhile';

const editor = (page: Page) =>
  page.getByRole('textbox', { name: 'editable markdown' });
/** The same while the slide is locked, when it has no role. */
const slide = (page: Page) => page.locator('[aria-label="editable markdown"]');
const notice = (page: Page, course: string) =>
  page
    .getByRole('alert')
    .filter({ hasText: `The course "${course}" was not opened` });

async function typeInSlide(page: Page, text: string) {
  await editor(page).click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type(text);
}

/** Saves the course and commits it, so that a change can be reverted. */
async function saveCourse(page: Page) {
  await saveFilesDirectly(page);
  await commitSavedFiles(page, 'Save course');
}

async function choose(page: Page, course: string) {
  await openCourseList(page);
  await courseInFolder(page, course).click();
}

async function addCourse(page: Page, name: string) {
  await submitCourse(page, name, name.toLowerCase());
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(courseDirectory(page)).toHaveAccessibleDescription(
    name.toLowerCase(),
  );
}

/** Makes these courses, each with its own text, and leaves the first one open. */
async function createCourses(page: Page, ...others: string[]) {
  await createFirstCourse(page);
  await typeInSlide(page, welcome('first'));
  await saveCourse(page);
  for (const name of others) {
    await addCourse(page, name);
    await typeInSlide(page, welcome(name.toLowerCase()));
    await saveCourse(page);
  }
  if (!others.length) return;
  await choose(page, 'first');
  await expect(courseDirectory(page)).toHaveAccessibleDescription('first');
  await expect(editor(page)).toContainText(welcome('first'));
}

/**
 * Holds the next read of a file with this text after its bytes were read, so
 * that they are from before everything that follows. When it is released to
 * fail, every later read of the file fails too.
 */
async function holdRead(page: Page, text: string) {
  const end = await page.evaluateHandle((text) => {
    const read = Blob.prototype.arrayBuffer;
    let finish: (isRead: boolean) => void;
    const released = new Promise<boolean>((resolve) => {
      finish = resolve;
    });
    delete document.documentElement.dataset.held;
    let isHeld = false;
    let isFailed = false;
    Blob.prototype.arrayBuffer = async function () {
      const bytes = await read.call(this);
      if (!new TextDecoder().decode(bytes).includes(text)) return bytes;
      if (isHeld && !isFailed) return bytes;
      isHeld = true;
      document.documentElement.dataset.held = text;
      if (await released) return bytes;
      throw new DOMException('The disk failed.', 'NotReadableError');
    };
    return (isRead: boolean) => {
      isFailed = !isRead;
      finish(isRead);
    };
  }, text);
  return {
    wait: () => expect(page.locator('html')).toHaveAttribute('data-held', text),
    release: (isRead = true) =>
      end.evaluate((finish, isRead) => finish(isRead), isRead),
  };
}

/** Chooses a course of which the text does not arrive yet. */
async function chooseSlow(page: Page, course: string) {
  const read = await holdRead(page, welcome(course));
  await choose(page, course);
  await read.wait();
  return read;
}

/** Clicks a text of the open slide and types, which the slide does not take. */
async function typeInLocked(page: Page, target: Locator) {
  await expect(target.locator('xpath=ancestor::*[@inert]')).not.toHaveCount(0);
  const box = await target.boundingBox();
  if (!box) throw new Error('The slide is not shown.');
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.type(typed);
  await expect(slide(page)).not.toContainText(typed.trim());
}

async function expectOpened(page: Page, course: string) {
  await expect(courseDirectory(page)).toHaveAccessibleDescription(course);
  await expect(editor(page)).toContainText(welcome(course));
  await expect(editor(page)).not.toContainText(typed.trim());
}

test('a slide takes no text while another course opens', async ({ page }) => {
  await createCourses(page, 'Second');
  const second = await chooseSlow(page, 'second');
  await typeInLocked(page, slide(page));
  await second.release();

  await expectOpened(page, 'second');
  await expect(notice(page, 'second')).toHaveCount(0);
  await typeInSlide(page, typed);
  await saveCourse(page);
  expect(await readProjectFile(page, slideOf('second'))).toContain(
    welcome('second') + typed,
  );
  expect(await readProjectFile(page, slideOf('first'))).not.toContain(
    typed.trim(),
  );
});

/** Replaces the text of the open slide in the Markdown view, and saves it. */
async function writeSlide(page: Page, markdown: string) {
  await chooseMoreTool(page, 'Edit Markdown');
  await page.locator('.cm-content').first().fill(markdown);
  await page
    .getByRole('button', { name: 'Back to editor', exact: true })
    .click();
  await saveCourse(page);
}

// Each of these blocks has its own text editor, which passes its text to the
// slide only when the author leaves the field.
for (const [field, markdown] of [
  [
    'a tab body',
    'Intro\n\n::::tabs\n:::tabContent{title="Visit"}\nLake\n:::\n::::\n',
  ],
  ['a table cell', 'Intro\n\n| Place |\n| --- |\n| Lake |\n'],
]) {
  test(`${field} takes no text while another course opens, and keeps later text`, async ({
    page,
  }) => {
    await createCourses(page, 'Second');
    await writeSlide(page, markdown);
    const second = await chooseSlow(page, 'second');
    await typeInLocked(page, page.getByText('Lake', { exact: true }));
    await second.release();
    await expectOpened(page, 'second');

    await choose(page, 'first');
    await page.getByText('Lake', { exact: true }).click();
    await page.keyboard.press('End');
    await page.keyboard.type(' shore');
    await expect(page.getByText('Lake shore', { exact: true })).toBeVisible();

    // Choosing the course again leaves the field and offers to save its text.
    await choose(page, 'second');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Save your changes?');
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(courseDirectory(page)).toHaveAccessibleDescription('second');
    expect(await readProjectFile(page, slideOf('first'))).toContain(
      'Lake shore',
    );
    await expect(page.getByText(welcome('second'))).toBeVisible();
  });
}

test('text a field refuses is named when the author leaves, and goes with the course', async ({
  page,
}) => {
  await createCourses(page, 'Second');
  await writeSlide(
    page,
    'Intro\n\n::::quotes\n:::quoteContent{author="Alex"}\nLake\n:::\n::::\n',
  );
  const author = page.getByLabel('Author Name');
  await author.click();
  await moveToEnd(author);
  await pasteSecondLine(author, 'Second line');

  await choose(page, 'second');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toHaveCount(1);
  await expect(dialog).toContainText('Save your changes?');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toContainText(
    'The field "Author Name" has a change that is not saved.',
  );
  await dialog.getByRole('button', { name: "Don't save" }).click();
  await expect(courseDirectory(page)).toHaveAccessibleDescription('second');
  await expect(editor(page)).toContainText(welcome('second'));

  // The text that was left does not stop the next course.
  await choose(page, 'first');
  await expect(courseDirectory(page)).toHaveAccessibleDescription('first');
  await expect(author).toHaveText('Alex');
});

test('the last of two slow choices opens, and the slide takes no text until then', async ({
  page,
}) => {
  await createCourses(page, 'Second', 'Third');
  const second = await chooseSlow(page, 'second');
  const third = await chooseSlow(page, 'third');
  await second.release();
  await typeInLocked(page, slide(page));
  await third.release();

  await expectOpened(page, 'third');
  await expect(page.getByRole('dialog')).toBeHidden();
  for (const course of ['first', 'second', 'third']) {
    expect(await readProjectFile(page, slideOf(course))).not.toContain(
      typed.trim(),
    );
  }
});

test('a slide takes text again after another course failed to open', async ({
  page,
}) => {
  await createCourses(page, 'Second');
  const second = await chooseSlow(page, 'second');
  await typeInLocked(page, slide(page));
  await second.release(false);

  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Error Opening Course');
  await dialog.getByRole('button', { name: 'Ok', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expectOpened(page, 'first');
  await typeInSlide(page, typed);
  await saveFilesDirectly(page);
  expect(await readProjectFile(page, slideOf('first'))).toContain(
    welcome('first') + typed,
  );
});

test('no course is created while another one opens', async ({ page }) => {
  await createCourses(page, 'Second');
  await startNewCourse(page);
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByTestId('field-courseName')).toBeVisible();
  await expect(courseDirectory(page)).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(dialog).toBeHidden();
  const second = await chooseSlow(page, 'second');
  await courseDirectory(page).click();
  const create = page.getByRole('menuitem', { name: 'New course' });
  await expect(create).toBeDisabled();
  await expect(create).toHaveAccessibleDescription('The course is loading');
  await page.keyboard.press('Escape');
  await second.release();

  await expectOpened(page, 'second');
  await openCourseList(page);
  const courses = page.getByRole('menuitemradio');
  await expect(courses).toHaveCount(2);
  await expect(courses.first()).toHaveAccessibleDescription('first');
  await expect(courses.last()).toHaveAccessibleDescription('second');
});

test('a slide takes no text while its course is renamed, and keeps the text around it', async ({
  page,
}) => {
  await createCourses(page);
  await typeInSlide(page, ' before');
  const folder = await pauseCreation(page, 'voyage', 'folder');
  await renameCourse(page, 'Voyage');
  await folder.wait();
  await typeInLocked(page, slide(page));

  // The copy also reads the slide, so the hold is set when the copy is done.
  const removal = await pauseCreation(page, 'first', 'removal');
  await folder.resume();
  await removal.wait();
  const text = `${welcome('first')} before`;
  const renamed = await holdRead(page, text);
  await removal.resume();
  await renamed.wait();
  await expect(courseDirectory(page)).toHaveAccessibleDescription('voyage');
  await typeInLocked(page, slide(page));
  await renamed.release();

  await expect(editor(page)).toContainText(text);
  await expect(editor(page)).not.toContainText(typed.trim());
  await typeInSlide(page, typed);
  await saveCourse(page);
  await expect(editor(page)).toContainText(text + typed);
  expect(await readProjectFile(page, slideOf('voyage'))).toContain(
    text + typed,
  );
});

/** Serves the installed text editor of Project Files, which has its own host. */
async function loadFileEditor(page: Page) {
  await page.context().route('**/vs/**', (route) => {
    const file = new URL(route.request().url()).pathname.split('/vs/')[1];
    return file.includes('..')
      ? route.abort()
      : route.fulfill({
          path: join('node_modules/monaco-editor/min/vs', file),
        });
  });
  await page.addScriptTag({ url: '/vs/loader.js' });
  await page.addScriptTag({
    content: `
      require.config({ paths: { vs: '/vs' } });
      require(['vs/editor/editor.main'], () => {
        document.documentElement.dataset.ready = 'true';
      });
    `,
  });
  await expect(page.locator('html')).toHaveAttribute('data-ready', 'true');
}

/** Notes every text of the slide that the page shows from now on. */
const watchSlide = (page: Page) =>
  page.evaluateHandle(() => {
    const texts: string[] = [];
    new MutationObserver(() => {
      const slide = document.querySelector('[aria-label="editable markdown"]');
      if (slide?.textContent) texts.push(slide.textContent);
    }).observe(document.body, {
      characterData: true,
      childList: true,
      subtree: true,
    });
    return texts;
  });
type ShownTexts = Awaited<ReturnType<typeof watchSlide>>;

/** Checks that a course shows its new text and never showed the old one. */
async function expectOnly(
  page: Page,
  shown: ShownTexts,
  course: string,
  { now, old }: { now: string; old: string },
) {
  await expect(courseDirectory(page)).toHaveAccessibleDescription(course);
  await expect(editor(page)).toContainText(now);
  const texts = await shown.jsonValue();
  expect(texts.some((text) => text.includes(now))).toBe(true);
  expect(texts.filter((text) => text.includes(old))).toEqual([]);
}

/** Checks that the next save of the course does not bring the old text back. */
async function expectSaved(page: Page, course: string, now: string) {
  await typeInSlide(page, typed);
  await saveCourse(page);
  expect(await readProjectFile(page, slideOf(course))).toContain(now + typed);
}

/** Replaces the text of the slide of a course in Project Files. */
async function saveInFiles(page: Page, course: string, text: string) {
  await showTool(page, 'files');
  const tree = page.getByRole('tree');
  const folder = tree.getByRole('treeitem', {
    name: new RegExp('^' + course + ' '),
  });
  await expandFileFolder(folder.getByText(course, { exact: true }));
  await expandFileFolder(folder.getByText('introduction', { exact: true }));
  await folder.getByText('slide-1.md', { exact: true }).click();
  const lines = page.locator('.monaco-editor .view-lines');
  await expect(lines).toContainText('Welcome');
  await lines.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type(text);
  const save = page.getByRole('button', { name: 'Save', exact: true });
  await save.click();
  await expect(save).toBeDisabled();
  await expect(page.getByRole('dialog')).toBeHidden();
  expect(await readProjectFile(page, slideOf(course))).toBe(text);
}

test('a file saved while its course opens is what the Designer shows', async ({
  page,
}) => {
  await createCourses(page, 'Second');
  await loadFileEditor(page);
  const shown = await watchSlide(page);
  const second = await chooseSlow(page, 'second');
  await saveInFiles(page, 'second', 'Saved in Files');
  await showTool(page, 'design');
  await second.release();

  await expectOnly(page, shown, 'second', {
    now: 'Saved in Files',
    old: welcome('second'),
  });
  await expectSaved(page, 'second', 'Saved in Files');
});

test('a file reverted while its course opens is what the Designer shows', async ({
  page,
}) => {
  await createCourses(page, 'Second');
  await loadFileEditor(page);
  await saveInFiles(page, 'second', 'Changed and not committed');
  await showTool(page, 'design');
  const shown = await watchSlide(page);
  const second = await holdRead(page, 'Changed and not committed');
  await choose(page, 'second');
  await second.wait();
  await showTool(page, 'git');
  const row = page.getByRole('row').filter({ hasText: slideOf('second') });
  await row.getByRole('button', { name: 'Discard changes' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Discard changes' })
    .click();
  await expect
    .poll(() => readProjectFile(page, slideOf('second'), { duringSave: true }))
    .toContain(welcome('second'));
  await expect(row).toBeHidden();
  await showTool(page, 'design');
  await second.release();

  await expectOnly(page, shown, 'second', {
    now: welcome('second'),
    old: 'Changed and not committed',
  });
  await expectSaved(page, 'second', welcome('second'));
});

const remoteUrl = 'https://git.example.org/course.git';
const courseFile = (name: string) => `courseTitle: ${name}
courseId: https://example.com/${name}
blocks:
  - blockName: ${name}
    aus:
      - auName: Introduction
        dirPath: ${name}/introduction
        slides:
          - slideTitle: One
            type: slide
            filepath: ${slideOf(name)}
`;

test('a file pulled while its course opens is what the Designer shows', async ({
  page,
}) => {
  const remote = createGitRemote();
  try {
    remote.commit({
      'first/RC5.yaml': courseFile('first'),
      [slideOf('first')]: welcome('first'),
      'second/RC5.yaml': courseFile('second'),
      [slideOf('second')]: welcome('second'),
    });
    await page.route(`${remoteUrl}/**`, (route) => {
      const request = route.request();
      const answer = remote.answer(request.url(), request.postDataBuffer());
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
      name: 'local-project',
      branch: 'work',
      user: 'author',
      password: 'test',
    });
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeHidden({ timeout: 30_000 });
    await showTool(page, 'design');
    await expect(editor(page)).toContainText(welcome('first'));

    const shown = await watchSlide(page);
    const second = await chooseSlow(page, 'second');
    await showTool(page, 'git');
    remote.commit({ [slideOf('second')]: 'Written by another author' });
    await page.getByRole('button', { name: 'Pull from Remote' }).click();
    await dialog.getByTestId('field-repoUsername').fill('author');
    await dialog.getByTestId('field-repoPassword').fill('test');
    await dialog.getByTestId('submit-button').click();
    await expect(dialog).toBeHidden();
    await showTool(page, 'design');
    await second.release();

    await expectOnly(page, shown, 'second', {
      now: 'Written by another author',
      old: welcome('second'),
    });
  } finally {
    remote.remove();
  }
});
