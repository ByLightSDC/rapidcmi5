import { expect, Page, test } from '@playwright/test';
import {
  askOtherTab,
  chooseProject,
  courseDirectory,
  createFirstCourse,
  endNotice,
  openProject,
  readProjectFile,
  renameCourse,
  saveFiles,
  submitCourse,
  waitingPanel,
} from './support/project';

const editor = (page: Page) =>
  page.getByRole('textbox', { name: 'editable markdown' });

/** Opens the project of the first tab in a second one, which has to wait. */
async function waitingTab(page: Page) {
  const other = await page.context().newPage();
  await openProject(other);
  await expect(waitingPanel(other)).toContainText(
    'Another tab has a project folder open',
  );
  await expect(courseDirectory(other)).toBeHidden();
  return other;
}

/** Moves the project from the first tab to the one that waits. */
async function handOver(page: Page, other: Page) {
  await askOtherTab(other);
  await expect(waitingPanel(other)).toBeHidden();
  await expect(endNotice(page)).toContainText('moved to another tab');
  await chooseProject(other);
  await expect(courseDirectory(other)).toHaveValue('first');
  await expect(editor(other)).toBeVisible();
}

async function writeCourses(
  page: Page,
  action: 'create' | 'rename',
  target: string,
) {
  await createFirstCourse(page);
  const other = await waitingTab(page);
  await page.bringToFront();
  await submitCourse(page, 'Second', 'second');
  await expect(page.getByRole('dialog')).toBeHidden();
  const original = await readProjectFile(page, 'second/RC5.yaml');
  expect(original).toContain('https://example.com/second/');

  await other.bringToFront();
  await handOver(page, other);
  if (action === 'create') await submitCourse(other, target, 'third');
  else await renameCourse(other, target);
  return { other, original };
}

for (const action of ['create', 'rename'] as const) {
  test(`a second tab can ${action} a course after the handover`, async ({
    page,
  }) => {
    const { other, original } = await writeCourses(page, action, 'third');

    await expect(courseDirectory(other)).toHaveValue('third');
    expect(await readProjectFile(other, 'third/RC5.yaml')).toContain(
      action === 'create'
        ? 'https://example.com/third/'
        : 'https://example.com/first/',
    );
    expect(await readProjectFile(other, 'second/RC5.yaml')).toBe(original);
  });

  test(`a ${action} in a second tab preserves the course just saved under the same name`, async ({
    page,
  }) => {
    const { other, original } = await writeCourses(page, action, 'second');

    await expect(
      other
        .getByText(/could not be renamed|already in use|Submit Error/i)
        .first(),
    ).toBeVisible();
    expect(await readProjectFile(other, 'second/RC5.yaml')).toBe(original);
    expect(await readProjectFile(other, 'first/RC5.yaml')).toContain(
      'https://example.com/first/',
    );
  });
}

async function pasteImage(page: Page, name: string, color: string) {
  await page.bringToFront();
  await editor(page).click();
  const content =
    '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="' +
    color +
    '"/></svg>';
  await editor(page).evaluate(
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

const imageFolder = 'first/introduction/Assets/Images/';

/** Pastes a red image in the first tab and a blue one in the second. */
async function pasteImages(page: Page, name: string) {
  await createFirstCourse(page);
  const other = await waitingTab(page);
  const red = await pasteImage(page, 'map.svg', 'red');
  await expect(editor(page).locator('img')).toBeVisible();

  // The slide with the image is not saved yet, so the first tab keeps it.
  await other.bringToFront();
  await askOtherTab(other);
  await expect(waitingPanel(other).getByRole('alert')).toContainText(
    'Save in the other tab, then ask again.',
  );
  await expect(editor(page)).toBeVisible();
  await page.bringToFront();
  await expect(await saveFiles(page)).toBeHidden();
  expect(await readProjectFile(page, imageFolder + 'map.svg')).toBe(red);

  await other.bringToFront();
  await handOver(page, other);
  await expect(editor(other).locator('img')).toHaveCount(1);
  const blue = await pasteImage(other, name, 'blue');
  await expect(
    editor(other)
      .locator('img')
      .nth(1)
      .or(other.getByText(/Failed to upload/)),
  ).toBeVisible();
  return { other, red, blue };
}

test('a second tab can paste another image after the handover', async ({
  page,
}) => {
  const { other, red, blue } = await pasteImages(page, 'river.svg');
  expect(await readProjectFile(other, imageFolder + 'river.svg')).toBe(blue);
  expect(await readProjectFile(other, imageFolder + 'map.svg')).toBe(red);
});

test('pasting an image with the same name in another tab preserves the first image', async ({
  page,
}) => {
  const { other, red } = await pasteImages(page, 'map.svg');
  expect(await readProjectFile(other, imageFolder + 'map.svg')).toBe(red);
});
