import { getContrastRatio } from '@mui/material/styles';
import { openSlide, test, button, saved } from './support/clearAnimation';
import { expect } from './support/test';
import { chooseMoreTool } from '../screens';

test('code languages have names and keep their Markdown values', async ({
  page,
}) => {
  await openSlide(page, '```js\nfirst\n```\n\nOutro');
  const picker = page.getByRole('combobox', { name: 'Code language' });
  await expect(picker).toHaveValue('JavaScript');
  await picker.click();
  await expect(
    page.getByRole('option', { name: 'TypeScript', exact: true }),
  ).toBeVisible();
  await page.getByRole('option', { name: 'Python', exact: true }).click();
  await expect(picker).toHaveValue('Python');
  await chooseMoreTool(page, 'Edit Markdown');
  await expect(page.locator('.cm-content:visible').last()).toContainText(
    '```py',
  );
});
test('a diagram error points to the source before offering details', async ({
  page,
}) => {
  await openSlide(page, '```mermaid\ngraph TD\nA-->B\n```\n\nOutro');
  await button(page, 'Edit diagram').click();
  const dialog = page.getByRole('dialog');
  // The dialog grows when the diagram arrives, which would move the details.
  await expect(
    dialog.getByRole('document').getByText('B', { exact: true }),
  ).toBeVisible();
  await dialog.locator('.cm-content').fill('graph TD\nA[Lake');
  const alert = dialog
    .getByRole('alert')
    .filter({ hasText: 'at or before line 2' });
  await expect(alert).toBeVisible();
  await expect(alert).toContainText('A[Lake');
  await expect(dialog.getByText(/DOUBLECIRCLEEND/)).not.toBeVisible();
  await dialog.getByText('Show details').click();
  await expect(dialog.getByText(/DOUBLECIRCLEEND/)).toBeVisible();
  await expect(button(page, 'Save anyway')).toBeEnabled();
});
test('code line numbers contrast with the code surface', async ({ page }) => {
  await openSlide(page, '```js\n\n```\n\n```js\nfirst\nsecond\n```\n\nOutro');
  const blocks = page.locator('.codeMirrorWrapper');
  await expect(blocks).toHaveCount(2);
  for (const block of await blocks.all()) {
    const text = await block
      .locator('.cm-lineNumbers')
      .evaluate((el) => getComputedStyle(el).color);
    const background = await block.evaluate(
      (el) => getComputedStyle(el).backgroundColor,
    );
    expect(getContrastRatio(text, background)).toBeGreaterThanOrEqual(4.5);
  }
});
test('a language search accepts file endings and fits a small window', async ({
  page,
}) => {
  await openSlide(page, '```\nfirst\n```\n\nOutro');
  const picker = page.getByRole('combobox', { name: 'Code language' });
  await expect(picker).toHaveValue('Plain text');
  await picker.hover();
  await expect(page.getByRole('tooltip')).toHaveText('Code language');
  for (const [width, height] of [
    [390, 844],
    [940, 360],
  ]) {
    await page.setViewportSize({ width, height });
    await picker.focus();
    await picker.press('ArrowDown');
    const list = page.getByRole('listbox');
    await expect(list).toBeInViewport({ ratio: 1 });
    expect((await list.boundingBox())?.height).toBeLessThanOrEqual(320);
    const names = await list.getByRole('option').allTextContents();
    expect(names.slice(0, 2)).toEqual(['Plain text', 'Mermaid diagram']);
    expect(names.filter((name) => name.startsWith('Python'))).toEqual([
      'Python',
    ]);
    await picker.press('Escape');
  }
  await picker.press('Control+a');
  await picker.pressSequentially('c++');
  await expect(
    page.getByRole('option', { name: 'C++', exact: true }),
  ).toBeVisible();
  await picker.fill('py');
  await expect(page.getByRole('option').first()).toHaveText('Python');
  await picker.fill('python');
  await picker.press('Enter');
  await expect(picker).toHaveValue('Python');
});

