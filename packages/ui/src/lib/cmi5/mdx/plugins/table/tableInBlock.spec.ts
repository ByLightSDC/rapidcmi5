import {
  edit,
  EDITABLE,
  editor,
  getLexicalEditor,
  leave,
  setUpEditor,
  withSlide,
} from '../../../../bugCases/editorHarness.spec.helper';

// The slide is put into an open editor, as when an author opens it.
setUpEditor({ plugins: ['directives'], replacesSlide: true });

const table = (head: string, ...rows: string[]) =>
  '<table class="rc5-table"><thead>' +
  `<tr><th>Lake</th>${head}</tr></thead><tbody>${rows.join('')}</tbody></table>`;
const inTip = (content: string) => `:::note{title="Trip"}\n${content}\n:::`;
const como = '<tr><td>Como</td></tr>';
const link = '<a href="https://example.com/?a=1&#x26;b=2">Como</a>';

const places: [string, (content: string) => string][] = [
  ['on the slide', (content) => content],
  ['inside a block', inTip],
];

/** Presses the last button of a part of the table. */
const press = async (container: HTMLElement, part: string) => {
  const buttons = container.querySelectorAll<HTMLElement>(`${part} button`);
  expect(buttons).not.toHaveLength(0);
  await editor.act(async () => buttons[buttons.length - 1].click());
};

describe.each(places)('a table %s that is only shown', (_, place) => {
  it.each([
    [
      'a language, a color and a size that fill a cell',
      '<tr><td><span lang="it" style="color: red; font-size: 20px">Como</span></td></tr>',
    ],
    ['an empty cell', '<tr><td></td></tr>'],
    ['a sign that HTML escapes', '<tr><td>1 &#x3C; 2 &#x26; 3</td></tr>'],
    [
      'a style of a cell',
      '<tr><td style="background-color: red; text-align: right">Como</td></tr>',
    ],
    ['an address with a sign that HTML escapes', `<tr><td>${link}</td></tr>`],
    [
      'such an address in a table inside a cell',
      `<tr><td>${table('', `<tr><td>${link}</td></tr>`)}</td></tr>`,
      // A cell holds one line of text, so the table inside it becomes text.
      `<tr><td>Lake${link}</td></tr>`,
    ],
  ])('keeps %s', async (_, row, savedRow = row) => {
    const saved = place(table('', savedRow));
    const open = (markdown: string) =>
      withSlide(markdown, async ({ getMarkdown }) => getMarkdown());
    expect(await open(place(table('', row)))).toBe(saved);
    expect(await open(saved)).toBe(saved);
  });
});

// A new cell is saved when it appears, because the buttons change only the table.
describe('a table inside a block', () => {
  it.each([
    ['row', 'tfoot', table('', como, '<tr><td></td></tr>')],
    ['column', 'thead', table('<th></th>', '<tr><td>Como</td><td></td></tr>')],
  ])('saves an added %s', async (_, part, changed) => {
    await withSlide(
      inTip(table('', como)),
      async ({ container, getMarkdown }) => {
        await press(container, part);
        expect(getMarkdown()).toBe(inTip(changed));
      },
    );
  });
});

describe('Undo and Redo', () => {
  const open = (
    block: string,
    run: (slide: {
      container: HTMLElement;
      getMarkdown: () => string;
      send: (name: 'UNDO_COMMAND' | 'REDO_COMMAND') => Promise<void>;
      change: (how: () => void) => Promise<void>;
    }) => Promise<void>,
  ) =>
    withSlide(`${block}\n\nWater`, async ({ container, getMarkdown }) => {
      const root = container.querySelector(EDITABLE);
      await run({
        container,
        getMarkdown,
        send: (name) =>
          editor.act(async () => {
            getLexicalEditor(root).dispatchCommand(editor[name], undefined);
          }),
        change: (how) => edit(root, how),
      });
    });
  const addText = () => {
    editor.$getRoot().selectEnd().insertText(' and maps');
  };
  const removeBlock = () => {
    editor.$getRoot().getFirstChild()?.remove();
  };

  it('go past a table on the slide', async () => {
    const block = table('', como);
    await open(block, async ({ getMarkdown, send, change }) => {
      await change(addText);
      await change(removeBlock);
      await send('UNDO_COMMAND');
      expect(getMarkdown()).toBe(`${block}\n\nWater and maps`);
      await send('REDO_COMMAND');
      expect(getMarkdown()).toBe('Water and maps');
      await send('UNDO_COMMAND');
      await send('UNDO_COMMAND');
      expect(getMarkdown()).toBe(`${block}\n\nWater`);
    });
  });

  it('take each change of a table on the slide as one step', async () => {
    const block = table('', como);
    const typed = table('', '<tr><td>Como Pier</td></tr>');
    const added = table(
      '',
      '<tr><td>Como Pier</td></tr>',
      '<tr><td></td></tr>',
    );
    await open(block, async ({ container, getMarkdown, send }) => {
      const cell = container.querySelector(`td ${EDITABLE}`);
      await edit(cell, () => {
        editor.$getRoot().selectEnd().insertText(' Pier');
      });
      await leave(cell);
      await press(container, 'tfoot');
      expect(getMarkdown()).toBe(`${added}\n\nWater`);
      for (const before of [typed, block]) {
        await send('UNDO_COMMAND');
        expect(getMarkdown()).toBe(`${before}\n\nWater`);
      }
      for (const after of [typed, added]) {
        await send('REDO_COMMAND');
        expect(getMarkdown()).toBe(`${after}\n\nWater`);
      }
    });
  });

  /** Counts how often Undo is pressed until a change before a removed block is gone. */
  const countUndo = async (content: string) => {
    let count = 0;
    await open(inTip(content), async ({ getMarkdown, send, change }) => {
      await change(addText);
      await change(removeBlock);
      while (count < 20 && !getMarkdown().endsWith('Water')) {
        await send('UNDO_COMMAND');
        count += 1;
      }
      expect(getMarkdown()).toBe(`${inTip(content)}\n\nWater`);
    });
    return count;
  };

  it('need no more steps for a table inside a block than for text', async () => {
    expect(await countUndo(table('', como, como))).toBeLessThanOrEqual(
      await countUndo('Como'),
    );
  });
});
