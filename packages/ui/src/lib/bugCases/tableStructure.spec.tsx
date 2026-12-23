import {
  EDITABLE,
  edit,
  editor,
  leave,
  setUpEditor,
  withSlide,
} from './editorHarness.spec.helper';

setUpEditor({
  plugins: ['math', 'directives', 'footnote', 'quote', 'thematicBreak'],
  // Each cell saves its colour while React is still drawing the table.
  allowedConsoleErrors: ['flushSync was called from inside'],
});

interface Cell {
  tag: string;
  text: string;
  colSpan: number;
  rowSpan: number;
}

const cell = (tag: string, text: string, spans: Partial<Cell> = {}): Cell => ({
  tag,
  text,
  colSpan: 1,
  rowSpan: 1,
  ...spans,
});

const getTexts = (rows: Cell[][]) =>
  rows.map((row) => row.map(({ text }) => text));

/** Returns the cells of the table that hold text, without the table tools. */
const getCells = (container: HTMLElement): Cell[][] =>
  Array.from(container.querySelectorAll('tr'), (row) =>
    Array.from(row.cells).flatMap((element) => {
      const text = element.querySelector(EDITABLE)?.textContent;
      return typeof text === 'string'
        ? [
            cell(element.tagName.toLowerCase(), text, {
              colSpan: element.colSpan,
              rowSpan: element.rowSpan,
            }),
          ]
        : [];
    }),
  ).filter((row) => row.length > 0);

const createTable = (rows: string) =>
  `<table class="rc5-table">${rows}</table>`;
const createSlide = (table: string, lastText = 'Bring water') =>
  `${table}\n\n${lastText}`;

/** Opens a slide with the table and edits only the paragraph after it. */
const editAfterTable = (table: string) =>
  withSlide(createSlide(table), async ({ container, getMarkdown }) => {
    const shown = getCells(container);
    await edit(container.querySelector(EDITABLE), () => {
      editor.$getRoot().selectEnd().insertText(' and food');
    });
    return { shown, saved: getMarkdown() };
  });

const afterEdit = (table: string) => createSlide(table, 'Bring water and food');

type Edited = Awaited<ReturnType<typeof editAfterTable>>;

describe('merged cells', () => {
  const removeSpans = (markdown: string) =>
    markdown.replace(/ (col|row)span="2"/g, '');

  it('keeps a table without merged cells', async () => {
    const table = createTable(
      '<thead><tr><th>Day</th><th>Hike</th></tr></thead>' +
        '<tbody><tr><td>One</td><td>Ridge</td></tr></tbody>',
    );
    const { shown, saved } = await editAfterTable(table);
    expect(shown).toEqual([
      [cell('th', 'Day'), cell('th', 'Hike')],
      [cell('td', 'One'), cell('td', 'Ridge')],
    ]);
    expect(saved).toBe(afterEdit(table));
  });

  describe('across two columns', () => {
    const table = createTable(
      '<thead><tr><th colspan="2">Hikes</th></tr></thead>' +
        '<tbody><tr><td>One</td><td>Ridge</td></tr></tbody>',
    );
    let edited: Edited;

    beforeAll(async () => {
      edited = await editAfterTable(table);
      expect(getTexts(edited.shown)).toEqual([['Hikes'], ['One', 'Ridge']]);
      expect(removeSpans(edited.saved)).toBe(afterEdit(removeSpans(table)));
    });

    // The author sees a heading over one column although it covers two columns.
    it.failing('shows the heading over both columns', () => {
      expect(edited.shown).toEqual([
        [cell('th', 'Hikes', { colSpan: 2 })],
        [cell('td', 'One'), cell('td', 'Ridge')],
      ]);
    });

    // Editing other text on the slide makes the heading cover only one column.
    it.failing('saves the heading over both columns', () => {
      expect(edited.saved).toBe(afterEdit(table));
    });
  });

  describe('across two rows', () => {
    const table = createTable(
      '<thead><tr><th>Day</th><th>Hike</th></tr></thead>' +
        '<tbody><tr><td rowspan="2">One</td><td>Ridge</td></tr>' +
        '<tr><td>Lake</td></tr></tbody>',
    );
    let edited: Edited;

    beforeAll(async () => {
      edited = await editAfterTable(table);
      expect(getTexts(edited.shown)).toEqual([
        ['Day', 'Hike'],
        ['One', 'Ridge'],
        ['Lake'],
      ]);
      expect(removeSpans(edited.saved)).toBe(afterEdit(removeSpans(table)));
    });

    // The author sees the second hike in the column of the days.
    it.failing('shows the day beside both hikes', () => {
      expect(edited.shown).toEqual([
        [cell('th', 'Day'), cell('th', 'Hike')],
        [cell('td', 'One', { rowSpan: 2 }), cell('td', 'Ridge')],
        [cell('td', 'Lake')],
      ]);
    });

    // Editing other text on the slide moves the second hike under the days.
    it.failing('saves the day beside both hikes', () => {
      expect(edited.saved).toBe(afterEdit(table));
    });
  });
});

