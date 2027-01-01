import { setImmediate } from 'timers';
import { execFileSync } from 'child_process';
import type * as Editor from '@mdxeditor/editor';
import type * as Lexical from 'lexical';
import type * as React from 'react';
import type * as ReactDom from 'react-dom/client';
import type * as Ui from '@rapid-cmi5/ui';
import type { FootnoteReference } from 'mdast';

type Bundle = typeof Editor &
  Pick<
    typeof Lexical,
    | '$createParagraphNode'
    | '$createTextNode'
    | '$getRoot'
    | '$getSelection'
    | '$isElementNode'
    | '$isTextNode'
    | '$setSelection'
    | 'CLEAR_HISTORY_COMMAND'
    | 'getNearestEditorFromDOMNode'
    | 'KEY_BACKSPACE_COMMAND'
    | 'KEY_DELETE_COMMAND'
    | 'REDO_COMMAND'
    | 'UNDO_COMMAND'
  > &
  Pick<typeof React, 'act' | 'createRef'> &
  Pick<typeof ReactDom, 'createRoot'> &
  Pick<
    typeof Ui,
    | 'captureFields'
    | 'flushPendingFields'
    | 'getFieldDrafts'
    | 'takeFieldDrafts'
  > & {
    animate: (editor: Lexical.LexicalEditor) => void;
    FootnoteReferenceNode: new (
      mdastNode: FootnoteReference,
      label: string,
    ) => Lexical.LexicalNode;
    /** Shows the blocks as a learner sees them, or their forms again. */
    setPreview: (open: boolean) => void;
    clearFieldHistory: () => void;
    /** The choice of the Text Fx panel for the effect with the key. */
    CHANGE_TEXT_FX: Lexical.LexicalCommand<{
      attributes: { type: string; color: string };
      id: string;
    }>;
    slide: (
      ref: React.RefObject<Editor.MDXEditorMethods>,
      isAsServed: boolean,
    ) => React.ReactElement;
  };

