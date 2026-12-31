import { expect, Page } from '@playwright/test';
import { readProjectFile } from './support/project';
import { openBlockActions } from './support/properties';
import { slideText } from './support/replaceText';
import {
  openCourse,
  openSlide,
  richText,
  save,
  slidePath,
} from './support/slides';
import { test } from './support/test';

const header = '---\ntitle: Trip\n---\n\n';
const picture =
  '<img alt="Lake" id="photo" src="data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIzMDAiIGhlaWdodD0iMjAwIi8+" />';
const tip = ':::tip{title="Tides"}\nWest\n:::';

async function open(page: Page, body: string) {
  const text = (header + body).trim();
  await openCourse(page, ['First text', text, 'Last']);
  await openSlide(page, 2);
  await expect.poll(() => slideText(page)).toBe(text);
}

const clickLine = (page: Page, text: string) =>
  richText(page).getByText(text, { exact: true }).click();

/** Checks the slide, saves it and checks the file. */
async function expectBody(page: Page, body: string) {
  await expect.poll(() => slideText(page)).toBe(header + body);
  await save(page);
  expect(await readProjectFile(page, slidePath(2))).toBe(header + body);
}

for (const [name, start, wanted] of [
  ['text', 'Intro\n\n', 'Top.Intro\n\n'],
  ['a picture', `${picture}\n\n`, `Top.${picture}\n\n`],
  ['a callout', `${tip}\n\n`, `Top.\n\n${tip}\n\n`],
  ['its only line', '', 'Top.'],
]) {
  test(`Ctrl+Home and typing writes below the header, before ${name}`, async ({
    page,
  }) => {
    await open(page, `${start}Outro`);
    await clickLine(page, 'Outro');
    await page.keyboard.press('Control+Home');
    await page.keyboard.type('Top.');
    await expectBody(page, `${wanted}Outro`);
  });
}

for (const [name, start, presses, wanted] of [
  ['text', 'Intro\n\n', 4, 'Top.Intro\n\n'],
  ['a picture', `${picture}\n\n`, 8, `Top.${picture}\n\n`],
] as const) {
  test(`Arrow up from ${name} at the start keeps the letters`, async ({
    page,
  }) => {
    await open(page, `${start}Outro`);
    await clickLine(page, 'Outro');
    for (let press = 0; press < presses; press++) {
      await page.keyboard.press('ArrowUp');
    }
    await page.keyboard.type('Top.');
    await expectBody(page, `${wanted}Outro`);
  });
}

test('Arrow left past a callout at the start stays below the header', async ({
  page,
}) => {
  await open(page, `${tip}\n\nOutro`);
  await clickLine(page, 'Outro');
  // An author holds each key for a moment, and the editor follows the caret then.
  for (const key of ['Home', 'ArrowLeft', 'ArrowLeft']) {
    await page.keyboard.press(key, { delay: 80 });
  }
  await page.keyboard.type('Top.');
  await expectBody(page, `Top.\n\n${tip}\n\nOutro`);
});

test('Shift+Ctrl+Home and typing replaces the text and keeps the header', async ({
  page,
}) => {
  await open(page, 'Intro\n\nOutro');
  await clickLine(page, 'Outro');
  await page.keyboard.press('End');
  await page.keyboard.press('Control+Shift+Home');
  await page.keyboard.type('Top.');
  await expectBody(page, 'Top.');
});

for (const [name, start] of [
  ['text', 'Intro\n\n'],
  ['a picture', `${picture}\n\n`],
  ['a callout', `${tip}\n\n`],
]) {
  for (const key of ['Delete', 'Backspace', null]) {
    test(`Select all and ${key ?? 'typing'} keeps the header above ${name}`, async ({
      page,
    }) => {
      await open(page, `${start}Outro`);
      await clickLine(page, 'Outro');
      await page.keyboard.press('Control+a');
      if (key) {
        await page.keyboard.press(key);
        await expect.poll(() => slideText(page)).toBe(header.trim());
      }
      await page.keyboard.type('Top.');
      await expectBody(page, 'Top.');

      await expect(async () => {
        await page.keyboard.press('Control+z');
        expect(await slideText(page)).toBe(`${header}${start}Outro`);
      }).toPass();
    });
  }
}

test('Paste at the start of the slide goes below the header', async ({
  page,
}) => {
  await open(page, 'Intro\n\nOutro');
  await clickLine(page, 'Outro');
  await page.keyboard.press('Control+Home');
  await richText(page).evaluate((element) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', '## Bay\n\n- West\n- East');
    element.dispatchEvent(
      new ClipboardEvent('paste', {
        clipboardData,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await expect.poll(() => slideText(page)).toMatch(/## Bay/);
  const text = (await slideText(page)) ?? '';
  expect(text.startsWith(header)).toBe(true);
  expect(text.match(/title: Trip/g)).toHaveLength(1);
  await save(page);
  expect(await readProjectFile(page, slidePath(2))).toBe(text);
});

test('Copy of the whole slide leaves its header out', async ({ page }) => {
  await open(page, 'Intro\n\nOutro');
  await clickLine(page, 'Outro');
  await page.keyboard.press('Control+a');
  // The clipboard of the system is shared by all the browsers of a test run.
  const copied = await richText(page).evaluate((element) => {
    const clipboardData = new DataTransfer();
    element.dispatchEvent(
      new ClipboardEvent('copy', {
        clipboardData,
        bubbles: true,
        cancelable: true,
      }),
    );
    return clipboardData.getData('application/x-lexical-editor');
  });
  expect(copied).toContain('Intro');
  expect(copied).toContain('Outro');
  expect(copied).not.toContain('title: Trip');
});

test('Backspace before a callout at the start keeps the header', async ({
  page,
}) => {
  await open(page, `${tip}\n\nOutro`);
  await clickLine(page, 'Outro');
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('Backspace');
  await page.keyboard.type('Top.');
  await expectBody(page, `Top.\n\n${tip}\n\nOutro`);
});

test('A slide with only a header takes letters below it', async ({ page }) => {
  await open(page, '');
  await richText(page).click();
  await page.keyboard.type('Top.');
  await expectBody(page, 'Top.');
});

test('A slide takes letters after its last block was deleted', async ({
  page,
}) => {
  await open(page, tip);
  await openBlockActions(
    page,
    page.getByRole('textbox', { name: 'Admonition Title' }),
  );
  await page.getByRole('menuitem', { name: /^(Delete|Remove)/ }).click();
  await expect.poll(() => slideText(page)).toBe(header.trim());
  await richText(page).click();
  await page.keyboard.type('Top.');
  await expectBody(page, 'Top.');
});
