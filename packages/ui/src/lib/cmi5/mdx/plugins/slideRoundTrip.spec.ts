import { waitFor } from '@testing-library/dom';
import { execFileSync } from 'child_process';
import type * as Editor from '@mdxeditor/editor';
import type * as Lexical from 'lexical';
import type { Nodes } from 'mdast';
import type {} from 'mdast-util-directive';
import type * as ToHast from 'mdast-util-to-hast';
import type * as React from 'react';
import type * as ReactDom from 'react-dom/client';
import type * as ReactRedux from 'react-redux';

type Bundle = typeof Editor &
  Pick<typeof Lexical, '$createTextNode' | '$getRoot'> &
  Pick<typeof React, 'Component' | 'createElement' | 'createRef'> &
  Pick<typeof ReactDom, 'createRoot'> &
  Pick<typeof ReactRedux, 'Provider'> &
  Pick<typeof ToHast, 'toHast'> & {
    Realm: typeof import('@mdxeditor/gurx').Realm;
    fromMarkdown: typeof import('mdast-util-from-markdown').fromMarkdown;
    toMarkdown: typeof import('mdast-util-to-markdown').toMarkdown;
    cellToHastOptions: typeof import('./table/cellContents').cellToHastOptions;
    frontmatterCheckPlugin: typeof import('./frontmatter').frontmatterCheckPlugin;
    CommentNode: typeof import('./html/CommentNode').CommentNode;
    htmlPlugin: typeof Editor.linkPlugin;
    mathPlugin: typeof import('./math').mathPlugin;
    rc5TablePlugin: typeof Editor.linkPlugin;
    textLinkPlugins: typeof import('./autoLink').textLinkPlugins;
  };

/**
 * Loads the real MDXEditor with the HTML and table plugins. Jest cannot import
 * the package and replaces it with a mock, so it is bundled first. The bundler
 * runs in its own process because it does not work inside jsdom.
 */
