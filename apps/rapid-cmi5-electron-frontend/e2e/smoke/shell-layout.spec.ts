import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, Locator, Page, test } from '@playwright/test';

const brandFont = resolve(
  __dirname,
  '../../../../assets/brand/fonts/Inter-400.woff2',
);

async function launchSandbox(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Launch Sandbox' }).click();
  // The save button replaces its spinner once Git has loaded the project.
  await expect(
    page.getByRole('button', { name: 'Save Files', exact: true }),
  ).toBeVisible({ timeout: 30_000 });
}

/** Opens Project Files with the folders of the sandbox showing. */
async function openFiles(page: Page) {
  await page.getByRole('button', { name: 'select-files' }).click();
  const tree = page.getByRole('tree');
  await tree.getByText('sandbox', { exact: true }).click();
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

// The fallback is one of the widest fonts a system has. The brand font gets a
// name of its own, so that an installed copy cannot stand in for the file.
const hintFonts = {
  fallback: '"DejaVu Sans", sans-serif',
  brand: '"Brand font of the hint check"',
};

/** Loads the brand font from its file under the name that only this check uses. */
async function loadBrandFont(page: Page) {
  await page.evaluate(
    async ({ family, data }) => {
      const font = new FontFace(family, `url(data:font/woff2;base64,${data})`);
      document.fonts.add(await font.load());
    },
    {
      family: hintFonts.brand,
      data: readFileSync(brandFont).toString('base64'),
    },
  );
}

/**
 * Draws a field in one font and reads its hint. The room is what the field leaves
 * beside the hint. It is negative when the hint is cut.
 */
function readHint(field: Locator, family: string) {
  return field.evaluate((input, family) => {
    if (!(input instanceof HTMLInputElement)) {
      throw new Error('The field is not an input.');
    }
    input.style.fontFamily = family;
    const { paddingLeft, paddingRight } = getComputedStyle(input);
    const hint = getComputedStyle(input, '::placeholder');
    const context = document.createElement('canvas').getContext('2d');
    if (!context) throw new Error('The browser gives no canvas.');
    context.font = `${hint.fontWeight} ${hint.fontSize} ${hint.fontFamily}`;
    return {
      text: input.placeholder,
      family: hint.fontFamily,
      size: hint.fontSize,
      room:
        input.clientWidth -
        parseFloat(paddingLeft) -
        parseFloat(paddingRight) -
        context.measureText(input.placeholder).width,
    };
  }, family);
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
        'create new course',
        'create new lesson',
        'publish course',
        'course options',
      ].map((name) => page.getByRole('button', { name, exact: true }));
      const drawer = actions[0].locator(
        'xpath=ancestor::*[contains(@class, "MuiGrid2-container")]',
      );

      // The drawer takes a share of the window, so these window widths leave
      // the actions 338 pixels and the 345 pixels of the usual window.
      for (const [width, room] of [
        [1412, 338],
        [1440, 345],
      ]) {
        await page.setViewportSize({ width, height: 1000 });
        await expect
          .poll(async () => Math.floor((await bounds(drawer)).width))
          .toBe(room);
        expect(await overlaps(actions)).toEqual([]);
        for (const action of actions) {
          const { x, width, height } = await bounds(action);
          const row = await bounds(drawer);
          expect(x + width).toBeLessThanOrEqual(row.x + row.width + 0.5);
          if (touch) {
            expect(width).toBeGreaterThanOrEqual(44);
            expect(height).toBeGreaterThanOrEqual(44);
          }
        }
      }

      // The usual window keeps the actions on one line for a mouse.
      const [first, second] = await Promise.all(
        actions.slice(0, 2).map(bounds),
      );
      if (!touch) expect(second.y).toBeLessThan(first.y + first.height);

      // The round button stands clear of the list and of the next button.
      const list = await bounds(
        drawer.locator('.MuiOutlinedInput-root').first(),
      );
      expect(first.x - (list.x + list.width)).toBeGreaterThanOrEqual(6);
      if (!touch) {
        expect(second.x - (first.x + first.width)).toBeGreaterThanOrEqual(6);
      }
      expect(first.width).toBeGreaterThanOrEqual(24);
      expect(first.height).toBeGreaterThanOrEqual(24);
    });

    test('the folder buttons stay inside their own rows', async ({ page }) => {
      await launchSandbox(page);
      const tree = await openFiles(page);
      const rows = tree.locator('.tree-node__branch');
      await expect(rows).toHaveCount(2);
      // The two folders are not neighbours here, so each row is checked for
      // itself: a button inside its row cannot reach a button of the next.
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
        if (!touch) expect(outer.height).toBe(24);
      }
    });
  });
}

