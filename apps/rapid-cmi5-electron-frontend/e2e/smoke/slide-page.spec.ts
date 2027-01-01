import { animated, slide } from './support/clearAnimation';
import { expect, test } from './support/test';
import { openCourse, richText, writeFiles } from './support/slides';
import {
  createFirstCourse,
  readProjectFile,
  openProject,
} from './support/project';
import { dump, load } from 'js-yaml';
import {
  lessonPreview,
  chooseMoreTool,
  openMoreTools,
  openSample,
  openTutorial,
  toolButton,
} from '../screens';

test('the slide uses the reading fonts and links to its sections', async ({
  page,
}) => {
  await page.goto('/');
  await openTutorial(page);
  const text = page.locator('.mdxeditor-root-contenteditable').first();
  await expect(text.locator('h1')).toHaveCSS('font-family', /^Manrope/);
  await expect(text.locator('p').first()).toHaveCSS('font-family', /^Inter/);
  await expect(page.locator('.slide-body > .slide-caption')).toHaveText(
    /^Slide 1\s*intro$/,
  );
  const contents = page.getByRole('navigation', { name: 'On this slide' });
  await expect(contents).toBeVisible();
  const target = text.getByRole('heading', { name: /Test in an LMS/ });
  const jump = contents.getByRole('button', { name: /Test in an LMS/ });
  await jump.focus();
  await page.keyboard.press('Enter');
  await expect(target).toBeInViewport();
  await expect(jump).toHaveAttribute('aria-current', 'location');
  await page.setViewportSize({ width: 1024, height: 900 });
  await expect(contents).toBeHidden();
  await expect(text.locator('h1')).toBeVisible();
});

test('slide navigation follows the text and More holds the slide actions', async ({
  page,
}) => {
  await openCourse(page, ['Intro', 'Outro']);
  const tools = page.getByRole('toolbar', { name: 'Slide tools' });
  const footer = page.getByRole('navigation', { name: 'Slide 1 of 2' });
  const previous = page.getByRole('button', {
    name: 'Previous Slide',
    exact: true,
  });
  const next = page.getByRole('button', { name: 'Next Slide', exact: true });
  await expect(footer).toBeVisible();
  await expect(previous).toBeDisabled();
  await expect(next).toBeEnabled();
  await expect(
    tools.getByRole('button', {
      name: /Slide$|Edit Markdown|Course Appearance/,
    }),
  ).toHaveCount(0);
  const line = richText(page);
  expect(
    await footer.evaluate((node) => node.closest('[contenteditable]') === null),
  ).toBe(true);
  expect((await footer.boundingBox())?.y).toBeGreaterThanOrEqual(
    await line.evaluate((node) => node.getBoundingClientRect().bottom),
  );
  await next.click();
  await expect(line).toHaveText('Outro');
  await expect(next).toBeDisabled();
  await previous.click();
  await expect(line).toHaveText('Intro');
  await openMoreTools(page);
  const menu = page.getByRole('dialog', { name: 'More slide tools' });
  for (const name of [
    'Add Slide',
    'Delete Slide',
    'Course Appearance',
    'Edit Markdown',
  ]) {
    await expect(menu.getByRole('button', { name, exact: true })).toBeEnabled();
  }
  await menu.getByRole('button', { name: 'Edit Markdown' }).click();
  await expect(page.locator('.cm-content')).toHaveText('Intro');
  await next.click();
  await expect(page.locator('.cm-content')).toHaveText('Outro');
});

test('Insert starts below its trigger and scrolls its choices independently', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 900 });
  await page.goto('/');
  await openTutorial(page);
  const insert = page.getByRole('button', { name: 'Insert', exact: true });
  const bottom = await insert.evaluate(
    (node) => node.getBoundingClientRect().bottom,
  );
  await insert.click();
  const menu = page.getByRole('dialog', { name: 'Search blocks' });
  const list = menu.getByRole('listbox');
  await expect(list).toBeVisible();
  await expect
    .poll(() => menu.evaluate((node) => node.getBoundingClientRect().top))
    .toBeGreaterThanOrEqual(Math.floor(bottom));
  expect(
    await list.evaluate((node) => node.scrollHeight > node.clientHeight),
  ).toBe(true);
  await page.keyboard.press('ArrowUp');
  await expect(menu.getByRole('option').last()).toBeInViewport();
  await expect(menu.getByRole('combobox')).toBeInViewport();
});

