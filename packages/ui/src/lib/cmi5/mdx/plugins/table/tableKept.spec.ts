import {
  edit,
  EDITABLE,
  editor,
  getLexicalEditor,
  setUpEditor,
  withSlide,
} from '../../../../bugCases/editorHarness.spec.helper';
import type { TableNode } from './TableNode';

// The slide is put into an open editor, as when an author opens it.
setUpEditor({
  plugins: ['math', 'directives', 'codeBlock'],
  replacesSlide: true,
});

const inTip = (content: string) => `:::tip\n${content}\n:::`;
const places: [string, (content: string) => string][] = [
  ['on the slide', (content) => content],
  ['inside a tip', inTip],
];

const head = '<thead><tr><th>Lake</th></tr></thead>';
const body = '<tbody><tr><td>Como</td></tr></tbody>';
const createTable = (content: string, attributes = '') =>
  `<table${attributes} class="rc5-table">${content}</table>`;
const plain = createTable(head + body);
const withCaption = (caption: string, attributes = '') =>
  createTable(`<caption${attributes}>${caption}</caption>${head}${body}`);
const withCell = (style: string) =>
  createTable(
    `${head}<tbody><tr><td${style && ` style="${style}"`}>Como</td></tr></tbody>`,
  );

/** Writes a table of two columns, in which each value is the alignment of a cell. */
const withAligns = (...rows: [string, string][]) => {
  const [heading, ...others] = rows.map((aligns, index) => {
    const tag = index === 0 ? 'th' : 'td';
    const cells = aligns.map((align) => {
      const style = align && ` style="text-align: ${align}"`;
      return `<${tag}${style}></${tag}>`;
    });
    return `<tr>${cells.join('')}</tr>`;
  });
  return createTable(
    `<thead>${heading}</thead><tbody>${others.join('')}</tbody>`,
  );
};

/** Edits only the paragraph after the content and returns what is stored for the content. */
const saveAfterEdit = (content: string) =>
  withSlide(`${content}\n\nWater`, async ({ container, getMarkdown }) => {
    await edit(container.querySelector(EDITABLE), () => {
      editor.$getRoot().selectEnd().insertText(' and food');
    });
    const [saved, rest] = getMarkdown().split('\n\nWater');
    expect(rest).toBe(' and food');
    return saved;
  });

