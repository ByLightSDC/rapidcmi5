import { screen } from '@testing-library/dom';
import {
  addBrowserGaps,
  loadEditor,
  nextTurn,
} from './editorBundle.spec.helper';
import type * as Editor from '@mdxeditor/editor';
import type * as Lexical from 'lexical';
import type * as React from 'react';
import type * as ReactDom from 'react-dom/client';

type Bundle = Pick<typeof React, 'act' | 'createRef'> &
  Pick<typeof ReactDom, 'createRoot'> &
  Pick<
    typeof Lexical,
    | '$createParagraphNode'
    | '$createTextNode'
    | '$getRoot'
    | '$isElementNode'
    | 'BLUR_COMMAND'
    | 'getNearestEditorFromDOMNode'
  > &
  Pick<typeof Editor, 'NESTED_EDITOR_UPDATED_COMMAND'> & {
    slide: (
      ref: React.RefObject<Editor.MDXEditorMethods>,
      preview: boolean,
    ) => React.ReactElement;
  };

const entry = `
  import { createElement } from 'react';
  import { MDXEditor, codeBlockPlugin, directivesPlugin, linkPlugin, listsPlugin, realmPlugin } from '@mdxeditor/editor';
  import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
  import { Provider } from 'react-redux';
  import { ThemeProvider } from '@mui/material/styles';
  import * as ui from '@rapid-cmi5/ui';
  import { store } from '../state/store/store';
  import { LayoutBoxDirectiveDescriptor } from '../design-tools/rapidcmi5_mdx/editors/directives/layout-box/LayoutBoxDirectiveDescriptor';
  export { NESTED_EDITOR_UPDATED_COMMAND } from '@mdxeditor/editor';
  export { $createParagraphNode, $createTextNode, $getRoot, $isElementNode, BLUR_COMMAND, getNearestEditorFromDOMNode } from 'lexical';
  export { act, createRef } from 'react';
  export { createRoot } from 'react-dom/client';

  const directiveDescriptors = [
    LayoutBoxDirectiveDescriptor,
    ...Object.entries(ui).filter(([key]) => key.endsWith('DirectiveDescriptor')).map(([, value]) => value),
  ];
  export function slide(ref, preview) {
    const mode = realmPlugin({ init: (realm) => realm.pub(ui.editorInPlayback$, preview) });
    const editor = createElement(MDXEditor, { ref, markdown: 'Ready', readOnly: preview, plugins: [
      mode(),
      codeBlockPlugin({ codeBlockEditorDescriptors: [
        { priority: 0, match: () => true, Editor: ({ code }) => code },
      ] }),
      directivesPlugin({ directiveDescriptors, escapeUnknownTextDirectives: true }),
      ui.footnotePlugin({
        footnoteDefinitionEditorDescriptors: [ui.FootnoteDefinitionDescriptor],
        footnoteReferenceEditorDescriptors: [ui.FootnoteReferenceDescriptor],
      }),
      ui.animationDirectivePlugin(), ui.keepBlockPlugin(),
      ui.htmlPlugin(), listsPlugin(), linkPlugin(), ui.rc5TablePlugin(), ui.headingsPlugin(),
    ] });
    return createElement(ThemeProvider, { theme: ui.lightTheme },
      createElement(Provider, { store },
        createElement(QueryClientProvider, { client: new QueryClient() }, editor)));
  }
`;

let app: Bundle;
let removeBrowserGaps: () => void;
let ref: React.RefObject<Editor.MDXEditorMethods>;
let container: HTMLElement;
let close: () => Promise<void>;

beforeAll(() => {
  removeBrowserGaps = addBrowserGaps();
  app = loadEditor<Bundle>(entry);
  Object.assign(window, { IS_REACT_ACT_ENVIRONMENT: true });
}, 60_000);

afterAll(() => {
  Reflect.deleteProperty(window, 'IS_REACT_ACT_ENVIRONMENT');
  removeBrowserGaps();
});

beforeEach(() => {
  // The editor reports each body it cannot read, which these slides hold on purpose.
  const report = console.error;
  jest.spyOn(console, 'error').mockImplementation((...args) => {
    if (!/markdown structure failed/.test(String(args[0]))) report(...args);
  });
});

