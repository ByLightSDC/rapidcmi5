import { setImmediate } from 'timers';
import { execFileSync } from 'child_process';
import type * as Editor from '@mdxeditor/editor';
import type * as Lexical from 'lexical';
import type * as React from 'react';
import type * as ReactDom from 'react-dom/client';

type Bundle = Pick<typeof Lexical, '$getRoot' | 'getNearestEditorFromDOMNode'> &
  Pick<typeof React, 'act' | 'createRef'> &
  Pick<typeof ReactDom, 'createRoot'> & {
    slide: (
      ref: React.RefObject<Editor.MDXEditorMethods>,
      onError: (payload: { error: string }) => void,
    ) => React.ReactElement;
  };

// Jest substitutes the editor, so bundle the browser modules together outside jsdom.
function loadEditor(): Bundle {
  const options = {
    stdin: {
      contents: `
        import { MDXEditor, codeBlockPlugin, linkPlugin, listsPlugin, quotePlugin, realmPlugin } from '@mdxeditor/editor';
        import { configureStore } from '@reduxjs/toolkit';
        import { Provider } from 'react-redux';
        import { htmlPlugin } from '../cmi5/mdx/plugins/html';
        import { mathPlugin } from '../cmi5/mdx/plugins/math';
        import { MathDescriptor } from '../cmi5/mdx/plugins/math/MathDescriptor';
        import { keepBlockPlugin } from '../cmi5/mdx/plugins/shared/keepBlockPlugin';
        import { rc5TablePlugin } from '../cmi5/mdx/plugins/table';
        import { headingsPlugin } from '../cmi5/mdx/plugins/TOC';
        import { editorInPlayback$ } from '../cmi5/mdx/state/vars';
        export { $getRoot, getNearestEditorFromDOMNode } from 'lexical';
        export { act, createRef } from 'react';
        export { createRoot } from 'react-dom/client';

        const authoring = realmPlugin({ init: realm => realm.pub(editorInPlayback$, false) });
        const store = configureStore({ reducer: () => ({}) });
        export const slide = (ref, onError) => (
          <Provider store={store}>
            <MDXEditor ref={ref} markdown="Ready" onError={onError} plugins={[
              authoring(), mathPlugin({ mathEditorDescriptors: [MathDescriptor] }),
              codeBlockPlugin({ codeBlockEditorDescriptors: [
                { priority: 0, match: () => true, Editor: ({ code }) => <pre>{code}</pre> },
              ]}),
              keepBlockPlugin(), htmlPlugin(), listsPlugin(), linkPlugin(), quotePlugin(),
              rc5TablePlugin(), headingsPlugin(),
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

// The table watches its size, and jsdom has no layout that could change.
class StillObserver {
  observe = () => undefined;
  unobserve = () => undefined;
  disconnect = () => undefined;
}

let editor: Bundle;
beforeAll(() => {
  // The table and the equation report each render.
  jest.spyOn(console, 'log').mockImplementation();
  editor = loadEditor();
  Object.assign(window, {
    MessageChannel: TaskChannel,
    ResizeObserver: StillObserver,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
}, 60000);

const EDITABLE = '[contenteditable=true]';
const CELL = `td ${EDITABLE}`;

/** Types a mark at the end of the field and leaves it. */
async function typeMark(field: Element) {
  await editor.act(async () => {
    editor.getNearestEditorFromDOMNode(field)?.update(
      () => {
        editor.$getRoot().selectEnd().insertText('!');
      },
      { discrete: true },
    );
  });
  await editor.act(async () => {
    field.dispatchEvent(new FocusEvent('blur'));
  });
}

/**
 * Opens the slide, types a mark after the table or in every cell and saves. The
 * mark is taken out again, so the result shows only what the editor changed by
 * itself.
 */
async function edit(markdown: string, place: 'paragraph' | 'cells') {
  const container = document.body.appendChild(document.createElement('div'));
  const root = editor.createRoot(container);
  const ref = editor.createRef<Editor.MDXEditorMethods>();
  const errors: string[] = [];
  const checkError = ({ error }: ErrorEvent) => errors.push(String(error));
  window.addEventListener('error', checkError);
  try {
    await editor.act(async () =>
      root.render(editor.slide(ref, ({ error }) => errors.push(error))),
    );
    expect(container.textContent).toBe('Ready');
    await editor.act(async () => ref.current?.setMarkdown(markdown));
    const cells = Array.from(container.querySelectorAll(CELL));
    expect(cells).toHaveLength(markdown.split('<td>').length - 1);
    const formulas = Array.from(
      container.querySelectorAll(`${CELL} .katex annotation`),
      (formula) => formula.textContent,
    );

    // The first field on the page is the slide itself.
    const slideField = container.querySelectorAll(EDITABLE)[0];
    for (const field of place === 'cells' ? cells : [slideField]) {
      await typeMark(field);
    }
    const saved = ref.current?.getMarkdown() ?? '';
    expect(saved.split('!')).toHaveLength(
      place === 'cells' ? cells.length + 1 : 2,
    );
    expect(saved).toMatch(
      /^<table class="rc5-table">.*<\/table>\n\nEnding!?$/s,
    );
    return { formulas, saved: saved.replaceAll('!', '') };
  } finally {
    await editor.act(async () => root.unmount());
    container.remove();
    window.removeEventListener('error', checkError);
    expect(errors).toEqual([]);
  }
}

/** Edits the paragraph after the table, then reopens the slide and edits its cells. */
async function saveTwice(markdown: string) {
  const first = await edit(markdown, 'paragraph');
  const second = await edit(first.saved, 'cells');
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
  const formula = '\\frac{a_1}{b^2}';
  const markdown = table(`Area $${formula}$ wide`);
  let result: { saved: string; reopened: (string | null)[] };
  beforeEach(async () => {
    const { formulas, saved } = await edit(markdown, place);
    expect(formulas).toEqual([formula]);
    const reopened = (await edit(saved, place)).formulas;
    result = { saved, reopened };
  });
  // The learner sees the source of the equation instead of the equation.
  it.failing('stays an equation', () => {
    expect(result).toEqual({ saved: markdown, reopened: [formula] });
  });
});

describe('a link that opens a new window', () => {
  const markdown = table(
    'See the <a href="https://example.com/map" target="_blank" rel="noopener noreferrer">map</a> first',
  );
  it('keeps its target when only the text after the table changes', async () => {
    expect((await edit(markdown, 'paragraph')).saved).toBe(markdown);
  });

  describe('after editing its cell', () => {
    let saved: string;
    beforeEach(async () => {
      saved = (await edit(markdown, 'cells')).saved;
      expect(saved).toContain('>map</a> first</td>');
    });
    // The author loses the choice to open the link in a new window.
    it.failing('keeps its target', () => {
      expect(saved).toBe(markdown);
    });
  });
});