function loadEditor(): Bundle {
  const options = {
    stdin: {
      contents: `
        export * from '@mdxeditor/editor';
        export { $createTextNode, $getRoot } from 'lexical';
        export { Realm } from '@mdxeditor/gurx';
        export { fromMarkdown } from 'mdast-util-from-markdown';
        export { toMarkdown } from 'mdast-util-to-markdown';
        export { toHast } from 'mdast-util-to-hast';
        export { Component, createElement, createRef } from 'react';
        export { createRoot } from 'react-dom/client';
        export { Provider } from 'react-redux';
        export { textLinkPlugins } from './autoLink';
        export { cellToHastOptions } from './table/cellContents';
        export { frontmatterCheckPlugin } from './frontmatter';
        export { htmlPlugin } from './html';
        export { CommentNode } from './html/CommentNode';
        export { mathPlugin } from './math';
        export { rc5TablePlugin } from './table';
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

beforeAll(() => {
  jest.spyOn(console, 'log').mockImplementation();
  editor = loadEditor();
}, 60000);

const ROOT = '[contenteditable=true]';

// The first slide can take longer than the default second on a busy machine.
const slowRender = { timeout: 10_000 };
jest.setTimeout(30_000);

/**
 * Opens the slide, optionally types into a cell, and edits the last paragraph.
 * It returns the displayed text and saved Markdown. Nested editors also save
 * their contents by default, as they do when the author leaves them.
 */
async function openAndSave(
  markdown: string,
  {
    saveNested = true,
    typeInCell,
  }: { saveNested?: boolean; typeInCell?: string } = {},
) {
  const { createElement, createRef, createRoot } = editor;
  const ref = createRef<Editor.MDXEditorMethods>();
  const container = document.createElement('div');
  const root = createRoot(container);
  const errors: string[] = [];
  const getNested = () =>
    Array.from(container.querySelectorAll(`${ROOT} ${ROOT}`));
  const getEditor = (element: Element | null) =>
    (element as unknown as { __lexicalEditor: Lexical.LexicalEditor })
      .__lexicalEditor;

  // Stands in for the text effect and the inline animation of the app.
  const effects: Editor.DirectiveDescriptor = {
    name: 'effects',
    testNode: ({ name }) => name === 'fx' || name === 'anim',
    attributes: [],
    hasChildren: true,
    Editor: ({ mdastNode }) =>
      createElement('span', null, `<${mdastNode.name}>`),
  };

  const slide = createElement(editor.MDXEditor, {
    ref,
    markdown,
    onError: ({ error }) => errors.push(error),
    plugins: [
      editor.headingsPlugin(),
      editor.listsPlugin(),
      ...editor.textLinkPlugins(),
      editor.mathPlugin({
        mathEditorDescriptors: [
          { priority: 0, match: () => true, Editor: ({ code }) => code },
        ],
      }),
      editor.directivesPlugin({
        directiveDescriptors: [editor.AdmonitionDirectiveDescriptor, effects],
        escapeUnknownTextDirectives: true,
      }),
      editor.htmlPlugin(),
      editor.rc5TablePlugin(),
    ],
  });
  const store = {
    getState: () => ({}),
    subscribe: () => () => undefined,
    dispatch: () => undefined,
  };
  root.render(
    createElement(editor.Provider, { store: store as never, children: slide }),
  );
  const hasNested = /^(:::|\||<table)/.test(markdown);
  await waitFor(() => {
    expect(errors).toEqual([]);
    expect(container.querySelector(ROOT)?.textContent).toBeTruthy();
    expect(getNested().length > 0).toBe(hasNested);
    getNested().forEach((element) => expect(element.textContent).toBeTruthy());
    // React draws the content of these nodes after the text around them.
    container
      .querySelectorAll('[data-lexical-decorator=true]')
      .forEach((element) => expect(element.childNodes.length).not.toBe(0));
  }, slowRender);

  if (typeInCell) {
    getEditor(container.querySelector(`td ${ROOT}`)).update(
      () => {
        const paragraph = editor
          .$getRoot()
          .getFirstChild<Lexical.ElementNode>();
        paragraph?.clear().append(editor.$createTextNode(typeInCell));
      },
      { discrete: true },
    );
  }
  const text = container.querySelector(ROOT)?.textContent?.replace(/!*$/, '');
  for (const element of saveNested ? getNested() : []) {
    getEditor(element).dispatchCommand(
      editor.NESTED_EDITOR_UPDATED_COMMAND,
      undefined,
    );
  }
  getEditor(container.querySelector(ROOT)).update(
    () => {
      const last = editor.$getRoot().getLastChild() as Lexical.ElementNode;
      last.append(editor.$createTextNode('!'));
    },
    { discrete: true },
  );
  const saved = ref.current?.getMarkdown() ?? '';
  root.unmount();
  return { text, saved };
}

/** Writes `<red>` as the span that the editor saves for red text. */
const expand = (content: string) =>
  content
    .replace(/<(red|blue)>/g, '<span style="color: $1">')
    .replace(/<\/(red|blue)>/g, '</span>');

/** Saves the content twice and returns what the slide shows and contains. */
async function saveTwice(content: string, saveNested = true) {
  const first = await openAndSave(`${expand(content)}\n\nOther`, {
    saveNested,
  });
  const second = await openAndSave(first.saved, { saveNested });
  const getContent = (saved: string) => saved.replace(/\s+Other!+\s*$/, '');
  return {
    first: getContent(first.saved),
    second: getContent(second.saved),
    textBefore: first.text,
    textAfter: second.text,
  };
}

it.each([
  ['Open `www.example.com` first', 'Open `www.example.com` first'],
  [
    'Run `curl https://example.com/a`, then mail `me@example.com`',
    'Run `curl https://example.com/a`, then mail `me@example.com`',
  ],
  [
    '[`www.example.com`](https://example.com/guide)',
    '[`www.example.com`](https://example.com/guide)',
  ],
  [
    'Open www.example.com or `www.example.org`',
    'Open [www.example.com](https://www.example.com) or `www.example.org`',
  ],
])('an address in inline code stays code: %s', async (content, saved) => {
  const { first, second } = await saveTwice(content);
  expect(first).toBe(saved);
  expect(second).toBe(saved);
});

