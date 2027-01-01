import {
  edit,
  EDITABLE,
  editor,
  getLexicalEditor,
  leave,
  setUpEditor,
  withSlide,
} from '../../../../bugCases/editorHarness.spec.helper';

setUpEditor({ plugins: ['directives'], replacesSlide: true });

const table = (rows: string[][], attributes = 'class="rc5-table"') => {
  const row = (tag: string, cells: string[]) =>
    `<tr>${cells.map((cell) => `<${tag}>${cell}</${tag}>`).join('')}</tr>`;
  const [head, ...body] = rows;
  const rest = body.map((cells) => row('td', cells)).join('');
  return (
    `<table ${attributes}><thead>${row('th', head)}</thead>` +
    `${rest && `<tbody>${rest}</tbody>`}</table>`
  );
};
const head = ['Lake', 'Depth'];
const como = ['Como', 'one'];
const garda = ['Garda', 'two'];
const iseo = ['Iseo', 'three'];
const lakes = [head, como, garda, iseo];

const note = (content: string) => `:::note{title="Trip"}\n${content}\n:::`;
const places: [string, (content: string) => string][] = [
  ['on the slide', (content) => content],
  ['in a tip', (content) => note(`Inside\n\n${content}`)],
  [
    'in a tip inside a tip',
    (content) => `:${note(note(`Inside\n\n${content}`))}:`,
  ],
];
const slide = (block: string) => `Intro\n\n${block}\n\nOutro`;

type Page = {
  container: HTMLElement;
  getMarkdown: () => string;
};

const click = (element: Element | null | undefined) =>
  editor.act(async () => {
    if (!(element instanceof HTMLElement)) throw new Error('Nothing to click');
    element.click();
  });

/** Chooses an item in the menu of a row or a column, counted from zero. */
const choose = async (
  { container }: Page,
  part: 'row' | 'col',
  index: number,
  item: string,
) => {
  await click(
    container.querySelector(`[data-${part}-trigger="${index}"] button`),
  );
  await click(document.querySelector(`[title="${item}"]`));
};
const deleteRow = (index: number) => (page: Page) =>
  choose(page, 'row', index, 'Delete this row');
const deleteColumn = (page: Page) =>
  choose(page, 'col', 1, 'Delete this column');

/**
 * Edits a field as an author does, whose next step always comes after the page
 * has reported the cursor in the field. A later report would count as a move of
 * the cursor in the slide, which the history then holds in place of the edit.
 */
const editInPlace = async (field: Element | null, change: () => void) => {
  const reported = new Promise<void>((resolve) => {
    document.addEventListener('selectionchange', () => resolve(), {
      once: true,
    });
  });
  await edit(field, change);
  await editor.act(() => reported);
};

const cellOf = ({ container }: Page, text: string) =>
  Array.from(container.querySelectorAll(`td ${EDITABLE}`)).find(
    (field) => field.textContent === text,
  ) ?? null;
const type = async (page: Page, text: string, added: string) => {
  const cell = cellOf(page, text);
  await editInPlace(cell, () => {
    editor.$getRoot().selectEnd().insertText(added);
  });
  await leave(cell);
};

/** The rows of the table that the editor shows. */
const shown = ({ container }: Page) =>
  Array.from(container.querySelectorAll('tbody tr')).map((row) =>
    Array.from(
      row.querySelectorAll(
        `:scope > * > ${EDITABLE}, :scope > * > * > ${EDITABLE}`,
      ),
    ).map((field) => field.textContent),
  );
/** The rows of the table in the text of the slide. */
const written = ({ getMarkdown }: Page) => {
  const page = new DOMParser().parseFromString(getMarkdown(), 'text/html');
  return Array.from(page.querySelectorAll('tr')).map((row) =>
    Array.from(row.children).map((cell) => cell.textContent),
  );
};

const edits: [string, (page: Page) => Promise<void>, string[][]][] = [
  ['a deleted column', deleteColumn, lakes.map(([name]) => [name])],
  ['a deleted last row', deleteRow(3), [head, como, garda]],
  ['a deleted middle row', deleteRow(2), [head, como, iseo]],
  [
    'text typed in a cell',
    (page) => type(page, 'Garda', ' lake'),
    [head, como, ['Garda lake', 'two'], iseo],
  ],
];

