import {
  chooseMoreTool,
  chooseInsert,
  openMoreTools,
  showTool,
} from '../screens';
import { expect, Locator, Page, test } from './support/test';
import { createFirstCourse, saveFiles } from './support/project';
import { block, openBlock } from './support/quiz';
import { richText, typeAfter } from './support/slides';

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

  const notice = page
    .getByRole('alert')
    .filter({ hasText: `Failed to upload ${photo}` });
  await expect(notice).toBeVisible();
  await expect
    .poll(() =>
      notice.evaluate(
        (node) => window.innerWidth - node.getBoundingClientRect().right,
      ),
    )
    .toBe(24);
  const message = await notice.boundingBox();
  const submitButton = await button.boundingBox();
  if (!message || !submitButton)
    throw new Error('Expected a message and a submit button.');
  expect(
    message.x >= submitButton.x + submitButton.width ||
      message.y >= submitButton.y + submitButton.height ||
      message.y + message.height <= submitButton.y,
  ).toBe(true);
  await expect(dialog).toBeVisible();
  await expect(button).toBeEnabled();
  // The notification leaves the keyboard focus inside the dialog.
  await page.keyboard.press('Tab');
  await expect(dialog.locator(':focus')).toHaveCount(1);
  return notice;
}

test('an upload error is announced over the image dialog', async ({ page }) => {
  await createFirstCourse(page);
  await refuseImage(page);
  await chooseInsert(page, 'Image');
  // A 1440 by 900 window at 200% zoom has this much CSS space.
  await page.setViewportSize({ width: 720, height: 450 });
  const notice = await expectUploadError(
    page,
    page.getByRole('dialog'),
    'Insert image',
  );
  await expect
    .poll(() => notice.evaluate((node) => node.getBoundingClientRect().top))
    .toBe(24);
  await page.setViewportSize({ width: 720, height: 900 });
  await expect
    .poll(() =>
      notice.evaluate((node) => {
        const { top, left } = node.getBoundingClientRect();
        return { top, left };
      }),
    )
    .toEqual({ top: 24, left: 24 });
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
  const notice = await expectUploadError(
    page,
    page.getByRole('dialog'),
    'Apply',
  );
  await expect
    .poll(() => notice.evaluate((node) => node.getBoundingClientRect().top))
    .toBe(24);
});

async function saveNotes(page: Page) {
  await typeAfter(page, 'Intro', ' notes');
  await expect(await saveFiles(page)).toBeHidden();
  const notice = page
    .getByRole('alert', { includeHidden: true })
    .filter({ hasText: /^Saved$/ });
  await expect(notice).toBeVisible();
  return notice;
}

async function expectBottomRight(notice: Locator) {
  await expect
    .poll(() =>
      notice.evaluate((node) => {
        const box = node.getBoundingClientRect();
        return {
          right: window.innerWidth - box.right,
          bottom: window.innerHeight - box.bottom,
        };
      }),
    )
    .toEqual({ right: 24, bottom: 24 });
}

test('closing Find in a code field leaves the save message at bottom right', async ({
  page,
}) => {
  await openBlock(
    page,
    block('codeRunner', {
      title: 'Count',
      description: 'Count the items',
      moveOnCriteria: 'passed',
      programmingLanguage: 'python',
      student: 'print(1)',
      evaluator: 'print(2)',
    }),
  );
  const code = page.locator('.monaco-editor .view-lines').first();
  await expect(code).toHaveText('print(1)');
  await code.click();
  await page.keyboard.press('ControlOrMeta+f');
  const find = page.getByRole('dialog', { name: 'Find / Replace' });
  await expect(find).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(find).toBeHidden();
  const notice = await saveNotes(page);
  await expectBottomRight(notice);
});

test('a link preview leaves the save message at bottom right', async ({
  page,
}) => {
  await openBlock(page, '[Guide](https://example.com/guide)');
  const notice = await saveNotes(page);
  await richText(page).getByRole('link', { name: 'Guide' }).click();
  await expect(
    page.getByRole('button', { name: 'Edit Link', exact: true }),
  ).toBeVisible();
  await expectBottomRight(notice);
});

test('the slide tools popover leaves the save message at bottom right', async ({
  page,
}) => {
  await openBlock(page, 'Lesson text');
  const notice = await saveNotes(page);
  await openMoreTools(page);
  await expect(
    page.getByRole('dialog', { name: 'More slide tools' }),
  ).toBeVisible();
  await expectBottomRight(notice);
});

test('a message leaves the commit form free, also when the list fills the window', async ({
  page,
}) => {
  await createFirstCourse(page);
  await page
    .getByRole('textbox', { name: 'editable markdown' })
    .fill('Activity notes');
  await expect(await saveFiles(page)).toBeHidden();
  const notice = page.getByRole('alert').filter({ hasText: /^Saved$/ });
  // The message stays while the pointer rests on it.
  await notice.hover();
  await showTool(page, 'changes');
  await expectBottomRight(notice);

  await page.setViewportSize({ width: 320, height: 720 });
  await page.getByRole('button', { name: 'Back to Changes' }).click();
  const form = page.getByRole('form', { name: 'Commit changes' });
  await expect(form).toBeVisible();
  await expect(notice).toBeVisible();
  await expect
    .poll(async () => {
      const [above, below] = [
        await notice.boundingBox(),
        await form.boundingBox(),
      ];
      return above && below && below.y - above.y - above.height;
    })
    .toBeGreaterThanOrEqual(8);
});
