import { setImmediate } from 'timers';
import { execFileSync } from 'child_process';
import type * as Link from '@lexical/link';
import type * as Selection from '@lexical/selection';
import type * as Editor from '@mdxeditor/editor';
import type * as Lexical from 'lexical';
import type * as React from 'react';
import type * as ReactDom from 'react-dom/client';

/** The plugins that only some of the specs load, by their name in the entry. */
type OptionalPlugin =
  | 'codeBlock'
  | 'directives'
  | 'footnote'
  | 'listFormatting'
  | 'math'
  | 'quote'
  | 'thematicBreak';

type Bundle = Pick<
  typeof Lexical,
  | '$getRoot'
  | '$isElementNode'
  | '$setSelection'
  | 'INSERT_PARAGRAPH_COMMAND'
  | 'DELETE_CHARACTER_COMMAND'
  | '$getSelection'
  | '$isRangeSelection'
  | 'FORMAT_TEXT_COMMAND'
  | 'getNearestEditorFromDOMNode'
  | 'REDO_COMMAND'
  | 'UNDO_COMMAND'
> &
  Pick<typeof Link, 'TOGGLE_LINK_COMMAND'> &
  Pick<typeof Selection, '$patchStyleText'> &
  Pick<typeof React, 'act' | 'createRef'> &
  Pick<typeof ReactDom, 'createRoot'> & {
    CHANGE_TEXT_FX: Lexical.LexicalCommand<unknown>;
    slide: (
      ref: React.RefObject<Editor.MDXEditorMethods>,
      markdown: string,
      onError: (payload: { error: string }) => void,
      optional: OptionalPlugin[],
    ) => React.ReactElement;
  };

// The order of the plugins is the same in every spec, whichever of them it loads.
const entry = `
  import { MDXEditor, codeBlockPlugin, directivesPlugin, linkPlugin, listsPlugin, quotePlugin, realmPlugin, thematicBreakPlugin } from '@mdxeditor/editor';
  import { configureStore } from '@reduxjs/toolkit';
  import { Provider } from 'react-redux';
  import { AdmonitionDirectiveDescriptor } from '../cmi5/mdx/editors/AdmonitionDirectiveDescriptor';
  import { FxDirectiveDescriptor } from '../cmi5/mdx/editors/FxDirectiveDescriptor';
  import { footnotePlugin } from '../cmi5/mdx/plugins/footnote';
  import { FootnoteDefinitionDescriptor } from '../cmi5/mdx/plugins/footnote/FootnoteDefinitionDescriptor';
  import { FootnoteReferenceDescriptor } from '../cmi5/mdx/plugins/footnote/FootnoteReferenceDescriptor';
  import { htmlPlugin } from '../cmi5/mdx/plugins/html';
  import { mathPlugin } from '../cmi5/mdx/plugins/math';
  import { MathDescriptor } from '../cmi5/mdx/plugins/math/MathDescriptor';
  import { keepBlockPlugin } from '../cmi5/mdx/plugins/shared/keepBlockPlugin';
  import { rc5TablePlugin } from '../cmi5/mdx/plugins/table';
  import { listFormattingPlugin } from '../cmi5/mdx/plugins/listFormatting';
  import { headingsPlugin } from '../cmi5/mdx/plugins/TOC';
  import { editorInPlayback$ } from '../cmi5/mdx/state/vars';
  import { commonAppReducer } from '../redux/commonAppReducer';
  export {
    $getRoot, $isElementNode, $setSelection, FORMAT_TEXT_COMMAND, getNearestEditorFromDOMNode,
    REDO_COMMAND, UNDO_COMMAND, INSERT_PARAGRAPH_COMMAND, DELETE_CHARACTER_COMMAND, $getSelection, $isRangeSelection,
  } from 'lexical';
  export { TOGGLE_LINK_COMMAND } from '@lexical/link';
  export { $patchStyleText } from '@lexical/selection';
  export { act, createRef } from 'react';
  export { CHANGE_TEXT_FX } from '../cmi5/mdx/plugins/fx/vars';
  export { createRoot } from 'react-dom/client';

  const authoring = realmPlugin({ init: realm => realm.pub(editorInPlayback$, false) });
  const store = configureStore({ reducer: { commonApp: commonAppReducer } });
  export const slide = (ref, markdown, onError, optional) => {
    const when = (name, create) => optional.includes(name) ? [create()] : [];
    return (
      <Provider store={store}>
        <MDXEditor ref={ref} markdown={markdown} onError={onError} plugins={[
          authoring(),
          ...when('math', () => mathPlugin({ mathEditorDescriptors: [MathDescriptor] })),
          ...when('directives', () => directivesPlugin({
            directiveDescriptors: [AdmonitionDirectiveDescriptor, FxDirectiveDescriptor],
            escapeUnknownTextDirectives: true,
          })),
          ...when('footnote', () => footnotePlugin({
            footnoteDefinitionEditorDescriptors: [FootnoteDefinitionDescriptor],
            footnoteReferenceEditorDescriptors: [FootnoteReferenceDescriptor],
          })),
          ...when('codeBlock', () => codeBlockPlugin({ codeBlockEditorDescriptors: [
            { priority: 0, match: () => true, Editor: ({ code }) => <pre>{code}</pre> },
          ]})),
          keepBlockPlugin(), htmlPlugin(), listsPlugin(), linkPlugin(),
          ...when('listFormatting', () => listFormattingPlugin()),
          ...when('quote', () => quotePlugin()),
          rc5TablePlugin(),
          ...when('thematicBreak', () => thematicBreakPlugin()),
          headingsPlugin(),
        ]} />
      </Provider>
    );
  };
`;

