import { expect, type Page, test } from './support/test';
import {
  lessonPreview,
  chooseMoreTool,
  openSample,
  openTutorial,
} from '../screens';
import { richText } from './support/slides';

const contents = (page: Page) =>
  page.getByRole('navigation', { name: 'On this slide' });

async function showSlide(page: Page, markdown: string) {
  await page.goto('/');
  await openTutorial(page);
  await chooseMoreTool(page, 'Edit Markdown');
  await page.locator('.cm-content').first().fill(markdown);
  await page
    .getByRole('button', { name: 'Back to editor', exact: true })
    .click();
  await expect(
    richText(page).getByRole('heading', { name: 'Practice' }),
  ).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page
    .locator('.mdxeditor-diff-source-wrapper')
    .evaluate((area) => (area.scrollTop = 0));
}

const callout = ':::tip{title="Remember"}\nSave a copy.\n:::';
const sections = Array.from(
  { length: 9 },
  (_, i) =>
    '## Section ' +
    (i + 1) +
    '\n\n' +
    'Read this section carefully. '.repeat(28),
).join('\n\n');

test('the whole width of each heading link is clear of block controls', async ({
  page,
}) => {
  await showSlide(
    page,
    ['# Practice', 'Introduction', callout, sections].join('\n\n'),
  );
  const links = contents(page).getByRole('button');
  await expect(links).toHaveCount(9);
  const settings = richText(page).getByRole('button', {
    name: 'Callout settings',
  });
  await expect(settings).toBeInViewport();
  const title = richText(page).getByText('Remember', { exact: true });
  await expect(title).toHaveCSS('font-family', /^Inter/);
  const edge = await richText(page).locator('.MuiAccordion-root').boundingBox();
  const tools = await settings.boundingBox();
  if (!edge || !tools) throw new Error('The callout is missing.');
  expect(tools.x + tools.width).toBeLessThan(edge.x + edge.width);
  await expect
    .poll(() =>
      links.evaluateAll((buttons) =>
        buttons.every((button) => {
          const rect = button.getBoundingClientRect();
          for (let x = Math.ceil(rect.left); x < Math.floor(rect.right); x++) {
            for (const y of [
              rect.top + 2,
              rect.top + rect.height / 2,
              rect.bottom - 2,
            ]) {
              if (!button.contains(document.elementFromPoint(x, y)))
                return false;
            }
          }
          return true;
        }),
      ),
    )
    .toBe(true);
});

test('a jump closes narrow contents before focusing the chosen heading', async ({
  page,
}) => {
  await showSlide(page, '# Practice\n\n' + sections);
  await page.getByRole('separator', { name: 'Resize side panel' }).press('End');
  await expect(contents(page)).toBeHidden();
  await page.getByRole('button', { name: 'On this slide' }).click();
  await expect(
    page.getByRole('dialog', { name: 'On this slide' }),
  ).toBeVisible();
  await contents(page)
    .getByRole('button', { name: 'Section 5' })
    .press('Enter');
  await expect(contents(page)).toBeHidden();
  const heading = richText(page).getByRole('heading', { name: 'Section 5' });
  await expect(richText(page)).toBeFocused();
  await expect
    .poll(() =>
      heading.evaluate((target) =>
        target.contains(window.getSelection()?.anchorNode ?? null),
      ),
    )
    .toBe(true);
  await expect
    .poll(() =>
      heading.evaluate((target) => {
        const area = target.closest('.mdxeditor-diff-source-wrapper');
        if (!area) return false;
        const gap =
          target.getBoundingClientRect().top - area.getBoundingClientRect().top;
        return (
          Math.abs(
            gap - parseFloat(getComputedStyle(target).scrollMarginTop),
          ) <= 1
        );
      }),
    )
    .toBe(true);
});

test('top level blocks follow the text width unless given a width of their own', async ({
  page,
}) => {
  await showSlide(
    page,
    [
      '# Practice',
      'Introduction',
      callout,
      '| Heading |\n| --- |\n| Content |',
      '```text\nExample\n```',
      '![Map](./map.png)',
      ':::quiz\n```json\n{"title":"Quick check","questions":[],"passingScore":70,"cmi5QuizId":"sample"}\n```\n:::',
      ':::tip{title="Own" contentWidth="small"}\nSpecial.\n:::',
      '<img alt="Full" data-content-width="none" src="./full.png" />',
    ].join('\n\n'),
  );
  const editor = richText(page);
  const blocks = editor.locator(
    ':scope > [data-lexical-decorator], :scope > p:has([data-lexical-decorator])',
  );
  await expect(blocks).toHaveCount(7);
  const ranges = await blocks.evaluateAll((elements) =>
    elements.map((element) => {
      const rect = element.getBoundingClientRect();
      return [rect.left, rect.right];
    }),
  );
  const bounds = await editor.locator('h1').first().boundingBox();
  if (!bounds) throw new Error('The slide title is missing.');
  expect(ranges.slice(0, 5)).toEqual(
    Array(5).fill([bounds.x, bounds.x + bounds.width]),
  );
  expect(ranges[5][0]).toBeLessThan(bounds.x);
  expect(ranges[6][0]).toBeLessThan(bounds.x);
});

