import { expect, Locator, Page, test } from './support/test';
import {
  chooseMoreTool,
  newProjectButton,
  openProjectMenu,
  openTutorial,
  showTool,
  tutorialButton,
} from '../screens';

async function launchSandbox(page: Page) {
  await page.goto('/');
  await openTutorial(page);
  // The save button replaces its spinner once Git has loaded the project.
  await expect(
    page.getByRole('button', { name: 'Save Files', exact: true }),
  ).toBeVisible({ timeout: 30_000 });
}

/** Opens Project Files with the folders of the sandbox showing. */
async function openFiles(page: Page) {
  await showTool(page, 'files');
  const tree = page.getByRole('tree');
  const project = tree.getByText('sandbox', { exact: true });
  const row = tree.getByRole('treeitem', { name: /^sandbox/ });
  await project.click();
  if ((await row.getAttribute('aria-expanded')) === 'false')
    await row.press('ArrowRight');
  await expect(tree.getByText('intro', { exact: true })).toBeVisible();
  return tree;
}

async function bounds(button: Locator) {
  const box = await button.boundingBox();
  if (!box) throw new Error('The button has no box.');
  return box;
}

/** Names the pairs of buttons whose boxes share any area. */
async function overlaps(buttons: Locator[]) {
  const boxes = await Promise.all(buttons.map(bounds));
  return boxes.flatMap((a, first) =>
    boxes.flatMap((b, second) =>
      second > first &&
      a.x < b.x + b.width &&
      b.x < a.x + a.width &&
      a.y < b.y + b.height &&
      b.y < a.y + a.height
        ? [`${first} and ${second}`]
        : [],
    ),
  );
}

/** Reads a colour of the current theme in the form that computed styles use. */
function themeColour(page: Page, name: string) {
  return page.evaluate((name) => {
    const sample = document.createElement('i');
    sample.style.color = `var(${name})`;
    document.body.append(sample);
    const colour = getComputedStyle(sample).color;
    sample.remove();
    return colour;
  }, name);
}

for (const touch of [false, true]) {
  test.describe(touch ? 'with touch' : 'with a mouse', () => {
    test.use({ hasTouch: touch, isMobile: touch });

    test('the course actions stay apart at narrow drawer widths', async ({
      page,
    }) => {
      await launchSandbox(page);
      expect(
        await page.evaluate(() => matchMedia('(pointer: coarse)').matches),
      ).toBe(touch);
      const actions = [
        'New',
        'Hide side panel',
        'create new lesson',
        'course options',
        'add slide',
        'lesson options',
      ].map((name) => page.getByRole('button', { name, exact: true }));
      const drawer = page.getByRole('region', { name: 'Course outline' });
      const course = drawer.getByRole('combobox', { name: 'Course Directory' });
      // The resizable panels round their shares to three significant digits.
      // At 1420 the mouse rail leaves 1362 pixels and the outline takes 18.9%.
      for (const [width, room] of [
        [1024, 258],
        [1420, touch ? 258 : 257],
        [1440, 258],
      ]) {
        await page.setViewportSize({ width, height: 1000 });
        await expect
          .poll(async () => Math.round((await bounds(drawer)).width))
          .toBe(room);
        expect(await overlaps([...actions, course])).toEqual([]);
        const row = await bounds(drawer);
        for (const action of actions) {
          const button = await bounds(action);
          expect(button.x).toBeGreaterThanOrEqual(row.x);
          expect(button.x + button.width).toBeLessThanOrEqual(
            row.x + row.width + 0.5,
          );
          // Only Hide side panel uses the compact button beside New.
          const size = touch ? 44 : action === actions[1] ? 28 : 40;
          expect(button.width).toBeGreaterThanOrEqual(size);
          expect(button.height).toBeGreaterThanOrEqual(size);
        }
        const [create, hide, options, selector] = await Promise.all(
          [actions[0], actions[1], actions[3], course].map(bounds),
        );
        expect(hide.y).toBeLessThan(create.y + create.height);
        expect(
          options.x - (selector.x + selector.width),
        ).toBeGreaterThanOrEqual(6);
        expect(hide.x - (create.x + create.width)).toBeGreaterThanOrEqual(6);
      }
      await actions[0].click();
      await expect(
        page.getByRole('menuitem', { name: 'Course', exact: true }),
      ).toBeEnabled();
      await page.keyboard.press('Escape');
      await actions[3].click();
      await expect(
        page.getByRole('menuitem', { name: 'Export' }),
      ).toBeEnabled();
    });

    test('the folder buttons stay inside their own rows', async ({ page }) => {
      await launchSandbox(page);
      const tree = await openFiles(page);
      const rows = tree.locator('.tree-node__branch');
      // The two sample courses and the expanded tutorial's lesson each have their own actions.
      await expect(rows).toHaveCount(3);
      for (const row of await rows.all()) {
        const outer = await bounds(row);
        const buttons = await row.getByRole('button').all();
        expect(buttons).toHaveLength(2);
        expect(await overlaps(buttons)).toEqual([]);
        for (const button of buttons) {
          const inner = await bounds(button);
          expect(inner.y).toBeGreaterThanOrEqual(outer.y);
          expect(inner.y + inner.height).toBeLessThanOrEqual(
            outer.y + outer.height,
          );
          expect(inner.width).toBeGreaterThanOrEqual(touch ? 44 : 24);
          expect(inner.height).toBeGreaterThanOrEqual(touch ? 44 : 24);
        }
        if (!touch) expect(outer.height).toBe(40);
      }
    });
  });
}