test('the compact block selector and single highlight control preserve a selection', async ({
  page,
}) => {
  await openCourse(page, ['Intro', 'Outro']);
  const row = page.getByRole('toolbar', { name: 'Slide tools' });
  const line = richText(page);
  await line.locator('p').first().click();
  const highlight = row.getByRole('button', { name: /Text Background Color/ });
  await expect(highlight).toHaveCount(1);
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  await highlight.click();
  await page
    .getByRole('button', { name: /^Pick #/ })
    .first()
    .click();
  await expect(line.locator('[style*="background-color"]')).toHaveText('Intro');
});

test('a narrow contents drawer keeps the text in place and returns focus after Escape', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 900 });
  await page.goto('/');
  await openTutorial(page);
  const toggle = page.getByRole('button', { name: 'On this slide' });
  const title = page.locator('.slide-body h1').first();
  await expect(title).toBeVisible();
  const start = await title.boundingBox();
  await toggle.click();
  const drawer = page.getByRole('dialog', { name: 'On this slide' });
  await expect(drawer).toBeVisible();
  await expect(drawer).toBeInViewport({ ratio: 1 });
  expect((await title.boundingBox())?.y).toBe(start?.y);
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await expect(toggle).toBeFocused();
  await toggle.press('Enter');
  await drawer.getByRole('button', { name: /Test in an LMS/ }).click();
  await expect(drawer).toBeHidden();
  await expect(
    page
      .locator('.slide-body')
      .getByRole('heading', { name: /Test in an LMS/ }),
  ).toBeInViewport();
});

test('the slide caption separates number and lesson with a muted dot', async ({
  page,
}) => {
  await page.goto('/');
  await openTutorial(page);
  const caption = page.locator('.slide-body > .slide-caption');
  const dot = caption.locator('[aria-hidden=true]');
  await expect(dot).toHaveCSS('width', '4px');
  await expect(dot).toHaveCSS('height', '4px');
});

