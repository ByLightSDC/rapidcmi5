import { expect, type Page } from '@playwright/test';
import {
  append,
  button,
  editor,
  openSlide,
  save,
  slidePath,
  test,
} from './support/clearAnimation';
import { readProjectFile } from './support/project';

const items = [
  ['tight', '* One\n* More'],
  ['loose', '* One\n\n* More'],
  ['second paragraph', '* One\n\n  More'],
  ['ordered', '3. One\n\n   More'],
  ['checked', '* [x] One\n\n  More'],
  ['nested', '* One\n\n  More\n  * Child'],
  ['code', '* One\n\n  ```js\n  const x = 2;\n  ```\n\n  More'],
  ['picture', '* One\n\n  ![Map](./Assets/Images/map.png)\n\n  More'],
];

const more = '* One\n\n  More';
const three = more + '\n\n  Last';
const nested = three + '\n  * Child';

// Bars mark the caret or the ends of a selection. N is typed after a split.
const keys = [
  ['end', '* One|', 'Enter', '* One\n* N'],
  ['end of second', more + '|', 'Enter', more + '\n* N'],
  [
    'end of first',
    '* One|\n\n  More\n\n  Last',
    'Enter',
    '* One\n* N\n\n  More\n\n  Last',
  ],
  [
    'end of second before third',
    three.replace('More', 'More|'),
    'Enter',
    more + '\n* N\n\n  Last',
  ],
  ['selection in first', '* O|n|e\n\n  More', 'Enter', '* O\n* Ne\n\n  More'],
  ['selection in second', '* One\n\n  M|or|e', 'Enter', '* One\n\n  M\n* Ne'],
  ['middle', '* O|ne', 'Enter', '* O\n* Nne'],
  [
    'middle of first',
    nested.replace('One', 'O|ne'),
    'Enter',
    '* O\n* Nne\n\n  More\n\n  Last\n  * Child',
  ],
  [
    'middle of second',
    nested.replace('More', 'Mo|re'),
    'Enter',
    more.replace('More', 'Mo') + '\n* Nre\n\n  Last\n  * Child',
  ],
  ['exit', '* One|', 'Enter Enter', '* One\n\nN'],
  ['exit after second', more + '|', 'Enter Enter', more + '\n\nN'],
  ['line break', '* One|', 'Shift+Enter', '* One\n  N'],
  ['line break in second', more + '|', 'Shift+Enter', more + '\n  N'],
  [
    'join paragraphs',
    three.replace('More', '|More'),
    'Backspace',
    '* OneMore\n\n  Last',
  ],
  ['join last two', three.replace('Last', '|Last'), 'Backspace', more + 'Last'],
  [
    'delete after joining',
    more.replace('More', '|More'),
    'Backspace Backspace',
    '* OnMore',
  ],
  ['remove empty second', '* One\n\n  M|', 'Backspace Backspace', '* One'],
  ['item start', 'Lead\n\n* |One\n* Three', 'Backspace', 'LeadOne\n\n* Three'],
  [
    'item start with second',
    'Lead\n\n* |One\n\n  More\n* Three',
    'Backspace',
    'LeadOne\n\nMore\n\n* Three',
  ],
  ['second item start', '* First\n* |One', 'Backspace', '* FirstOne'],
  [
    'second item start with paragraphs',
    '* First\n* |One\n\n  More',
    'Backspace',
    '* FirstOne\n\n  More',
  ],
  [
    'indent from first',
    '* First\n* |One\n\n  More',
    'Tab',
    '* First\n  * One\n\n    More',
  ],
  ['indent', '* First\n* |One', 'Tab', '* First\n  * One'],
  [
    'indent inside second',
    '* First\n* One\n\n  Mo|re',
    'Tab',
    '* First\n  * One\n\n    More',
  ],
  [
    'indent from second',
    '* First\n* One\n\n  |More',
    'Tab',
    '* First\n  * One\n\n    More',
  ],
  ['outdent', '* First\n  * |One', 'Shift+Tab', '* First\n* One'],
  [
    'outdent inside second',
    '* First\n  * One\n\n    Mo|re',
    'Shift+Tab',
    '* First\n' + more,
  ],
  [
    'outdent from second',
    '* First\n  * One\n\n    |More',
    'Shift+Tab',
    '* First\n' + more,
  ],
  [
    'join before list off',
    more + '\n* |Three',
    'Backspace, Bulleted List',
    'One\n\nMore\n\nThree',
  ],
  [
    'join then backspace',
    more + '\n* |Three',
    'Backspace Backspace',
    more + 'Three',
  ],
  [
    'keep code in order',
    more + '\n\n  ```js\n  const x = 2;\n  ```\n* |Three',
    'Backspace, Bulleted List',
    'One\n\nMore\n\n```js\nconst x = 2;\n```\n\nThree',
  ],
  ['bullets off', '* |One\n* Three', 'Bulleted List', 'One\n\nThree'],
  [
    'bullets off with paragraphs',
    three.replace('More', '|More'),
    'Bulleted List',
    'One\n\nMore\n\nLast',
  ],
  ['numbers', '* |One', 'Numbered List', '1. One'],
  [
    'numbers with paragraphs',
    three.replace('More', '|More'),
    'Numbered List',
    '1. One\n\n   More\n\n   Last',
  ],
];

