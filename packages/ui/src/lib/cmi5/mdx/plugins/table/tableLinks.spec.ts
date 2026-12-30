import {
  edit,
  editor,
  getLexicalEditor,
  setUpEditor,
  withSlide,
} from '../../../../bugCases/editorHarness.spec.helper';

setUpEditor({
  plugins: [],
  // Each cell saves its colour while React is still drawing the table.
  allowedConsoleErrors: ['flushSync was called from inside'],
});

/** Opens the table and returns the fill and the link colour of each cell with a link. */
const getLinkCells = (attributes: string, cells: string[]) =>
  withSlide(
    `<table class="rc5-table"${attributes}><thead><tr><th>Lake</th></tr></thead>` +
      `<tbody>${cells.map((cell) => `<tr>${cell}</tr>`).join('')}</tbody></table>`,
    async ({ container }) =>
      Array.from(container.querySelectorAll('a'), (link) => {
        const style = link.closest<HTMLElement>('td, th')?.style;
        return [
          style?.backgroundColor,
          style?.getPropertyValue('--rc-link-on-fill'),
        ];
      }),
  );

const link = '<a href="https://example.org/">Como</a>';

describe('links in a table', () => {
  it('leave a plain address as text until the author links it', async () => {
    const url = 'https://example.com/';
    await withSlide(
      `| Header |\n| --- |\n| ${url} |`,
      async ({ container }) => {
        const field = container.querySelector('td [contenteditable=true]');
        expect(field?.textContent).toBe(url);
        expect(field?.querySelector('a')).toBeNull();
        await edit(field, () => {
          editor.$getRoot().getAllTextNodes()[0].select(0, url.length);
          getLexicalEditor(field).dispatchCommand(
            editor.TOGGLE_LINK_COMMAND,
            url,
          );
        });
        expect(field?.querySelector('a')?.textContent).toBe(url);
        expect(field?.querySelector('a')?.getAttribute('href')).toBe(url);
      },
    );
  });

  it('take a colour for the fill of a striped row', async () => {
    expect(
      await getLinkCells(' data-striped="true"', [
        `<td>${link}</td>`,
        `<td>${link}</td>`,
      ]),
    ).toEqual([
      ['rgb(214, 228, 247)', '#165F6C'],
      ['rgb(255, 255, 255)', '#165F6C'],
    ]);
  });

  it('take a colour for the fill that the author chose', async () => {
    expect(
      await getLinkCells('', [
        `<td style="background-color: #000000">${link}</td>`,
      ]),
    ).toEqual([['rgb(0, 0, 0)', '#BDE6EB']]);
  });

  it('keep the colour of the slide in a cell without a fill', async () => {
    expect(await getLinkCells('', [`<td>${link}</td>`])).toEqual([
      ['transparent', ''],
    ]);
  });
});