describe.each(places)('a table %s', (_, place) => {
  /** Checks what is stored for the table, and that saving it again changes nothing. */
  const expectSaved = async (written: string, stored = written) => {
    expect(await saveAfterEdit(place(written))).toBe(place(stored));
    expect(await saveAfterEdit(place(stored))).toBe(place(stored));
  };

  it.each(['North <!-- Bay --> here', '<!-- Bay -->'])(
    'keeps a comment in the cell %s',
    async (cell) => {
      await expectSaved(
        `| Lake |\n| --- |\n| ${cell} |`,
        plain.replace('Como', cell),
      );
    },
  );

  it.each([
    ['text', withCaption('Deep lakes')],
    ['no text', withCaption('')],
    [
      'formatted text',
      withCaption(
        '<strong>Deep</strong> <span style="color: red">lakes</span><br />' +
          '<a href="https://example.com/?a=1&#x26;b=2">Map</a>',
      ),
    ],
    [
      'signs that HTML or Markdown would read',
      withCaption('1 &#x3C; 2 &#x26; &#42;3&#42; &#58;x&#58;y'),
    ],
    [
      'a style',
      withCaption('Deep lakes', ' style="caption-side: bottom; color: red"'),
    ],
  ])('keeps a caption with %s', async (_, table) => {
    await expectSaved(table);
  });

  it.each([
    ['Markdown', withCaption('**Deep** *lakes*')],
    [
      'other content than text',
      withCaption('<strong>Deep</strong> <iframe><em>lakes</em></iframe>'),
    ],
    [
      'a line of its own',
      `<table class="rc5-table">\n  <caption><strong>Deep</strong> <em>lakes</em></caption>\n` +
        '  <thead>\n    <tr>\n      <th>Lake</th>\n    </tr>\n  </thead>\n' +
        '  <tbody>\n    <tr>\n      <td>Como</td>\n    </tr>\n  </tbody>\n</table>',
    ],
    [
      'a place after the rows',
      createTable(
        `${head}${body}<caption><strong>Deep</strong> <em>lakes</em></caption>`,
      ),
    ],
  ])('stores a caption that was written with %s', async (_, table) => {
    await expectSaved(
      table,
      withCaption('<strong>Deep</strong> <em>lakes</em>'),
    );
  });

  it('stores a caption of several lines and blocks on one line', async () => {
    const rows = `<thead>\n<tr>\n<th>Lake</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td>Como</td>\n</tr>\n</tbody>`;
    await expectSaved(
      `<table class="rc5-table">\n<caption style="color:\n  red">\n\nDeep\nlakes\n\n## Map\n\n- One\n- Two\n\n</caption>\n${rows}\n</table>`,
      withCaption(
        'Deep lakes<br />Map<br />One<br />Two',
        ' style="color: red"',
      ),
    );
  });

  // A formula is stored as code that the player shows as a formula.
  const formula = (value: string, kind = 'inline') =>
    `<code class="language-math math-${kind}">${value}</code>`;

  it.each([
    ['two prices', 'Save $5 on \\$20', `Save ${formula('5 on &#92;')}20`],
    ['signs that Markdown would read', '$a*b*c$', formula('a&#42;b&#42;c')],
    [
      'signs that HTML would read',
      '$a < b$ and $\\frac{1}{2}$',
      `${formula('a &#x3C; b')} and ${formula('&#92;frac{1}{2}')}`,
    ],
  ])('keeps a formula with %s', async (_, written, stored) => {
    await expectSaved(withCaption(written), withCaption(stored));
    const inCell = (content: string) => plain.replace('Como', content);
    await expectSaved(inCell(written), inCell(stored));
  });

  it.each([
    [
      'code',
      '```js\nlet a = *b*;\n\nrun(a)\n```',
      '<code>let a &#61; &#42;b&#42;;</code><br /><br /><code>run(a)</code>',
    ],
    ['indented text', '```\n  a\n```', '<code>  a</code>'],
    [
      'a formula',
      '$$\na*b*c\n+ d\n$$',
      formula('a&#42;b&#42;c + d', 'display'),
    ],
    [
      'code in a list and a quote',
      '- ```\n  one\n  ```\n\n> ```\n> two\n> ```',
      '<code>one</code><br /><code>two</code>',
    ],
  ])('keeps a caption with only a block of %s', async (_, block, stored) => {
    const rows = `<thead>\n<tr>\n<th>Lake</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td>Como</td>\n</tr>\n</tbody>`;
    await expectSaved(
      `<table class="rc5-table">\n<caption>\n\n${block}\n\n</caption>\n${rows}\n</table>`,
      withCaption(stored),
    );
  });

  it.each(['left', 'center', 'right'])(
    'keeps the alignment %s of a cell',
    async (align) => {
      await expectSaved(withCell(`text-align: ${align}`));
      await expectSaved(
        withCell(`background-color: red; text-align: ${align}`),
      );
      await expectSaved(
        createTable(
          `<thead><tr><th style="text-align: ${align}">Lake</th></tr></thead>${body}`,
        ),
      );
    },
  );

  it.each([
    ['text-align: left; text-align: center', 'center'],
    ['text-align: center; text-align: left', 'left'],
    ['text-align: right; text-align: center; text-align: left;', 'left'],
    ['text-align: center !important; text-align: left', 'center'],
    ['text-align : left', 'left'],
    ['TEXT-ALIGN :\tRight', 'right'],
  ])('keeps the alignment that applies in "%s"', async (style, align) => {
    await expectSaved(withCell(style), withCell(`text-align: ${align}`));
    await expectSaved(
      withCell(`background-color: red; ${style}`),
      withCell(`background-color: red; text-align: ${align}`),
    );
  });

  it('leaves out a left alignment that another value overrules', async () => {
    const saved = await saveAfterEdit(
      place(withCell('text-align: left; text-align: justify')),
    );
    expect(saved).toContain('>Como</td>');
    expect(saved).not.toContain('text-align: left');
  });

  it('stores the alignment of a Markdown column in its cells', async () => {
    const row = '| | | | |';
    await expectSaved(
      `${row}\n| :-: | --: | :-- | --- |\n${row}`,
      createTable(
        '<thead><tr><th style="text-align: center"></th>' +
          '<th style="text-align: right"></th><th></th><th></th></tr></thead>' +
          '<tbody><tr><td style="text-align: center"></td>' +
          '<td style="text-align: right"></td><td></td><td></td></tr></tbody>',
      ),
    );
  });

  it('keeps the id and the label', async () => {
    await expectSaved(
      createTable(
        head + body,
        ' id="lakes" aria-label="&#x22;Deep&#x22; <b> &#x26; {lakes}"',
      ),
    );
  });

  it('stores a label of several lines on one line', async () => {
    await expectSaved(
      createTable(head + body, ' aria-label="Deep&#xA;:::&#xA;&#xA;  lakes"'),
      createTable(head + body, ' aria-label="Deep ::: lakes"'),
    );
  });

  it('leaves out an id or a label that is not plain text', async () => {
    await expectSaved(
      createTable(head + body, ' id aria-label={lakes}'),
      plain,
    );
  });

  it('gets nothing that was not written', async () => {
    await expectSaved(plain);
    await expectSaved('| Lake |\n| --- |\n| Como |', plain);
    await expectSaved('| Lake |\n| :-- |\n| Como |', plain);
  });
});

