import { chooseMoreTool, courseButton } from '../screens';
import { openCourse, richText } from './support/slides';
import { expect, type Locator, type Page, test } from './support/test';

const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true });

const windows = [
  [1831, 1311],
  [1366, 768],
  [1024, 768],
  [390, 844],
];

async function position(title: Locator, container: Locator) {
  await title.scrollIntoViewIfNeeded();
  const area = await container.boundingBox();
  if (!area) throw new Error('Missing row');
  const start = await title.evaluate((el) => {
    const { x, y } = el.getBoundingClientRect();
    const { fontFamily, fontSize, fontWeight } = getComputedStyle(el);
    return { x, y, fontFamily, fontSize, fontWeight };
  });
  return async (field: Locator) => {
    await expect(field).toBeFocused();
    const popup = field.page().getByTestId('renamer');
    await expect(popup).toBeInViewport({ ratio: 1 });
    await expect(field).toHaveCSS('font-size', start.fontSize);
    await expect(field).toHaveCSS('font-family', start.fontFamily);
    await expect(field).toHaveCSS('font-weight', start.fontWeight);
    const box = await popup.boundingBox();
    if (!box) throw new Error('Missing name');
    expect(Math.abs(box.x - start.x)).toBeLessThanOrEqual(2);
    expect(Math.abs(box.y - start.y)).toBeLessThanOrEqual(16);
    expect(box.x + box.width).toBeLessThanOrEqual(area.x + area.width + 1);
  };
}

test('section names stay on their titles and each change takes one Undo', async ({
  page,
}) => {
  await openCourse(page, ['Opening']);
  await chooseMoreTool(page, 'Edit Markdown');
  const kinds = [
    ['accordion', 'section', 'accordionContent'],
    ['tabs', 'tab', 'tabContent'],
    ['steps', 'step', 'stepContent'],
  ];
  await page
    .locator('.cm-content')
    .first()
    .fill(
      [
        'Opening',
        ...kinds.map(
          ([kind, noun, child]) =>
            `::::${kind}\n:::${child}{title="First ${noun}"}\nBody\n:::\n::::`,
        ),
        'Closing',
      ].join('\n\n'),
    );
  await button(page, 'Back to editor').click();
  const editor = richText(page);
  for (const [width, height] of windows) {
    await page.setViewportSize({ width, height });
    for (const [, noun] of kinds) {
      const rename = button(page, 'Rename ' + noun);
      if (noun === 'section' && !(await rename.isVisible()))
        await button(page, 'First section').click();
      const title =
        noun === 'section'
          ? button(page, 'First section').getByText('First section')
          : rename;
      const block = editor
        .locator(':scope > [data-lexical-decorator]')
        .filter({ has: rename });
      await rename.scrollIntoViewIfNeeded();
      const check = await position(title, block);
      await rename.click();
      const field = page.getByRole('textbox', { name: 'Name of the ' + noun });
      await check(field);
      await field.fill('Cancelled');
      await field.press('Escape');
      await expect(title).toHaveText('First ' + noun);
      if (width === 1366)
        for (const key of ['Enter', 'blur']) {
          await rename.click();
          await field.fill('Changed');
          if (key === 'Enter') await field.press(key);
          else await page.mouse.click(5, 5);
          await expect(
            editor.getByText('Changed', { exact: true }).first(),
          ).toBeVisible();
          await button(page, 'Undo').click();
          await expect(title).toHaveText('First ' + noun);
        }
    }
  }
});

test('outline names stay over the title and only a confirmed course name moves the folder', async ({
  page,
}) => {
  await openCourse(page, ['Opening']);
  for (const [width, height] of windows) {
    await page.setViewportSize({ width, height });
    const titleButton = courseButton(page);
    const checkName = await position(titleButton, page.locator('body'));
    for (const key of width === 390 ? ['Escape', 'blur'] : ['Escape']) {
      await titleButton.click();
      await page.getByRole('menuitem', { name: 'Rename course' }).click();
      const name = page.getByRole('textbox', { name: 'Name', exact: true });
      await checkName(name);
      await name.fill('New Course');
      if (key === 'Escape') await name.press(key);
      else await page.mouse.click(5, 5);
      await expect(name).toBeHidden();
      await expect(titleButton).toHaveText('First');
    }
    if (width === 390) {
      await courseButton(page).click();
      await page
        .getByRole('menuitemcheckbox', { name: 'Course outline' })
        .click();
    }
    for (const [noun, name, action] of [
      ['Slide', 'Slide 1', 'slide options for Slide 1'],
      ['Lesson', 'Introduction', 'lesson options'],
    ]) {
      const title = page
        .getByTestId('course-tree')
        .getByText(name, { exact: true });
      const row = page
        .locator('.outline-row')
        .filter({ has: button(page, action) });
      const check = await position(title, row);
      const field = page.getByRole('textbox', { name: 'Name', exact: true });
      for (const key of width === 390 ? ['Escape', 'blur'] : ['Escape']) {
        await button(page, action).click();
        await page.getByRole('menuitem', { name: 'Rename ' + noun }).click();
        await check(field);
        await field.fill('New ' + noun);
        if (key === 'Escape') await field.press(key);
        else await page.mouse.click(5, 5);
        await expect(field).toBeHidden();
        await expect(
          page
            .getByTestId('course-tree')
            .getByText(key === 'Escape' ? name : 'New ' + noun, {
              exact: true,
            }),
        ).toBeVisible();
      }
    }
  }
});