describe('styled text keeps its formats across edits', () => {
  const expectSaved = async (content: string, saved: string) => {
    const result = await saveTwice(content);
    expect(result.first).toBe(expand(saved));
    expect(result.second).toBe(expand(saved));
    expect(result.textAfter).toBe(result.textBefore);
  };

  describe('with a change of format inside the colored text', () => {
    it('keeps both bold and italic across a space', async () => {
      const { first, second, textBefore, textAfter } = await saveTwice(
        '**<red>*Read* *this*!</red>**',
      );
      expect(first).toBe(expand('<red>***Read*** ***this*!**</red>'));
      expect(second).toBe(
        expand(
          '<red><em><strong>Read</strong></em> <em><strong>this</strong></em><strong>!</strong></red>',
        ),
      );
      expect(textAfter).toBe(textBefore);
    });

    it.each([
      [
        '**<red>*Warning*: check</red>**',
        '<red><em><strong>Warning</strong></em><strong>: check</strong></red>',
      ],
      [
        '**<red>*Ctrl*+*C*</red>**',
        '<red><em><strong>Ctrl</strong></em><strong>+<em>C</em></strong></red>',
      ],
      ['~~<red>H<sub>2</sub>O</red>~~', '<red>~~H<sub>2</sub>O~~</red>'],
      ['~~<red>re**use**d</red>~~', '<red>~~re**use**d~~</red>'],
      ['~~<red>a*b*c</red>~~', '<red>~~a*b*c~~</red>'],
      ['~~<red>a<u>b</u>c</red>~~', '<red>~~a<u>b</u>c~~</red>'],
      ['~~<red>a==b==c</red>~~', '<red>~~a==b==c~~</red>'],
      ['~~<red>10<sup>3</sup>ms</red>~~', '<red>~~10<sup>3</sup>ms~~</red>'],
      ['~~<red>192.168.**1**.1</red>~~', '<red>~~192.168.**1**.1~~</red>'],
    ])('%s', expectSaved);
  });

  describe('with struck or highlighted text', () => {
    it.each([
      ['~~<red>word</red>~~', '<red>~~word~~</red>'],
      ['~~<red>A **B** C</red>~~', '<red>~~A **B** C~~</red>'],
      [
        '~~<red>Press <kbd>Ctrl</kbd> <kbd>C</kbd></red>~~',
        '<red><del>Press </del></red><kbd style="color: red">~~Ctrl~~</kbd><red><del> </del></red><kbd style="color: red">~~C~~</kbd>',
      ],
      [
        '==<red>Press <kbd>Ctrl</kbd> <kbd>C</kbd></red>==',
        '<red><mark>Press </mark></red><kbd style="color: red">==Ctrl==</kbd><red><mark> </mark></red><kbd style="color: red">==C==</kbd>',
      ],
    ])('%s', expectSaved);
  });

  describe('with formats, links and elements around or inside the color', () => {
    it.each([
      [
        '**<red>Press <kbd>Ctrl</kbd> <kbd>C</kbd></red>**',
        '<red>**Press** </red><kbd style="color: red">**Ctrl**</kbd><red> </red><kbd style="color: red">**C**</kbd>',
      ],
      [
        '*<red>Press <kbd>Ctrl</kbd> <kbd>C</kbd></red>*',
        '<red>*Press* </red><kbd style="color: red">*Ctrl*</kbd><red> </red><kbd style="color: red">*C*</kbd>',
      ],
      [
        '**<red>[one](/a) [two](/b)</red>**',
        '[<red>**one**</red>](/a)<red> </red>[<red>**two**</red>](/b)',
      ],
      [
        '*<red>[one](/a) [two](/b)</red>*',
        '[<red>*one*</red>](/a)<red> </red>[<red>*two*</red>](/b)',
      ],
      [
        '**<red>one [two](/link) three</red>**',
        '<red>**one** </red>[<red>**two**</red>](/link)<red> **three**</red>',
      ],
      ['**<red>a<br />b</red>**', '<red>**a**</red><br /><red>**b**</red>'],
      [
        '**<red>a </red><blue> b</blue>**',
        '<span style="color: red">**a** </span><span style="color: blue"> **b**</span>',
      ],
      ['**a<red>b</red>c**', '**a**<red>**b**</red>**c**'],
      ['**<red>a *b* c</red>**', '<red>**a *b* c**</red>'],
      ['<red>**B** *I* **B**</red>', '<red>**B** *I* **B**</red>'],
      ['<red>**x** **y**</red>', '<red>**x** **y**</red>'],
      [
        '<red>**x**<kbd>y</kbd>**z**</red>',
        '<red>**x**</red><kbd style="color: red">y</kbd><red>**z**</red>',
      ],
      [
        '<red>**foo**[**bar**](/y)</red>',
        '<red>**foo**</red>[<red>**bar**</red>](/y)',
      ],
      ['***<u><red>x</red></u>***', '<red><u>***x***</u></red>'],
      ['<red><u>***x***</u></red>', '<red><u>***x***</u></red>'],
      ['**<red>x</red>**', '<red>**x**</red>'],
      ['<red>**x**</red>', '<red>**x**</red>'],
      ['*<red>x</red>*', '<red>*x*</red>'],
      ['<red>*x*</red>', '<red>*x*</red>'],
      ['<u><red>x</red></u>', '<red><u>x</u></red>'],
      ['<red><u>x</u></red>', '<red><u>x</u></red>'],
      ['<red>[x](/a)</red>', '[<red>x</red>](/a)'],
      ['<red>`x`</red>', '<red>`x`</red>'],
      ['<red><kbd>x</kbd></red>', '<kbd style="color: red">x</kbd>'],
      [
        '<red><span lang="fr">x</span></red>',
        '<span lang="fr" style="color: red">x</span>',
      ],
      [
        '<red>a <blue>**b**</blue> c</red>',
        '<span style="color: red">a </span><span style="color: red; color: blue">**b**</span><span style="color: red"> c</span>',
      ],
      [
        '<red>a <span style="font-size: 18px">b</span> c</red>',
        '<span style="color: red">a </span><span style="color: red; font-size: 18px">b</span><span style="color: red"> c</span>',
      ],
    ])('%s', expectSaved);
  });

  describe('with a space or punctuation alone in the color', () => {
    it.each([
      ['**a<red> </red>b**', '**a**<red> </red>**b**'],
      ['*a<red> </red>b*', '*a*<red> </red>*b*'],
      ['a<red> </red>b', 'a<red> </red>b'],
      ['**high <red> </red>five**', '**high** <red> </red>**five**'],
      ['**a<red>\u00a0</red>b**', '**a**<red> </red>**b**'],
      ['**a<red>.</red>b**', '**a**<red>**.**</red>**b**'],
      ['**a<red>!</red>b**', '**a**<red>**!**</red>**b**'],
      ['**a<red> : </red>b**', '**a**<red> **:** </red>**b**'],
      ['a<red>.</red>b', 'a<red>.</red>b'],
      ['**<red> hello </red>**', '<red> **hello** </red>'],
    ])('%s', expectSaved);
  });

  describe('with no combination of color and format', () => {
    it.each([
      ['<red>x</red>', '<red>x</red>'],
      ['a <red>x y</red> b', 'a <red>x y</red> b'],
      ['a **x** b', 'a **x** b'],
      ['*x* <u>y</u> ***z***', '*x* <u>y</u> ***z***'],
      [
        '**a** <red>b</red> *c* <red>d</red><red>e</red>',
        '**a** <red>b</red> *c* <red>de</red>',
      ],
      [
        '<span style="color: red; font-size: 20px">x</span>',
        '<span style="color: red; font-size: 20px">x</span>',
      ],
      [
        '<span lang="fr">oui</span> <span class="k" style="color: red">x</span>',
        '<span lang="fr">oui</span> <span class="k" style="color: red">x</span>',
      ],
      [
        '<span lang="fr">**oui**</span> **<span lang="fr">non</span>**',
        '<span lang="fr">**oui**</span> <span lang="fr">**non**</span>',
      ],
      ['<red>a\nb</red>', '<red>a\nb</red>'],
      [
        '<red>a <kbd style="color: blue">k</kbd> <span class="k" style="color: blue">s</span></red>',
        '<span style="color: red">a </span><kbd style="color: blue">k</kbd><span style="color: red"> </span><span class="k" style="color: blue">s</span>',
      ],
      [
        '<red>a <kbd style="color: blue">**k**</kbd></red>',
        '<red>a </red><kbd style="color: blue">**k**</kbd>',
      ],
      [
        '# <red>x</red>\n\n* **y** <red>z</red>',
        '# <red>x</red>\n\n* **y** <red>z</red>',
      ],
      [
        '<span id="x" style="color: red">**A** ~~D~~ [E](/e)</span>',
        '<span id="x" style="color: red">**A** ~~D~~ [E](/e)</span>',
      ],
    ])('%s', expectSaved);
  });

  describe('in a heading, a list item or a directive', () => {
    it.each([
      [
        '# **<red>*Warning*: check</red>**',
        '# <red><em><strong>Warning</strong></em><strong>: check</strong></red>',
      ],
      [
        '* **<red>*Warning*: check</red>**',
        '* <red><em><strong>Warning</strong></em><strong>: check</strong></red>',
      ],
      ['# ~~<red>H<sub>2</sub>O</red>~~', '# <red>~~H<sub>2</sub>O~~</red>'],
      ['* ~~<red>H<sub>2</sub>O</red>~~', '* <red>~~H<sub>2</sub>O~~</red>'],
      [
        '# **<red>Press <kbd>Ctrl</kbd> <kbd>C</kbd></red>**',
        '# <red>**Press** </red><kbd style="color: red">**Ctrl**</kbd><red> </red><kbd style="color: red">**C**</kbd>',
      ],
      ['* **a<red> </red>b**', '* **a**<red> </red>**b**'],
      [
        ':::note\n**<red>*Warning*: check</red>**\n:::',
        ':::note\n<red><em><strong>Warning</strong></em><strong>: check</strong></red>\n:::',
      ],
      [
        ':::note\n~~<red>H<sub>2</sub>O</red>~~\n:::',
        ':::note\n<red>~~H<sub>2</sub>O~~</red>\n:::',
      ],
      [
        ':::note\n**<red>Press <kbd>Ctrl</kbd> <kbd>C</kbd></red>**\n:::',
        ':::note\n<red>**Press** </red><kbd style="color: red">**Ctrl**</kbd><red> </red><kbd style="color: red">**C**</kbd>\n:::',
      ],
      [
        ':::note\n<red>**x**</red> and <red>y</red>\n:::',
        ':::note\n<red>**x**</red> and <red>y</red>\n:::',
      ],
    ])('%s', expectSaved);
  });

  describe('with adjacent marks', () => {
    it.each([
      [
        '**<red>a</red> <blue>b</blue>**',
        '<span style="color: red">**a**</span> <span style="color: blue">**b**</span>',
      ],
      [
        '**<kbd>Ctrl</kbd> <kbd>C</kbd>**',
        '<kbd>**Ctrl**</kbd> <kbd>**C**</kbd>',
      ],
      ['~~a <kbd>b</kbd>~~', '<del>a </del><kbd>~~b~~</kbd>'],
      [
        '<red>***Warning*: check**</red>',
        '<red><em><strong>Warning</strong></em><strong>: check</strong></red>',
      ],
      ['<red>~~H<sub>2</sub>O~~</red>', '<red>~~H<sub>2</sub>O~~</red>'],
    ])('%s', expectSaved);
  });
});

