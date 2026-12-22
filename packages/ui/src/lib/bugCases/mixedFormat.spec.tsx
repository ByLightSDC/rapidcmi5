import { setImmediate } from 'timers';
import { execFileSync } from 'child_process';
import type * as Selection from '@lexical/selection';
import type * as Editor from '@mdxeditor/editor';
import type * as Lexical from 'lexical';
import type * as React from 'react';
import type * as ReactDom from 'react-dom/client';

type Bundle = typeof Editor &
  Pick<
    typeof Lexical,
    | '$getRoot'
    | '$isElementNode'
    | '$setSelection'
    | 'FORMAT_TEXT_COMMAND'
    | 'getNearestEditorFromDOMNode'
  > &
  Pick<typeof Selection, '$patchStyleText'> &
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
        export {
          $getRoot, $isElementNode, $setSelection, FORMAT_TEXT_COMMAND, getNearestEditorFromDOMNode,
        } from 'lexical';
        export { $patchStyleText } from '@lexical/selection';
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
  // The settings of the package log every address that a test run leaves out.
  const log = console.log;
  jest.spyOn(console, 'log').mockImplementation((...values) => {
    if (!String(values[0]).startsWith('You must specify NX_PUBLIC_')) {
      log(...values);
    }
  });
  jest.spyOn(console, 'error').mockImplementation((...values) => {
    unexpectedErrors.push(values);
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
  // The editor measures the selection, and jsdom has no layout.
  Range.prototype.getBoundingClientRect = () =>
    document.body.getBoundingClientRect();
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

const RED = '#d32f2f';
const GREEN = '#2e7d32';
const color = (value: string, content: string) =>
  `<span style="color: ${value};">${content}</span>`;

interface Formatting {
  text: string;
  format?: Lexical.TextFormatType;
  color?: string;
}

/** Selects the text and formats it with the same calls as the toolbar. */
const applyFormatting = (
  element: Element | null,
  { text, format, color }: Formatting,
) =>
  edit(element, () => {
    const node = editor
      .$getRoot()
      .getAllTextNodes()
      .find((candidate) => candidate.getTextContent().includes(text));
    if (!node) throw new Error(`The slide does not show ${text}`);
    const start = node.getTextContent().indexOf(text);
    const selection = node.select(start, start + text.length);
    if (format) {
      getLexicalEditor(element).dispatchCommand(
        editor.FORMAT_TEXT_COMMAND,
        format,
      );
    }
    if (color) editor.$patchStyleText(selection, { color });
  });

/** Returns each piece of the first paragraph with its formats and its style. */
const getPieces = (element: Element | null) =>
  getLexicalEditor(element).read(() => {
    const paragraph = editor.$getRoot().getFirstChild();
    if (!editor.$isElementNode(paragraph)) {
      throw new Error('The slide has no first paragraph');
    }
    const formats = ['bold', 'strikethrough', 'subscript'] as const;
    return paragraph
      .getAllTextNodes()
      .map((node) => [
        node.getTextContent(),
        formats.filter((format) => node.hasFormat(format)).join(' '),
        node.getStyle(),
      ]);
  });

const createSlide = (paragraph: string, lastText = 'Other') =>
  `${paragraph}\n\n${lastText}`;

/** Formats the first paragraph, edits the last one and saves the slide. */
const formatAndSave = (markdown: string, formatting: Formatting[] = []) =>
  withSlide(markdown, async ({ container, getMarkdown }) => {
    const element = container.querySelector(EDITABLE);
    for (const step of formatting) await applyFormatting(element, step);
    const pieces = getPieces(element);
    await edit(element, () => {
      // A click in another paragraph starts without the formats of the last word.
      editor.$setSelection(null);
      editor.$getRoot().selectEnd().insertText('!');
    });
    return { pieces, saved: getMarkdown() };
  });

/** Saves the slide, then reopens it and saves it again. */
async function saveTwice(paragraph: string, formatting?: Formatting[]) {
  const first = await formatAndSave(createSlide(paragraph), formatting);
  const second = await formatAndSave(first.saved);
  return { first: first.saved, second: second.saved };
}

/** Removes the tags and the marks of Markdown that format text. */
const getWords = (markdown: string) => markdown.replace(/<[^>]*>|[*~]/g, '');

describe('colour and bold text', () => {
  it('keeps text that is only coloured or only bold', async () => {
    const { first, second } = await saveTwice('Mind the red and bold signs', [
      { text: 'red', color: RED },
      { text: 'bold', format: 'bold' },
    ]);
    const paragraph = `Mind the ${color(RED, 'red')} and **bold** signs`;
    expect(first).toBe(createSlide(paragraph, 'Other!'));
    expect(second).toBe(createSlide(paragraph, 'Other!!'));
  });

  describe('when the author makes a word bold and red', () => {
    const paragraph = `Mind ${color(RED, '**Danger**')} signs`;
    let second: string;

    beforeAll(async () => {
      const saved = await saveTwice('Mind Danger signs', [
        { text: 'Danger', format: 'bold' },
        { text: 'Danger', color: RED },
      ]);
      expect(saved.first).toBe(createSlide(paragraph, 'Other!'));
      second = saved.second;
      expect(second.replace(/<[^>]*>/g, '')).toBe(
        createSlide('Mind **Danger** signs', 'Other!!'),
      );
    });

    // Saving the reopened slide removes the colour of the bold word.
    it.failing('keeps the colour after the slide is reopened', () => {
      expect(second).toBe(createSlide(paragraph, 'Other!!'));
    });
  });

  describe('when the source has a red word inside bold marks', () => {
    let first: string;

    beforeAll(async () => {
      const source = createSlide(`Mind **${color(RED, 'Danger')}** signs`);
      first = (await formatAndSave(source)).saved;
      expect(first.replaceAll('**', '')).toBe(
        createSlide(`Mind ${color(RED, 'Danger')} signs`, 'Other!'),
      );
    });

    // Editing other text on the slide makes the red word lose its bold format.
    it.failing('keeps the word bold', () => {
      expect(first).toBe(
        createSlide(`Mind ${color(RED, '**Danger**')} signs`, 'Other!'),
      );
    });
  });

  describe('when two words of a bold text have different colours', () => {
    let first: string;

    beforeAll(async () => {
      const saved = await formatAndSave(createSlide('Stop Go now'), [
        { text: 'Stop Go', format: 'bold' },
        { text: 'Stop', color: RED },
        { text: 'Go', color: GREEN },
      ]);
      expect(saved.pieces).toEqual([
        ['Stop', 'bold', `color: ${RED};`],
        [' ', 'bold', ''],
        ['Go', 'bold', `color: ${GREEN};`],
        [' now', '', ''],
      ]);
      first = saved.saved;
      expect(getWords(first)).toBe(createSlide('Stop Go now', 'Other!'));
    });

    // The learner sees four stars between the two coloured words.
    it.failing('saves no visible marks between the words', () => {
      expect(first).toBe(
        createSlide(
          `${color(RED, '**Stop**')} ${color(GREEN, '**Go**')} now`,
          'Other!',
        ),
      );
    });
  });
});

describe('bold key labels', () => {
  const boldLabels = [
    { text: 'Ctrl', bold: 'Ctrl' },
    { text: 'C', bold: 'C' },
  ];
  const getLastParagraph = (markdown: string) => markdown.split('\n\n').at(-1);

  /** Reopens the slide that was saved twice and reads its first paragraph. */
  const saveTwiceAndShow = async (source: string) => {
    const { first, second } = await saveTwice(source);
    expect(getLastParagraph(first)).toBe('Other!');
    expect(getLastParagraph(second)).toBe('Other!!');
    const shown = await withSlide(second, async ({ container }) => {
      const paragraph = container.querySelector(`${EDITABLE} > p`);
      return {
        text: paragraph?.textContent,
        labels: Array.from(
          paragraph?.querySelectorAll('kbd') ?? [],
          (label) => ({
            text: label.textContent,
            bold: label.querySelector('strong')?.textContent,
          }),
        ),
      };
    });
    return { second, shown };
  };

  it('keeps labels with the bold marks inside the keys', async () => {
    const source = 'Press <kbd>**Ctrl**</kbd> <kbd>**C**</kbd> to stop';
    const { second, shown } = await saveTwiceAndShow(source);
    expect(second).toBe(createSlide(source, 'Other!!'));
    expect(shown.text).toBe('Press Ctrl C to stop');
    expect(shown.labels).toEqual(boldLabels);
  });

  describe('with a space between them', () => {
    let shown: Awaited<ReturnType<typeof saveTwiceAndShow>>['shown'];

    beforeAll(async () => {
      ({ shown } = await saveTwiceAndShow(
        'Press **<kbd>Ctrl</kbd> <kbd>C</kbd>** to stop',
      ));
      expect(shown.text?.replace(/\*/g, '')).toBe('Press Ctrl C to stop');
      expect(shown.labels.map(({ text }) => text)).toEqual(['Ctrl', 'C']);
    });

    // The learner sees four stars between the two key labels.
    it.failing('shows no marks between the labels', () => {
      expect(shown.text).toBe('Press Ctrl C to stop');
    });

    // The learner sees plain key labels where the author made them bold.
    it.failing('keeps the labels bold', () => {
      expect(shown.labels).toEqual(boldLabels);
    });
  });
});

describe('a subscript inside formatted text', () => {
  it('keeps the subscript of a bold formula', async () => {
    const { first, second } = await saveTwice('Use H2O here', [
      { text: 'H2O', format: 'bold' },
      { text: '2', format: 'subscript' },
    ]);
    expect(first).toBe(createSlide('Use **H<sub>2</sub>O** here', 'Other!'));
    expect(second).toBe(createSlide('Use **H<sub>2</sub>O** here', 'Other!!'));
  });

  describe('when the formula is struck through', () => {
    let first: string;

    beforeAll(async () => {
      const saved = await formatAndSave(createSlide('Use H2O here'), [
        { text: 'H2O', format: 'strikethrough' },
        { text: '2', format: 'subscript' },
      ]);
      expect(saved.pieces).toEqual([
        ['Use ', '', ''],
        ['H', 'strikethrough', ''],
        ['2', 'strikethrough subscript', ''],
        ['O', 'strikethrough', ''],
        [' here', '', ''],
      ]);
      first = saved.saved;
      expect(getWords(first)).toBe(createSlide('Use H2O here', 'Other!'));
    });

    // The learner sees tildes on both sides of the subscript.
    it.failing('saves no visible marks around the subscript', () => {
      expect(first).toBe(createSlide('Use ~~H<sub>2</sub>O~~ here', 'Other!'));
    });
  });
});