test('steps keep their reading width, heading and navigation in Preview', async ({
  page,
}) => {
  await showSlide(
    page,
    '# Practice\n\n::::steps\n:::stepContent{title="First"}\nLook here.\n:::\n\n:::stepContent{title="Last"}\nWrite now.\n:::\n::::',
  );
  for (const editing of [true, false]) {
    const body = editing
      ? page.locator('.slide-body')
      : lessonPreview(page).getByRole('main');
    const step = body.locator('h3').filter({ hasText: 'First' });
    const title = body.getByRole('heading', { name: 'Practice', level: 1 });
    await expect(step).toHaveCSS('font-size', '20px');
    await expect(step).toHaveCSS('margin-top', '0px');
    await expect(step).toHaveCSS('text-align', 'start');
    const pageBox = await title.boundingBox();
    const stepBox = await step.boundingBox();
    const bodyBox = await body
      .getByText('Look here.', { exact: true })
      .boundingBox();
    const next = body.getByTestId('next-step');
    const buttonBox = await next.boundingBox();
    if (!pageBox || !stepBox || !bodyBox || !buttonBox)
      throw new Error('Step content is missing.');
    expect(bodyBox.x).toBeCloseTo(stepBox.x, 0);
    expect(stepBox.x - pageBox.x).toBeLessThan(24);
    expect(bodyBox.y - stepBox.y - stepBox.height).toBeLessThan(24);
    expect(buttonBox.y).toBeGreaterThan(bodyBox.y);
    await expect(
      page.getByRole('progressbar', { name: 'Step progress' }),
    ).toHaveAttribute('aria-valuenow', '50');
    if (editing) {
      await page.getByRole('button', { name: 'Preview', exact: true }).click();
      await expect(
        page.getByRole('button', { name: 'Rename step' }),
      ).toBeHidden();
    } else {
      await next.press('Enter');
      await expect(body.getByText('Write now.', { exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Start again' }).press('Enter');
      await expect(step).toBeVisible();
    }
  }
});

test('layout boxes give a row to steps and callouts and still tile nested boxes', async ({
  page,
}) => {
  await showSlide(
    page,
    [
      '# Practice',
      '::::::layout',
      ':::layout{width="120px"}\nFirst tile\n:::',
      ':::layout{width="120px"}\nSecond tile\n:::',
      callout,
      '::::steps\n:::stepContent{title="Read"}\nOpen the file.\n:::\n\n:::stepContent{title="Try"}\nRun it.\n:::\n::::',
      '::::::',
    ].join('\n\n'),
  );
  const text = richText(page);
  const box = (name: string) =>
    text.getByText(name, { exact: true }).boundingBox();
  const first = await box('First tile');
  const second = await box('Second tile');
  if (!first || !second) throw new Error('The nested boxes are missing.');
  expect(second.y).toBeCloseTo(first.y, 0);
  expect(second.x).toBeGreaterThan(first.x);
  const rows = text.locator('[data-rc-fill-row]');
  await expect(rows).toHaveCount(2);
  const width = await text.locator('h1').evaluate((el) => el.clientWidth);
  expect(
    await rows.evaluateAll((els) => els.map((el) => el.clientWidth)),
  ).toEqual([width, width]);
  await text.getByText('Save a copy.', { exact: true }).click();
  await text.getByText('Open the file.', { exact: true }).click();
  // The box places its own texts, not the parts of a block.
  const button = text.getByRole('button', { name: 'Step 2', exact: true });
  const circle = await button.boundingBox();
  const number = await button.getByText('2', { exact: true }).boundingBox();
  if (!circle || !number) throw new Error('The step number is missing.');
  expect(number.x + number.width / 2).toBeCloseTo(
    circle.x + circle.width / 2,
    0,
  );
});

test('the tab label and editable title use the compact text styles', async ({
  page,
}) => {
  await showSlide(
    page,
    '# Practice\n\n::::tabs\n:::tabContent{title="First"}\nText\n:::\n::::',
  );
  const tab = richText(page).getByRole('tab', { name: 'First' });
  await expect(tab).toHaveCSS('height', '40px');
  await expect(tab).toHaveCSS('font-size', '13.5px');
  await expect(
    richText(page).getByRole('heading', { name: 'Tabs', exact: true }),
  ).toHaveCount(0);
  const settings = richText(page).getByRole('button', {
    name: 'Tabs settings',
  });
  const row = await tab.boundingBox();
  const actions = await settings.boundingBox();
  expect(actions && row && Math.abs(actions.y - row.y)).toBeLessThan(8);
  const title = richText(page).getByRole('button', { name: 'Rename tab' });
  await expect(title).toHaveCSS('font-family', /^Inter/);
  await expect(title).toHaveCSS('font-size', '16px');
});

test('opening a slide with nested fields leaves Undo empty', async ({
  page,
}) => {
  await page.goto('/');
  await openSample(page);
  await expect(richText(page).getByRole('tab').first()).toBeVisible();
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  await expect(undo).toBeDisabled();
  const title = richText(page).locator('h1').first();
  const original = await title.innerText();
  await title.click();
  await page.keyboard.press('End');
  await page.keyboard.type('!');
  await undo.click();
  await expect(title).toHaveText(original);
  await expect(undo).toBeDisabled();
  const lesson = page.locator('.outline-lesson .outline-name').last();
  await expect(lesson).toHaveAttribute('title', await lesson.innerText());
  // A long name ends with an ellipsis on its second line.
  await expect(lesson).toHaveCSS('-webkit-line-clamp', '2');
  await expect(lesson).toHaveCSS('overflow', 'hidden');
});