test('the block selector has a spaced chevron and the highlight colour fits its icon', async ({
  page,
}) => {
  await openCourse(page, ['Intro', 'Outro']);
  await richText(page).locator('p').first().click();
  const row = page.getByRole('toolbar', { name: 'Slide tools' });
  const type = row.getByRole('combobox');
  await expect(type.locator('svg.lucide-chevron-down')).toBeVisible();
  await expect(type).toHaveCSS('height', '40px');
  const swatch = row
    .getByRole('button', { name: /Text Background Color/ })
    .locator('span[aria-hidden=true]');
  await expect(swatch).toHaveCount(0);
  await row.getByRole('button', { name: /Text Background Color/ }).click();
  await page
    .getByRole('button', { name: /^Pick #/ })
    .first()
    .click();
  await expect(swatch).toHaveCSS('outline-style', 'none');
  await expect(swatch).toHaveCSS('width', '20px');
  await type.click();
  await page.getByRole('option', { name: 'Heading 2', exact: true }).click();
  await expect(type).toHaveText('Heading 2');
});

test('the course paper and readable ink stay on the slide in Edit and Preview', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await createFirstCourse(page);
  const path = 'first/RC5.yaml';
  const course = load((await readProjectFile(page, path)) ?? '');
  if (!course || typeof course !== 'object')
    throw new Error('The course file is missing.');
  const courseTheme = {
    light: { palette: { background: { paper: '#111111' } } },
  };
  await writeFiles(page, {
    [path]: dump({ ...course, courseTheme }),
    'first/introduction/slide-1.md':
      '# Paper\n\nIntroduction.\n\nReadable text.',
  });
  await openProject(page);
  for (const preview of [false, true]) {
    if (preview)
      await page.getByRole('button', { name: 'Preview', exact: true }).click();
    const body = preview
      ? lessonPreview(page).locator('[data-reader-slide]')
      : page.locator('.slide-body');
    const heading = body.getByRole('heading', { name: 'Paper', exact: true });
    const text = body.getByText('Readable text.', { exact: true });
    await expect(heading).toBeVisible();
    await expect(body).toHaveCSS('background-color', 'rgb(17, 17, 17)');
    await expect(text).toHaveCSS('color', 'rgb(223, 222, 225)');
    await expect(heading).toHaveCSS('color', 'rgb(246, 245, 247)');
    await expect(body.getByText('Introduction.', { exact: true })).toHaveCSS(
      'font-size',
      '18.445px',
    );
    await expect(text).toHaveCSS('font-size', '17px');
    await expect(heading).toHaveCSS('font-size', '40px');
    await expect(page.locator('header').first()).not.toHaveCSS(
      'background-color',
      'rgb(17, 17, 17)',
    );
  }
});

test('an animated introduction keeps its size in Edit and Preview', async ({
  page,
}) => {
  await openCourse(page, [
    'First',
    slide(
      ['intro'],
      ['# Paper', animated('intro', 'Introduction.'), 'More text.'],
    ),
  ]);
  await page.getByRole('button', { name: 'Next Slide', exact: true }).click();
  for (const preview of [false, true]) {
    if (preview)
      await page.getByRole('button', { name: 'Preview', exact: true }).click();
    const body = preview
      ? lessonPreview(page).locator('[data-reader-slide]')
      : richText(page);
    await expect(body.getByText('Introduction.', { exact: true })).toHaveCSS(
      'font-size',
      '18.445px',
    );
    await expect(body.getByText('More text.', { exact: true })).toHaveCSS(
      'font-size',
      '17px',
    );
  }
});

test('the code frame keeps its language and copy control in Preview', async ({
  page,
}) => {
  await page.context().grantPermissions(['clipboard-write', 'clipboard-read']);
  await page.goto('/');
  await openTutorial(page);
  await chooseMoreTool(page, 'Edit Markdown');
  await page
    .locator('.cm-content')
    .first()
    .fill('# Request\n\n```text\nGET / HTTP/1.1\n```');
  await page
    .getByRole('button', { name: 'Back to editor', exact: true })
    .click();
  const frame = page.locator('.slide-body');
  const copy = frame.getByRole('button', { name: 'Copy code' });
  await expect(copy).toBeVisible();
  const sample = frame.locator('.cm-content');
  await expect(sample).toHaveText('GET / HTTP/1.1');
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  const reading = lessonPreview(page);
  await expect(reading.getByText('text', { exact: true })).toBeVisible();
  // The only slide has nothing to do, so it completes the lesson at once.
  await page.getByRole('button', { name: 'Keep reviewing' }).click();
  await reading.getByRole('button', { name: 'Copy code' }).click();
  await expect(reading.getByText('Copied', { exact: true })).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe('GET / HTTP/1.1');
  await expect(reading.locator('.cm-content')).toHaveAttribute(
    'contenteditable',
    'false',
  );
  await expect(reading.locator('.cm-foldGutter')).toBeHidden();
  await page
    .getByRole('button', { name: 'Back to editor', exact: true })
    .click();
  await expect(sample).toHaveAttribute('contenteditable', 'true');
  await expect(frame.locator('.cm-foldGutter')).toBeVisible();
  await expect(sample).toHaveText('GET / HTTP/1.1');
});

test('sample diagrams follow the theme and short tabs grow with their text', async ({
  page,
}) => {
  await page.goto('/');
  await openSample(page);
  const body = page.locator('.slide-body');
  const node = body
    .locator('[data-mermaid-status="rendered"] .node rect')
    .first();
  await expect(node).toHaveCSS('fill', 'rgb(233, 246, 246)');
  const tab = body
    .getByRole('tabpanel')
    .locator('[data-lexical-editor]')
    .first();
  await expect(tab).toBeVisible();
  await expect(tab).toHaveCSS('min-height', '40px');
  await expect(tab).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await page.getByRole('button', { name: 'Use dark theme' }).click();
  await expect(node).toHaveCSS('fill', 'rgb(36, 35, 42)');
});

test('diagram controls stay above every box with the contents open and on a phone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  await openSample(page);
  const boxes = page.locator(
    '.slide-body [data-mermaid-status="rendered"] .node',
  );
  await expect(boxes).toHaveCount(3);
  const toggle = page.getByRole('button', { name: 'On this slide' });
  if ((await toggle.getAttribute('aria-pressed')) === 'false')
    await toggle.click();
  await expect(
    page.getByRole('navigation', { name: 'On this slide' }),
  ).toBeVisible();
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const top = await boxes.evaluateAll((nodes) =>
      Math.min(...nodes.map((node) => node.getBoundingClientRect().top)),
    );
    for (const name of ['Edit diagram', 'Diagram settings']) {
      const control = page.getByRole('button', { name, exact: true });
      await expect(control).toBeVisible();
      expect
        .soft(
          await control.evaluate((node) => node.getBoundingClientRect().bottom),
        )
        .toBeLessThanOrEqual(top);
    }
  }
});

