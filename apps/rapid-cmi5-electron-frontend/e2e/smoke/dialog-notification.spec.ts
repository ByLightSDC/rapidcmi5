import { chooseMoreTool, chooseInsert } from '../screens';
import { expect, Locator, Page, test } from './support/test';
import { createFirstCourse } from './support/project';

const photo = 'face.png';

// The project folder refuses the new image, as it does when the disk is full.
async function refuseImage(page: Page) {
  await page.evaluate((photo) => {
    const prototype = FileSystemDirectoryHandle.prototype;
    const getFile = prototype.getFileHandle;
    prototype.getFileHandle = async function (name, options) {
      if (options?.create && name === photo) {
        throw new DOMException('No space left', 'QuotaExceededError');
      }
      return getFile.call(this, name, options);
    };
  }, photo);
}

// The role query skips everything under aria-hidden, as a screen reader does.
async function expectUploadError(page: Page, dialog: Locator, submit: string) {
  await dialog.locator('input[type=file]').setInputFiles({
    name: photo,
    mimeType: 'image/png',
    buffer: Buffer.from('image'),
  });
  const button = dialog.getByRole('button', { name: submit, exact: true });
  await button.click();

  await expect(
    page.getByRole('alert').filter({ hasText: `Failed to upload ${photo}` }),
  ).toBeVisible();
  await expect(dialog).toBeVisible();
  await expect(button).toBeEnabled();
  // The notification leaves the keyboard focus inside the dialog.
  await page.keyboard.press('Tab');
  await expect(dialog.locator(':focus')).toHaveCount(1);
}

test('an upload error is announced over the image dialog', async ({ page }) => {
  await createFirstCourse(page);
  await refuseImage(page);
  await chooseInsert(page, 'Image');
  await expectUploadError(page, page.getByRole('dialog'), 'Insert image');
});

test('an upload error is announced over the quotes dialog', async ({
  page,
}) => {
  await createFirstCourse(page);
  await chooseMoreTool(page, 'Edit Markdown');
  await page
    .locator('.cm-content')
    .first()
    .fill(
      [
        '::::quotes{preset="1"}',
        ':::quoteContent{author="Ada" avatar="./old.png"}',
        'Body text',
        ':::',
        '::::',
      ].join('\n'),
    );
  await page.getByRole('button', { name: 'Back to editor' }).click();
  await refuseImage(page);
  await page.getByRole('button', { name: 'Edit Quotes Layout' }).click();
  await expectUploadError(page, page.getByRole('dialog'), 'Apply');
});
