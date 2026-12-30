import { openSample, showTool, courseInFolder } from '../screens';
import { expect, type Page, test } from './support/test';
import { openCourse, richText } from './support/slides';

const tree = (page: Page) => page.getByTestId('course-tree');
const row = (page: Page, name: string) =>
  tree(page).getByRole('treeitem', { name: new RegExp('^' + name + '( |$)') });
const options = (page: Page, name: string) =>
  row(page, name)
    .getByRole('button', { name: /options/ })
    .first();

async function choose(page: Page, name: string, action: string) {
  await options(page, name).press('Enter');
  await page
    .getByRole('menuitem', { name: action, exact: true })
    .press('Enter');
}

test('rename selects the name and accepts typing from the keyboard', async ({
  page,
}) => {
  await openCourse(page, ['One', 'Two']);
  for (const [name, action, title] of [
    ['Slide 1', 'Rename Slide', 'First steps'],
    ['Introduction', 'Rename Lesson', 'Basics'],
  ]) {
    await choose(page, name, action);
    const field = page.getByRole('textbox', { name: 'Name', exact: true });
    await expect(field).toBeFocused();
    await page.keyboard.type(title);
    await expect(field).toHaveValue(title);
    await page.keyboard.press('Enter');
    await expect(row(page, title)).toBeVisible();
  }
});

test('the tooltip leaves the next options button clickable', async ({
  page,
}) => {
  await openCourse(page, ['One', 'Two']);
  await options(page, 'Slide 1').hover();
  const tip = page.getByRole('tooltip');
  await expect(tip).toBeVisible();
  const next = options(page, 'Slide 2');
  await expect(next).toBeAttached();
  const hit = await next.evaluate((button) => {
    const box = button.getBoundingClientRect();
    return button.contains(
      document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2),
    );
  });
  expect(hit).toBe(true);
  await next.click();
  await expect(page.getByRole('menu', { name: 'Slide 2' })).toBeVisible();
});

test('menu moves keep focus, expansion and the open slide with their rows', async ({
  page,
}) => {
  await openCourse(page, ['One', 'Two'], 'Three');
  const status = page
    .getByRole('navigation', { name: 'Lesson Navigation' })
    .getByRole('status');
  await expect(row(page, 'Second')).toHaveAttribute('aria-expanded', 'true');
  await tree(page).getByText('Second', { exact: true }).click();
  await choose(page, 'Introduction', 'Move down');
  await expect(row(page, 'Introduction')).toBeFocused();
  await expect(row(page, 'Introduction')).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await expect(row(page, 'Second')).toHaveAttribute('aria-expanded', 'false');
  await expect(status).toHaveText('Introduction moved to position 2 of 2.');
  await choose(page, 'Slide 2', 'Move up');
  await expect(row(page, 'Slide 2')).toBeFocused();
  await expect(row(page, 'Slide 2')).toHaveAttribute('aria-posinset', '1');
  await expect(status).toHaveText('Slide 2 moved to position 1 of 2.');
  await expect(row(page, 'Slide 1')).toHaveAttribute('aria-current', 'page');
  await expect(row(page, 'Introduction')).toHaveAttribute(
    'aria-current',
    'true',
  );
  await expect(row(page, 'Second')).not.toHaveAttribute('aria-current');
  await page.keyboard.press('ArrowDown');
  await expect(row(page, 'Slide 1')).toBeFocused();
});

test('dragging moves focus and announces the new position', async ({
  page,
}) => {
  await openCourse(page, ['One', 'Two'], 'Three');
  const source = tree(page).getByText('Slide 2', { exact: true });
  const target = tree(page).getByText('Slide 1', { exact: true });
  await source.dragTo(target, { targetPosition: { x: 8, y: 2 } });
  await expect(row(page, 'Slide 2')).toHaveAttribute('aria-posinset', '1');
  await expect(row(page, 'Slide 2')).toBeFocused();
  await expect(tree(page).getByText('Slide 1', { exact: true })).toBeVisible();
  await expect(
    page
      .getByRole('navigation', { name: 'Lesson Navigation' })
      .getByRole('status'),
  ).toHaveText('Slide 2 moved to position 1 of 2.');
});

test('the tree keeps room for several rows and the short panel scrolls', async ({
  page,
}) => {
  await openCourse(page, ['One', 'Two', 'Three']);
  await page.setViewportSize({ width: 1440, height: 305 });
  const area = page.getByRole('navigation', { name: 'Lesson Navigation' });
  await expect
    .poll(() =>
      area.evaluate(
        (el) =>
          el.clientHeight /
          parseFloat(getComputedStyle(document.documentElement).fontSize),
      ),
    )
    .toBeGreaterThanOrEqual(8);
  const add = page.getByTestId('create-lesson');
  await add.focus();
  await expect(add).toBeInViewport();
  await page.getByRole('combobox', { name: 'Course Directory' }).focus();
  await expect(
    page.getByRole('combobox', { name: 'Course Directory' }),
  ).toBeInViewport();
});