test('the first accordion section opens for the author without creating an edit', async ({
  page,
}) => {
  await page.goto('/');
  await openSample(page);
  await page
    .getByTestId('course-tree')
    .getByText('Requests and responses')
    .click();
  const first = page.getByRole('button', { name: '200 · OK', exact: true });
  await expect(first).toHaveAttribute('aria-expanded', 'true');
  const undo = page
    .getByRole('toolbar', { name: 'Slide tools' })
    .getByRole('button', { name: 'Undo', exact: true });
  await expect(undo).toBeDisabled();
  await first.click();
  await expect(first).toHaveAttribute('aria-expanded', 'false');
  await expect(undo).toBeDisabled();
  const title = page.locator('.slide-body h1').first();
  await title.click();
  await page.keyboard.press('End');
  await page.keyboard.type('!');
  await expect(title).toHaveText('Requests and responses!');
  await undo.click();
  await expect(title).toHaveText('Requests and responses');
  await expect(undo).toBeDisabled();
});

test.describe('table editing on a touch screen', () => {
  test.use({ hasTouch: true });
  test('shows insertion and style controls without a hover', async ({
    page,
  }) => {
    await page.goto('/');
    await openSample(page);
    await page
      .getByTestId('course-tree')
      .getByText('Choosing the next hop')
      .click();
    const table = page.locator('.slide-body table').first();
    await expect(table.locator('thead')).toHaveCSS('opacity', '1');
    await expect(table.locator('tfoot')).toHaveCSS('opacity', '1');
    const settings = page.getByRole('button', { name: 'Table settings' });
    await expect(settings.locator('xpath=ancestor::*[2]')).toHaveCSS(
      'opacity',
      '1',
    );
    await settings.tap();
    await expect(
      page.getByRole('menuitem', { name: 'Block properties' }),
    ).toBeVisible();
  });
});

test('routing tables share the same cell style in Edit and Preview', async ({
  page,
}) => {
  await page.goto('/');
  await openSample(page);
  await page
    .getByTestId('course-tree')
    .getByText('Choosing the next hop')
    .click();
  for (const preview of [false, true]) {
    if (preview)
      await page.getByRole('button', { name: 'Preview', exact: true }).click();
    const table = (preview ? lessonPreview(page) : page.locator('.slide-body'))
      .locator('table')
      .first();
    const header = table.getByRole('columnheader', { name: 'Destination' });
    await expect(header).toHaveCSS('padding', '12px 16px');
    await expect(header).toHaveCSS('font-weight', '600');
    await expect(header).toHaveCSS('background-color', 'rgb(242, 239, 237)');
    await expect(table.getByRole('cell', { name: 'Office network' })).toHaveCSS(
      'padding',
      '12px 16px',
    );
  }
});

test('Properties toggles from the toolbar and shares its place with contents', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await openTutorial(page);
  const tools = page.getByRole('toolbar', { name: 'Slide tools' });
  const properties = tools.getByRole('button', {
    name: 'Properties',
    exact: true,
  });
  const close = page.getByRole('button', { name: 'Close properties' });
  for (const width of [1440, 1024]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(properties).toHaveAttribute('aria-pressed', 'false');
    await expect
      .poll(() => tools.evaluate((el) => el.scrollWidth <= el.clientWidth))
      .toBe(true);
    await properties.click();
    await expect(close).toBeVisible();
    if (width === 1440) {
      await expect(properties).toHaveAttribute('aria-pressed', 'true');
      await properties.click();
      await expect(close).toBeHidden();
      await properties.click();
      await tools.getByRole('button', { name: 'On this slide' }).click();
      await expect(close).toBeHidden();
      await tools.getByRole('button', { name: 'On this slide' }).click();
    } else {
      await close.click();
    }
    await expect(close).toBeHidden();
    await expect(properties).toHaveAttribute('aria-pressed', 'false');
  }
});