async function checkKeys(page: Page, command: string) {
  // Text alone cannot tell two paragraphs from one or a bullet from a number.
  const shape = () =>
    editor(page).evaluate((el) =>
      Array.from(el.querySelectorAll('ul,ol,li,p,br')).map((n) => [
        n.tagName,
        n.textContent,
        n.parentElement?.tagName,
      ]),
    );
  for (const key of command.endsWith('List') ? [command] : command.split(' ')) {
    const before = await shape();
    if (key.endsWith('List')) await button(page, key).click();
    else await page.keyboard.press(key);
    const after = await shape();
    expect(after).not.toEqual(before);
    await page.keyboard.press('Control+z');
    await expect.poll(shape).toEqual(before);
    await page.keyboard.press('Control+Shift+z');
    await expect.poll(shape).toEqual(after);
  }
  if (command.includes('Enter')) await page.keyboard.type('N');
}

for (const [place, wrap] of [
  ['on the slide', (text: string) => text],
  ['in a callout', (text: string) => `:::tip\n${text}\n:::`],
] as const) {
  for (const [name, marked, command, expected] of keys) {
    if (
      place === 'in a callout' &&
      ![
        'end of first',
        'end of second before third',
        'selection in first',
        'middle of first',
        'middle of second',
        'join paragraphs',
        'indent from second',
        'outdent from second',
      ].includes(name)
    )
      continue;
    test(`list key ${name} ${place}`, async ({ page }) => {
      const text = (content: string) =>
        'Intro\n\n' + wrap(content) + '\n\nOutro';
      await openSlide(page, text(marked.replaceAll('|', '')));
      const word = marked.split(/\s/).find((part) => part.includes('|')) ?? '';
      const node = editor(page).getByText(word.replaceAll('|', ''), {
        exact: true,
      });
      await node.click();
      await node.evaluate(
        (element, offset) =>
          window.getSelection()?.collapse(element.firstChild, offset),
        word.indexOf('|'),
      );
      const [, selected, after] = word.split('|');
      if (after !== undefined) {
        for (let i = 0; i < selected.length; i++)
          await page.keyboard.press('Shift+ArrowRight');
        await expect
          .poll(() => page.evaluate(() => window.getSelection()?.toString()))
          .toBe(selected);
      }
      for (const action of command.split(', ')) await checkKeys(page, action);
      await editor(page).getByText('Outro', { exact: true }).click();
      await save(page);
      expect(await readProjectFile(page, slidePath)).toBe(text(expected));
    });
  }

  test(
    'saving a change outside the list keeps both paragraphs ' + place,
    async ({ page }) => {
      const text = `Intro\n\n${wrap('* One\n\n  More')}\n\nOutro`;
      await openSlide(page, text);
      await append(page, 'Outro', '!');
      await save(page);
      expect(await readProjectFile(page, slidePath)).toBe(text + '!');
    },
  );

  for (const [kind, list] of items) {
    test(`list content survives editing ${place} with ${kind} items`, async ({
      page,
    }) => {
      const text = `Intro\n\n${wrap(list)}\n\nOutro`;
      await openSlide(page, text, 'Next slide');
      const tree = page.getByTestId('course-tree');
      const returnToList = async () => {
        await tree.getByText('Slide 2', { exact: true }).click();
        await expect(editor(page)).toHaveText('Next slide');
        await tree.getByText('Slide 1', { exact: true }).click();
        await expect(
          editor(page).getByText('Outro', { exact: true }),
        ).toBeVisible();
      };
      const item = editor(page).locator('li').first();
      await expect(item).toContainText('One');
      await expect(button(page, 'Save Files')).toBeDisabled();
      await returnToList();
      expect(await readProjectFile(page, slidePath)).toBe(text);
      await expect(
        editor(page).getByText('More', { exact: true }),
      ).toBeVisible();
      await append(page, 'More', ' details');
      await editor(page).getByText('Outro', { exact: true }).click();
      await save(page);
      const written = await readProjectFile(page, slidePath);
      const expected = text.replace('More', 'More details');
      if (kind === 'picture') {
        expect(written).toContain('src="./Assets/Images/map.png"');
        expect(written).toContain('alt="Map"');
        expect(
          written?.replace(/<img[^>]+>/, '![Map](./Assets/Images/map.png)'),
        ).toBe(expected);
      } else expect(written).toBe(expected);
      await returnToList();
      await expect(
        editor(page).getByText('More details', { exact: true }),
      ).toBeVisible();
      await expect(item).toContainText('One');
    });
  }
}
