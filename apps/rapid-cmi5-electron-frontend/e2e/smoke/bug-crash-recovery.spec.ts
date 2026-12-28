import { expect, Page, test } from './support/test';
import { openRecent, showTool, startNewProject } from '../screens';

const saved = 'Saved itinerary';
const draft = 'Revised itinerary';
const first = 'Morning visit';
const edit = ' and lunch';

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true });
}

function editor(page: Page) {
  return page.getByRole('textbox', { name: 'editable markdown' });
}

function slide(page: Page, number: number) {
  return page
    .getByTestId('course-tree')
    .getByText(`Slide ${number}`, { exact: true });
}

async function save(page: Page) {
  await button(page, 'Save Files').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox').check();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(button(page, 'Save Files')).toBeDisabled();
}

async function writeSource(page: Page, text: string) {
  await button(page, 'Edit Markdown').click();
  const source = page.locator('.cm-content').first();
  await source.fill(text);
  await expect(source.locator('.cm-line')).toHaveText(text.split('\n'));
  // The add operation can enable Save before the editor records its own edit.
  await page.clock.fastForward(1_500);
  await expect(button(page, 'Save Files')).toBeEnabled();
}

async function appendText(page: Page) {
  await editor(page).getByText(first, { exact: true }).click();
  await page.keyboard.press('End');
  await page.keyboard.type(edit);
  await expect(editor(page)).toContainText(first + edit);
  await page.clock.fastForward(1_500);
}

// The picker returns a real folder confined to this test's browser context.
async function createProject(page: Page) {
  await page.clock.install();
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showDirectoryPicker', {
      value: async () =>
        (await navigator.storage.getDirectory()).getDirectoryHandle('work', {
          create: true,
        }),
    });
  });
  await page.goto('/');
  const dialog = page.getByRole('dialog');
  await startNewProject(page);
  await page.getByTestId('field-repoDirName').fill('visits');
  await page.getByTestId('field-repoBranch').fill('main');
  await dialog.getByTestId('view-expand').click();
  await page.getByTestId('field-authorName').fill('Smoke Author');
  await page.getByTestId('field-authorEmail').fill('author@example.com');
  await dialog.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await button(page, 'create new course').click();
  await page.getByTestId('field-courseName').fill('Tours');
  await page.getByTestId('field-courseId').fill('https://example.com/tours');
  await dialog.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await expect(editor(page)).toBeVisible();
}

async function reopen(page: Page) {
  await page.reload();
  await openRecent(page, 'visits');
  await expect(button(page, 'Save Files')).toBeVisible({ timeout: 30_000 });
}

function readOrReplaceSlideFile(
  page: Page,
  number: number,
  replacement?: string,
) {
  return page.evaluate(
    async ({ number, replacement }) => {
      let folder = await navigator.storage.getDirectory();
      for (const name of ['work', 'visits', 'tours', 'introduction']) {
        folder = await folder.getDirectoryHandle(name);
      }
      const file = await folder.getFileHandle(`slide-${number}.md`);
      if (replacement !== undefined) {
        const writer = await file.createWritable();
        await writer.write(replacement);
        await writer.close();
      }
      return (await file.getFile()).text();
    },
    { number, replacement },
  );
}

async function twoSlides(page: Page) {
  await createProject(page);
  await writeSource(page, first);
  await button(page, 'Edit Rich Text').click();
  await expect(editor(page)).toContainText(first);
  await button(page, 'Add Slide').click();
  await expect(slide(page, 2)).toBeVisible();
  await writeSource(page, saved);
  await save(page);
  expect(await readOrReplaceSlideFile(page, 1)).toContain(first);
  expect(await readOrReplaceSlideFile(page, 2)).toContain(saved);
}

const failed = 'Editor failed to load';

async function dismissOverlay(page: Page) {
  await page.addStyleTag({
    content: '#webpack-dev-server-client-overlay { display: none; }',
  });
}

// Each closing notice opens the next one, whose close button is outside the editor.
// Opening it while buttons cannot be created would unmount the whole page.
async function closeNotices(page: Page) {
  await expect
    .poll(async () => {
      await page.clock.fastForward(5_000);
      return page.locator('.MuiSnackbar-root').count();
    })
    .toBe(0);
}