test('opening the language list keeps aliases and unknown fences intact', async ({
  page,
}) => {
  const source = ['yml', 'python', 'typescript', 'my-custom-lang']
    .map((key) => '```' + key + '\nline\n```')
    .join('\n\n');
  await openSlide(page, source + '\n\nOutro');
  const fields = page.getByRole('combobox', { name: 'Code language' });
  await expect(fields.first()).toHaveValue('YAML');
  await expect(fields.nth(1)).toHaveValue('Python');
  await expect(fields.nth(2)).toHaveValue('TypeScript');
  await fields.first().click();
  await page.getByRole('option', { name: 'YAML', exact: true }).click();
  await expect(fields.last()).toHaveValue('my-custom-lang');
  await fields.last().click();
  await fields.last().fill('python');
  await fields.last().press('Escape');
  await expect(fields.last()).toHaveValue('my-custom-lang');
  await chooseMoreTool(page, 'Edit Markdown');
  await expect(
    page.locator('.cm-content:visible').last().locator('.cm-line'),
  ).toHaveText((source + '\n\nOutro').split('\n'));
});
test('code and diagram views preserve spacing and alignment through Undo', async ({
  page,
}) => {
  const graph = '%% heading\ngraph LR\n  A --> B  \n\n  B --> C';
  const source = '```mermaid align=right\n' + graph + '\n```\n\nOutro';
  await openSlide(page, source);
  const diagram = button(page, 'Show as diagram');
  const settings = button(page, 'Diagram settings');
  await settings.click();
  await page
    .getByRole('menuitem', { name: 'Show as code' })
    .click({ timeout: 5000 });
  await expect(diagram).toBeVisible();
  await expect(
    page.getByRole('combobox', { name: 'Code language' }),
  ).toHaveValue('Plain text');
  await button(page, 'Undo').click();
  await expect(settings).toBeVisible();
  await button(page, 'Redo').click();
  await diagram.click();
  await expect(settings).toBeVisible();
  await button(page, 'Undo').click();
  await expect(diagram).toBeVisible();
  await button(page, 'Redo').click();
  await expect(settings).toBeVisible();
  await settings.click();
  await page.getByRole('menuitem', { name: 'Show as code' }).click();
  const asCode = source.replace('mermaid', 'text');
  expect((await saved(page)).body).toBe(asCode);
  await openSlide(page, asCode);
  await diagram.press('Enter');
  await expect(settings).toBeVisible();
  expect((await saved(page)).body).toBe(source);
});

test('the diagram button follows pasted and replaced code', async ({
  page,
}) => {
  await openSlide(page, '```\ngraphical()\n```\n\nOutro');
  const diagram = button(page, 'Show as diagram');
  const field = page.locator('.codeMirrorWrapper .cm-content');
  await expect(field).toBeVisible();
  await expect(diagram).toHaveCount(0);
  await field.click();
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.bringToFront();
  await page.evaluate(() =>
    navigator.clipboard.writeText(
      '---\ntitle: Lake\n---\n%% comment\nsequenceDiagram\nLake->>Hill: Hello',
    ),
  );
  await field.press('Control+a');
  await field.press('Control+v');
  await expect(diagram).toBeVisible();
  await field.fill('const diagram = "graph LR"');
  await expect(diagram).toHaveCount(0);
});

test('the first diagram edit in a tab has its own Undo step', async ({
  page,
}) => {
  await openSlide(
    page,
    'Intro\n\n::::tabs\n:::tabContent{title="Bay"}\n```mermaid align=left\ngraph LR\n  A --> B\n```\n:::\n::::\n\nOutro',
  );
  const settings = button(page, 'Diagram settings');
  const diagram = button(page, 'Show as diagram');
  await settings.click();
  await page.getByRole('menuitem', { name: 'Show as code' }).click();
  await expect(diagram).toBeVisible();
  await expect(button(page, 'Undo')).toBeEnabled();
  await button(page, 'Undo').click();
  await expect(settings).toBeVisible();
  await button(page, 'Redo').click();
  await diagram.click();
  await expect(settings).toBeVisible();
  await button(page, 'Undo').click();
  await expect(diagram).toBeVisible();
});

test('diagram errors count front matter and comments in the editor', async ({
  page,
}) => {
  await openSlide(page, '```mermaid\ngraph LR\nA-->B\n```\n\nOutro');
  await button(page, 'Edit diagram').click();
  const dialog = page.getByRole('dialog');
  const source = dialog.getByLabel('Mermaid source');
  await source.fill(
    '---\ntitle: Water\n---\n%% summary\ngraph TD\nA-->B\n%% next\nB[Lake',
  );
  // A second message follows when the first diagram was drawn in time.
  const alert = dialog
    .getByRole('alert')
    .filter({ hasText: 'at or before line 8' });
  await expect(alert).toBeVisible();
  await expect(alert.locator('pre:visible')).toContainText('A-->BB[Lake');
});

