import { lessonPreview } from '../screens';
import { clickGrip, reachGrip } from './support/properties';
import { openCourse } from './support/slides';
import { expect, type Page } from '@playwright/test';
import {
  button,
  editor,
  openSlide,
  save,
  test,
} from './support/clearAnimation';

const grip = (page: Page, name = 'Paragraph') =>
  button(page, name + ' block actions');
const command = (page: Page, name: string) =>
  page.getByRole('menuitem', { name, exact: true });

test('the grip offers one keyboard menu and one undo per change', async ({
  page,
}) => {
  await openSlide(page, '---\ntitle: Trip\n---\n\nFirst\n\nSecond\n\nOutro');
  const root = editor(page).first();
  const first = root.getByText('First', { exact: true });
  await first.click();
  await expect(grip(page)).toBeVisible({ timeout: 3000 });
  await grip(page).focus();
  await page.keyboard.press('Enter');
  await expect(command(page, 'Move up')).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(grip(page)).toBeFocused();
  for (const [action, expected] of [
    ['Move down', 'SecondFirstOutro'],
    ['Duplicate', 'FirstFirstSecondOutro'],
    ['Delete block', 'SecondOutro'],
  ]) {
    await first.hover();
    await clickGrip(page, grip(page));
    await command(page, action).click();
    await expect(root).toHaveText(expected);
    await expect(root).toBeFocused();
    await button(page, 'Undo').click();
    await expect(root).toHaveText('FirstSecondOutro');
  }
  await root.getByText('Outro').hover();
  await clickGrip(page, grip(page));
  await expect(command(page, 'Move down')).toBeDisabled();
  await command(page, 'Move up').click();
  await expect(root).toHaveText('FirstOutroSecond');
  await page.keyboard.type('!');
  await expect(root).toHaveText('FirstOutro!Second');
});

for (const [name, child] of [
  ['tabs', 'tabContent'],
  ['gridContainer', 'grid'],
  ['accordion', 'accordionContent'],
]) {
  test('moving a paragraph stays inside ' + name, async ({ page }) => {
    await openSlide(
      page,
      'Above\n\n::::' +
        name +
        '\n:::' +
        child +
        '{title="Part"}\nFirst\n\nSecond\n:::\n::::\n\nOutro',
    );
    const root = editor(page).first();
    const first = root.getByText('First', { exact: true });
    if (name === 'accordion' && !(await first.isVisible()))
      await page.getByRole('button', { name: 'Part' }).first().click();
    await first.click();
    await clickGrip(page, grip(page));
    await expect(command(page, 'Move up')).toBeDisabled();
    await command(page, 'Move down').click();
    const field = first.locator(
      'xpath=ancestor::*[@contenteditable="true"][1]',
    );
    await expect(field).toHaveText('SecondFirst');
    await button(page, 'Undo').click();
    await expect(field).toHaveText('FirstSecond');
    await expect(root).toContainText('Above');
    await expect(root).toContainText('Outro');
  });
}

test('the action menu stays closed after a drag', async ({ page }) => {
  await openSlide(page, 'Upstairs\n\nOutro');
  const root = editor(page).first();
  await root.getByText('Upstairs').hover();
  const box = await grip(page).boundingBox({ timeout: 3000 });
  const target = await root.getByText('Outro').boundingBox();
  if (!box || !target) throw new Error('Both blocks must be visible');
  await reachGrip(page, grip(page));
  await page.mouse.down();
  await page.mouse.move(target.x + 10, target.y + target.height - 1, {
    steps: 8,
  });
  await page.mouse.up();
  await expect(root).toHaveText('OutroUpstairs');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await button(page, 'Undo').click();
  await expect(root).toHaveText('UpstairsOutro');
});

const quiz =
  ':::quiz\n```json\n' +
  JSON.stringify({
    title: 'Lake depths',
    cmi5QuizId: 'lakes',
    passingScore: 80,
    completionRequired: 'passed',
    moveOnCriteria: 'passed',
    questions: [
      {
        cmi5QuestionId: 'depth',
        question: 'Which lake is deepest?',
        type: 'freeResponse',
        typeAttributes: { correctAnswer: 'Baikal', grading: 'exact' },
      },
    ],
  }) +
  '\n```\n:::';
const runner =
  ':::codeRunner\n```json\n' +
  JSON.stringify({
    title: 'Compare depths',
    moveOnCriteria: 'passed',
    programmingLanguage: 'python',
    student: 'print(1)',
    evaluator: 'print(2)',
  }) +
  '\n```\n:::';
const accordion =
  '::::accordion\n:::accordionContent{title="Lake Baikal"}\nThe lake freezes in winter.\n:::\n::::';
