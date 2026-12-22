import { setImmediate } from 'timers';
import { execFileSync } from 'child_process';
import type * as Editor from '@mdxeditor/editor';
import type * as Lexical from 'lexical';
import type * as React from 'react';
import type * as ReactDom from 'react-dom/client';

type Bundle = typeof Editor &
  Pick<typeof Lexical, '$getRoot' | 'getNearestEditorFromDOMNode'> &
  Pick<typeof React, 'act' | 'createRef'> &
  Pick<typeof ReactDom, 'createRoot'> & {
    slide: (
      ref: React.RefObject<Editor.MDXEditorMethods>,
      markdown: string,
      onError: (payload: { error: string }) => void,
    ) => React.ReactElement;
  };

/**
 * Loads the real editor with the plugins of this package. Jest replaces the
 * editor with a mock, so the browser modules are bundled together outside jsdom.
 */
function loadEditor(): Bundle {
  const options = {
    stdin: {
      contents: `
        import { MDXEditor, directivesPlugin, listsPlugin, linkPlugin, quotePlugin, realmPlugin, thematicBreakPlugin } from '@mdxeditor/editor';
        import { configureStore } from '@reduxjs/toolkit';
        import { Provider } from 'react-redux';
        import { FxDirectiveDescriptor } from '../cmi5/mdx/editors/FxDirectiveDescriptor';
        import { footnotePlugin } from '../cmi5/mdx/plugins/footnote';
        import { FootnoteDefinitionDescriptor } from '../cmi5/mdx/plugins/footnote/FootnoteDefinitionDescriptor';
        import { FootnoteReferenceDescriptor } from '../cmi5/mdx/plugins/footnote/FootnoteReferenceDescriptor';
        import { htmlPlugin } from '../cmi5/mdx/plugins/html';
        import { mathPlugin } from '../cmi5/mdx/plugins/math';
        import { MathDescriptor } from '../cmi5/mdx/plugins/math/MathDescriptor';
        import { keepBlockPlugin } from '../cmi5/mdx/plugins/shared/keepBlockPlugin';
        import { rc5TablePlugin } from '../cmi5/mdx/plugins/table';
        import { headingsPlugin } from '../cmi5/mdx/plugins/TOC';
        import { editorInPlayback$ } from '../cmi5/mdx/state/vars';
        import { commonAppReducer } from '../redux/commonAppReducer';
        export * from '@mdxeditor/editor';
        export { $getRoot, getNearestEditorFromDOMNode } from 'lexical';
        export { act, createRef } from 'react';
        export { createRoot } from 'react-dom/client';

        const authoring = realmPlugin({ init: realm => realm.pub(editorInPlayback$, false) });
        const store = configureStore({ reducer: { commonApp: commonAppReducer } });
        export const slide = (ref, markdown, onError) => (
          <Provider store={store}>
            <MDXEditor ref={ref} markdown={markdown} onError={onError} plugins={[
              authoring(),
              mathPlugin({ mathEditorDescriptors: [MathDescriptor] }),
              directivesPlugin({ directiveDescriptors: [FxDirectiveDescriptor], escapeUnknownTextDirectives: true }),
              footnotePlugin({
                footnoteDefinitionEditorDescriptors: [FootnoteDefinitionDescriptor],
                footnoteReferenceEditorDescriptors: [FootnoteReferenceDescriptor],
              }),
              keepBlockPlugin(), htmlPlugin(), listsPlugin(), linkPlugin({ disableAutoLink: false }),
              quotePlugin(), rc5TablePlugin(), thematicBreakPlugin(), headingsPlugin(),
            ]} />
          </Provider>
        );
      `,
      loader: 'jsx',
      resolveDir: __dirname,
    },
    bundle: true,
    format: 'iife',
    globalName: 'installedEditor',
    platform: 'browser',
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"test"', global: 'globalThis' },
    loader: { '.svg': 'dataurl', '.png': 'dataurl', '.ttf': 'empty' },
    outfile: 'editor.js',
    write: false,
  };
  const code = execFileSync(
    process.execPath,
    [
      '-e',
      `
    const result = require('esbuild').buildSync(${JSON.stringify(options)});
    process.stdout.write(result.outputFiles.find(file => file.path.endsWith('.js')).text);
  `,
    ],
    { cwd: __dirname, encoding: 'utf8', maxBuffer: 2 ** 28 },
  );
  const script = document.createElement('script');
  let loaded: Bundle | undefined;
  Object.assign(script, {
    ready: (modules: Bundle) => {
      loaded = modules;
    },
  });
  script.textContent = `(() => {
    ${code}
    document.currentScript.ready(installedEditor);
  })();`;
  try {
    document.head.appendChild(script);
    if (!loaded) throw new Error('The editor bundle did not load');
    return loaded;
  } finally {
    script.remove();
  }
}

// React uses a message channel to flush work after each interaction in the browser.
class TaskChannel {
  port1 = { onmessage: () => undefined };
  port2 = { postMessage: () => setImmediate(() => this.port1.onmessage()) };
}

const EDITABLE = '[contenteditable=true]';
let editor: Bundle;
const unexpectedErrors: unknown[][] = [];

beforeAll(() => {
  // The table import logs every cell, and the settings log each missing address.
  const log = console.log;
  jest.spyOn(console, 'log').mockImplementation((...values) => {
    if (
      !/^(normalizeTableCellChildren|result|You must specify NX_PUBLIC_\w+)$/.test(
        String(values[0]),
      )
    ) {
      log(...values);
    }
  });
  // Each cell saves its colour while React is still drawing the table.
  jest.spyOn(console, 'error').mockImplementation((...values) => {
    if (!String(values[0]).includes('flushSync was called from inside')) {
      unexpectedErrors.push(values);
    }
  });
  Object.assign(window, {
    ResizeObserver: class {
      observe = jest.fn();
      unobserve = jest.fn();
      disconnect = jest.fn();
    },
    matchMedia: () => ({
      matches: false,
      addListener: jest.fn(),
      removeListener: jest.fn(),
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    }),
  });
  document.queryCommandSupported = () => false;
  editor = loadEditor();
  Object.assign(window, {
    MessageChannel: TaskChannel,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
}, 60_000);

afterEach(() => {
  expect(unexpectedErrors).toEqual([]);
});

/** Opens the slide in the editor, lets the author work on it and closes it. */
async function withSlide<Result>(
  markdown: string,
  work: (slide: {
    container: HTMLElement;
    getMarkdown: () => string;
  }) => Promise<Result>,
): Promise<Result> {
  const container = document.body.appendChild(document.createElement('div'));
  const root = editor.createRoot(container);
  const ref = editor.createRef<Editor.MDXEditorMethods>();
  const errors: string[] = [];
  try {
    await editor.act(async () =>
      root.render(
        editor.slide(ref, markdown, ({ error }) => errors.push(error)),
      ),
    );
    const result = await work({
      container,
      getMarkdown: () => {
        if (!ref.current) throw new Error('The editor is closed');
        return ref.current.getMarkdown();
      },
    });
    expect(errors).toEqual([]);
    return result;
  } finally {
    await editor.act(async () => root.unmount());
    container.remove();
  }
}

function getLexicalEditor(element: Element | null) {
  const found = element && editor.getNearestEditorFromDOMNode(element);
  if (!found) throw new Error('The text is not open in an editor');
  return found;
}

/** Runs an edit of the text that the element shows. */
const edit = (element: Element | null, change: () => void) =>
  editor.act(async () =>
    getLexicalEditor(element).update(change, { discrete: true }),
  );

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
        await editor.act(async () => {
          content?.dispatchEvent(new FocusEvent('blur'));
        });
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