describe('styled text in a table cell', () => {
  const header = '<thead><tr><th>h</th></tr></thead>';
  const table = (cell: string) =>
    `<table class="rc5-table">${header}<tbody><tr><td>${cell}</td></tr></tbody></table>`;

  it('keeps literal text typed into the cell editor on subsequent saves', async () => {
    const typeInCell =
      'nginx:latest a :fx[hello]{type=glow} b 2*3*4 __init__ $5 and $6 [x](y) ==plain==';
    const typed = await openAndSave(`${table('start')}\n\nOther`, {
      typeInCell,
    });
    const first = await openAndSave(typed.saved, { saveNested: false });
    const second = await openAndSave(first.saved, { saveNested: false });
    expect(first.text).toContain(typeInCell);
    expect(second.text).toContain(typeInCell);
    expect(second.saved).toContain('Other!!!');
  });

  it.each([
    ['nginx:latest', 'nginx:latest'],
    ['a :foo[hello]{type=glow} b', 'a :foo[hello]{type=glow} b'],
    [
      'a :fx[nginx\\:latest \\*x\\*]{type=glow} b',
      'a :fx[nginx\\:latest \\*x\\*]{type=glow} b',
    ],
    ['a :anim[hello]{id=a1} b', 'a :anim[hello]{#a1} b'],
    ['a :fx[==hello==] b', 'a :fx[==hello==] b'],
    ['a :anim[**==hello==**]{id=a1} b', 'a :anim[**==hello==**]{#a1} b'],
    ['a :foo[==hello==] b', 'a :foo[==hello==] b'],
    ['<p>para text</p>', 'para text'],
    ['a <div>text</div>', 'a text'],
    ['a<script>hidden</script>b', 'ab'],
    ['a<style>hidden</style>b', 'ab'],
    ['2\\*3\\*4', '2*3*4'],
    ['\\~\\~a\\~\\~ \\`b\\`', '~~a~~ `b`'],
    ['&lt;b&gt; &amp; &#92;*', '&lt;b&gt; &amp; \\*'],
    ['\\_\\_init\\_\\_', '__init__'],
    ['\\$5 and \\$6', '$5 and $6'],
    ['\\[x\\](y)', '[x](y)'],
    ['[x](y)', '<a href="y">x</a>'],
    ['**bold**', '<strong>bold</strong>'],
    ['*italic*', '<em>italic</em>'],
    ['`2*3*4 __init__`', '<code>2*3*4 __init__</code>'],
    ['<red>red</red>', '<red>red</red>'],
    ['<red>**bold**</red>', '<red><strong>bold</strong></red>'],
    ['first<br />second', 'first<br>second'],
  ])('keeps %s in an untouched cell', async (content, expected) => {
    const result = await saveTwice(table(content), false);
    for (const saved of [result.first, result.second]) {
      const template = document.createElement('template');
      template.innerHTML = saved;
      expect(template.content.querySelector('td')?.innerHTML).toBe(
        expand(expected),
      );
    }
    expect(result.textAfter).toBe(result.textBefore);
  });

  it('writes a footnote inside a text effect', () => {
    const effect: Nodes = {
      type: 'textDirective',
      name: 'fx',
      children: [
        { type: 'text', value: 'b' },
        { type: 'footnoteReference', identifier: '1', label: '1' },
      ],
    };
    expect(editor.toHast(effect, editor.cellToHastOptions)).toEqual({
      type: 'raw',
      value: ':fx[b[^1]]',
    });
  });

  it.each([
    ['<red>x</red>', '<red>x</red>'],
    [
      '**b** *i* [l](/a) <red>r</red> ~~s~~ <u>u</u><br/>next',
      '<strong>b</strong> <em>i</em> <a href="/a">l</a> <red>r</red> <del>s</del> <u>u</u><br />next',
    ],
    ['<red>**x**</red>', '<red><strong>x</strong></red>'],
    ['**<red>x</red>**', '<red><strong>x</strong></red>'],
    ['*<red>x</red>*', '<red><em>x</em></red>'],
    ['<u><red>x</red></u>', '<red><u>x</u></red>'],
    ['~~<red>H<sub>2</sub>O</red>~~', '<red><del>H<sub>2</sub>O</del></red>'],
    [
      '**<red>*Warning*: check</red>**',
      '<red><em><strong>Warning</strong></em><strong>: check</strong></red>',
    ],
    ['**a<red> </red>b**', '<strong>a</strong><red> </red><strong>b</strong>'],
    [
      '**<red>Press <kbd>Ctrl</kbd> <kbd>C</kbd></red>**',
      '<red><strong>Press</strong> </red><kbd style="color: red"><strong>Ctrl</strong></kbd><red> </red><kbd style="color: red"><strong>C</strong></kbd>',
    ],
    [
      '<red>a <kbd style="color: blue">**k**</kbd></red>',
      '<red>a </red><kbd style="color: blue"><strong>k</strong></kbd>',
    ],
  ])('keeps %s when the cell is edited', async (content, saved) => {
    const result = await saveTwice(`| h |\n| - |\n| ${content} |`);
    expect(result.first).toBe(expand(table(saved)));
    expect(result.second).toBe(expand(table(saved)));
    expect(result.textAfter).toBe(result.textBefore);
  });
});