const cases = [
  ['Code Runner', runner],
  ['Quiz', quiz],
  ['Accordion', accordion],
  ['Paragraph', 'A lake can be deeper than its height above sea level.'],
];

for (const width of [1366, 390]) {
  test(
    'the grip names each block and offers only safe copies at ' + width,
    async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      for (const [name, source] of cases) {
        await openSlide(page, 'Lakes and rivers\n\n' + source + '\n\nOutro');
        const root = editor(page).first();
        const block = root.locator(':scope > *').nth(1);
        await block.hover({ position: { x: 5, y: 4 } });
        const button = grip(page, name);
        await expect(button).toBeInViewport({ timeout: 3500 });
        await clickGrip(page, button);
        await expect(command(page, 'Delete block')).toBeVisible();
        await expect(command(page, 'Duplicate')).toHaveCount(
          ['Code Runner', 'Quiz'].includes(name) ? 0 : 1,
        );
        const menu = page.getByRole('menu');
        await expect(menu).toBeInViewport({ ratio: 1 });
        await page.keyboard.press('Escape');
        await expect(button).toBeFocused();
        await expect(
          root.getByRole('button', {
            name: 'More block actions',
            includeHidden: true,
          }),
        ).toHaveCount(0);
      }
    },
  );
}

test('layouts containing a quiz do not offer Duplicate', async ({ page }) => {
  await openSlide(
    page,
    ':::::tabs\n::::tabContent{title="First"}\nView\n::::\n\n::::tabContent{title="Second"}\n' +
      quiz +
      '\n::::\n:::::\n\nOutro',
  );
  await button(page, 'Tabs settings').hover();
  await clickGrip(page, grip(page, 'Tabs'));
  await expect(command(page, 'Delete block')).toBeVisible();
  await expect(command(page, 'Duplicate')).toHaveCount(0);
  await command(page, 'Block properties').click();
  await expect(button(page, 'Close properties')).toBeVisible({ timeout: 4000 });
});

test('Delete on the grip removes one whole block and leaves a typing cursor', async ({
  page,
}) => {
  await openSlide(page, 'Intro\n\n' + accordion + '\n\nOutro');
  await button(page, 'Accordion settings').hover();
  await grip(page, 'Accordion').press('Delete', { timeout: 4000 });
  await expect(editor(page).first()).toHaveText('IntroOutro');
  await page.keyboard.type('!');
  await expect(editor(page).first()).toHaveText('Intro!Outro');
});