for (const mode of ['light', 'dark'] as const) {
  test.describe(`on a ${mode} device`, () => {
    test.use({ colorScheme: mode });

    test('Project Files shows the row under the pointer, the selected row and the focused row', async ({
      page,
    }) => {
      await launchSandbox(page);
      const tree = await openFiles(page);
      const project = tree
        .locator('.tree-node__branch')
        .filter({ hasText: /^sandbox$/ });
      const file = tree.locator('.tree-node__leaf').first();
      const lesson = tree
        .locator('.tree-node__branch')
        .filter({ hasText: /^intro$/ });

      await lesson.hover();
      await expect(lesson).toHaveCSS(
        'background-color',
        await themeColour(page, '--rc-tint'),
      );
      await expect(project).toHaveCSS(
        'background-color',
        await themeColour(page, '--rc-selected'),
      );

      const outline = `${await themeColour(page, '--rc-focus')} solid 2px`;
      for (const row of [file, lesson]) {
        await page.keyboard.press('ArrowDown');
        await expect(row).toHaveCSS('outline', outline);
      }
      await expect(file).not.toHaveCSS('outline', outline);
    });

    test('the list of the start screen has an edge', async ({ page }) => {
      await page.goto('/');
      const edge = `1px solid ${await themeColour(page, '--rc-divider')}`;
      const list = tutorialButton(page).locator(
        'xpath=ancestor::*[contains(@class, "MuiPaper-root")][1]',
      );
      await expect(list).toHaveCSS('border', edge);
    });

    test('the rows of the Git table have the line of its frame', async ({
      page,
    }) => {
      await launchSandbox(page);
      // An edit that is saved and not committed gives the table its rows.
      await chooseMoreTool(page, 'Edit Markdown');
      await page.locator('.cm-content').first().fill('# Changed slide');
      await page
        .getByRole('button', { name: 'Back to editor', exact: true })
        .click();
      await page
        .getByRole('button', { name: 'Save Files', exact: true })
        .click();
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('checkbox').uncheck();
      await dialog.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(dialog).toBeHidden();
      await showTool(page, 'git');
      const table = page.getByRole('table');
      await expect(table.getByRole('button').first()).toBeVisible();
      const line = `1px solid ${await themeColour(page, '--rc-divider')}`;

      await expect(table.getByRole('columnheader').first()).toHaveCSS(
        'border-bottom',
        line,
      );
      const rows = table.locator('tbody tr');
      expect(await rows.count()).toBeGreaterThan(1);
      await expect(rows.first().getByRole('cell').first()).toHaveCSS(
        'border-bottom',
        line,
      );
    });

    test('the block type menu uses the menu surface', async ({ page }) => {
      await launchSandbox(page);
      await page.getByRole('combobox', { name: 'Block type' }).click();
      const menu = page.getByRole('listbox');
      await expect
        .soft(menu)
        .toHaveCSS('background-color', await themeColour(page, '--rc-field'));
      await expect.soft(menu).toHaveCSS('width', '264px');
      await expect(menu).toHaveCSS('scrollbar-width', 'thin');
      await expect(menu).toHaveCSS(
        'scrollbar-color',
        `${await themeColour(page, '--rc-divider')} rgba(0, 0, 0, 0)`,
      );
      await expect
        .soft(menu.getByRole('option', { name: 'Quote', exact: true }))
        .toHaveCSS('color', await themeColour(page, '--rc-text'));
    });

    test('a menu and a dialog take the colours of the mode', async ({
      page,
    }) => {
      await launchSandbox(page);
      const action = (part: Locator) =>
        part.evaluate((element) =>
          getComputedStyle(element).getPropertyValue('--rc-action'),
        );
      const expected = { light: '#240E29', dark: '#BDE6EB' }[mode];

      await openProjectMenu(page);
      const menu = page.getByRole('menu');
      await expect(menu).toBeVisible();
      expect(await action(menu)).toBe(expected);

      await menu.getByRole('menuitem', { name: 'Project settings' }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      expect(await action(dialog)).toBe(expected);
    });
  });
}

test('start actions keep their header icons and keyboard outline', async ({
  page,
}) => {
  await page.goto('/');
  const create = newProjectButton(page);
  await create.focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(create).toBeFocused();
  await expect.soft(create).toHaveCSS('outline-width', '3px');
  await expect.soft(create).toHaveCSS('line-height', '18.9px');
  await expect
    .soft(
      page
        .getByRole('button', { name: 'Settings', exact: true })
        .locator('svg'),
    )
    .toHaveCSS('width', '18px');
});

test('the project and formatting menus use the same surface', async ({
  page,
}) => {
  await launchSandbox(page);
  await openProjectMenu(page);
  const project = page.getByRole('menu').locator('..');
  await expect.soft(project).toHaveCSS('width', '264px');
  await expect.soft(project).toHaveCSS('border-radius', '12px');
  await page.keyboard.press('Escape');
  await page
    .getByRole('button', { name: 'More formatting and Markdown' })
    .click();
  const more = page.getByRole('dialog', { name: 'More slide tools' });
  // A fast click on Edit Markdown must land where the button first appeared.
  const moving = await more.evaluate((menu) =>
    menu
      .getAnimations()
      .some(
        (animation) =>
          animation instanceof CSSTransition &&
          animation.transitionProperty === 'transform',
      ),
  );
  expect(moving).toBe(false);
  await expect.soft(more).toHaveCSS('width', '264px');
  await expect.soft(more).toHaveCSS('border-radius', '12px');
});

test('Insert keeps the search field visible while the choices scroll', async ({
  page,
}) => {
  await launchSandbox(page);
  await page.getByRole('button', { name: 'Insert', exact: true }).click();
  const popup = page.getByRole('dialog', { name: 'Search blocks' });
  await expect.soft(popup).toHaveCSS('width', '342px');
  await expect.soft(popup).toHaveCSS('height', '430px');
  const field = popup.getByRole('combobox');
  await field.press('ArrowUp');
  await expect(field).toBeInViewport();
  await expect(popup.getByRole('option').last()).toBeInViewport();
});

test('the writing shortcuts show individual keys in the dark dialog', async ({
  page,
}) => {
  await launchSandbox(page);
  const dark = page.getByRole('button', { name: 'Use dark theme' });
  if (await dark.isVisible()) await dark.click();
  await page
    .getByRole('button', { name: 'Keyboard shortcuts', exact: true })
    .click();
  const dialog = page.getByRole('dialog', { name: 'Writing shortcuts' });
  const keys = dialog.locator('kbd').first();
  await expect
    .soft(dialog)
    .toHaveCSS('background-color', await themeColour(page, '--rc-field'));
  await expect.soft(keys).toHaveCSS('font-size', '12px');
  await expect
    .soft(keys)
    .toHaveCSS('background-color', await themeColour(page, '--rc-subtle'));
});

test('the narrow Properties drawer dims the slide like a dialog', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 940 });
  await launchSandbox(page);
  const properties = page.getByRole('button', {
    name: 'Properties',
    exact: true,
  });
  await expect.soft(properties).toHaveCSS('font-weight', '500');
  await properties.hover();
  await expect(properties).toHaveCSS(
    'color',
    await themeColour(page, '--rc-link'),
  );
  await properties.click();
  const tray = page.getByRole('dialog', { name: 'Properties' });
  await expect(tray.locator('..').locator('.MuiBackdrop-root')).toHaveCSS(
    'background-color',
    'rgba(11, 22, 44, 0.36)',
  );
});