// Jest substitutes the editor, so bundle the browser modules together outside jsdom.
function loadEditor(): Bundle {
  const options = {
    stdin: {
      contents: `
        import { DirectiveWrapper } from '../../plugins/animation/wrapping/DirectiveWrapper';
        import { exportVisitors$, jsxComponentDescriptors$, jsxIsAvailable$, syntaxExtensions$ } from '@mdxeditor/editor';
        import { MDXEditor, directivesPlugin, codeBlockPlugin, realmPlugin } from '@mdxeditor/editor';
        import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
        import { Provider } from 'react-redux';
        import { ThemeProvider } from '@mui/material/styles';
        import * as ui from '@rapid-cmi5/ui';
        import { store } from '../../../../state/store/store';
        import { ActivityDirectiveDescriptor } from './ActivityDirectiveDescriptor';
        import { LayoutBoxDirectiveDescriptor } from './layout-box/LayoutBoxDirectiveDescriptor';
        import { htmlPlugin } from '../../../../../../../ui/src/lib/cmi5/mdx/plugins/html';
        import { keepBlockPlugin } from '../../../../../../../ui/src/lib/cmi5/mdx/plugins/shared/keepBlockPlugin';
        import { historyState$ } from '../../../../../../../ui/src/lib/cmi5/mdx/plugins/history/vars';
        import { imageUploadHandler$ } from '../../../../../../../ui/src/lib/cmi5/mdx/plugins/image/methods';
        import { createEmptyHistoryState } from '@lexical/history';
        import { Fragment, StrictMode } from 'react';
        export { CHANGE_TEXT_FX } from '../../../../../../../ui/src/lib/cmi5/mdx/plugins/fx/vars';
        export { FootnoteReferenceNode } from '../../../../../../../ui/src/lib/cmi5/mdx/plugins/footnote/FootnoteReferenceNode';
        export * from '@mdxeditor/editor';
        export { CLEAR_HISTORY_COMMAND, $createParagraphNode, $createTextNode, $getRoot, $getSelection, $isElementNode, $isTextNode, $setSelection, getNearestEditorFromDOMNode, KEY_BACKSPACE_COMMAND, KEY_DELETE_COMMAND, REDO_COMMAND, UNDO_COMMAND } from 'lexical';
        export { act, createRef } from 'react';
        export { createRoot } from 'react-dom/client';
        export { captureFields, flushPendingFields, getFieldDrafts, takeFieldDrafts } from '@rapid-cmi5/ui';

        const directiveDescriptors = [
          ActivityDirectiveDescriptor,
          LayoutBoxDirectiveDescriptor,
          ...Object.entries(ui).filter(([key]) => key.endsWith('DirectiveDescriptor')).map(([, value]) => value)
        ];
        export let animate;
        export let setPreview;
        export let clearFieldHistory;
        export function slide(ref, isAsServed) {
          const Mode = isAsServed ? StrictMode : Fragment;
          const edit = realmPlugin({ init: realm => {
            animate = editor => DirectiveWrapper.wrapSelection(
              editor, { directiveId: 'anim_lake', validateNesting: true }, true,
              realm.getValue(exportVisitors$), realm.getValue(jsxComponentDescriptors$),
              realm.getValue(jsxIsAvailable$), realm.getValue(syntaxExtensions$)
            );
            setPreview = open => realm.pub(ui.editorInPlayback$, open);
            setPreview(false);
            clearFieldHistory = () => realm.pub(historyState$, createEmptyHistoryState());
            realm.pub(imageUploadHandler$, async file => './' + file.name);
          } });
          return <Mode><ThemeProvider theme={ui.lightTheme}>
            <Provider store={store}><QueryClientProvider client={new QueryClient()}>
              <MDXEditor ref={ref} markdown="Ready" plugins={[
                edit(), directivesPlugin({ directiveDescriptors, escapeUnknownTextDirectives: true }),
                ui.rc5TablePlugin(),
                ui.slideHistoryPlugin(),
                ui.footnotePlugin({
                  footnoteDefinitionEditorDescriptors: [ui.FootnoteDefinitionDescriptor],
                  footnoteReferenceEditorDescriptors: [ui.FootnoteReferenceDescriptor],
                }),
                htmlPlugin(),
                ...(isAsServed ? [keepBlockPlugin()] : []),
                codeBlockPlugin({codeBlockEditorDescriptors: [
                  { priority: 0, match: () => true, Editor: ({ code }) => code },
                ]}),
              ]} />
            </QueryClientProvider></Provider>
          </ThemeProvider></Mode>;
        }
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
    external: ['crypto', 'fs', 'os', 'path', 'stream', 'util'],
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
    require,
    ready: (modules: Bundle) => {
      loaded = modules;
    },
  });
  script.textContent = `((require) => {
    ${code}
    document.currentScript.ready(installedEditor);
  })(document.currentScript.require);`;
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

/** The real editor with every block, once the setup of the spec has run. */
export let editor: Bundle;

let isAsServed = false;

/**
 * Loads the editor before the first case and closes each slide after its case.
 * @param options.asServed Whether the page acts as the served app. A press then
 * reports the cursor first, which the history keeps in place of its latest
 * step, React runs each effect twice, and a block that cannot be read stays.
 */
export function setUpFieldEditor({ asServed = false } = {}) {
  isAsServed = asServed;
  beforeAll(() => {
    Object.assign(window, {
      ResizeObserver: IntersectionObserver,
      matchMedia: () => ({
        matches: false,
        addListener: jest.fn(),
        removeListener: jest.fn(),
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
      }),
    });
    document.queryCommandSupported = () => false;
    // The editor scrolls to the selection, which has no position in jsdom.
    Range.prototype.getBoundingClientRect = () =>
      document.body.getBoundingClientRect();
    // Deleting a letter asks the page for the next one, which jsdom does not know.
    Object.assign(Selection.prototype, { modify: () => undefined });
    editor = loadEditor();
    Object.assign(window, {
      MessageChannel: TaskChannel,
      IS_REACT_ACT_ENVIRONMENT: true,
    });
  }, 60000);
  afterEach(async () => {
    await close();
  });
}

/** The methods of the open editor. */
export let ref: React.RefObject<Editor.MDXEditorMethods>;
/** The page of the open editor. */
export let container: HTMLElement;
/** Closes the open editor, which each case does by itself at its end. */
export let close: () => Promise<void> = async () => undefined;

/** Opens a slide with the markdown in the real editor. */
export async function open(markdown: string) {
  container = document.body.appendChild(document.createElement('div'));
  const root = editor.createRoot(container);
  ref = editor.createRef<Editor.MDXEditorMethods>();
  await editor.act(async () => root.render(editor.slide(ref, isAsServed)));
  await editor.act(async () => {
    // The app empties both histories when it opens a slide.
    slideEditor().dispatchCommand(editor.CLEAR_HISTORY_COMMAND, undefined);
    editor.clearFieldHistory();
    ref.current?.setMarkdown(markdown);
  });
  // A block loads its form from the content over a few renders.
  for (let tick = 0; tick < 5; tick++) {
    await editor.act(() => new Promise((resolve) => setImmediate(resolve)));
  }
  close = async () => {
    await editor.act(async () => root.unmount());
    container.remove();
  };
}

/** The root editor of the slide, which a capture covers. */
export function slideEditor() {
  const element = container.querySelector('[contenteditable=true]');
  const instance = element && editor.getNearestEditorFromDOMNode(element);
  if (!instance) throw new Error('Missing slide editor');
  return instance;
}

/** Waits as the author would, so that the timers of the forms run. */
export const wait = (ms: number) =>
  editor.act(() => new Promise((resolve) => setTimeout(resolve, ms)));

/**
 * Captures the slide as the editor would, outside React's act, which only
 * lets the forms render until the capture has ended.
 */
export async function capture() {
  const captured = editor.captureFields(slideEditor());
  const ended = captured.then(
    () => undefined,
    () => undefined,
  );
  await editor.act(() => ended);
  return captured;
}

/** The field with the label, or without a label the one with the text. */
export const fieldOf = (label: string) => {
  const found = Array.from(
    document.querySelectorAll<HTMLElement>('[contenteditable=true]'),
  ).filter(
    (field) =>
      field.getAttribute('aria-label') === label ||
      (!field.hasAttribute('aria-label') && field.textContent === label),
  );
  const [field] = found.slice(-1);
  if (!field) throw new Error(`Missing field ${label}`);
  return field;
};

/** Clicks at the end of the first line of the field. */
export const focus = (field: HTMLElement) =>
  editor.act(async () => {
    field.focus();
    editor
      .getNearestEditorFromDOMNode(field)
      ?.update(() => editor.$getRoot().getFirstDescendant()?.selectEnd(), {
        discrete: true,
      });
  });

/** The slide itself, outside its blocks. */
export const slide = () => slideEditor().getRootElement() ?? container;

/** Types at the end of the field, and goes back to the slide. */
export const typeAndLeave = async (label: string, text: string) => {
  await focus(fieldOf(label));
  await editor.act(async () => {
    editor.getNearestEditorFromDOMNode(fieldOf(label))?.update(
      () => {
        const last = editor.$getRoot().getLastDescendant();
        if (!editor.$isTextNode(last)) throw new Error('Missing text');
        last.setTextContent(`${last.getTextContent()}${text}`);
      },
      { discrete: true },
    );
  });
  await focus(slide());
};

/** Presses the keys of the command once, on the slide unless a field is given. */
export const press = (command: Lexical.LexicalCommand<void>, field = slide()) =>
  editor.act(async () => {
    const pressed = editor.getNearestEditorFromDOMNode(field);
    if (isAsServed && field === document.activeElement) {
      pressed?.update(
        () => {
          const selection = editor.$getSelection();
          if (selection) editor.$setSelection(selection.clone());
        },
        { discrete: true },
      );
    }
    pressed?.dispatchCommand(command, undefined);
  });

/** Counts the presses on the slide until its file holds the text. */
export const pressUntil = async (
  command: Lexical.LexicalCommand<void>,
  file: string | undefined,
) => {
  for (let count = 1; count <= 12; count++) {
    await press(command);
    if (ref.current?.getMarkdown() === file) return count;
  }
  return undefined;
};