for (const mode of ['light', 'dark'] as const) {
  for (const touch of [false, true]) {
    test.describe(`on a ${mode} device with ${touch ? 'touch' : 'a mouse'}`, () => {
      test.use({ colorScheme: mode, hasTouch: touch, isMobile: touch });

      test('the password field of a new project shows its whole hint', async ({
        page,
      }) => {
        await page.goto('/');
        await loadBrandFont(page);
        await page.getByTestId('create-repo-button').click();
        const dialog = page.getByRole('dialog');
        await dialog.getByTestId('view-expand').click();
        const password = dialog.getByTestId('field-repoPassword');
        const userName = dialog.getByTestId('field-repoUsername');

        // At 600 pixels the two fields stand side by side in the narrowest
        // dialog, so the password field has the least room there.
        for (const width of [600, 1440]) {
          await page.setViewportSize({ width, height: 900 });
          await expect
            .poll(
              async () =>
                (await bounds(password)).y - (await bounds(userName)).y,
            )
            .toBe(0);
          for (const family of Object.values(hintFonts)) {
            const { room, ...hint } = await readHint(password, family);
            expect(hint).toEqual({
              text: 'Access token',
              family,
              size: '16px',
            });
            expect(room).toBeGreaterThanOrEqual(0);
          }
        }

        const corners = (field: Locator) =>
          field.evaluate((element) => {
            const box = element.closest('.MuiOutlinedInput-root');
            return box && getComputedStyle(box).borderRadius;
          });
        expect(await corners(password)).toBe(await corners(userName));
      });
    });
  }

  test.describe(`on a ${mode} device`, () => {
    test.use({ colorScheme: mode });

    test('Project Files shows the row under the pointer, the selected row and the focused row', async ({
      page,
    }) => {
      await launchSandbox(page);
      const tree = await openFiles(page);
      const project = tree.locator('.tree-node__branch').first();
      const file = tree.locator('.tree-node__leaf').first();
      const lesson = tree.locator('.tree-node__branch').last();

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

    test('the cards of the Projects page have an edge', async ({ page }) => {
      await page.goto('/');
      const edge = `1px solid ${await themeColour(page, '--rc-divider')}`;
      for (const name of [
        'Production Mode',
        'Sandbox Mode',
        'Recent Projects',
      ]) {
        const card = page
          .getByRole('heading', { name, exact: true })
          .locator('xpath=ancestor::*[contains(@class, "MuiPaper-root")][1]');
        await expect(card).toHaveCSS('border', edge);
      }
    });

    test('the rows of the Git table have the line of its frame', async ({
      page,
    }) => {
      await launchSandbox(page);
      // An edit that is saved and not committed gives the table its rows.
      await page
        .getByRole('button', { name: 'Edit Markdown', exact: true })
        .click();
      await page.locator('.cm-content').first().fill('# Changed slide');
      await page
        .getByRole('button', { name: 'Edit Rich Text', exact: true })
        .click();
      await page
        .getByRole('button', { name: 'Save Files', exact: true })
        .click();
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('checkbox').uncheck();
      await dialog.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(dialog).toBeHidden();
      await page.getByRole('button', { name: 'select-git' }).click();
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

    test('a menu and a dialog take the colours of the mode', async ({
      page,
    }) => {
      await page.goto('/');
      const action = (part: Locator) =>
        part.evaluate((element) =>
          getComputedStyle(element).getPropertyValue('--rc-action'),
        );
      const expected = { light: '#240E29', dark: '#BDE6EB' }[mode];

      await page.getByRole('button', { name: 'User Settings' }).click();
      const menu = page.getByRole('menu');
      await expect(menu).toBeVisible();
      expect(await action(menu)).toBe(expected);

      await menu.getByRole('menuitem', { name: 'About RapidCMI5' }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      expect(await action(dialog)).toBe(expected);
    });
  });
}
