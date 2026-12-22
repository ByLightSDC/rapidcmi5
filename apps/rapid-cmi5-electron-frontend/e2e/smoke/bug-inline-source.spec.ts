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
  await createFirstCourse(page);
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

async function saveAroundParagraph(page: Page, middle: string) {
  await openSlide(page, ['Intro', middle, 'Outro'].join('\n\n'));
  await expect(editor(page).getByText('Outro', { exact: true })).toBeVisible();
  await append(page, 'Intro', ' first');
  await save(page);
  await append(page, 'Outro', ' last');
  await save(page);
  const saved = await readProjectFile(page, slidePath);
  expect(saved).toContain('Intro first');
  expect(saved).toContain('Outro last');
  return saved;
}

test('a text effect survives edits to other paragraphs and two saves', async ({
  page,
}) => {
  const middle = 'See :fx[a glossary entry]{type="box" color="#aa0000"} here.';
  const saved = await saveAroundParagraph(page, middle);
  expect(saved).toBe(['Intro first', middle, 'Outro last'].join('\n\n'));
});

test('an unknown inline directive survives edits to other paragraphs and two saves', async ({
  page,
}) => {
  const middle = 'See :term[a glossary entry]{ref="g1"} here.';
  const saved = await saveAroundParagraph(page, middle);
  // The author loses the label and attributes of an inline directive the editor does not know.
  test.fail(true, 'An unknown inline directive keeps only its name.');
  expect(saved).toBe(['Intro first', middle, 'Outro last'].join('\n\n'));
});

async function linksOnOpen(page: Page, middle: string) {
  await openSlide(page, ['Intro', middle, 'Outro'].join('\n\n'));
  await expect(
    editor(page)
      .getByText('Outro', { exact: true })
      .or(page.getByText(/^Error parsing markdown/)),
  ).toBeVisible();
  return editor(page)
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