describe('a table without a heading row', () => {
  const table = createTable(
    '<tbody><tr><td>Tent</td><td>Two</td></tr>' +
      '<tr><td>Stove</td><td>One</td></tr></tbody>',
  );
  let edited: Edited;

  /** Removes the only difference between heading cells and data cells. */
  const removeHeadings = (markdown: string) =>
    markdown.replace(/<\/?(thead|tbody)>/g, '').replace(/<(\/?)th>/g, '<$1td>');

  beforeAll(async () => {
    edited = await editAfterTable(table);
    expect(getTexts(edited.shown)).toEqual([
      ['Tent', 'Two'],
      ['Stove', 'One'],
    ]);
    expect(removeHeadings(edited.saved)).toBe(afterEdit(removeHeadings(table)));
  });

  // The author sees the first row of data as the headings of the columns.
  it.failing('shows the first row as data', () => {
    expect(edited.shown).toEqual([
      [cell('td', 'Tent'), cell('td', 'Two')],
      [cell('td', 'Stove'), cell('td', 'One')],
    ]);
  });

  // Editing other text on the slide turns the first row of data into headings.
  it.failing('saves the first row as data', () => {
    expect(edited.saved).toBe(afterEdit(table));
  });
});

describe('a bold link in a table cell', () => {
  const boldInLink = '<a href="./ridge.html"><strong>Ridge map</strong></a>';
  const linkInBold = '<strong><a href="./ridge.html">Ridge map</a></strong>';
  const createMapTable = (content: string) =>
    createTable(
      '<thead><tr><th>Map</th></tr></thead>' +
        `<tbody><tr><td>${content}</td></tr></tbody>`,
    );

  /** Types at the end of the data cell and leaves the cell. */
  const editCell = (link: string) =>
    withSlide(
      createSlide(createMapTable(`${link} of the lake`)),
      async ({ container, getMarkdown }) => {
        const content = container.querySelector(`td ${EDITABLE}`);
        await edit(content, () => {
          editor.$getRoot().selectEnd().insertText(' shore');
        });
        expect(content?.textContent).toBe('Ridge map of the lake shore');
        await leave(content);
        return getMarkdown();
      },
    );

  const expected = createSlide(
    createMapTable(`${boldInLink} of the lake shore`),
  );

  it('keeps bold text inside the link', async () => {
    expect(await editCell(boldInLink)).toBe(expected);
  });

  describe('with the link inside the bold text', () => {
    let saved: string;

    beforeAll(async () => {
      saved = await editCell(linkInBold);
      const removeBold = (markdown: string) =>
        markdown.replace(/<\/?strong>/g, '');
      expect(removeBold(saved)).toBe(removeBold(expected));
    });

    // Typing in the cell makes the link lose its bold text.
    it.failing('keeps the link bold', () => {
      // Both orders of the two elements show the same bold link.
      expect(saved.replace(linkInBold, boldInLink)).toBe(expected);
    });
  });
});