/** Changes the table on an open slide. */
const changeTable = (container: Element, how: (node: TableNode) => void) =>
  edit(container.querySelector(EDITABLE), () => {
    how(editor.$getRoot().getFirstChildOrThrow<TableNode>());
  });

/** Changes the table on the slide and returns what is stored. */
const change = (table: string, how: (node: TableNode) => void) =>
  withSlide(table, async ({ container, getMarkdown }) => {
    await changeTable(container, how);
    return getMarkdown();
  });

describe('aligning a column', () => {
  const none = withAligns(['', ''], ['', ''], ['', '']);
  const centred = withAligns(['center', ''], ['center', ''], ['center', '']);

  it('aligns each of its cells', async () => {
    expect(
      await change(none, (table) => table.setColumnAlign(1, 'right')),
    ).toBe(withAligns(['', 'right'], ['', 'right'], ['', 'right']));
  });

  it('to the left writes this only in a centred column', async () => {
    const alignLeft = (table: string) =>
      change(table, (node) => node.setColumnAlign(0, 'left'));
    expect(await alignLeft(centred)).toBe(
      withAligns(['left', ''], ['left', ''], ['left', '']),
    );
    expect(
      await alignLeft(withAligns(['center', ''], ['', ''], ['right', ''])),
    ).toBe(none);
  });
});

describe('aligning a cell to the left', () => {
  it('writes this for each cell of a centred column', async () => {
    expect(
      await change(
        withAligns(['center', ''], ['center', ''], ['center', '']),
        (table) => {
          table.updateCellTextAlign(0, 1, 'left');
          table.updateCellTextAlign(0, 2, 'left');
        },
      ),
    ).toBe(withAligns(['center', ''], ['left', ''], ['left', '']));
  });

  it('removes the alignment in another column', async () => {
    expect(
      await change(
        withAligns(['', ''], ['center', ''], ['', 'left']),
        (table) => {
          table.updateCellTextAlign(0, 1, 'left');
          table.updateCellTextAlign(1, 2, 'left');
        },
      ),
    ).toBe(withAligns(['', ''], ['', ''], ['', '']));
  });
});