afterEach(async () => {
  await close();
  jest.restoreAllMocks();
});

/** Opens the slide and returns its Markdown as the editor saves it. */
async function open(markdown: string, preview = false) {
  container = document.body.appendChild(document.createElement('div'));
  const root = app.createRoot(container);
  ref = app.createRef<Editor.MDXEditorMethods>();
  close = async () => {
    await app.act(async () => root.unmount());
    container.remove();
  };
  await app.act(async () => root.render(app.slide(ref, preview)));
  await app.act(async () => ref.current?.setMarkdown(markdown));
  // A block draws the fields inside its fields over a few renders.
  for (let turn = 0; turn < 6; turn++) {
    await app.act(() => new Promise<void>((resolve) => nextTurn(resolve)));
  }
  return ref.current?.getMarkdown();
}

const field = '[data-lexical-editor=true]';

function editorOf(element: Element | null) {
  const editor = element && app.getNearestEditorFromDOMNode(element);
  if (!editor) throw new Error('Missing editor');
  return editor;
}

const getFields = () =>
  Array.from(container.querySelectorAll(`${field} ${field}`), editorOf);

const getField = (label: string) =>
  editorOf(container.querySelector(`[aria-label="${label}"]`));

/** Adds text to a field, if the page lets the author type in it. */
async function type(editor: Lexical.LexicalEditor, text: string) {
  if (!editor.isEditable()) return;
  await app.act(async () => {
    editor.update(
      () => {
        const root = app.$getRoot();
        if (root.isEmpty()) root.append(app.$createParagraphNode());
        const last = root.getLastChild();
        if (!app.$isElementNode(last)) throw new Error('Missing paragraph');
        last.append(app.$createTextNode(text));
      },
      { discrete: true },
    );
  });
}

/** Leaves a field, which passes its text to the block. */
async function leave(editor: Lexical.LexicalEditor) {
  await app.act(async () => {
    editor.dispatchCommand(app.BLUR_COMMAND, new FocusEvent('blur'));
    editor.dispatchCommand(app.NESTED_EDITOR_UPDATED_COMMAND, undefined);
  });
}

const isEmpty = (editor: Lexical.LexicalEditor) =>
  editor.getEditorState().read(() => app.$getRoot().isEmpty());

// The slide holds a block that the editor does not know.
const unread = 'Hill\n\n::nope\n\nBay';
const inContainer = (container: string, section: string) =>
  [
    `::::${container}`,
    `:::${section}`,
    unread,
    ':::',
    '',
    `:::${section.replace('Visit', 'Stay')}`,
    'Lake',
    ':::',
    '::::',
  ].join('\n');

const blocks: Record<string, string> = {
  tip: `:::tip\n${unread}\n:::`,
  step: inContainer('steps', 'stepContent{title="Visit"}'),
  tab: inContainer('tabs', 'tabContent{title="Visit"}'),
  'accordion section': inContainer(
    'accordion',
    'accordionContent{title="Visit"}',
  ),
  'grid cell': inContainer('gridContainer', 'grid{size="6"}'),
  quote: inContainer('quotes', 'quoteContent{author="Alex"}'),
  statement: inContainer('statements', 'statement'),
  'layout box': `:::layout\n${unread}\n:::`,
  'animated block': `:::anim{#rise}\n${unread}\n:::`,
  'list of steps': ':::steps\n::nope\n:::',
  'list of tabs': ':::tabs\n::nope\n:::',
  'list of accordion sections': ':::accordion\n::nope\n:::',
  'list of grid cells': ':::gridContainer\n::nope\n:::',
  'list of quotes': ':::quotes\n::nope\n:::',
  'list of statements': ':::statements\n::nope\n:::',
};

