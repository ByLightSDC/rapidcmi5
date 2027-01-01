import {
  EDITABLE,
  edit,
  editor,
  leave,
  setUpEditor,
  withSlide,
} from './editorHarness.spec.helper';

setUpEditor({ plugins: ['math', 'codeBlock', 'quote'], replacesSlide: true });

const CELL = `td ${EDITABLE}`;

/** Types a mark at the end of the field and leaves it. */
async function typeMark(field: Element) {
  await edit(field, () => {
    editor.$getRoot().selectEnd().insertText('!');
  });
  await leave(field);
}

/**
 * Opens the slide, types a mark after the table or in every cell and saves. The
 * mark is taken out again, so the result shows only what the editor changed by
 * itself.
 */
const markAndSave = (markdown: string, place: 'paragraph' | 'cells') =>
  withSlide(markdown, async ({ container, getMarkdown }) => {
    const cells = Array.from(container.querySelectorAll(CELL));
    expect(cells).toHaveLength(markdown.split('<td>').length - 1);
    const formulas = Array.from(
      container.querySelectorAll(`${CELL} .katex annotation`),
      (formula) => formula.textContent,
    );

    const slideField = container.querySelectorAll(EDITABLE)[0];
    for (const field of place === 'cells' ? cells : [slideField]) {
      await typeMark(field);
    }
    const saved = getMarkdown();
    expect(saved.split('!')).toHaveLength(
      place === 'cells' ? cells.length + 1 : 2,
    );
    expect(saved).toMatch(
      /^<table class="rc5-table">.*<\/table>\n\nEnding!?$/s,
    );
    return { formulas, saved: saved.replaceAll('!', '') };
  });

/** Edits the paragraph after the table, then reopens the slide and edits its cells. */
async function saveTwice(markdown: string) {
  const first = await markAndSave(markdown, 'paragraph');
  const second = await markAndSave(first.saved, 'cells');
  return [first.saved, second.saved];
}

const table = (...cells: string[]) => {
  const rows = cells.map((cell) => `<tr><td>${cell}</td></tr>`).join('');
  return `<table class="rc5-table"><thead><tr><th>Lake</th></tr></thead><tbody>${rows}</tbody></table>\n\nEnding`;
};

/** Blank lines around the content let an author write Markdown blocks in a cell. */
const blockTable = (...cells: string[]) => {
  const rows = [
    '<th>Lake</th>',
    ...cells.map((cell) => `<td>\n\n${cell}\n\n</td>`),
  ].map((row) => `<tr>\n${row}\n</tr>`);
  return `<table class="rc5-table">\n<tbody>\n${rows.join('\n')}\n</tbody>\n</table>\n\nEnding`;
};

/**
 * Returns the lines that a learner sees in each saved cell. HTML shows a newline
 * as a space, except in preformatted text.
 */
function visibleLines(saved: string) {
  const template = document.createElement('template');
  template.innerHTML = saved;
  return Array.from(template.content.querySelectorAll('td'), (cell) => {
    const texts = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) {
      const text = texts.currentNode;
      if (!text.parentElement?.closest('pre')) {
        text.textContent = (text.textContent ?? '').replace(/\s+/g, ' ');
      }
    }
    cell.querySelectorAll('br').forEach((line) => line.replaceWith('\n'));
    cell.querySelectorAll('p, li, pre, div').forEach((block) => {
      block.before('\n');
      block.after('\n');
    });
    return (cell.textContent ?? '')
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
  });
}

it('keeps text, links and line breaks through two edits', async () => {
  const markdown = table(
    'Boats leave <em>daily</em>',
    'See the <a href="https://example.com/map" title="Lake map">map</a> first',
    'Opens at dawn<br />Closes at dusk',
  );
  expect(await saveTwice(markdown)).toEqual([markdown, markdown]);
});

it('keeps the lines of cells written as blocks', async () => {
  const saved = await saveTwice(
    blockTable('Opens at dawn<br />Closes at dusk', 'Neighbour'),
  );
  const cells = [['Opens at dawn', 'Closes at dusk'], ['Neighbour']];
  expect(saved.map(visibleLines)).toEqual([cells, cells]);
});

