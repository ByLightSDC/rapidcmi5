import { waitFor } from '@testing-library/dom';
import { execFileSync } from 'child_process';
import type * as Editor from '@mdxeditor/editor';
import type * as Lexical from 'lexical';
import type * as React from 'react';
import type * as ReactDom from 'react-dom/client';
import type * as ReactRedux from 'react-redux';

type Bundle = typeof Editor &
  Pick<typeof Lexical, '$createNodeSelection' | '$getRoot' | '$setSelection'> &
  Pick<typeof React, 'createElement' | 'createRef'> &
  Pick<typeof ReactDom, 'createRoot'> &
  Pick<typeof ReactRedux, 'Provider'> & {
    keepBlockPlugin: typeof import('./keepBlockPlugin').keepBlockPlugin;
    rc5TablePlugin: typeof Editor.linkPlugin;
  };

/**
 * Loads the real MDXEditor, which Jest cannot import and replaces with a mock.
 * It is bundled in another process because the bundler does not work in jsdom.
 */
function loadEditor(): Bundle {
  const options = {
    stdin: {
      contents: `
        export * from '@mdxeditor/editor';
        export { $createNodeSelection, $getRoot, $setSelection } from 'lexical';
        export { createElement, createRef } from 'react';
        export { createRoot } from 'react-dom/client';
        export { Provider } from 'react-redux';
        export { AdmonitionDirectiveDescriptor } from '../../editors/AdmonitionDirectiveDescriptor';
        export { rc5TablePlugin } from '../table';
        export { keepBlockPlugin } from './keepBlockPlugin';
      `,
      resolveDir: __dirname,
    },
    bundle: true,
    format: 'cjs',
    platform: 'browser',
    define: { 'process.env.NODE_ENV': '"test"' },
    // Only the dialogs of the table need these, and no dialog is opened here.
    external: ['@rapid-cmi5/ui', 'os'],
    outfile: 'editor.js',
    write: false,
  };
  const script = `
    const result = require('esbuild').buildSync(${JSON.stringify(options)});
    const file = result.outputFiles.find(({ path }) => path.endsWith('.js'));
    process.stdout.write(file.text);
  `;
  const code = execFileSync(process.execPath, ['-e', script], {
    cwd: __dirname,
    encoding: 'utf8',
    maxBuffer: 2 ** 28,
  });
  const bundle = { exports: {} as Bundle };
  const requireStub = () => ({ modal: () => ({}) });
  new Function('module', 'exports', 'require', code)(
    bundle,
    bundle.exports,
    requireStub,
  );
  return bundle.exports;
}

let editor: Bundle;
let unmount: () => void = () => undefined;

beforeAll(() => {
  editor = loadEditor();
  // The editor reads this to find an empty field, and jsdom does not have it.
  Object.defineProperty(HTMLElement.prototype, 'innerText', {
    configurable: true,
    get(this: HTMLElement) {
      return this.textContent || '\n';
    },
  });
}, 60_000);

afterEach(() => unmount());

afterAll(() => {
  Reflect.deleteProperty(HTMLElement.prototype, 'innerText');
});

// The first slide can take longer than the default second on a busy machine.
const slowRender = { timeout: 10_000 };
jest.setTimeout(30_000);

/** Opens the slide and returns a way to press Backspace in one of its fields. */
async function openSlide(markdown: string, field: string) {
  const { createElement, createRef, createRoot } = editor;
  const ref = createRef<Editor.MDXEditorMethods>();
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  unmount = () => {
    root.unmount();
    container.remove();
  };
  const store = {
    getState: () => ({}),
    subscribe: () => () => undefined,
    dispatch: () => undefined,
  };
  const slide = createElement(editor.MDXEditor, {
    ref,
    markdown,
    plugins: [
      editor.directivesPlugin({
        directiveDescriptors: [editor.AdmonitionDirectiveDescriptor],
      }),
      editor.rc5TablePlugin(),
      editor.thematicBreakPlugin(),
      editor.keepBlockPlugin(),
    ],
  });
  root.render(createElement(editor.Provider, { store: store as never }, slide));

  const element = await waitFor(() => {
    const found = container.querySelector(field);
    expect(found).toHaveProperty('__lexicalEditor');
    expect(found?.childNodes.length).not.toBe(0);
    return found as Element & { __lexicalEditor: Lexical.LexicalEditor };
  }, slowRender);

  return {
    selectFirstNode() {
      element.__lexicalEditor.update(
        () => {
          const selection = editor.$createNodeSelection();
          selection.add(editor.$getRoot().getFirstChildOrThrow().getKey());
          editor.$setSelection(selection);
        },
        { discrete: true },
      );
    },
    async pressBackspace() {
      element.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Backspace',
          bubbles: true,
          cancelable: true,
        }),
      );
      // The editor removes a block in an update that runs after the key press.
      await new Promise((resolve) => setTimeout(resolve));
    },
    /** Copies the field into the slide, as leaving the field does. */
    save() {
      element.__lexicalEditor.dispatchCommand(
        editor.NESTED_EDITOR_UPDATED_COMMAND,
        undefined,
      );
    },
    getMarkdown: () => ref.current?.getMarkdown(),
  };
}

const TITLE = '[aria-label="Admonition Title"]';
const BODY = '[aria-label="Admonition Content"]';

describe('Backspace', () => {
  it.each([
    ['title', ':::example{title=""}\nBody text\n:::', TITLE, 'Body text'],
    ['body', ':::example{title="Hello"}\n:::', BODY, 'Hello'],
    [
      'table cell',
      ':::example{title="Hello"}\n| h |\n| - |\n|  |\n:::',
      `${BODY} td [contenteditable=true]`,
      '<th>h</th>',
    ],
  ])('in an empty %s keeps the block', async (_name, block, field, content) => {
    const slide = await openSlide(`Before\n\n${block}\n\nAfter`, field);
    const before = slide.getMarkdown();
    expect(before).toContain(content);

    await slide.pressBackspace();
    await slide.pressBackspace();

    expect(slide.getMarkdown()).toBe(before);
  });

  it('deletes a selected line that is alone in the body, not the block', async () => {
    const slide = await openSlide(':::example{title="Hello"}\n***\n:::', BODY);
    expect(slide.getMarkdown()).toContain('***');

    slide.selectFirstNode();
    await slide.pressBackspace();
    await slide.pressBackspace();
    slide.save();

    expect(slide.getMarkdown()).toBe(':::example{title="Hello"}\n:::');
  });
});