/** Opens the slide, and tells whether the editor crashed or refused it. */
async function openFrontmatter(markdown: string, isChecked: boolean) {
  const { createElement, createRef, createRoot } = editor;
  const ref = createRef<Editor.MDXEditorMethods>();
  const container = document.createElement('div');
  const root = createRoot(container);
  const errors: string[] = [];
  /** Shows nothing after a render error, which it keeps from failing the test. */
  class Boundary extends editor.Component<React.PropsWithChildren> {
    override state = { isCrashed: false };
    static getDerivedStateFromError = () => ({ isCrashed: true });
    override render = () => (this.state.isCrashed ? null : this.props.children);
  }
  const slide = createElement(editor.MDXEditor, {
    ref,
    markdown: 'Before',
    onError: ({ error }) => errors.push(error),
    plugins: [
      editor.frontmatterPlugin(),
      ...(isChecked ? [editor.frontmatterCheckPlugin()] : []),
    ],
  });
  root.render(createElement(Boundary, null, slide));
  await waitFor(() => expect(container.textContent).toBe('Before'), slowRender);

  ref.current?.setMarkdown(markdown);
  await waitFor(() => {
    const isOpen = container.textContent === 'Slide text';
    expect(isOpen || !ref.current || errors.length > 0).toBe(true);
  }, slowRender);
  // The frontmatter is drawn after the text around it.
  await new Promise((resolve) => setTimeout(resolve, 50));
  const result = {
    isCrashed: !ref.current,
    error: errors[0],
    saved: ref.current?.getMarkdown(),
  };
  root.unmount();
  return result;
}