/**
 * Loads the real editor with the plugins of this package. Jest replaces the
 * editor with a mock, so the browser modules are bundled together outside jsdom.
 * Paths in the entry are relative to this folder.
 */
function loadEditor(): Bundle {
  const options = {
    stdin: { contents: entry, loader: 'jsx', resolveDir: __dirname },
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

// The table watches its size, and jsdom has no layout that could change.
class StillObserver {
  observe = () => undefined;
  unobserve = () => undefined;
  disconnect = () => undefined;
}

// The tables and equations log each render, and the settings log each missing address.
const KNOWN_LOG =
  /^(normalizeTableCellChildren|result|MathDescriptor isInline=|inline math|You must specify NX_PUBLIC_\w+)$/;

interface EditorOptions {
  /** A spec loads only the plugins that its slides need. */
  plugins: OptionalPlugin[];
  /**
   * Opens each slide in an editor that already shows another one, as a change
   * of slide does. Otherwise the editor starts with the slide.
   */
  replacesSlide?: boolean;
  /**
   * With a list, a case fails on every console error that contains none of these
   * texts. Without it console errors are only printed, because a marked citation
   * case causes one. An uncaught error fails the slide either way.
   */
  allowedConsoleErrors?: string[];
}

/** The real editor, which is ready once the setup of the spec has run. */
export let editor: Bundle;
let options: EditorOptions;

/** Loads the editor before the first case of the spec. */
export function setUpEditor(chosen: EditorOptions) {
  options = chosen;
  const { allowedConsoleErrors } = chosen;
  const unexpectedErrors: unknown[][] = [];

  beforeAll(() => {
    const log = console.log;
    jest.spyOn(console, 'log').mockImplementation((...values) => {
      if (!KNOWN_LOG.test(String(values[0]))) log(...values);
    });
    if (allowedConsoleErrors) {
      jest.spyOn(console, 'error').mockImplementation((...values) => {
        const message = String(values[0]);
        if (!allowedConsoleErrors.some((text) => message.includes(text))) {
          unexpectedErrors.push(values);
        }
      });
    }
    editor = loadEditor();
    Object.assign(window, {
      MessageChannel: TaskChannel,
      ResizeObserver: StillObserver,
      IS_REACT_ACT_ENVIRONMENT: true,
    });
    // The editor scrolls to the selection, which has no position in jsdom.
    Range.prototype.getBoundingClientRect = () =>
      document.body.getBoundingClientRect();
  }, 60_000);

  afterEach(() => {
    expect(unexpectedErrors).toEqual([]);
  });
}

/**
 * Opens the slide in the editor. Closing it checks that the editor and the page
 * reported no error in the meantime.
 */
export async function openSlide(markdown: string) {
  const { plugins, replacesSlide } = options;
  const container = document.body.appendChild(document.createElement('div'));
  const root = editor.createRoot(container);
  const ref = editor.createRef<Editor.MDXEditorMethods>();
  const errors: string[] = [];
  const addError = ({ error }: { error?: unknown }) =>
    errors.push(String(error));
  window.addEventListener('error', addError);
  const close = async () => {
    await editor.act(async () => root.unmount());
    container.remove();
    window.removeEventListener('error', addError);
    expect(errors).toEqual([]);
  };
  try {
    const start = replacesSlide ? 'Ready' : markdown;
    await editor.act(async () =>
      root.render(editor.slide(ref, start, addError, plugins)),
    );
    if (replacesSlide) {
      expect(container.textContent).toBe('Ready');
      await editor.act(async () => ref.current?.setMarkdown(markdown));
    }
  } catch (error) {
    await close();
    throw error;
  }
  return {
    container,
    /** The errors so far. A case that expects one takes it out of the list. */
    errors,
    getMarkdown: () => {
      if (!ref.current) throw new Error('The editor is closed');
      return ref.current.getMarkdown();
    },
    close,
  };
}

/** Opens the slide in the editor, lets the author work on it and closes it. */
export async function withSlide<Result>(
  markdown: string,
  work: (slide: Awaited<ReturnType<typeof openSlide>>) => Promise<Result>,
): Promise<Result> {
  const slide = await openSlide(markdown);
  try {
    return await work(slide);
  } finally {
    await slide.close();
  }
}

/** Finds every field that takes text. The first on the page is the slide itself. */
export const EDITABLE = '[contenteditable=true]';

export function getLexicalEditor(element: Element | null) {
  const found = element && editor.getNearestEditorFromDOMNode(element);
  if (!found) throw new Error('The text is not open in an editor');
  return found;
}

/** Runs an edit of the text that the element shows. */
export const edit = (element: Element | null, change: () => void) =>
  editor.act(async () =>
    getLexicalEditor(element).update(change, { discrete: true }),
  );

/** Leaves the field, which saves the text of a table cell into the slide. */
export const leave = (field: Element | null) =>
  editor.act(async () => {
    if (!field) throw new Error('There is no field to leave');
    field.dispatchEvent(new FocusEvent('blur'));
  });