test('the current treeitem and each slide menu have distinct accessible names', async ({
  page,
}) => {
  await openCourse(page, ['One', 'Two']);
  const last = row(page, 'Slide 2');
  await last.click();
  await expect(richText(page)).toHaveText('Two');
  await last.press('ArrowUp');
  await expect(row(page, 'Slide 1')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(last).toBeFocused();
  await expect(last).toHaveAttribute('aria-current', 'page');
  await expect(last).not.toHaveAccessibleName(/Add slide/);
  await expect(options(page, 'Slide 1')).toHaveAccessibleName(
    'slide options for Slide 1',
  );
  await expect(options(page, 'Slide 2')).toHaveAccessibleName(
    'slide options for Slide 2',
  );
});

test('lessons start open and remember a fold only while the course stays open', async ({
  page,
}) => {
  await page.goto('/');
  await openSample(page);
  const lessons = tree(page).getByRole('treeitem', { expanded: true });
  await expect(lessons).toHaveCount(3);
  const lesson = row(page, 'Loading a page');
  await tree(page).getByText('Loading a page', { exact: true }).click();
  await expect(lesson).toHaveAttribute('aria-expanded', 'false');
  await tree(page).getByText('Choosing the next hop').click();
  await expect(row(page, 'Choosing the next hop')).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(lesson).toHaveAttribute('aria-expanded', 'false');
  await showTool(page, 'files');
  await showTool(page, 'design');
  await expect(lesson).toHaveAttribute('aria-expanded', 'false');
  const field = page.getByRole('combobox', { name: 'Course Directory' });
  await field.click();
  await courseInFolder(page, 'sandbox').click();
  await expect(row(page, 'intro')).toHaveAttribute('aria-expanded', 'true');
  await field.click();
  await courseInFolder(page, 'network-foundations').click();
  await expect(lessons).toHaveCount(3);
});

for (const touch of [false, true]) {
  test.describe(touch ? 'touch outline' : 'mouse outline', () => {
    test.use({ hasTouch: touch });
    test('the activity mark shares the options slot only with a fine pointer', async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1024, height: 900 });
      await page.goto('/');
      await openSample(page);
      await expect(
        row(page, 'Find the delay').getByRole('img', {
          name: 'Lab',
          exact: true,
        }),
      ).toHaveClass(/lucide-flask-conical/);
      const name = 'Choosing the next hop';
      const slide = row(page, name);
      const mark = slide.getByRole('img', { name: 'Quiz' });
      const controls = slide.locator('.outline-controls');
      const label = slide.locator('.outline-name');
      await page.mouse.move(1, 1);
      await expect(mark).toHaveCSS('opacity', '1');
      await expect(controls).toHaveCSS('opacity', touch ? '1' : '0');
      const bounds = await label.boundingBox();
      if (touch) {
        const icon = await mark.boundingBox();
        const menu = await controls.boundingBox();
        expect(icon && menu && icon.x + icon.width <= menu.x).toBe(true);
        return;
      }
      const heights = await tree(page)
        .locator('.outline-slide .outline-name')
        .evaluateAll((labels) => labels.map((label) => label.clientHeight));
      expect(Math.max(...heights)).toBeLessThan(34);
      await label.hover();
      await expect(mark).toHaveCSS('opacity', '0');
      await expect(controls).toHaveCSS('opacity', '1');
      expect((await label.boundingBox())?.width).toBe(bounds?.width);
      await slide.focus();
      await page.mouse.move(1, 1);
      await expect(controls).toHaveCSS('opacity', '1');
      await expect(mark).toHaveCSS('opacity', '0');
      await label.click();
      await page.mouse.move(1, 1);
      await expect(slide).toHaveAttribute('aria-current', 'page');
      await page.getByRole('button', { name: 'Insert', exact: true }).focus();
      await expect(controls).toHaveCSS('opacity', '1');
      await expect(mark).toHaveCSS('opacity', '0');
    });
  });
}

test('the course field leaves room beside its book and title', async ({
  page,
}) => {
  await page.goto('/');
  await openSample(page);
  const field = page.getByTestId('courses-selector');
  await expect(field).toHaveCSS('padding-left', '12px');
  const input = field.locator('input');
  await expect(input).toHaveValue('Network foundations');
  expect(await input.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  const title = await input.boundingBox();
  const icon = await field.locator('svg').first().boundingBox();
  expect(title && icon && title.x - icon.x - icon.width).toBeCloseTo(8);
});