describe('frontmatter that MDXEditor cannot show', () => {
  // MDXEditor crashes on the slides that are listed as refused. The check has
  // to agree with it on every slide, also after an update of MDXEditor.
  it.each([
    ['bad indentation', 'title: one: two', 'refused'],
    ['an open list', 'a: [b', 'refused'],
    ['a duplicate key', 'a: 1\na: 2', 'refused'],
    ['a tab as indentation', 'a:\n\t- b', 'refused'],
    ['an unknown alias', 'a: *b', 'refused'],
    ['an unknown tag', 'a: !foo b', 'refused'],
    ['bad binary data', 'a: !!binary "!"', 'refused'],
    ['a bad merge key', '<<: a', 'refused'],
    ['two documents', 'a: 1\n...\nb: 2', 'refused'],
    ['a line of four dashes', 'a: b\n----\nc: [d', 'refused'],
    ['only a comment', '# note', 'refused'],
    ['only null', 'null', 'refused'],
    ['only blank lines', '\n', 'refused'],
    ['one blank line', '', 'opened'],
    ['a shared value', 'a: &route [b]\nb: *route', 'opened'],
    ['entries', 'a: 1\nb: [c, d]', 'opened'],
    ['nested entries', 'a:\n  - b: 2020-01-01', 'opened'],
    ['a comment and an entry', '# note\na: 1', 'opened'],
    ['an empty value', 'a:', 'opened'],
    ['a list', '- a\n- b', 'opened'],
    ['only text', 'text', 'opened'],
    ['only a number', '5', 'opened'],
  ])('with %s', async (_name, frontmatter, expected) => {
    jest.spyOn(console, 'error').mockImplementation();
    const slide = `---\n${frontmatter}\n---\n\nSlide text`;

    const plain = await openFrontmatter(slide, false);
    expect(plain.isCrashed).toBe(expected === 'refused');

    const checked = await openFrontmatter(slide, true);
    expect(checked.isCrashed).toBe(false);
    if (expected === 'refused') {
      expect(checked.error).toContain('frontmatter of this slide');
      expect(checked.saved).toBe(slide);
    } else {
      expect(checked.error).toBeUndefined();
      expect(checked.saved).toContain('Slide text');
    }
  });

  it('keeps a slide with a self-reference and identifies its header', async () => {
    const slide = '---\nroute: &route [*route]\n---\n\nSlide text';
    const result = await openFrontmatter(slide, true);
    expect(result.isCrashed).toBe(false);
    expect(result.error).toContain('The header "route" refers to itself');
    expect(result.saved).toBe(slide);
  });

  it('names the line in the slide', async () => {
    const { error } = await openFrontmatter(
      '---\na: 1\ntitle: one: two\n---\n\nSlide text',
      true,
    );
    expect(error).toContain('bad indentation of a mapping entry (line 3)');
  });
});

