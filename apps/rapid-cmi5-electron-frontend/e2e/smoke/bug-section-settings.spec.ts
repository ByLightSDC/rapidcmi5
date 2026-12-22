import { expect, Page, test } from '@playwright/test';

const blocks = [
  {
    name: 'tabs',
    section: 'tabContent',
    settings: 'Edit Tabs Settings',
    id: 'plan',
    className: 'wide',
  },
  {
    name: 'steps',
    section: 'stepContent',
    settings: 'Edit Steps Settings',
    id: 'route',
    className: 'tall',
  },
  {
    name: 'accordion',
    section: 'accordionContent',
    settings: 'Edit Sections',
    id: 'faq',
    className: 'narrow',
  },
];

const style = 'margin: 4px';

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true });
}

function editor(page: Page) {
  return page.getByRole('textbox', { name: 'editable markdown' });
}

async function save(page: Page) {
  await button(page, 'Save Files').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox').check();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(button(page, 'Save Files')).toBeDisabled();
}

// The picker returns a real folder confined to this test's browser context.
async function createProject(page: Page) {
  await page.clock.install();
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showDirectoryPicker', {
      value: async () =>
        (await navigator.storage.getDirectory()).getDirectoryHandle('work', {
          create: true,
        }),
    });
  });
  await page.goto('/');
  const dialog = page.getByRole('dialog');
  await page.getByTestId('create-repo-button').click();
  await page.getByTestId('field-repoDirName').fill('visits');
  await page.getByTestId('field-repoBranch').fill('main');
  await dialog.getByTestId('view-expand').click();
  await page.getByTestId('field-authorName').fill('Smoke Author');
  await page.getByTestId('field-authorEmail').fill('author@example.com');
  await dialog.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await button(page, 'create new course').click();
  await page.getByTestId('field-courseName').fill('Tours');
  await page.getByTestId('field-courseId').fill('https://example.com/tours');
  await dialog.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await expect(editor(page)).toBeVisible();
}

async function openSlide(page: Page, text: string) {
  await createProject(page);
  await button(page, 'Edit Markdown').click();
  const source = page.locator('.cm-content').first();
  await source.fill(text);
  await expect(source.locator('.cm-line')).toHaveText(text.split('\n'));
  await page.clock.fastForward(1_500);
  await expect(button(page, 'Save Files')).toBeEnabled();
  await button(page, 'Edit Rich Text').click();
  await expect(editor(page)).toContainText('After');
}

function readSlide(page: Page) {
  return page.evaluate(async () => {
    let folder = await navigator.storage.getDirectory();
    for (const name of ['work', 'visits', 'tours', 'introduction']) {
      folder = await folder.getDirectoryHandle(name);
    }
    return (await (await folder.getFileHandle('slide-1.md')).getFile()).text();
  });
}

function blockMarkdown(block: (typeof blocks)[number]) {
  return [
    `::::${block.name}{#${block.id} .${block.className} style="${style}"}`,
    `:::${block.section}{title="${block.name} title"}`,
    `${block.name} body`,
    ':::',
    '::::',
  ].join('\n');
}

const allBlocks = blocks.map(blockMarkdown).join('\n\n');
const topLevel = `Before\n\n${allBlocks}\n\nAfter`;
const inGrid = `Before\n\n::::::gridContainer\n:::::grid\n${allBlocks}\n:::::\n::::::\n\nAfter`;

function blockElement(page: Page, block: (typeof blocks)[number]) {
  return page
    .locator('[data-lexical-decorator="true"]')
    .filter({ has: page.getByRole('button', { name: block.settings }) })
    .last();
}

// Returns the attribute list written on the opening line of a block.
function opening(saved: string, name: string) {
  const line = saved
    .split('\n')
    .find((text) => new RegExp(`^:{3,}${name}(\\{.*\\})?$`).test(text));
  if (line === undefined) throw new Error(`No ${name} block in the slide.`);
  return line.slice(line.indexOf(name) + name.length);
}

function attribute(attributes: string, name: string) {
  return new RegExp(`\\b${name}="([^"]*)"`).exec(attributes)?.[1];
}

