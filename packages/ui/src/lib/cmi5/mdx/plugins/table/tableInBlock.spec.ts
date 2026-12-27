import {
  edit,
  EDITABLE,
  editor,
  setUpEditor,
  withSlide,
} from '../../../../bugCases/editorHarness.spec.helper';

setUpEditor({ plugins: ['directives'] });

const slide = (head: string, ...rows: string[]) =>
  ':::note{title="Trip"}\n<table class="rc5-table"><thead>' +
  `<tr><th>Lake</th>${head}</tr></thead><tbody>${rows.join('')}</tbody></table>\n:::`;

/** Presses the last button of a part of the table and returns the slide after it. */
const press = (part: string) =>
  withSlide(
    slide('', '<tr><td>Como</td></tr>'),
    async ({ container, getMarkdown }) => {
      const buttons = container.querySelectorAll<HTMLElement>(`${part} button`);
      expect(buttons).not.toHaveLength(0);
      await editor.act(async () => buttons[buttons.length - 1].click());
      return getMarkdown();
    },
  );

// The table is saved as HTML in the spelling of the editor, whichever way it was
// read. A slide must not change its spelling because its table was only shown.
describe('a table inside a block that is only shown', () => {
  it.each([
    ['an empty cell', '<tr><td></td></tr>'],
    ['a sign that HTML escapes', '<tr><td>1 &#x3C; 2 &#x26; 3</td></tr>'],
    ['a style of a cell', '<tr><td style="text-align: right">Como</td></tr>'],
    ['left alignment', '<tr><td style="text-align: left">Como</td></tr>'],
    [
      'an address with a sign that HTML escapes',
      '<tr><td><a href="https://example.com/?a=1&#x26;b=2">Como</a></td></tr>',
    ],
  ])('keeps the spelling of %s', async (_, row) => {
    const markdown = slide('', row);
    expect(
      await withSlide(markdown, async ({ getMarkdown }) => getMarkdown()),
    ).toBe(markdown);
  });

  it('keeps its caption when the text below the block is changed', async () => {
    const block = slide('', '<tr><td>Como</td></tr>').replace(
      '<thead>',
      '<caption>Trail names</caption><thead>',
    );
    const saved = await withSlide(
      `${block}\n\nBring water`,
      async ({ container, getMarkdown }) => {
        await edit(container.querySelector(EDITABLE), () => {
          editor.$getRoot().selectEnd().insertText(' and maps');
        });
        return getMarkdown();
      },
    );
    expect(saved).toBe(`${block}\n\nBring water and maps`);
  });
});

// A new cell is saved when it appears, because the buttons change only the table.
describe('a table inside a block', () => {
  it('saves an added row', async () => {
    expect(await press('tfoot')).toBe(
      slide('', '<tr><td>Como</td></tr>', '<tr><td></td></tr>'),
    );
  });

  it('saves an added column', async () => {
    expect(await press('thead')).toBe(
      slide('<th></th>', '<tr><td>Como</td><td></td></tr>'),
    );
  });
});