for (const width of [1440, 1024]) {
  test(`block controls stay below the toolbar at ${width} pixels`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 600 });
    await page.goto('/');
    await openSample(page);
    const heading = page.locator('.slide-body h1').first();
    const plus = page.getByRole('button', { name: 'Insert after block' });
    const grip = page.getByTitle('Drag to reorder');
    const outline = toolButton(page, 'design');
    const scroll = page.locator('.mdxeditor-diff-source-wrapper').first();
    await expect(heading).toBeVisible();
    for (const expanded of [true, false]) {
      if ((await outline.getAttribute('aria-pressed')) !== String(expanded))
        await outline.click();
      await expect(outline).toHaveAttribute('aria-pressed', String(expanded));
      await heading.hover();
      await expect(plus).toBeVisible();
      await expect(grip).toBeVisible();
      const point = await heading.evaluate((el) => {
        const view = el.closest('.mdxeditor-diff-source-wrapper');
        if (!view) throw new Error('Missing slide viewport.');
        const { top } = view.getBoundingClientRect();
        const box = el.getBoundingClientRect();
        view.scrollTop += box.top - top + box.height / 2;
        return { x: box.left + box.width / 2, y: top + 5 };
      });
      await page.mouse.move(point.x, point.y);
      await expect(heading).toBeInViewport();
      await expect(plus).toBeHidden();
      await expect(grip).toBeHidden();
      await scroll.evaluate((el) => (el.scrollTop = 0));
      await heading.hover();
      await expect(plus).toBeVisible();
      await expect(grip).toBeVisible();
    }
  });
}

test('the plus keeps the keyboard when its block scrolls out of view', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 600 });
  await page.goto('/');
  await openSample(page);
  const heading = page.locator('.slide-body h1').first();
  const plus = page.getByRole('button', { name: 'Insert after block' });
  await heading.hover();
  await plus.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(plus).toBeFocused();
  const controls = plus.locator('..');
  await heading.hover();
  await page.mouse.wheel(0, 400);
  await expect(heading).not.toBeInViewport();
  await expect(controls).toHaveCSS('opacity', '0');
  await expect(plus).toBeFocused();
  await page.mouse.wheel(0, -400);
  await expect(controls).toHaveCSS('opacity', '1');
  await plus.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('long outline names take two lines and stay readable in delete questions', async ({
  page,
}) => {
  await createFirstCourse(page);
  const name = 'InternationalNetworkFoundations'.repeat(3);
  const button = (name: string) =>
    page.getByRole('button', { name, exact: true }).first();
  for (const [options, kind] of [
    ['lesson options', 'Lesson'],
    ['slide options for Slide 1', 'Slide'],
  ]) {
    await button(options).click();
    await page.getByText('Rename ' + kind, { exact: true }).click();
    const field = page.getByRole('textbox', { name: 'Name', exact: true });
    await field.fill(name + kind);
    await field.press('Enter');
    const label = page
      .locator('.outline-name')
      .filter({ hasText: name + kind });
    await expect(label).toHaveAttribute('title', name + kind);
    await expect(label).toHaveCSS('-webkit-line-clamp', '2');
    const row = label.locator('xpath=ancestor::*[@role="treeitem"][1]');
    await row.focus();
    // The tooltip of the options holds the name as well while it fades away.
    const fullName = page.getByRole('tooltip', {
      name: name + kind,
      exact: true,
    });
    await expect(fullName).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(fullName).toBeHidden();
  }
  await button('add slide').click();
  await button('slide options for ' + name + 'Slide').click();
  await page.getByText('Delete Slide', { exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText(name + 'Slide');
  expect(await dialog.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(
    true,
  );
});

test('the outline follows the selection while allowing manual scrolling', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await createFirstCourse(page);
  const button = (name: string) =>
    page.getByRole('button', { name, exact: true }).first();
  const outline = page.getByRole('navigation', { name: 'Lesson Navigation' });
  const selected = outline.locator('[aria-current="page"] > .outline-row');
  for (let i = 2; i <= 18; i++) {
    await button('add slide').click();
    await expect(selected.locator('.outline-name')).toHaveText('Slide ' + i);
  }
  await expect(selected).toBeInViewport({ ratio: 0.99 });
  await outline.evaluate((e) => (e.scrollTop = 0));
  await expect(selected).not.toBeInViewport();
  await button('Previous Slide').click();
  await expect(selected.locator('.outline-name')).toHaveText('Slide 17');
  await expect(selected).toBeInViewport({ ratio: 0.99 });
  await outline.evaluate((e) => (e.scrollTop = 0));
  await button('Next Slide').click();
  await expect(selected.locator('.outline-name')).toHaveText('Slide 18');
  await expect(selected).toBeInViewport({ ratio: 0.99 });
});