test('the language tooltip stays out of the open menu', async ({ page }) => {
  await openSlide(page, '```js\nfirst\n```\n\nOutro');
  const picker = page.getByRole('combobox', { name: 'Code language' });
  await picker.hover();
  const tooltip = page.getByRole('tooltip', { name: 'Code language' });
  await expect(tooltip).toBeVisible();
  await picker.click();
  await expect(page.getByRole('listbox')).toBeVisible();
  await expect(tooltip).toBeHidden();
});

test('the focused language field can undo and redo a choice', async ({
  page,
}) => {
  await openSlide(page, '```js\nfirst\n```\n\nOutro');
  const picker = page.getByRole('combobox', { name: 'Code language' });
  await picker.click();
  await picker.fill('python');
  await picker.press('Enter');
  await expect(picker).toHaveValue('Python');
  await expect(picker).toBeFocused();
  await page.keyboard.press('Control+z');
  await expect(picker).toHaveValue('JavaScript');
  await expect(picker).toBeFocused();
  await page.keyboard.press('Control+Shift+z');
  await expect(picker).toHaveValue('Python');
});

test('a keyboard switch moves focus into the new block view', async ({
  page,
}) => {
  await openSlide(page, '```mermaid\ngraph TD\nA-->B\n```\n\nOutro');
  await button(page, 'Diagram settings').click();
  await page.getByRole('menuitem', { name: 'Show as code' }).press('Enter');
  const diagram = button(page, 'Show as diagram');
  await expect(diagram).toBeVisible();
  await expect
    .soft(page.getByRole('group', { name: 'Code block' }).locator(':focus'))
    .toHaveCount(1);
  await diagram.press('Enter');
  await expect(button(page, 'Edit diagram')).toBeVisible();
  await expect(button(page, 'Edit diagram')).toBeFocused();
});

test('only a plain diagram offers the diagram button', async ({ page }) => {
  const examples = [
    ['', 'info: server started'],
    ['', 'graph = {}'],
    ['python', 'graph = {}'],
    ['python', 'graph TD\nA-->B'],
    ['text', 'graph LR\nA-->B'],
    ['', 'info'],
    ['', 'graph\nA-->B'],
    ['text', 'flowchart\nA-->B'],
  ];
  await openSlide(
    page,
    examples
      .map(([lang, code]) => '```' + lang + '\n' + code + '\n```')
      .join('\n\n') + '\n\nOutro',
  );
  const blocks = page.getByRole('group', { name: 'Code block' });
  await expect(blocks).toHaveCount(examples.length);
  await expect(button(page, 'Show as diagram')).toHaveCount(4);
  for (const index of [4, 5, 6, 7])
    await expect(
      blocks.nth(index).getByRole('button', { name: 'Show as diagram' }),
    ).toBeVisible();
});

for (const language of ['text', 'py']) {
  test(
    'returning from a diagram restores the ' + language + ' fence',
    async ({ page }) => {
      const source = '```' + language + '\ngraph TD\nA-->B\n```\n\nOutro';
      await openSlide(page, source);
      if (language === 'text') await button(page, 'Show as diagram').click();
      else {
        await page.getByRole('combobox', { name: 'Code language' }).click();
        await page.getByRole('option', { name: 'Mermaid diagram' }).click();
      }
      await button(page, 'Diagram settings').click();
      await page.getByRole('menuitem', { name: 'Show as code' }).click();
      await expect(
        page.getByRole('combobox', { name: 'Code language' }),
      ).toBeVisible();
      expect((await saved(page)).body).toBe(source);
    },
  );
}

test('Find options fit a narrow window in code, diagrams and Markdown', async ({
  page,
}) => {
  await openSlide(
    page,
    '```js\nfirst\n```\n\n```mermaid\ngraph TD\nA-->B\n```\n\nOutro',
  );
  await page.setViewportSize({ width: 390, height: 900 });
  const checkFind = async () => {
    await page.locator('.cm-content:visible').last().press('ControlOrMeta+f');
    const bar = page.locator('.cm-search');
    await expect(bar).toBeVisible();
    for (const name of ['Regular expression', 'Whole words']) {
      await expect(
        bar.getByRole('checkbox', { name, exact: true }),
      ).toBeVisible();
      await expect(bar.getByText(name, { exact: true })).toBeInViewport({
        ratio: 1,
      });
    }
    await page.keyboard.press('Escape');
  };
  await checkFind();
  await button(page, 'Edit diagram').click();
  await checkFind();
  await button(page, 'Cancel').click();
  await chooseMoreTool(page, 'Edit Markdown');
  await checkFind();
});