// A reference link needs its address on the slide, which only a block can hold.
const address = ':::tip\n[one]: https://example.com/map\n:::';
const lines: Record<string, string> = {
  'tip title': ':::tip{title="See <Map>it</Map>"}\nLake\n:::',
  'quote author':
    '::::quotes\n:::quoteContent{author="See <Map>it</Map>"}\nLake\n:::\n::::',
  'text effect': `${address}\n\n:fx[See [Map][one]]{type="bold"}`,
  'animated text': `${address}\n\n:anim[See [Map][one]]{#rise}`,
  footnote: `${address}\n\nHill[^1]\n\n[^1]: See [Map][one]`,
  'table cell': `${address}\n\n| Hill | Bay |\n| - | - |\n| See [Map][one] | Lake |`,
};

const message = /cannot be shown or edited here/;

describe('content that a field cannot show', () => {
  it.each(Object.entries(blocks))('stays in a %s', async (_kind, block) => {
    const opened = await open(`Intro\n\n${block}`);
    expect(opened).toContain('::nope');

    for (const editor of getFields()) await leave(editor);

    expect(ref.current?.getMarkdown()).toBe(opened);
    expect(screen.getAllByText(message)).toHaveLength(1);
  });

  it.each(Object.entries(lines))(
    'stays in a %s after the author tries to type',
    async (_kind, line) => {
      const opened = await open(`Intro\n\n${line}`);
      expect(opened).toMatch(/See (\[Map\]\[one\]|<Map>it<\/Map>)/);

      const unreadFields = getFields().filter(isEmpty);
      expect(unreadFields).toHaveLength(line.startsWith(address) ? 2 : 1);
      for (const editor of unreadFields) {
        await type(editor, 'Typed');
        await leave(editor);
      }

      expect(ref.current?.getMarkdown()).toBe(opened);
      expect(unreadFields.filter((editor) => editor.isEditable())).toEqual([]);
      expect(screen.getAllByText(message)).toHaveLength(unreadFields.length);
    },
  );

  it('stays when the author changes the title of the tip', async () => {
    const opened = await open(`:::tip{title="Note"}\n${unread}\n:::`);
    await type(getField('Admonition Title'), ' it');
    await leave(getField('Admonition Title'));

    expect(ref.current?.getMarkdown()).toBe(
      opened?.replace('"Note"', '"Note it"'),
    );
  });

  it('stays when the author changes the next step', async () => {
    const opened = await open(blocks.step);
    await type(getField('Stay step content'), ' shore');
    await leave(getField('Stay step content'));
    await leave(getField('Visit step content'));

    expect(ref.current?.getMarkdown()).toBe(
      opened?.replace('Lake', 'Lake shore'),
    );
  });

  it('stays when the author changes the next table cell', async () => {
    const opened = await open(lines['table cell']);
    const cell = Array.from(container.querySelectorAll(`td ${field}`)).find(
      ({ textContent }) => textContent === 'Lake',
    );
    await type(editorOf(cell ?? null), ' shore');
    await leave(editorOf(cell ?? null));

    expect(ref.current?.getMarkdown()).toBe(
      opened?.replace('Lake', 'Lake shore'),
    );
  });

  it('stays locked when the slide becomes editable again', async () => {
    const opened = await open(blocks.tip);
    const slide = editorOf(container.querySelector(field));
    await app.act(async () => slide.setEditable(false));
    await app.act(async () => slide.setEditable(true));

    expect(getField('Admonition Title').isEditable()).toBe(true);
    const body = getField('Admonition Content');
    await type(body, 'Typed');
    await leave(body);
    expect(ref.current?.getMarkdown()).toBe(opened);
    expect(body.isEditable()).toBe(false);
  });

  it('has no message in Preview', async () => {
    const opened = await open(blocks.tip, true);
    for (const editor of getFields()) await leave(editor);

    expect(ref.current?.getMarkdown()).toBe(opened);
    expect(screen.queryByText(message)).toBeNull();
  });
});

describe('content that a field can show', () => {
  it.each([
    ['text', ':::tip\nLake\n:::', ':::tip\nLake!\n:::'],
    ['nothing', ':::tip\n:::', ':::tip\n!\n:::'],
  ])('saves what the author types after %s', async (_kind, tip, saved) => {
    await open(tip);
    const body = getField('Admonition Content');
    await type(body, '!');
    await leave(body);

    expect(ref.current?.getMarkdown()).toBe(saved);
    expect(screen.queryByText(message)).toBeNull();
  });
});
