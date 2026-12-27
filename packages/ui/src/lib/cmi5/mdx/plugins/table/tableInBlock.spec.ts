import {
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