describe.each(places)('a table %s', (_, place) => {
  const open = (run: (page: Page) => Promise<void>, content = table(lakes)) =>
    withSlide(slide(place(content)), run);

  it.each(edits)('saves %s at once', async (_, change, rows) => {
    await open(async (page) => {
      await change(page);
      expect(page.getMarkdown()).toBe(slide(place(table(rows))));
      expect(shown(page)).toEqual(rows);
    });
  });

  it.each(edits)(
    'shows what the slide holds after each Undo and Redo of %s',
    async (_, change, rows) => {
      await open(async (page) => {
        const root = getLexicalEditor(page.container.querySelector(EDITABLE));
        const press = async (name: 'UNDO_COMMAND' | 'REDO_COMMAND') => {
          await editor.act(async () => {
            root.dispatchCommand(editor[name], undefined);
          });
          expect(shown(page)).toEqual(written(page));
        };
        const pressUntil = async (
          name: 'UNDO_COMMAND' | 'REDO_COMMAND',
          expected: string[][],
        ) => {
          for (let count = 0; count < 5; count += 1) {
            await press(name);
            if (shown(page).join('/') === expected.join('/')) return;
          }
          expect(shown(page)).toEqual(expected);
        };
        // A click also puts the cursor into the slide, and the history then
        // holds the slide where it held the block.
        await editInPlace(page.container.querySelector(EDITABLE), () => {
          editor.$getRoot().selectEnd();
        });
        await change(page);
        for (let round = 0; round < 2; round += 1) {
          await pressUntil('UNDO_COMMAND', lakes);
          expect(page.getMarkdown()).toBe(slide(place(table(lakes))));
          await pressUntil('REDO_COMMAND', rows);
          expect(page.getMarkdown()).toBe(slide(place(table(rows))));
        }
      });
    },
  );

  it('saves what was typed below a row that is deleted afterwards', async () => {
    await open(async (page) => {
      await type(page, 'Iseo', ' lake');
      await deleteRow(2)(page);
      const rows = [head, como, ['Iseo lake', 'three']];
      expect(page.getMarkdown()).toBe(slide(place(table(rows))));
      expect(shown(page)).toEqual(rows);
    });
  });

  it('cannot lose its only row', async () => {
    await open(
      async (page) => {
        await click(
          page.container.querySelector('[data-row-trigger="0"] button'),
        );
        expect(
          document.querySelector('[title="Delete this row"]'),
        ).toHaveProperty('disabled', true);
      },
      table([head]),
    );
  });

  it('is removed with its button', async () => {
    await open(async (page) => {
      await click(
        page.container.querySelector('[aria-label="Table settings"]'),
      );
      await click(
        document.querySelector('[role="menuitem"][aria-label="Delete block"]'),
      );
      expect(page.getMarkdown()).not.toContain('<table');
      expect(page.getMarkdown()).toContain('Intro');
      expect(page.getMarkdown()).toContain('Outro');
    });
  });

  it('keeps every style of a cell when it is shown and changed', async () => {
    const styled = (rows: string) =>
      table([['Lake']]).replace('</table>', `<tbody>${rows}</tbody></table>`);
    const cell =
      '<tr><td style="width: 30%; padding: 4px; vertical-align: top; ' +
      'color: navy; background: url(lake.png)">Como</td></tr>';
    const content = styled(`${cell}<tr><td>Garda</td></tr>`);
    await open(async (page) => {
      expect(page.getMarkdown()).toBe(slide(place(content)));
      await deleteRow(2)(page);
      expect(page.getMarkdown()).toBe(slide(place(styled(cell))));
    }, content);
  });
});

it('Undo takes the settings of a table on the slide back in one step', async () => {
  await withSlide(slide(table(lakes)), async (page) => {
    await click(
      page.container.querySelector('[aria-label="Edit Table Styles"]'),
    );
    const dialog = document.querySelector('[role="dialog"]');
    await click(dialog?.querySelector('[type="checkbox"]'));
    await click(
      Array.from(dialog?.querySelectorAll('button') ?? []).find(
        (button) => button.textContent === 'Apply',
      ),
    );
    expect(page.getMarkdown()).toContain('data-striped="true"');
    await editor.act(async () => {
      getLexicalEditor(page.container.querySelector(EDITABLE)).dispatchCommand(
        editor.UNDO_COMMAND,
        undefined,
      );
    });
    expect(page.getMarkdown()).toBe(slide(table(lakes)));
  });
});

it('Undo brings the title of a tip with a table back and leaves the table', async () => {
  const tip = note(`Inside\n\n${table(lakes)}`);
  await withSlide(slide(tip), async (page) => {
    const press = (name: 'UNDO_COMMAND' | 'REDO_COMMAND') =>
      editor.act(async () => {
        getLexicalEditor(
          page.container.querySelector(EDITABLE),
        ).dispatchCommand(editor[name], undefined);
      });
    const title =
      Array.from(page.container.querySelectorAll(EDITABLE)).find(
        (field) => field.textContent === 'Trip',
      ) ?? null;
    await editInPlace(title, () => {
      editor.$getRoot().selectEnd().insertText(' plan');
    });
    await leave(title);
    const changed = page.getMarkdown();
    expect(changed).toBe(slide(tip.replace('Trip', 'Trip plan')));
    for (let count = 0; count < 5; count += 1) {
      await press('UNDO_COMMAND');
      expect(shown(page)).toEqual(lakes);
      if (page.getMarkdown() === slide(tip)) break;
    }
    expect(page.getMarkdown()).toBe(slide(tip));
    for (let count = 0; count < 5; count += 1) {
      await press('REDO_COMMAND');
      if (page.getMarkdown() === changed) break;
    }
    expect(page.getMarkdown()).toBe(changed);
  });
});