test('the last empty paragraph keeps a place to write and Preview has no action buttons', async ({
  page,
}) => {
  await openSlide(page, 'Outro');
  const root = editor(page).first();
  await root.getByText('Outro').click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Backspace');
  await expect(root).toHaveText('');
  await page.keyboard.press('Alt+Shift+b');
  await expect(grip(page)).toBeFocused({ timeout: 3000 });
  await page.keyboard.press('Space');
  await expect(command(page, 'Delete block')).toBeDisabled();
  await expect(command(page, 'Duplicate')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await root.click();
  await page.keyboard.type('Begin');
  await expect(root).toHaveText('Begin');
  await button(page, 'Preview').click();
  await lessonPreview(page).getByText('Begin', { exact: true }).hover();
  await expect(grip(page)).toHaveCount(0);
});

test('a touch author can open and dismiss the menu without hovering', async ({
  browser,
}) => {
  const page = await browser.newPage({
    hasTouch: true,
    viewport: { width: 390, height: 844 },
  });
  try {
    await openCourse(page, ['Start here']);
    await page.getByText('Start here', { exact: true }).tap();
    const button = grip(page);
    await expect(button).toHaveCSS('height', '44px', { timeout: 3000 });
    await expect(button).toHaveCSS('width', '44px');
    await button.tap();
    await expect(command(page, 'Duplicate')).toBeInViewport();
    await command(page, 'Duplicate').tap();
    await expect(page.getByText('Start here', { exact: true })).toHaveCount(2);
  } finally {
    await page.close();
  }
});

test('a copied accordion is independent and a single Undo removes it', async ({
  page,
}) => {
  await openSlide(page, 'Intro\n\n' + accordion + '\n\nOutro');
  await button(page, 'Accordion settings').hover();
  await clickGrip(page, grip(page, 'Accordion'));
  await command(page, 'Duplicate').click();
  await expect(button(page, 'Accordion settings')).toHaveCount(2);
  await button(page, 'Undo').click();
  await expect(button(page, 'Accordion settings')).toHaveCount(1);
  await expect(editor(page).first()).toContainText('Lake Baikal');
});

test('the grip keeps the stored identifiers of activities and downloads unique', async ({
  page,
}) => {
  const lab = (type: string) =>
    ':::' +
    type +
    '\n```json\n' +
    JSON.stringify({ uuid: '', name: 'Lake', moveOnCriteria: 'completed' }) +
    '\n```\n:::';
  const download =
    ':::download\n```json\n{"files":[],"rc5id":"guide"}\n```\n:::';
  for (const [name, source] of [
    ['Capture the flag', quiz.replace(':::quiz', ':::ctf')],
    ['Lab', lab('scenario')],
    ['Consoles', lab('consoles')],
    ['Download', download],
    ['Tabs', '::::tabs{#lakes}\n:::tabContent{title="Map"}\nRead\n:::\n::::'],
  ]) {
    await openSlide(page, 'Intro\n\n' + source + '\n\nOutro');
    await editor(page)
      .first()
      .locator(':scope > *')
      .nth(1)
      .hover({ position: { x: 5, y: 4 } });
    await clickGrip(page, grip(page, name));
    await expect(command(page, 'Delete block')).toBeVisible();
    await expect(command(page, 'Duplicate')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(grip(page, name)).toBeFocused();
  }
});

for (const key of ['ArrowRight', 'KeyB']) {
  test(`the selected quiz owns the keyboard menu with a late selection after ${key}`, async ({
    page,
  }) => {
    await openSlide(page, 'Above\n\nMiddle\n\n' + quiz, undefined, 'Middle');
    const root = editor(page).first();
    // The browser can deliver both the click and End selection changes late.
    await page.evaluate((key) => {
      const pending = new AbortController();
      const options = { capture: true, signal: pending.signal };
      window.addEventListener(
        'selectionchange',
        (event) => event.stopImmediatePropagation(),
        options,
      );
      window.addEventListener(
        'keydown',
        (event) => {
          if (event.code === key) pending.abort();
        },
        options,
      );
    }, key);
    await root.getByText('Middle', { exact: true }).click();
    await page.keyboard.press('End');
    await page.keyboard.press('ArrowRight');
    const notify = () =>
      page.evaluate(() => document.dispatchEvent(new Event('selectionchange')));
    if (key === 'ArrowRight') await notify();
    await page.keyboard.press('Alt+Shift+b');
    if (key === 'KeyB') await notify();
    await expect(grip(page, 'Quiz')).toBeFocused({ timeout: 2000 });
    await page.keyboard.press('Enter');
    await command(page, 'Delete block').click();
    await expect(root).toHaveText('AboveMiddle');
  });
}

test('a selection across paragraphs has no keyboard menu', async ({ page }) => {
  await openSlide(page, 'Above\n\nMiddle\n\nOutro');
  await editor(page).first().getByText('Middle').click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Alt+Shift+b');
  await expect(editor(page).first()).toBeFocused({ timeout: 1500 });
});

for (const [name, source] of [
  ['Quiz', quiz],
  ['Code', '```js\nlet lake = 1;\n```'],
]) {
  test('keyboard actions from a field in ' + name, async ({ page }) => {
    await openSlide(page, 'Above\n\n' + source + '\n\nOutro');
    const block = editor(page).first().locator(':scope > *').nth(1);
    await block
      .locator(
        name === 'Quiz'
          ? 'input[type="text"], textarea:visible'
          : '.cm-content',
      )
      .first()
      .click({ timeout: 4000 });
    await page.keyboard.press('Alt+Shift+b');
    await expect(grip(page, name)).toBeFocused({ timeout: 1500 });
    await page.keyboard.press('Enter');
    await expect(command(page, 'Delete block')).toBeVisible();
  });
}

const tip = ':::tip\nFirst\n\nSecond\n:::';
for (const [kind, content] of [
  [
    'Columns',
    '::::gridContainer\n:::grid\nNeighbour\n:::\n:::grid\nFirst\n\nSecond\n:::\n::::',
  ],
  [
    'Accordion',
    accordion.replace('The lake freezes in winter.', 'First\n\nSecond'),
  ],
  ['Callout · Tip', tip],
]) {
  test(
    'a continuous path reaches the inner and outer grip in ' + kind,
    async ({ page }) => {
      await openSlide(page, 'Above\n\n' + content + '\n\nOutro');
      const root = editor(page).first();
      const first = root.getByText('First', { exact: true });
      if (kind === 'Accordion' && !(await first.isVisible()))
        await button(page, 'Lake Baikal').click();
      await first.hover();
      await clickGrip(page, grip(page));
      await expect(command(page, 'Move up')).toBeDisabled();
      await page.keyboard.press('Escape');
      await root
        .locator(':scope > *')
        .nth(1)
        .hover({ position: { x: 3, y: 3 } });
      await reachGrip(page, grip(page, kind));
    },
  );
}

test('resting in the left column switches the grip to that paragraph', async ({
  page,
}) => {
  await openSlide(
    page,
    '::::gridContainer\n:::grid\nLeft one\n\nLeft two\n:::\n:::grid\nRight one\n\nRight two\n:::\n::::\n\nOutro',
  );
  const root = editor(page).first();
  const right = root.getByText('Right one', { exact: true });
  await right.hover();
  const left = root.getByText('Left one', { exact: true });
  const box = await left.boundingBox();
  if (!box) throw new Error('Missing left column');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, {
    steps: 20,
  });
  // A pause over a second block ends the journey to the first grip.
  await page.waitForTimeout(500);
  await clickGrip(page, grip(page));
  await command(page, 'Delete block').click();
  await expect(left).toHaveCount(0, { timeout: 2000 });
  await expect(right).toBeVisible();
});

test('a nested drag shows a drop line only where the block can move', async ({
  page,
}) => {
  await openSlide(page, 'Above\n\n' + tip + '\n\nOutro');
  const root = editor(page).first();
  const first = root.getByText('First', { exact: true });
  await first.hover();
  await reachGrip(page, grip(page));
  await page.mouse.down();
  const line = page.locator('.rc5-drag-drop-line');
  for (const [name, after, allowed] of [
    ['Second', true, true],
    ['Second', false, false],
    ['Outro', true, false],
  ] as const) {
    const box = await root.getByText(name, { exact: true }).boundingBox();
    if (!box) throw new Error('Missing drop target');
    await page.mouse.move(box.x + 2, box.y + (after ? box.height - 1 : 1), {
      steps: 20,
    });
    if (allowed) await expect(line).toBeVisible({ timeout: 1500 });
    else await expect(line).toBeHidden({ timeout: 1500 });
  }
  await page.mouse.up();
  await expect(
    first.locator('xpath=ancestor::*[@contenteditable="true"][1]'),
  ).toHaveText('FirstSecond');
});

test('the grip marks its own block through the menu', async ({ page }) => {
  await openSlide(page, 'Above\n\nMiddle\n\nOutro');
  const middle = page
    .locator('[aria-label="editable markdown"]')
    .first()
    .locator(':scope > *')
    .nth(1);
  await middle.hover();
  await reachGrip(page, grip(page));
  await expect(middle).toHaveCSS('outline-style', 'solid', { timeout: 1200 });
  await page.mouse.down();
  await page.mouse.up();
  await command(page, 'Move down').hover();
  await expect(middle).toHaveCSS('outline-style', 'solid');
});

test('a nested drag enables Save', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openSlide(page, 'Above\n\n' + tip + '\n\nOutro');
  const root = editor(page).first();
  const first = root.getByText('First', { exact: true });
  await first.hover();
  await reachGrip(page, grip(page));
  const target = await root.getByText('Second', { exact: true }).boundingBox();
  if (!target) throw new Error('Missing drop target');
  await page.mouse.down();
  await page.mouse.move(target.x + 3, target.y + target.height - 1, {
    steps: 20,
  });
  await page.mouse.up();
  await expect(
    first.locator('xpath=ancestor::*[@contenteditable="true"][1]'),
  ).toHaveText('SecondFirst');
  await expect(button(page, 'Save Files')).toBeEnabled({ timeout: 3000 });
  await save(page);
});