describe('the rows and columns of an aligned column', () => {
  const aligned = withAligns(['', 'center'], ['', 'center']);

  it('pass the alignment on to a new row', async () => {
    expect(await change(aligned, (table) => table.addRowToBottom())).toBe(
      withAligns(['', 'center'], ['', 'center'], ['', 'center']),
    );
    const mixed = withAligns(['', 'center'], ['', 'left'], ['', 'center']);
    expect(await change(mixed, (table) => table.insertRowAt(1))).toBe(
      withAligns(['', 'center'], ['', 'center'], ['', 'left'], ['', 'center']),
    );
  });

  it('do not pass on the alignment of a heading or of single cells', async () => {
    const heading = createTable(
      '<thead><tr><th style="text-align: center"></th></tr></thead>',
    );
    expect(await change(heading, (table) => table.addRowToBottom())).toBe(
      createTable(
        '<thead><tr><th style="text-align: center"></th></tr></thead>' +
          '<tbody><tr><td></td></tr></tbody>',
      ),
    );
    const single = withAligns(['', ''], ['', 'center']);
    expect(await change(single, (table) => table.addRowToBottom())).toBe(
      withAligns(['', ''], ['', 'center'], ['', '']),
    );
  });

  it('keep their alignment when a column before them comes or goes', async () => {
    expect(
      await change(aligned, (table) => {
        table.insertColumnAt(0);
        table.deleteColumnAt(1);
        table.addRowToBottom();
      }),
    ).toBe(withAligns(['', 'center'], ['', 'center'], ['', 'center']));
  });
});

describe('the column menu', () => {
  /** Presses the button with this title in the menu, which stays open after that. */
  const press = async (container: Element, column: number, title: string) => {
    const click = (target?: Element | null) =>
      editor.act(async () => {
        if (!target) throw new Error('The button is missing');
        target.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
    const getButton = () => document.querySelector(`[title="${title}"]`);
    if (!getButton()) {
      await click(
        container.querySelector(`[data-col-trigger="${column}"] button`),
      );
    }
    await click(getButton());
  };
  const none = withAligns(['', ''], ['', '']);
  const centred = withAligns(['', 'center'], ['', 'center']);

  it('centres a column, and pressing it again removes this', async () => {
    await withSlide(none, async ({ container, getMarkdown }) => {
      await press(container, 1, 'Align center');
      expect(getMarkdown()).toBe(centred);
      await press(container, 1, 'Align center');
      expect(getMarkdown()).toBe(none);
    });
  });

  it('shows the alignment of a column that was saved', async () => {
    await withSlide(centred, async ({ container, getMarkdown }) => {
      await press(container, 1, 'Align left');
      expect(getMarkdown()).toBe(withAligns(['', 'left'], ['', 'left']));
    });
  });

  it('follows the rows that come and go', async () => {
    const heading = createTable(
      '<thead><tr><th style="text-align: center"></th></tr></thead>',
    );
    const oneColumn = (align: string) => {
      const style = align && ` style="text-align: ${align}"`;
      return createTable(
        '<thead><tr><th style="text-align: center"></th></tr></thead>' +
          `<tbody><tr><td${style}></td></tr></tbody>`,
      );
    };
    await withSlide(heading, async ({ container, getMarkdown }) => {
      await changeTable(container, (table) => table.addRowToBottom());
      expect(getMarkdown()).toBe(oneColumn(''));
      await press(container, 0, 'Align center');
      expect(getMarkdown()).toBe(oneColumn('center'));
    });
    const mixed = withAligns(['', 'center'], ['', ''], ['', 'center']);
    await withSlide(mixed, async ({ container, getMarkdown }) => {
      await changeTable(container, (table) => table.deleteRowAt(1));
      expect(getMarkdown()).toBe(centred);
      await press(container, 1, 'Align center');
      expect(getMarkdown()).toBe(none);
    });
  });

  it('goes back and forward with Undo and Redo', async () => {
    await withSlide(none, async ({ container, getMarkdown }) => {
      const send = (name: 'UNDO_COMMAND' | 'REDO_COMMAND') =>
        editor.act(async () => {
          getLexicalEditor(container.querySelector(EDITABLE)).dispatchCommand(
            editor[name],
            undefined,
          );
        });
      await press(container, 1, 'Align center');
      await send('UNDO_COMMAND');
      expect(getMarkdown()).toBe(none);
      await send('REDO_COMMAND');
      expect(getMarkdown()).toBe(centred);
    });
  });
});
