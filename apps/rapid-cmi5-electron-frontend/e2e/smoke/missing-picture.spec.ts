import { expect, Page, test } from './support/test';
import { openProject, readProjectFile, saveFiles } from './support/project';
import {
  openCourse,
  openSlide,
  richText,
  saveButton,
  slidePath,
  typeAfter,
} from './support/slides';

const picture = '<img alt="Lake" />';
const cell = (text: string) =>
  `<table class="rc5-table"><thead><tr><th>Place</th></tr></thead><tbody><tr><td>${text}</td></tr></tbody></table>`;

for (const [place, block] of [
  ['alone', picture],
  ['with a title and an id', '<img alt="Lake" title="Pier" id="lake" />'],
  ['with empty alternative text', '<img alt="" />'],
  ['with a trailing empty source', '<img alt="Lake" src="" />'],
  ['beside text', 'See <img src="" alt="Lake" /> here.'],
  ['in a tip', `:::tip\n${picture}\n:::`],
  ['in a cell', cell(picture)],
]) {
  test(`a picture without a file stays ${place} across saves`, async ({
    page,
  }) => {
    const file = (intro: string) => `${intro}\n\n${block}\n\nEnd`;
    await openCourse(page, ['Start', file('Intro')]);
    await openSlide(page, 2, 2);
    const image = richText(page).locator(
      block.includes('alt=""') ? 'img[alt=""]' : 'img[alt="Lake"]',
    );
    for (const before of ['Intro', 'Intro!']) {
      await expect(image).toBeVisible();
      await richText(page).locator('[data-editor-block-type="image"]').click();
      await expect(image).toHaveClass(/focusedImage/);
      await expect(
        richText(page).getByRole('button', { name: 'edit', exact: true }),
      ).toBeVisible();
      await typeAfter(page, before, '!');
      await saveFiles(page);
      await expect(saveButton(page)).toBeDisabled();
      expect(await readProjectFile(page, slidePath(2))).toBe(
        file(before + '!'),
      );
      await openProject(page);
      await expect(richText(page)).toContainText(before + '!');
    }
    await expect(image).toBeVisible();
  });
}

const lake = 'Intro\n\n<img alt="Lake" title="Pier" />\n\nEnd';

async function editPicture(page: Page) {
  await openCourse(page, ['Start', lake]);
  await openSlide(page, 2, 2);
  await richText(page).locator('[data-editor-block-type="image"]').click();
  await richText(page)
    .getByRole('button', { name: 'edit', exact: true })
    .press('Enter');
  return page.getByRole('dialog');
}

async function applyAndSave(page: Page) {
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await expect(dialog).toBeHidden();
  await saveFiles(page);
  await expect(saveButton(page)).toBeDisabled();
  return readProjectFile(page, slidePath(2));
}

test('editing the title of a picture without a file changes only the title', async ({
  page,
}) => {
  const dialog = await editPicture(page);
  await dialog.locator('input[name="image-title"]').fill('North');
  expect(await applyAndSave(page)).toBe(lake.replace('Pier', 'North'));
});

test('choosing a file for a picture with an empty Image field saves one source', async ({
  page,
}) => {
  const dialog = await editPicture(page);
  await expect(dialog.getByRole('combobox', { name: 'Image' })).toHaveValue('');
  await dialog.locator('input[type="file"]').setInputFiles({
    name: 'Lake.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64',
    ),
  });
  expect(await applyAndSave(page)).toBe(
    lake.replace(' />', ' src="./Assets/Images/Lake.png" />'),
  );
});