test('a double click keeps the section rename field open', async ({ page }) => {
  await openSlide(page, 'Above\n\n' + accordion + '\n\nOutro');
  const pencil = button(page, 'Rename section');
  if (!(await pencil.isVisible())) await button(page, 'Lake Baikal').click();
  const box = await pencil.boundingBox();
  if (!box) throw new Error('Missing pencil');
  await pencil.click();
  await expect(page.getByTestId('renamer').locator('input')).toBeFocused();
  const field = page.getByTestId('renamer').locator('input');
  await field.fill('Uncommitted');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down({ clickCount: 2 });
  await page.mouse.up({ clickCount: 2 });
  await expect(field).toBeFocused({ timeout: 1500 });
  await expect(field).toHaveValue('Uncommitted');
  await page.keyboard.press('Escape');
  await expect(button(page, 'Lake Baikal')).toBeVisible();
});

test('keyboard actions for a tall paragraph bring the grip into view', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 600 });
  await openSlide(
    page,
    'Above\n\n' + 'Along the river. '.repeat(350) + '\n\nOutro',
  );
  const paragraph = editor(page).first().locator(':scope > *').nth(1);
  await paragraph.click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.press('ArrowUp');
  await expect
    .poll(() => paragraph.evaluate((el) => el.getBoundingClientRect().top))
    .toBeLessThan(0);
  await page.keyboard.press('Alt+Shift+b');
  await expect(grip(page)).toBeInViewport({ ratio: 1, timeout: 2000 });
  await expect(grip(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(command(page, 'Duplicate')).toBeVisible();
});