async function failMount(page: Page) {
  const rich = button(page, 'Edit Rich Text');
  await expect(rich).toBeVisible();
  await closeNotices(page);
  // Fail toolbar construction through React's render retries, then restore the DOM immediately.
  await page.evaluate(() => {
    const create = document.createElement;
    Object.defineProperty(document, 'createElement', {
      configurable: true,
      value(tag: string, options?: ElementCreationOptions) {
        if (tag === 'button') {
          document.documentElement.dataset.mountFailed = 'true';
          throw new Error('Toolbar button unavailable');
        }
        return Reflect.apply(create, document, [tag, options]);
      },
    });
  });
  try {
    await rich.click();
    await expect(page.getByText(failed)).toBeVisible();
  } finally {
    await page.evaluate(() =>
      Reflect.deleteProperty(document, 'createElement'),
    );
  }
  await expect(page.locator('html')).toHaveAttribute(
    'data-mount-failed',
    'true',
  );
  await expect(slide(page, 2)).toBeVisible();
  await dismissOverlay(page);
}

const crashText = /crash|changes not saved/i;

async function loseDraft(page: Page) {
  await twoSlides(page);
  const original = await readOrReplaceSlideFile(page, 2);
  const source = page.locator('.cm-content').first();
  await source.fill(draft);
  await expect(source).toHaveText(draft);
  await page.clock.fastForward(1_500);
  await expect(button(page, 'Save Files')).toBeEnabled();
  await failMount(page);
  await showTool(page, 'files');
  await expect(page.getByRole('dialog')).toContainText(crashText);
  return original;
}

test('saving after a failed mount preserves the last good slide on disk', async ({
  page,
}) => {
  const original = await loseDraft(page);
  await button(page, 'Ok').click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await showTool(page, 'files');
  // The save dialog has a known gap just after its option timer fires, where a click uses the old choice.
  // The paused clock keeps that timer from firing, so leaving the checkbox passes the new choice on.
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 60_000);
  await page.getByRole('dialog').getByRole('checkbox').uncheck();
  await button(page, 'Save').click();
  await page.clock.resume();
  await expect(page.getByRole('dialog')).toBeHidden();
  await showTool(page, 'design');
  await expect(editor(page)).toContainText(saved);
  await reopen(page);
  expect(await readOrReplaceSlideFile(page, 2)).toBe(original);
  await slide(page, 2).click();
  await expect(editor(page)).toContainText(saved);
});

// Text that a page timer still has to change is not final, so the page clock runs ahead.
async function readSettled(page: Page, read: () => Promise<string>) {
  let text = await read();
  let unchanged = 0;
  await expect
    .poll(async () => {
      await page.clock.runFor(30_000);
      const next = await read();
      unchanged = next === text ? unchanged + 1 : 0;
      text = next;
      return unchanged;
    })
    .toBeGreaterThan(1);
  return text;
}

async function recoverDraft(page: Page) {
  const dialog = page.getByRole('dialog');
  const warning = dialog.filter({ hasText: crashText });
  const recover = warning.getByRole('button', {
    name: /recover|restore|source|markdown/i,
  });
  // A text field in any other dialog does not hold the slide.
  const source = page
    .locator('.cm-content')
    .or(warning.locator('textarea'))
    .filter({ visible: true });

  await expect(warning.getByRole('button').last()).toBeEnabled();
  await readSettled(page, () => warning.innerHTML());
  await expect(source).toHaveCount(0);
  const recoverOffered = (await recover.count()) > 0;
  await expect(warning).toBeVisible();
  if (!recoverOffered) return { recoverOffered, recoveredText: null };

  await recover.click();
  await page.clock.runFor(30_000);
  await expect(source).toBeVisible();
  const recoveredText = await readSettled(page, () =>
    source.evaluate((el) =>
      el instanceof HTMLTextAreaElement ? el.value : (el.textContent ?? ''),
    ),
  );
  await expect(dialog.filter({ hasNotText: crashText })).toHaveCount(0);
  return { recoverOffered, recoveredText };
}

test('the crash warning lets the author recover the latest source', async ({
  page,
}) => {
  await loseDraft(page);
  const recovery = await recoverDraft(page);
  // The author cannot recover the latest draft after the editor crashes.
  test.fail(true, 'The crash warning offers no draft in source.');
  expect(recovery).toEqual({ recoverOffered: true, recoveredText: draft });
});

test('a saved slide can be left after a failed mount without a warning', async ({
  page,
}) => {
  await twoSlides(page);
  await failMount(page);
  await showTool(page, 'files');
  await expect(page.getByText(failed)).toBeHidden();
  await expect(page.getByRole('dialog')).toBeHidden();
  await showTool(page, 'design');
  await expect(editor(page)).toContainText(saved);
});

