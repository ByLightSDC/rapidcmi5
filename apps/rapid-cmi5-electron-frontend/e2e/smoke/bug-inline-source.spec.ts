import { expect, Page, test } from '@playwright/test';
import {
  createFirstCourse,
  openProject,
  readProjectFile,
} from './support/project';

const slidePath = 'first/introduction/slide-1.md';
const address = 'https://example.com/docs';

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true });
}

function editor(page: Page) {
  return page.getByRole('textbox', { name: 'editable markdown' });
}

// The slide is written to the project folder as another tool would, then opened.
async function openSlide(page: Page, text: string) {
  expect(await readProjectFile(page, slidePath)).not.toBeNull();
  await page.evaluate(async (text) => {
    let folder = await navigator.storage.getDirectory();
    for (const name of ['local-project', 'first', 'introduction']) {
      folder = await folder.getDirectoryHandle(name);
    }
    const file = await folder.getFileHandle('slide-1.md');
    const writer = await file.createWritable();
    await writer.write(text);
    await writer.close();
  }, text);
  expect(await readProjectFile(page, slidePath)).toBe(text);
  await openProject(page);
  await expect(button(page, 'Save Files')).toBeVisible({ timeout: 30_000 });
}

async function append(page: Page, paragraph: string, suffix: string) {
  await editor(page).getByText(paragraph, { exact: true }).click();
  await page.keyboard.press('End');
  await page.keyboard.type(suffix);
  await expect(
    editor(page).getByText(paragraph + suffix, { exact: true }),
  ).toBeVisible();
}

async function save(page: Page) {
  await expect(button(page, 'Save Files')).toBeEnabled();
  await button(page, 'Save Files').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox').check();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(button(page, 'Save Files')).toBeDisabled();
}

// The middle paragraph is what each case compares, so the two around it are checked whole.
function expectAround(saved: string | null, first: string, last: string) {
  expect(saved?.slice(0, first.length + 2)).toBe(`${first}\n\n`);
  expect(saved?.slice(-(last.length + 2))).toBe(`\n\n${last}`);
}

async function saveAroundParagraph(page: Page, middle: string) {
  await openSlide(page, ['Intro', middle, 'Outro'].join('\n\n'));
  await expect(editor(page).getByText('Outro', { exact: true })).toBeVisible();
  await append(page, 'Intro', ' first');
  await save(page);
  expectAround(await readProjectFile(page, slidePath), 'Intro first', 'Outro');
  await append(page, 'Outro', ' last');
  await save(page);
  const saved = await readProjectFile(page, slidePath);
  expectAround(saved, 'Intro first', 'Outro last');
  return saved;
}

// Both slides are opened in one project, and the text effect is checked first as the control.
test('an unknown inline directive survives edits to other paragraphs and two saves as a text effect does', async ({
  page,
}) => {
  await createFirstCourse(page);
  const effect = 'See :fx[a glossary entry]{type="box" color="#aa0000"} here.';
  expect(await saveAroundParagraph(page, effect)).toBe(
    ['Intro first', effect, 'Outro last'].join('\n\n'),
  );
  const unknown = 'See :term[a glossary entry]{ref="g1"} here.';
  const saved = await saveAroundParagraph(page, unknown);
  // The author loses the label and attributes of an inline directive the editor does not know.
  test.fail(true, 'An unknown inline directive keeps only its name.');
  expect(saved).toBe(['Intro first', unknown, 'Outro last'].join('\n\n'));
});

// Only an editor that shows the slide and takes input counts, so a slide shown read only gives no links.
function editableEditor(page: Page) {
  return editor(page)
    .and(page.locator('[contenteditable="true"]:not([aria-readonly="true"])'))
    .filter({ visible: true });
}

async function linksOnOpen(page: Page, middle: string) {
  await createFirstCourse(page);
  await openSlide(page, ['Intro', middle, 'Outro'].join('\n\n'));
  await expect(
    editor(page)
      .getByText('Outro', { exact: true })
      .or(page.getByText(/^Error parsing markdown/)),
  ).toBeVisible();
  return editableEditor(page)
    .locator('a')
    .evaluateAll((links) =>
      links.map((link) => [link.textContent, link.getAttribute('href')]),
    );
}

test('a Markdown link opens as a link in rich text', async ({ page }) => {
  const links = await linksOnOpen(page, `Visit [${address}](${address}) now.`);
  expect(links).toEqual([[address, address]]);
});

test('an angle bracket link opens as a link in rich text', async ({ page }) => {
  const links = await linksOnOpen(page, `Visit <${address}> now.`);
  // The author cannot edit a slide in rich text when it holds a standard angle bracket link.
  test.fail(true, 'An angle bracket link stops the slide from opening.');
  expect(links).toEqual([[address, address]]);
});