test('an inline audio clip has its own delete command', async ({ page }) => {
  await openSlide(
    page,
    'Listen <audio src="clip.mp3" controls="true"></audio> here.\n\nOutro',
  );
  const root = editor(page).first();
  await root
    .locator('audio')
    .locator('..')
    .click({ position: { x: 3, y: 3 }, timeout: 3500 });
  await expect(button(page, 'Edit Audio Settings')).toBeVisible({
    timeout: 1500,
  });
  await button(page, 'Delete Audio').click({ timeout: 2500 });
  await expect(root.locator('audio')).toHaveCount(0);
  await expect(root).toContainText('Listen here.');
  await button(page, 'Undo').click();
  await expect(root.locator('audio')).toHaveCount(1);
});

for (const action of ['frame', 'copy']) {
  test('YouTube ' + action + ' uses the video block', async ({ page }) => {
    await page.route(/youtube\.com/, (route) =>
      route.fulfill({ contentType: 'text/html', body: 'Video' }),
    );
    await openSlide(page, 'Above\n\n::youtube{#dQw4w9WgXcQ}\n\nOutro');
    const root = editor(page).first();
    const frame = root.locator('iframe');
    await root.getByText('Above').hover();
    if (action === 'frame') {
      await frame.hover();
      await expect(grip(page, 'YouTube')).toBeVisible({ timeout: 1500 });
    } else {
      await button(page, 'Edit video ID').hover();
      await clickGrip(page, grip(page, 'YouTube'));
      await command(page, 'Duplicate').click({ timeout: 2000 });
      await expect(frame).toHaveCount(2);
    }
  });
}

test('coloured tabs share the padding of other coloured blocks', async ({
  page,
}) => {
  const surface = (type: string, child: string) =>
    '::::' +
    type +
    '{backgroundColor="#10243f"}\n:::' +
    child +
    '{title="First"}\nBody\n:::\n::::';
  await openSlide(
    page,
    [
      surface('tabs', 'tabContent'),
      surface('steps', 'stepContent'),
      'Outro',
    ].join('\n\n'),
  );
  const blocks = editor(page)
    .first()
    .locator('[data-block-surface][data-bgcolor]');
  const padding = await blocks.evaluateAll((els) =>
    els.map(
      (e) => getComputedStyle(e.firstElementChild ?? e).paddingInlineStart,
    ),
  );
  expect(parseFloat(padding[0])).toBeGreaterThan(0);
  expect(padding[0]).toEqual(padding[1]);
});

test('keyboard actions use the active nested text field', async ({ page }) => {
  await openSlide(page, 'Above\n\n' + tip + '\n\nOutro');
  const root = editor(page).first();
  const field = root.getByRole('textbox', { name: 'Admonition Content' });
  await field.getByText('Second', { exact: true }).click();
  await page.keyboard.press('Alt+Shift+b');
  await expect(grip(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(command(page, 'Move down')).toBeDisabled();
  await command(page, 'Move up').click();
  await expect(field).toHaveText('SecondFirst');
  await button(page, 'Undo').click();
  await expect(field).toHaveText('FirstSecond');
});

test('a menu opened before Undo cannot delete a moved block', async ({
  page,
}) => {
  await openSlide(page, 'Above\n\nMiddle\n\nOutro');
  const root = page.locator('[aria-label="editable markdown"]').first();
  const middle = root.getByText('Middle', { exact: true });
  await middle.hover();
  await clickGrip(page, grip(page));
  await command(page, 'Move up').click();
  await expect(root).toHaveText('MiddleAboveOutro');
  await middle.hover();
  await clickGrip(page, grip(page));
  const remove = command(page, 'Delete block');
  await expect(remove).toBeVisible();
  // A menu can outlive a history change from outside the editor.
  await page
    .locator('button[aria-label="Undo"]')
    .first()
    .evaluate((button: HTMLButtonElement) => button.click());
  await expect(root).toHaveText('AboveMiddleOutro');
  await remove.click();
  await expect(remove).toHaveCount(0);
  await expect(root).toHaveText('AboveMiddleOutro');
});