async function visitFirst(page: Page) {
  // The toolbar disappears in a crash, but the tree still highlights the current slide.
  const current = await slide(page, 2).evaluate(
    (el) => getComputedStyle(el).color,
  );
  await expect(slide(page, 1)).not.toHaveCSS('color', current);
  await slide(page, 1).click();
  await expect(slide(page, 1)).toHaveCSS('color', current);
  await expect(
    editor(page).getByText(first).or(page.getByText(failed)),
  ).toBeVisible();
  if (await page.getByText(failed).isVisible())
    return page.getByText(failed).innerText();
  await appendText(page);
  return editor(page).innerText();
}

test('the neighbouring slide accepts edits in Designer', async ({ page }) => {
  await twoSlides(page);
  await button(page, 'Edit Rich Text').click();
  await expect(editor(page)).toContainText(saved);
  expect(await visitFirst(page)).toContain(first + edit);
});

test('the neighbouring slide accepts edits in Designer after a failed mount', async ({
  page,
}) => {
  await twoSlides(page);
  await failMount(page);
  const text = await visitFirst(page);
  // The author cannot edit even a healthy slide after the crash.
  test.fail(true, 'The failed editor stays broken on the next slide.');
  expect(text).toContain(first + edit);
});

async function leaveInvalidSlide(page: Page, body: string) {
  await twoSlides(page);
  await slide(page, 1).click();
  await expect(button(page, 'Previous Slide')).toBeDisabled();
  // Rich text accepts this comment, but saving requires a space before it.
  const invalid = `---\ntitle: "Trip"#note\n---\n\n${body}`;
  expect(await readOrReplaceSlideFile(page, 2, invalid)).toBe(invalid);
  await reopen(page);
  await expect(editor(page)).toContainText(first);
  await appendText(page);
  await slide(page, 2).click();
  await expect(editor(page)).toContainText('Afternoon');
  await expect(button(page, 'Previous Slide')).toBeEnabled();
  await slide(page, 1).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.or(editor(page).getByText(first + edit))).toBeVisible();
  if (await dialog.isVisible()) {
    await expect(dialog).toContainText('Invalid YAML Frontmatter');
    return dialog.innerText();
  }
  await save(page);
  expect(await readOrReplaceSlideFile(page, 2)).toBe(invalid);
  return readOrReplaceSlideFile(page, 1);
}

test('an untouched invalid slide can be left without losing another edit', async ({
  page,
}) => {
  expect(await leaveInvalidSlide(page, 'Afternoon')).toContain(first + edit);
});

test('a different spelling of untouched invalid Markdown still allows leaving', async ({
  page,
}) => {
  // Rich text rewrites the underscores as asterisks even without an edit.
  const result = await leaveInvalidSlide(page, '__Afternoon__');
  expect(result).toContain(first + edit);
});

const broken = [
  ':::steps\nA walk\n:::',
  ':::statement\nA detour\n:::',
  ':::quoteContent\nA remark\n:::',
  '<video src={clip} />',
  '<audio src={song} />',
  '<table>Schedule</table>',
];

async function roundTrip(page: Page, blocks: string[]) {
  await createProject(page);
  await writeSource(page, [first, ...blocks, 'Evening'].join('\n\n'));
  await button(page, 'Edit Rich Text').click();
  await expect(
    editor(page).getByText(first).or(page.getByText(failed)),
  ).toBeVisible();
  if (await page.getByText(failed).isVisible())
    return page.getByText(failed).innerText();
  await expect(editor(page)).toContainText('Evening');
  await dismissOverlay(page);
  await appendText(page);
  await save(page);
  await reopen(page);
  await expect(editor(page)).toContainText(first + edit);
  await expect(editor(page)).toContainText('Evening');
  await dismissOverlay(page);
  return readOrReplaceSlideFile(page, 1);
}

test('editing around ordinary blocks preserves the slide on reload', async ({
  page,
}) => {
  const blocks = ['## Afternoon', 'A walk'];
  expect(await roundTrip(page, blocks)).toBe(
    [first + edit, ...blocks, 'Evening'].join('\n\n'),
  );
});

test.describe(() => {
  // Each unreadable block crashes its own editor.
  test.use({
    expectedPageErrors: [
      'Cannot convert undefined or null to object',
      "reading 'children'",
      "reading 'fontSize'",
      'src.startsWith is not a function',
    ],
  });

  test('editing around unreadable blocks preserves the slide on reload', async ({
    page,
  }) => {
    const result = await roundTrip(page, broken);
    // The author cannot save nearby edits while keeping unreadable blocks intact.
    test.fail(true, 'Unreadable blocks prevent editing the rest of the slide.');
    expect(result).toBe([first + edit, ...broken, 'Evening'].join('\n\n'));
  });
});