// Reads the ID, classes and style in either the short or the long form.
function authored(attributes: string) {
  const classes = [...attributes.matchAll(/[{\s]\.([\w-]+)/g)].map(
    (match) => match[1],
  );
  const longClass = attribute(attributes, 'class');
  if (longClass) classes.push(...longClass.split(/\s+/).filter(Boolean));
  return {
    id: /[{\s]#([\w-]+)/.exec(attributes)?.[1] ?? attribute(attributes, 'id'),
    classes,
    style: attribute(attributes, 'style'),
  };
}

const authoredSettings = blocks.map((block) => ({
  id: block.id,
  classes: [block.className],
  style,
}));

// Every section keeps its body, so a lost block or section fails the setup.
function expectBodies(saved: string) {
  for (const block of blocks) {
    expect(saved).toContain(`${block.name} body`);
  }
}

async function chooseWidth(page: Page, block: (typeof blocks)[number]) {
  const element = blockElement(page, block);
  await element.hover();
  await element.getByRole('button', { name: 'Block Appearance' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'M', exact: true }).click();
  await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(dialog).toBeHidden();
  // The block shows the new width even when the slide never receives it.
  await expect(
    element.locator('[data-block-override="true"]').first(),
  ).toBeVisible();
}

async function chooseBackground(page: Page, block: (typeof blocks)[number]) {
  const element = blockElement(page, block);
  await element.hover();
  await element.getByTestId('WidthFullIcon').click();
  const swatch = page.getByRole('button', { name: 'Pick #0076BA' });
  await swatch.click();
  await expect(swatch).toBeHidden();
  await expect(element.locator('[data-bgcolor="true"]').first()).toBeVisible();
}

async function renameSections(page: Page) {
  for (const block of blocks) {
    const element = blockElement(page, block);
    await element.hover();
    await element.getByRole('button', { name: block.settings }).click();
    const dialog = page.getByRole('dialog');
    const title = dialog.getByRole('textbox').first();
    await expect(title).toHaveValue(`${block.name} title`);
    await title.fill(`${block.name} renamed`);
    await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
    await expect(dialog).toBeHidden();
  }
}

// Typing outside the blocks gives Save something to write even when a nested change is lost.
async function typeAfterAndSave(page: Page) {
  await editor(page).getByText('After', { exact: true }).click();
  await page.keyboard.press('End');
  await page.keyboard.type(' typed');
  await expect(editor(page)).toContainText('After typed');
  await page.clock.fastForward(1_500);
  await save(page);
  const saved = await readSlide(page);
  expect(saved).toContain('After typed');
  expectBodies(saved);
  return saved;
}

test('block appearance keeps the authored ID, class and style', async ({
  page,
}) => {
  await openSlide(page, topLevel);
  for (const block of blocks) await chooseWidth(page, block);
  const saved = await typeAfterAndSave(page);
  const attributes = blocks.map((block) => opening(saved, block.name));
  expect(attributes.map((text) => attribute(text, 'contentWidth'))).toEqual([
    'medium',
    'medium',
    'medium',
  ]);
  expect(attributes.map(authored)).toEqual(authoredSettings);
});

test('renaming sections keeps the authored ID, class and style', async ({
  page,
}) => {
  await openSlide(page, topLevel);
  await renameSections(page);
  const saved = await typeAfterAndSave(page);
  for (const block of blocks) {
    expect(saved).toContain(`title="${block.name} renamed"`);
  }
  const settings = blocks.map((block) => authored(opening(saved, block.name)));

  // Renaming a section in its dialog removes the block's authored ID and class.
  test.fail(true, 'The section dialog drops the ID and class.');
  expect(settings).toEqual(authoredSettings);
});

test('width and background chosen for top level blocks are saved', async ({
  page,
}) => {
  await openSlide(page, topLevel);
  for (const block of blocks) {
    await chooseWidth(page, block);
    await chooseBackground(page, block);
  }
  const saved = await typeAfterAndSave(page);
  const attributes = blocks.map((block) => opening(saved, block.name));
  expect(attributes.map((text) => attribute(text, 'contentWidth'))).toEqual([
    'medium',
    'medium',
    'medium',
  ]);
  expect(attributes.map((text) => attribute(text, 'backgroundColor'))).toEqual([
    '#0076ba',
    '#0076ba',
    '#0076ba',
  ]);
});

test('width chosen for blocks inside a grid is saved', async ({ page }) => {
  await openSlide(page, inGrid);
  for (const block of blocks) await chooseWidth(page, block);
  const saved = await typeAfterAndSave(page);
  expect(saved).toContain('gridContainer');
  const widths = blocks.map((block) =>
    attribute(opening(saved, block.name), 'contentWidth'),
  );

  // A width chosen for a block inside a grid is not saved with the slide.
  test.fail(true, 'Nested width changes never reach the slide.');
  expect(widths).toEqual(['medium', 'medium', 'medium']);
});

test('background chosen for blocks inside a grid is saved', async ({
  page,
}) => {
  await openSlide(page, inGrid);
  for (const block of blocks) await chooseBackground(page, block);
  const saved = await typeAfterAndSave(page);
  expect(saved).toContain('gridContainer');
  const colors = blocks.map((block) =>
    attribute(opening(saved, block.name), 'backgroundColor'),
  );

  // A background chosen for a block inside a grid is not saved with the slide.
  test.fail(true, 'Nested background changes never reach the slide.');
  expect(colors).toEqual(['#0076ba', '#0076ba', '#0076ba']);
});

const layout = ':::layout\nInside one\n\nInside two\n:::';

async function clearLayout(page: Page, text: string) {
  await openSlide(page, text);
  await editor(page).getByText('Inside one', { exact: true }).click();
  await button(page, 'clear').click();
  // Clear Layout waits half a second before it moves the content out.
  await page.clock.fastForward(600);
  await expect(page.locator('[class*="layoutbox-ce-root"]')).toHaveCount(0);
  await page.clock.fastForward(1_500);
  await save(page);
  const saved = await readSlide(page);
  expect(saved).not.toContain(':::layout');
  for (const piece of ['Inside one', 'Inside two', 'After']) {
    expect(saved.split(piece)).toHaveLength(2);
  }
  return saved
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);
}

test('clearing a layout at the top of a slide keeps its paragraphs apart', async ({
  page,
}) => {
  const paragraphs = await clearLayout(page, `${layout}\n\nAfter`);
  expect(paragraphs).toEqual(['Inside one', 'Inside two', 'After']);
});

test('clearing a layout after a paragraph keeps its paragraphs apart', async ({
  page,
}) => {
  const paragraphs = await clearLayout(page, `Before\n\n${layout}\n\nAfter`);

  // Clearing a layout merges its first paragraph into the paragraph above it.
  test.fail(
    true,
    'Clear Layout joins the first paragraph to the previous one.',
  );
  expect(paragraphs).toEqual(['Before', 'Inside one', 'Inside two', 'After']);
});
