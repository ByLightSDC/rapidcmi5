import { expect, Page, test } from '@playwright/test';
import {
  courseDirectory,
  createFirstCourse,
  launchProject,
  openProject,
  pauseCreation,
  readProjectFile,
  renameCourse,
  submitCourse,
} from './support/project';

async function secondTab(page: Page) {
  await createFirstCourse(page);
  const other = await page.context().newPage();
  await openProject(other);
  await expect(courseDirectory(other)).toHaveValue('first');
  await expect(
    other.getByRole('textbox', { name: 'editable markdown' }),
  ).toBeVisible();
  return other;
}

async function writeCourses(
  page: Page,
  action: 'create' | 'rename',
  target: string,
) {
  // Keep the creating tab on the empty project so it never saves the course being renamed.
  await launchProject(page);
  const writer = await page.context().newPage();
  await openProject(writer);
  await expect(
    writer.getByText('Please create or open a course to begin editing'),
  ).toBeVisible();
  await submitCourse(writer, 'First', 'first');
  await expect(writer.getByRole('dialog')).toBeHidden();
  await openProject(writer);
  await expect(courseDirectory(writer)).toHaveValue('first');
  const gate = await pauseCreation(writer, target, 'folder');
  if (action === 'create') await submitCourse(writer, target, 'third');
  else await renameCourse(writer, target);
  await gate.wait();
  await submitCourse(page, 'Second', 'second');
  await expect(page.getByRole('dialog')).toBeHidden();
  const original = await readProjectFile(page, 'second/RC5.yaml');
  expect(original).toContain('https://example.com/second/');
  await gate.resume();
  const refusal = writer
    .getByText(/could not be renamed|already in use|Submit Error/i)
    .first();
  await expect
    .poll(
      async () =>
        (await refusal.isVisible()) ||
        ((await writer.getByRole('dialog').isHidden()) &&
          (await courseDirectory(writer).inputValue()) === target),
    )
    .toBe(true);
  const saved = await readProjectFile(page, 'second/RC5.yaml');
  if (target !== 'second') {
    await expect(courseDirectory(writer)).toHaveValue(target);
    expect(await readProjectFile(writer, target + '/RC5.yaml')).toContain(
      action === 'create'
        ? 'https://example.com/third/'
        : 'https://example.com/first/',
    );
  } else {
    const source = await readProjectFile(page, 'first/RC5.yaml');
    expect([source, saved]).toContainEqual(
      expect.stringContaining('https://example.com/first/'),
    );
  }
  return { original, saved };
}

for (const action of ['create', 'rename'] as const) {
  test(`two tabs can ${action} courses under different names`, async ({
    page,
  }) => {
    const { original, saved } = await writeCourses(page, action, 'third');
    expect(saved).toBe(original);
  });
  test(`a concurrent ${action} preserves the course just saved under the same name`, async ({
    page,
  }) => {
    const { original, saved } = await writeCourses(page, action, 'second');
    // The author loses the course another tab just saved under the same name.
    test.fail(true, 'A second writer replaces the newly saved course.');
    expect(saved).toBe(original);
  });
}

async function pasteImage(page: Page, name: string, color: string) {
  await page.bringToFront();
  const editor = page.getByRole('textbox', { name: 'editable markdown' });
  await editor.click();
  const content =
    '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="' +
    color +
    '"/></svg>';
  await editor.evaluate(
    (element, { name, content }) => {
      const clipboardData = new DataTransfer();
      clipboardData.items.add(
        new File([content], name, { type: 'image/svg+xml' }),
      );
      element.dispatchEvent(
        new ClipboardEvent('paste', { bubbles: true, clipboardData }),
      );
    },
    { name, content },
  );
  return content;
}

async function uploadImages(page: Page, name: string) {
  const other = await secondTab(page);
  const gate = await pauseCreation(page, name, 'file');
  const blue = await pasteImage(page, name, 'blue');
  await gate.wait();
  const red = await pasteImage(other, 'map.svg', 'red');
  await expect(
    other.getByRole('textbox', { name: 'editable markdown' }).locator('img'),
  ).toBeVisible();
  const path = 'first/introduction/Assets/Images/map.svg';
  expect(await readProjectFile(other, path)).toBe(red);
  await page.bringToFront();
  await page.getByRole('textbox', { name: 'editable markdown' }).click();
  await gate.resume();
  const image = page
    .getByRole('textbox', { name: 'editable markdown' })
    .locator('img');
  await expect(image.or(page.getByText(/Failed to upload/))).toBeVisible();
  if (name !== 'map.svg')
    expect(
      await readProjectFile(page, 'first/introduction/Assets/Images/' + name),
    ).toBe(blue);
  return { red, saved: await readProjectFile(other, path) };
}

test('two tabs can paste images with different names', async ({ page }) => {
  const { red, saved } = await uploadImages(page, 'river.svg');
  expect(saved).toBe(red);
});

test('pasting an image with the same name in another tab preserves the first image', async ({
  page,
}) => {
  const { red, saved } = await uploadImages(page, 'map.svg');
  // The author loses the first image when another tab pastes one with the same name.
  test.fail(true, 'The second paste replaces the image from the other tab.');
  expect(saved).toBe(red);
});