describe('two paragraphs in a cell', () => {
  let saves: string[][][];
  beforeEach(async () => {
    const saved = await saveTwice(
      blockTable(
        '<p>Opens at dawn</p><p>Closes at dusk</p>',
        'Opens at dawn\n\nCloses at dusk',
        'Neighbour',
      ),
    );
    saves = saved.map(visibleLines);
    expect(saves.map((cells) => cells[2])).toEqual([
      ['Neighbour'],
      ['Neighbour'],
    ]);
  });
  // The last word of one paragraph runs into the first word of the next.
  it.failing('stay on separate lines', () => {
    const lines = ['Opens at dawn', 'Closes at dusk'];
    const cells = [lines, lines, ['Neighbour']];
    expect(saves).toEqual([cells, cells]);
  });
});

describe.each([
  {
    kind: 'list',
    block: '- North shore\n- South shore',
    lines: ['North shore', 'South shore'],
  },
  {
    kind: 'code block',
    block: '```js\nopen = 6;\nclose = 9;\n```',
    lines: ['open = 6;', 'close = 9;'],
  },
])('a $kind in a cell', ({ block, lines }) => {
  let saves: string[][][];
  beforeEach(async () => {
    const saved = await saveTwice(blockTable(block, 'Neighbour'));
    saves = saved.map(visibleLines);
    expect(saves.map((cells) => cells[1])).toEqual([
      ['Neighbour'],
      ['Neighbour'],
    ]);
  });
  // Any edit of the slide empties the cell without a warning.
  it.failing('keeps every line', () => {
    expect(saves.map((cells) => cells[0])).toEqual([lines, lines]);
  });
});

describe.each([
  { place: 'paragraph' as const, change: 'the text after the table' },
  { place: 'cells' as const, change: 'the cell itself' },
])('an equation in a cell after editing $change', ({ place }) => {
  it('stays an equation', async () => {
    const formula = '\\frac{a_1}{b^2} * c * d';
    const first = await markAndSave(table(`Area $${formula}$ wide`), place);
    const second = await markAndSave(first.saved, place);
    expect(first.formulas).toEqual([formula]);
    expect(second).toEqual(first);
  });
});

it.each([
  ['a_1 + b', 'a&#95;1 + b'],
  ['\\{a,b\\}', '&#92;{a,b&#92;}'],
  ['\\{a, b\\}', '&#92;{a, b&#92;}'],
  ['\\$5', '&#92;&#36;5'],
  ['\\left\\{x\\right\\}', '&#92;left&#92;{x&#92;right&#92;}'],
  ['a*b*c', 'a&#42;b&#42;c'],
])(
  'keeps the release equation %s when another cell changes',
  async (value, escaped) => {
    const cell = (text: string) =>
      `<code class="language-math math-inline">${text}</code> <code>map</code> <code class="language-math math-inline">x</code>`;
    const saved = await withSlide(
      table(cell(value), 'Other'),
      async ({ container, getMarkdown }) => {
        await typeMark(container.querySelectorAll(CELL)[1]);
        return getMarkdown();
      },
    );
    expect(saved).toBe(table(cell(escaped), 'Other!'));
    expect(
      (await markAndSave(saved.replaceAll('!', ''), 'paragraph')).formulas,
    ).toEqual([value, 'x']);
  },
);

describe('a link that opens a new window', () => {
  const markdown = table(
    'See the <a href="https://example.com/map" target="_blank" rel="noopener noreferrer">map</a> first',
  );
  it('keeps its target when only the text after the table changes', async () => {
    expect((await markAndSave(markdown, 'paragraph')).saved).toBe(markdown);
  });

  describe('after editing its cell', () => {
    let saved: string;
    beforeEach(async () => {
      saved = (await markAndSave(markdown, 'cells')).saved;
      expect(saved).toContain('>map</a> first</td>');
    });
    it('keeps its target', () => {
      expect(saved).toBe(markdown);
    });
  });
});