describe('comments in a slide', () => {
  it.each([
    '<!--  **Bold**\n  :::tip\n\n  :::  -->',
    '<!-- rapid-cmi5:quiz id=lake -->\n\n<!-- rapid-cmi5:quiz:end -->',
    'Before <!-- one --><!-- two --> after',
    '<!-- one --><!-- two -->',
    'Use `-->` here <!-- **note** --> and `<!-- code -->` there',
    ':::tip\nHigh <!-- check --> water\n:::',
    '* <!-- check -->',
  ])('keeps %s through two edits', async (source) => {
    const { first, second } = await saveTwice(source);
    expect(first).toBe(source);
    expect(second).toBe(source);
  });
});

it.each([
  '<!---->',
  '<!-->',
  '<!--->',
  '<!-- one --><!-- two -->',
  '<!-- open',
])('rejects stored comment data %s that is not one comment', (source) => {
  expect(() =>
    editor.CommentNode.importJSON({
      type: 'slide-comment',
      version: 1,
      source,
      inline: false,
    }),
  ).toThrow('Expected a single Markdown comment.');
});

function markdownWriter() {
  const realm = new editor.Realm();
  const extensions: import('mdast-util-to-markdown').Options[] = [];
  realm.sub(editor.addToMarkdownExtension$, (value) => {
    extensions.push(...(Array.isArray(value) ? value : [value]));
  });
  editor.htmlPlugin().init?.(realm);
  expect(extensions).toHaveLength(1);
  return {
    realm,
    write: (source: string) =>
      editor.toMarkdown(editor.fromMarkdown(source), { extensions }),
  };
}

it.each([
  '**b** [a][ref]',
  '# **b** [a][ref]',
  '**b** ![a][ref]',
  '# **b** ![a][ref]',
])('keeps the Markdown beside a reference in %s', (block) => {
  const { write } = markdownWriter();
  const source = block + '\n\n[ref]: https://example.com/a.png\n';
  expect(write(source)).toBe(source);
});

it('checks the formatting again only when the block changes', () => {
  const { realm, write } = markdownWriter();
  let checks = 0;
  realm.pub(editor.syntaxExtensions$, [
    {
      text: {
        ['@'.charCodeAt(0)]: {
          tokenize(_effects, _ok, nok) {
            checks++;
            return nok;
          },
        },
      },
    },
  ]);
  const first = '**@one**\n\nOther\n';
  expect(write(first)).toBe(first);
  expect(checks).toBeGreaterThan(0);
  const initial = checks;
  const edit = first.replace('Other', 'Other!');
  expect(write(edit)).toBe(edit);
  expect(checks).toBe(initial);
  const changed = edit.replace('one', 'two');
  expect(write(changed)).toBe(changed);
  expect(checks).toBeGreaterThan(initial);
});
