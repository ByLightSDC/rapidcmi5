import { configureStore } from '@reduxjs/toolkit';
import { waitFor } from '@testing-library/dom';
import { execFileSync } from 'child_process';
import type * as Editor from '@mdxeditor/editor';
import type * as CodeMirror from '@codemirror/commands';
import type * as CodeMirrorView from '@codemirror/view';
import type * as Lexical from 'lexical';
import type * as React from 'react';
import type * as ReactDom from 'react-dom/client';
import type * as ReactRedux from 'react-redux';
import type * as AutoSaveModule from '../../../../forms/autoSave';
import type * as WriteCheckModule from './index';

type Bundle = typeof Editor &
  Pick<
    typeof Lexical,
    | '$createTextNode'
    | '$getRoot'
    | '$isTextNode'
    | 'REDO_COMMAND'
    | 'UNDO_COMMAND'
  > &
  Pick<typeof CodeMirror, 'undo'> &
  Pick<typeof CodeMirrorView, 'EditorView'> &
  Pick<typeof React, 'createElement' | 'createRef' | 'useEffect'> &
  Pick<typeof ReactDom, 'createRoot'> &
  Pick<typeof ReactRedux, 'Provider'> &
  Pick<typeof AutoSaveModule, 'useFieldAttachment'> &
  Pick<typeof WriteCheckModule, 'writeCheckPlugin'> & {
    sourcePlugin: typeof import('../diff-source').diffSourcePlugin;
    commentPreview$: typeof import('../../state/vars').commentPreview$;
    editorInPlayback$: typeof import('../../state/vars').editorInPlayback$;
    Realm: typeof import('@mdxeditor/gurx').Realm;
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
        export { undo } from '@codemirror/commands';
        export { EditorView } from '@codemirror/view';
        export {
          $createTextNode, $getRoot, $isTextNode, REDO_COMMAND, UNDO_COMMAND
        } from 'lexical';
        export { createElement, createRef, useEffect } from 'react';
        export { createRoot } from 'react-dom/client';
        export { Provider } from 'react-redux';
        export { Realm } from '@mdxeditor/gurx';
        export { commentPreview$, editorInPlayback$ } from '../../state/vars';
        export { diffSourcePlugin as sourcePlugin } from '../diff-source';
        export { rc5TablePlugin } from '../table';
        export { useFieldAttachment } from '../../../../forms/autoSave';
        export { writeCheckPlugin } from '.';
      `,
      resolveDir: __dirname,
    },
    bundle: true,
    format: 'cjs',
    platform: 'browser',
    define: { 'process.env.NODE_ENV': '"test"' },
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
  new Function('module', 'exports', code)(bundle, bundle.exports);
  return bundle.exports;
}

let editor: Bundle;
let unmount: () => void = () => undefined;

beforeAll(() => {
  editor = loadEditor();
}, 60_000);

// The editor throws the error of its writer again, and the page only logs it.
const ignoreWriterError = (event: ErrorEvent) => {
  if (event.message.includes('The writer failed')) event.preventDefault();
};
beforeEach(() => window.addEventListener('error', ignoreWriterError));

afterEach(() => {
  window.removeEventListener('error', ignoreWriterError);
  unmount();
});

// The first slide can take longer than the default second on a busy machine.
const slowRender = { timeout: 10_000 };
jest.setTimeout(30_000);

const UNWRITABLE = 'Text that is unwritable';
const UNREADABLE = 'Text that is unreadable';
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
const loadBlocks = () => new Promise((resolve) => setTimeout(resolve, 150));

/** Opens an editor whose writer and reader each fail on purpose for one word. */
async function openEditor(text: string) {
  const { createElement, createRef, createRoot } = editor;
  const ref = createRef<Editor.MDXEditorMethods>();
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  unmount = () => {
    root.unmount();
    container.remove();
  };
  const failingWriter: Editor.LexicalExportVisitor<Lexical.TextNode, never> = {
    testLexicalNode: editor.$isTextNode,
    priority: 1,
    visitLexicalNode({ lexicalNode, actions }) {
      if (lexicalNode.getTextContent().includes('unwritable')) {
        throw new Error('The writer failed');
      }
      actions.nextVisitor();
    },
  };
  const failingReader: Editor.MdastImportVisitor<never> = {
    testNode: 'text',
    priority: 1,
    visitNode({ mdastNode, actions }) {
      if (JSON.stringify(mdastNode).includes('unreadable')) {
        throw new TypeError('The reader failed');
      }
      actions.nextVisitor();
    },
  };
  const checkRef: { current: WriteCheckModule.WriteCheck | null } = {
    current: null,
  };
  let hasOpenDialog = false;
  const onEditRefused = jest.fn();
  const onReplaced = jest.fn();
  const onUndoFailed = jest.fn();
  let editorRealm: Editor.Realm | undefined;
  const failingPlugin = editor.realmPlugin({
    init(realm) {
      editorRealm = realm;
      realm.pub(editor.addExportVisitor$, failingWriter);
      realm.pub(editor.addImportVisitor$, failingReader);
    },
  });
  const slide = createElement(editor.MDXEditor, {
    ref,
    // The slide editor of the app starts empty as well.
    markdown: '',
    plugins: [
      editor.rc5TablePlugin(),
      editor.frontmatterPlugin(),
      failingPlugin(),
      editor.writeCheckPlugin({
        slideTitle: 'Tides',
        checkRef,
        onEditRefused,
        hasOpenDialog: () => hasOpenDialog,
        onReplace: () => undefined,
        onReplaced,
        onUndoFailed,
      }),
      editor.sourcePlugin(),
    ],
  });
  const store = configureStore({ reducer: () => ({}) });
  root.render(createElement(editor.Provider, { store, children: slide }));
  await waitFor(() => {
    expect(ref.current).not.toBeNull();
    expect(checkRef.current).not.toBeNull();
  }, slowRender);
  await settle();

  const load = async (nextText: string) => {
    ref.current?.setMarkdown(nextText);
    await settle();
  };
  await load(text);

  type Field = Element & { __lexicalEditor: Lexical.LexicalEditor };
  const field = () =>
    container.querySelector<Field>(
      '[contenteditable=true][data-lexical-editor]',
    );
  // Diff view shows the text that can change on the right.
  const sourceView = () => {
    const element = Array.from(
      container.querySelectorAll<HTMLElement>('.cm-editor'),
    ).pop();
    return element ? editor.EditorView.findFromDOM(element) : null;
  };
  return {
    onEditRefused,
    onReplaced,
    onUndoFailed,
    replaceText: (nextText: string, isStored?: boolean) =>
      checkRef.current?.replaceText(
        nextText,
        () => ref.current?.getMarkdown() ?? '',
        () => undefined,
        isStored,
      ),
    getStoredText: () => checkRef.current?.getStoredText(),
    checkText: (nextText: string) =>
      checkRef.current?.checkText(
        nextText,
        () => ref.current?.getMarkdown() ?? '',
      ),
    settleFields: () => checkRef.current?.settleFields(),
    showDialog: (isOpen: boolean) => {
      hasOpenDialog = isOpen;
    },
    notice: () =>
      Array.from(container.querySelectorAll('[role=alert]'))
        .map((element) => element.textContent)
        .join(' '),
    getMarkdown: () => ref.current?.getMarkdown(),
    getUnwritablePart: () => checkRef.current?.getUnwritablePart(),
    load,
    /** Loads the text of another slide. */
    async open(nextText: string) {
      checkRef.current?.openSlide(nextText);
      await settle();
    },
    /** Types in the editor of source or diff view and gives its new text. */
    async typeInView(typed: string) {
      const view = sourceView();
      view?.dispatch({ changes: { from: 0, insert: typed } });
      await settle();
      return view?.state.doc.toString();
    },
    getViewText: () => sourceView()?.state.doc.toString(),
    async undo() {
      const view = sourceView();
      if (view) editor.undo(view);
      else
        field()?.__lexicalEditor.dispatchCommand(
          editor.UNDO_COMMAND,
          undefined,
        );
      await settle();
    },
    async redo() {
      field()?.__lexicalEditor.dispatchCommand(editor.REDO_COMMAND, undefined);
      await settle();
    },
    getShownText: () => field()?.textContent,
    /** Types in a field of a block, whose save ends as the test says. */
    async typeInField(save: () => Promise<void>) {
      let isHeld = false;
      const Field = () => {
        const attachment = editor.useFieldAttachment(
          field()?.__lexicalEditor,
          'block:field',
          () => (isHeld ? undefined : 'Not in the slide'),
        );
        editor.useEffect(() => {
          const connection = attachment?.connect(async () => {
            await save();
            isHeld = true;
          });
          connection?.change('typed');
          return connection?.disconnect;
        }, [attachment]);
        return null;
      };
      const fieldRoot = createRoot(document.createElement('div'));
      const unmountSlide = unmount;
      unmount = () => {
        fieldRoot.unmount();
        unmountSlide();
      };
      fieldRoot.render(createElement(Field));
      await settle();
    },
    async setViewMode(mode: Editor.ViewMode) {
      editorRealm?.pub(editor.viewMode$, mode);
      await settle();
    },
    /** Changes the text of source mode, as its editor does. */
    async typeSource(text: string) {
      editorRealm?.pub(editor.markdownSourceEditorValue$, text);
      await settle();
    },
    /** Replaces the text of the slide, as typing does. */
    async type(text: string, tag?: string) {
      field()?.__lexicalEditor.update(
        () => {
          const paragraph = editor.$getRoot().getFirstChildOrThrow();
          (paragraph as Lexical.ElementNode)
            .clear()
            .append(editor.$createTextNode(text));
        },
        { tag },
      );
      await settle();
    },
  };
}

describe.each([
  ['written', UNWRITABLE, 'The writer failed'],
  ['read', UNREADABLE, 'The reader failed'],
])('a slide that cannot be %s', (_name, text, reason) => {
  it('gives its own text after another slide was open', async () => {
    const slide = await openEditor('First slide');
    await slide.load(text);

    expect(slide.getMarkdown()).toBe(text);
    expect(slide.getUnwritablePart()).toBe('slide');
  });

  it('is named in a notice with the reason and source mode', async () => {
    const slide = await openEditor('First slide');
    await slide.load(text);

    expect(slide.notice()).toContain(
      'The slide "Tides" cannot be edited in rich text.',
    );
    expect(slide.notice()).toContain(reason);
    expect(slide.notice()).toContain('source mode');
  });

  it('leaves the next slide as it is', async () => {
    const slide = await openEditor(text);
    await slide.load('Next slide');

    expect(slide.getMarkdown()).toBe('Next slide');
    expect(slide.getUnwritablePart()).toBeNull();
    expect(slide.notice()).toBe('');

    await slide.type('Next slide, edited');
    expect(slide.getMarkdown()).toBe('Next slide, edited');
  });
});

describe('an edit that cannot be written', () => {
  it('is reported and leaves the last good text', async () => {
    const slide = await openEditor('First slide');
    expect(slide.onEditRefused).not.toHaveBeenCalled();
    await slide.type(UNWRITABLE);

    expect(slide.getMarkdown()).toBe('First slide');
    expect(slide.getUnwritablePart()).toBe('edit');
    expect(slide.onEditRefused).toHaveBeenCalled();
    expect(slide.notice()).toContain(
      'The last changes to the slide "Tides" cannot be saved.',
    );
  });

  it('is no longer reported once the text can be written', async () => {
    const slide = await openEditor('First slide');
    await slide.type(UNWRITABLE);
    await slide.type('Good again');

    expect(slide.getMarkdown()).toBe('Good again');
    expect(slide.getUnwritablePart()).toBeNull();
    expect(slide.notice()).toBe('');
  });

  it.each([
    ['another', 'Next slide'],
    ['the same', 'First slide'],
  ])('does not stay when the next slide has %s text', async (_name, text) => {
    const slide = await openEditor('First slide');
    await slide.type(UNWRITABLE);
    await slide.load(text);

    expect(slide.getShownText()).toBe(text);
    expect(slide.getMarkdown()).toBe(text);
    expect(slide.getUnwritablePart()).toBeNull();
    expect(slide.notice()).toBe('');
  });

  it('is no longer reported once source mode changes the text', async () => {
    const slide = await openEditor('First slide');
    await slide.type(UNWRITABLE);
    await slide.setViewMode('source');
    expect(slide.getUnwritablePart()).toBe('edit');

    await slide.typeSource('From source');
    expect(slide.getMarkdown()).toBe('From source');
    expect(slide.getUnwritablePart()).toBeNull();
    expect(slide.notice()).toBe('');

    await slide.typeSource('First slide');
    expect(slide.getUnwritablePart()).toBe('edit');
    expect(slide.notice()).toContain('cannot be saved');

    await slide.typeSource('From source');
    await slide.setViewMode('rich-text');
    expect(slide.getShownText()).toBe('From source');
    expect(slide.getUnwritablePart()).toBeNull();
    expect(slide.notice()).toBe('');
  });
});

// The slide before and the next one have the same text in all of these cases.
describe.each([
  ['read and written', 'Harbor'],
  ['written', UNWRITABLE],
  ['read', UNREADABLE],
])('the next slide, whose text can or cannot be %s,', (_name, text) => {
  const kept = `${text}\n\n`;

  it.each(['source', 'diff'] as const)('has its own %s view', async (mode) => {
    const slide = await openEditor('First slide');
    await slide.open(text);
    await slide.setViewMode(mode);
    expect(await slide.typeInView('Typed ')).toBe(`Typed ${text}`);
    expect(slide.getMarkdown()).toBe(`Typed ${text}`);

    await slide.open(text);
    expect(slide.getViewText()).toBe(text);
    expect(slide.getMarkdown()).toBe(text);
    await slide.undo();
    expect(slide.getViewText()).toBe(text);
    expect(slide.getMarkdown()).toBe(text);
  });

  it('gives its own text at once', async () => {
    const slide = await openEditor('First slide');
    await slide.open(text);
    const opened = slide.open(kept);
    expect(slide.getMarkdown()).toBe(kept);
    await opened;
    // Rich text writes a slide without its last line breaks.
    expect(slide.getMarkdown()).toBe(text === 'Harbor' ? text : kept);
  });
});

it('drops the rich text and the undo steps of the slide before', async () => {
  const slide = await openEditor('First slide');
  await slide.open('Harbor');
  await slide.type('Harbor, edited');
  await slide.undo();
  expect(slide.getShownText()).toBe('Harbor');
  await slide.type('Harbor, edited');

  await slide.open('Harbor, edited');
  await slide.undo();
  expect(slide.getShownText()).toBe('Harbor, edited');
  expect(slide.getMarkdown()).toBe('Harbor, edited');

  await slide.type('Harbor again');
  await slide.undo();
  expect(slide.getMarkdown()).toBe('Harbor, edited');
});

describe('a new text for the slide', () => {
  // The editor measures the text at its cursor, which jsdom cannot do.
  beforeEach(() => {
    Range.prototype.getClientRects = () => [] as never;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
  });

  afterEach(() => jest.restoreAllMocks());

  it('is one step below the typing that follows, and the first one in Undo', async () => {
    const slide = await openEditor('Harbor');
    await slide.type('Harbor, edited');
    expect(await slide.replaceText('Bay')).toEqual({
      status: 'replaced',
      text: 'Bay',
    });
    expect(slide.onReplaced).toHaveBeenCalledTimes(1);
    await slide.type('Bay, edited');

    const steps: (string | undefined)[] = [];
    for (let step = 0; step < 4; step++) {
      await slide.undo();
      steps.push(slide.getMarkdown());
    }
    expect(steps).toEqual(['Bay', ...Array(3).fill('Harbor, edited')]);
    await slide.redo();
    expect(slide.getShownText()).toBe('Bay');
    expect(slide.getMarkdown()).toBe('Bay');
    await slide.undo();
    expect(slide.getMarkdown()).toBe('Harbor, edited');
  });

  it('is gone from Redo once the author types after its Undo', async () => {
    const slide = await openEditor('Harbor');
    await slide.replaceText('Bay');
    await slide.undo();
    await slide.type('Harbor, edited');
    await slide.redo();
    expect(slide.getMarkdown()).toBe('Harbor, edited');
  });

  it('starts from the text of that moment when two arrive together', async () => {
    const slide = await openEditor('Harbor');
    expect(
      await Promise.all([slide.replaceText('Bay'), slide.replaceText('Lake')]),
    ).toEqual([
      { status: 'replaced', text: 'Bay' },
      { status: 'replaced', text: 'Lake' },
    ]);
    expect(slide.getMarkdown()).toBe('Lake');
    await slide.undo();
    expect(slide.getMarkdown()).toBe('Bay');
    await slide.undo();
    expect(slide.getMarkdown()).toBe('Bay');
  });

  it.each([
    ['cannot be read', UNREADABLE, 'The reader failed'],
    ['cannot be written', UNWRITABLE, 'The writer failed'],
    ['has broken front matter', '---\ntitle: [\n---\nBay', 'Invalid YAML'],
  ])('is refused when it %s', async (_name, text, reason) => {
    const slide = await openEditor('Harbor');
    expect(await slide.replaceText(text)).toEqual({
      status: 'refused',
      reason: expect.stringContaining(reason),
    });
    expect(slide.getShownText()).toBe('Harbor');
    expect(slide.getMarkdown()).toBe('Harbor');
    expect(slide.onReplaced).not.toHaveBeenCalled();
  });

  it.each([
    ['in a list', 'route: &route [*route]', 'route'],
    ['in a map', 'route: &route { next: *route }', 'route'],
    ['below another header', 'trip:\n  stops: &stops [lake, *stops]', 'stops'],
    ['through other headers', 'a: &a\n  b:\n    - c: [*a]', 'a'],
    ['in an item of a list', 'days:\n  - rest\n  - &day [[*day]]', 'days'],
    ['after a shared value', 'a: &a [1]\nb: *a\nc: &c [*a, *c]', 'c'],
    ['through the whole front matter', '&all\ntrip:\n  back: *all', 'back'],
  ])(
    'is refused when a header refers to itself %s',
    async (_name, header, name) => {
      const slide = await openEditor('Harbor');
      const text = `---\n${header}\n---\n\nBay`;
      const refused = {
        status: 'refused',
        reason: expect.stringContaining(
          `The header "${name}" refers to itself`,
        ),
      };
      expect(slide.checkText(text)).toEqual(refused);
      expect(await slide.replaceText(text)).toEqual(refused);
      expect(slide.getMarkdown()).toBe('Harbor');
      expect(slide.onReplaced).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['twice', 'route: &route [lake]\nback: *route\nagain: *route'],
    ['in one list', 'stop: &stop { name: lake }\nroute: [*stop, *stop]'],
  ])('takes a header that uses another value %s', async (_name, header) => {
    const slide = await openEditor('Harbor');
    const text = `---\n${header}\n---\n\nBay`;
    expect(slide.checkText(text)).toEqual({ status: 'ready', text });
    expect(await slide.replaceText(text)).toEqual({ status: 'replaced', text });
    expect(slide.getShownText()).toContain('Bay');
  });

  it('is refused until a field with a change is settled', async () => {
    const slide = await openEditor('Harbor');
    await slide.typeInField(() => Promise.resolve());
    expect(await slide.replaceText('Bay')).toEqual({
      status: 'refused',
      reason: expect.stringContaining('is not finished'),
    });
    expect(slide.getMarkdown()).toBe('Harbor');

    expect(await slide.settleFields()).toEqual({ status: 'settled' });
    expect(await slide.replaceText('Bay')).toMatchObject({
      status: 'replaced',
    });
  });

  it.each([
    ['fails', () => Promise.reject(new Error('The name is missing'))],
    ['does not end', () => new Promise<void>(() => undefined)],
  ])('is refused when the save of a field %s', async (_name, save) => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const slide = await openEditor('Harbor');
    await slide.typeInField(save);
    const refused = {
      status: 'refused',
      reason: expect.stringContaining('is not finished'),
    };
    expect(await slide.settleFields()).toEqual(refused);
    expect(await slide.replaceText('Bay')).toEqual(refused);
    expect(slide.getMarkdown()).toBe('Harbor');
  });

  it('stays with a reason when a field cannot be saved before its Undo', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const slide = await openEditor('Harbor');
    await slide.replaceText('Bay');
    let isValid = false;
    await slide.typeInField(() =>
      isValid ? Promise.resolve() : Promise.reject(new Error('Not valid')),
    );
    await slide.undo();
    await waitFor(() =>
      expect(slide.onUndoFailed.mock.calls).toEqual([
        [expect.stringContaining('is not finished')],
      ]),
    );
    expect(slide.getMarkdown()).toBe('Bay');

    isValid = true;
    await slide.undo();
    await waitFor(() => expect(slide.getMarkdown()).toBe('Harbor'));
    expect(slide.onUndoFailed).toHaveBeenCalledTimes(1);
  });

  it('leaves a waiting field alone in the source view', async () => {
    const save = jest.fn(() => Promise.resolve());
    const slide = await openEditor('Harbor');
    await slide.setViewMode('source');
    await slide.typeInField(save);
    expect(await slide.settleFields()).toEqual({ status: 'settled' });
    expect(save).not.toHaveBeenCalled();
    expect(slide.getMarkdown()).toBe('Harbor');
  });

  it('is refused in the diff view', async () => {
    const slide = await openEditor('Harbor');
    await slide.setViewMode('diff');
    expect(await slide.replaceText('Bay')).toEqual({
      status: 'refused',
      reason: expect.stringContaining('comparison view'),
    });
    expect(slide.getMarkdown()).toBe('Harbor');
  });

  it('is refused while a dialog of the slide is open', async () => {
    const slide = await openEditor('Harbor');
    slide.showDialog(true);
    const refused = {
      status: 'refused',
      reason: expect.stringContaining('dialog'),
    };
    expect(await slide.settleFields()).toEqual(refused);
    expect(await slide.replaceText('Bay')).toEqual(refused);
    slide.showDialog(false);
    expect(await slide.replaceText('Bay')).toMatchObject({
      status: 'replaced',
    });
  });

  it('is refused from the source view while an edit cannot be written', async () => {
    const slide = await openEditor('Harbor');
    await slide.type(UNWRITABLE);
    await slide.setViewMode('source');
    expect(await slide.settleFields()).toMatchObject({ status: 'refused' });
    expect(await slide.replaceText('Bay')).toMatchObject({
      status: 'refused',
    });
  });

  it('is refused while an edit cannot be written', async () => {
    const slide = await openEditor('Harbor');
    await slide.type(UNWRITABLE);
    const refused = {
      status: 'refused',
      reason: expect.stringContaining('cannot be saved'),
    };
    expect(await slide.settleFields()).toEqual(refused);
    expect(await slide.replaceText('Bay')).toEqual(refused);
    expect(slide.getShownText()).toBe(UNWRITABLE);
  });

  it('can be asked for the answer to a text without a change', async () => {
    const slide = await openEditor('Harbor');
    await slide.type('Harbor, edited');
    expect(slide.checkText('Bay')).toEqual({ status: 'ready', text: 'Bay' });
    expect(slide.checkText('Harbor, edited')).toEqual({ status: 'unchanged' });
    expect(slide.checkText('Harbor, &#101;dited')).toEqual({
      status: 'unchanged',
    });
    expect(slide.checkText(UNREADABLE)).toEqual({
      status: 'refused',
      reason: expect.stringContaining('The reader failed'),
    });
    expect(slide.getMarkdown()).toBe('Harbor, edited');
    expect(slide.onReplaced).not.toHaveBeenCalled();

    // The typing is still the last step.
    await slide.undo();
    expect(slide.getMarkdown()).toBe('Harbor');
  });

  it('tells how it would write a text in each view', async () => {
    const slide = await openEditor('Harbor');
    const text = '__Bay__ &amp; shore';
    const written = { status: 'ready', text: '**Bay** & shore' };
    expect(slide.checkText(text)).toEqual(written);
    expect(await slide.replaceText(text)).toEqual({
      status: 'replaced',
      text: written.text,
    });
    await slide.setViewMode('source');
    expect(slide.checkText(text)).toEqual({ status: 'ready', text });
  });

  it('gives a stored text back after another slide was open', async () => {
    const stored = '__Port__\r\n\r\nBay\r\n';
    const slide = await openEditor('First slide');
    await slide.open(stored);
    await slide.replaceText('Lake');
    await slide.open('Next slide');
    await slide.open('Lake');
    expect(await slide.replaceText(stored, true)).toMatchObject({
      status: 'replaced',
    });
    expect(slide.getShownText()).toBe('PortBay');
    expect(slide.getStoredText()).toBe(stored);

    await slide.undo();
    expect(slide.getMarkdown()).toBe('Lake');
    expect(slide.getStoredText()).not.toBe(stored);
    await slide.redo();
    expect(slide.getStoredText()).toBe(stored);

    // The same text as a new one is not the text of the file.
    const shown = slide.getMarkdown() ?? '';
    await slide.replaceText('Lake');
    await slide.replaceText(shown);
    expect(slide.getMarkdown()).toBe(shown);
    expect(slide.getStoredText()).toBeUndefined();
  });

  it('gives a stored text back that differs in its spelling alone', async () => {
    const slide = await openEditor('First slide');
    await slide.open('**Port**');
    expect(await slide.replaceText('__Port__')).toEqual({
      status: 'unchanged',
    });
    expect(await slide.replaceText('__Port__', true)).toMatchObject({
      status: 'replaced',
    });
    expect(slide.getStoredText()).toBe('__Port__');
  });

  it('gives a stored text back in the source view', async () => {
    const stored = '__Port__\r\n\r\nBay\r\n';
    const slide = await openEditor('First slide');
    await slide.open('Lake');
    await slide.setViewMode('source');
    await slide.replaceText(stored, true);
    expect(slide.getViewText()).toBe('__Port__\n\nBay\n');
    expect(slide.getStoredText()).toBe(stored);
  });

  it('gives a stored text back in rich text after the source view', async () => {
    const stored = '__Port__\r\n\r\nBay\r\n';
    const slide = await openEditor('First slide');
    await slide.open('Lake');
    await slide.setViewMode('source');
    await slide.replaceText(stored, true);
    await slide.setViewMode('rich-text');
    expect(slide.getShownText()).toBe('PortBay');
    expect(slide.getStoredText()).toBe(stored);

    // The blocks have loaded, and nothing was edited in either view.
    await loadBlocks();
    expect(slide.getStoredText()).toBe(stored);
    await slide.setViewMode('source');
    expect(slide.getStoredText()).toBe(stored);
    await slide.setViewMode('rich-text');
    expect(slide.getStoredText()).toBe(stored);

    await slide.type('Dune');
    expect(slide.getMarkdown()).toBe('Dune\n\nBay');
    expect(slide.getStoredText()).toBeUndefined();
  });

  it.each(['rich-text', 'source'] as const)(
    'keeps a change while the blocks of a stored text load, put in from %s',
    async (viewMode) => {
      const slide = await openEditor('First slide');
      await slide.open('Lake');
      await slide.setViewMode(viewMode);
      const replaced = slide.replaceText('__Port__\r\n', true);
      await slide.setViewMode('rich-text');
      expect(slide.getStoredText()).toBe('__Port__\r\n');
      await slide.type('Dune');
      await replaced;
      await loadBlocks();
      expect(slide.getMarkdown()).toBe('Dune');
      expect(slide.getStoredText()).toBeUndefined();
    },
  );

  it.each(['undo', 'redo'] as const)(
    'keeps what a block writes right after %s',
    async (step) => {
      const slide = await openEditor('Harbor');
      await slide.replaceText('__Port__\r\n', true);
      await slide.undo();
      if (step === 'redo') await slide.redo();
      expect(slide.getStoredText()).toBe(
        step === 'undo' ? 'Harbor' : '__Port__\r\n',
      );
      await slide.type('Dune', 'history-push');
      await loadBlocks();
      expect(slide.getMarkdown()).toBe('Dune');
      expect(slide.getStoredText()).toBeUndefined();
    },
  );

  it('keeps what is typed in the source view after a stored text', async () => {
    const slide = await openEditor('First slide');
    await slide.open('Lake');
    await slide.setViewMode('source');
    await slide.replaceText('__Port__\r\n', true);
    await slide.typeInView('New ');
    await slide.setViewMode('rich-text');
    await loadBlocks();
    expect(slide.getMarkdown()).toBe('New **Port**');
    expect(slide.getStoredText()).toBeUndefined();
  });

  it('gives an unreadable slide back only by Undo', async () => {
    const slide = await openEditor('First slide');
    await slide.open(UNREADABLE);
    expect(await slide.replaceText('Bay')).toMatchObject({
      status: 'replaced',
    });
    expect(await slide.replaceText(UNREADABLE)).toMatchObject({
      status: 'refused',
    });
    expect(slide.getMarkdown()).toBe('Bay');
    await slide.undo();
    expect(slide.getMarkdown()).toBe(UNREADABLE);
    expect(slide.notice()).toContain('The reader failed');
    await slide.redo();
    expect(slide.getMarkdown()).toBe('Bay');
    expect(slide.notice()).toBe('');
  });
});

it('uses the new lesson plugins when a comment needs its own preview', () => {
  const realm = new editor.Realm();
  const first = [{ init: jest.fn() }];
  const second = [{ init: jest.fn() }];
  editor.sourcePlugin({ previewPlugins: first }).init?.(realm);
  realm.pub(editor.markdown$, '<!-- a -->\n\n![A](picture.png)');
  realm.pub(editor.editorInPlayback$, true);
  expect(realm.getValue(editor.commentPreview$)).toBe(first);
  editor.sourcePlugin({ previewPlugins: second }).update?.(realm);
  expect(realm.getValue(editor.commentPreview$)).toBe(second);
});
