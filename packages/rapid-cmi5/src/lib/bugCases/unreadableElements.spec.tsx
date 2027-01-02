import {
  commentPositions,
  fieldPositions,
  note,
} from './commentPositions.spec.helper';
import {
  addBrowserGaps,
  loadEditor,
  realTimeout,
} from './editorBundle.spec.helper';
import type * as EditorModule from '@mdxeditor/editor';
import type * as LexicalModule from 'lexical';
import type * as React from 'react';
import type * as ReactDom from 'react-dom/client';
import type * as UiModule from '@rapid-cmi5/ui';

type Editor = Pick<
  typeof LexicalModule,
  '$getRoot' | '$isTextNode' | 'getNearestEditorFromDOMNode' | 'PASTE_COMMAND'
> & {
  NESTED_EDITOR_UPDATED_COMMAND: typeof EditorModule.NESTED_EDITOR_UPDATED_COMMAND;
  act: typeof React.act;
  createElement: typeof React.createElement;
  createRef: typeof React.createRef;
  createRoot: typeof ReactDom.createRoot;
  MDXEditor: typeof EditorModule.MDXEditor;
  withProviders: (slide: React.ReactElement) => React.ReactElement;
  writeCheckPlugin: typeof UiModule.writeCheckPlugin;
  slidePlugins: () => EditorModule.RealmPlugin[];
};

const entry = `
import { directivesPlugin, linkPlugin, listsPlugin, quotePlugin, codeBlockPlugin, thematicBreakPlugin } from '@mdxeditor/editor';
import * as ui from '@rapid-cmi5/ui';
import { LayoutBoxDirectiveDescriptor } from '../design-tools/rapidcmi5_mdx/editors/directives/layout-box/LayoutBoxDirectiveDescriptor';
import { audioPlugin } from '../design-tools/rapidcmi5_mdx/plugins/audio';
import { imagePlugin } from '../design-tools/rapidcmi5_mdx/plugins/image';
import { videoPlugin } from '../design-tools/rapidcmi5_mdx/plugins/video';
export { $getRoot, $isTextNode, getNearestEditorFromDOMNode, PASTE_COMMAND } from 'lexical';
export { act, createElement, createRef } from 'react';
export { createRoot } from 'react-dom/client';
export { MDXEditor, NESTED_EDITOR_UPDATED_COMMAND } from '@mdxeditor/editor';
import { createElement } from 'react';
import { NotificationsProvider } from '@toolpad/core';
import { Provider } from 'react-redux';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { store } from '../state/store/store';
export const withProviders = (slide) =>
  createElement(Provider, {store},
    createElement(QueryClientProvider, { client: new QueryClient() },
      createElement(ThemeProvider, {theme: ui.lightTheme}, createElement(NotificationsProvider, null, slide))));
export { writeCheckPlugin } from '@rapid-cmi5/ui';
const preview = async (source: string) => source;
export const slidePlugins = () => [
  ui.mathPlugin({ mathEditorDescriptors: [ui.MathDescriptor] }),
  ui.footnotePlugin({
    footnoteDefinitionEditorDescriptors: [ui.FootnoteDefinitionDescriptor],
    footnoteReferenceEditorDescriptors: [ui.FootnoteReferenceDescriptor],
  }),
  thematicBreakPlugin(),
  directivesPlugin({ escapeUnknownTextDirectives: true, directiveDescriptors: [
    LayoutBoxDirectiveDescriptor, ui.ImageTextDirectiveDescriptor, ui.ImageLabelDirectiveDescriptor,
    ui.FxDirectiveDescriptor, ui.AnimDirectiveDescriptor, ui.InlineAnimDirectiveDescriptor,
    ui.AdmonitionDirectiveDescriptor, ui.YoutubeDirectiveDescriptor,
    ui.TabsDirectiveDescriptor, ui.TabContentDirectiveDescriptor,
    ui.StepsDirectiveDescriptor, ui.StepContentDirectiveDescriptor,
    ui.GridContainerDirectiveDescriptor, ui.GridCellDirectiveDescriptor,
    ui.StatementsContainerDirectiveDescriptor, ui.StatementDirectiveDescriptor,
    ui.QuotesContainerDirectiveDescriptor, ui.QuotesContentDirectiveDescriptor,
    ui.AccordionDirectiveDescriptor, ui.AccordionContentDirectiveDescriptor,
    { name: 'activity', testNode: (node) => node.name === 'quiz', hasChildren: false, Editor: () => null },
  ] }),
  imagePlugin({ imagePreviewHandler: preview }),
  videoPlugin({ videoPreviewHandler: preview }),
  audioPlugin({ audioPreviewHandler: preview }),
  codeBlockPlugin({ codeBlockEditorDescriptors: [
    { priority: 0, match: () => true, Editor: ({ code }) => code },
  ] }),
  ui.htmlPlugin(), listsPlugin(), quotePlugin(), ui.headingsPlugin(), linkPlugin(), ui.rc5TablePlugin(), ui.diffSourcePlugin(),
];
`;

// jsdom has no paste or drop events, and the editor compares an event with both.
const events = {
  ClipboardEvent: class ClipboardEvent extends Event {},
  DragEvent: class DragEvent extends Event {},
};

let editor: Editor;
let removeBrowserGaps: () => void;
let close: () => Promise<void>;
let errors: string[];
const browserFetch = window.fetch;
const noteError = ({ error }: ErrorEvent) => errors.push(String(error));

beforeAll(() => {
  removeBrowserGaps = addBrowserGaps();
  // The transcript panel downloads the caption file that a media element names.
  window.fetch = jest.fn(async () => new Response('Lake'));
  editor = loadEditor<Editor>(entry);
  Object.assign(window, { IS_REACT_ACT_ENVIRONMENT: true, ...events });
}, 60_000);

afterAll(() => {
  for (const name of ['IS_REACT_ACT_ENVIRONMENT', ...Object.keys(events)]) {
    Reflect.deleteProperty(window, name);
  }
  window.fetch = browserFetch;
  removeBrowserGaps();
});

jest.setTimeout(30_000);

const frame = (block: string) => `Opening\n\n${block}\n\nEnding`;

async function openSlide(text: string) {
  const { act, createElement, createRef, createRoot } = editor;
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  const ref = createRef<EditorModule.MDXEditorMethods>();
  const checkRef: { current: UiModule.WriteCheck | null } = { current: null };
  close = async () => {
    await act(async () => root.unmount());
    container.remove();
  };
  const wait = () =>
    act(() => new Promise<void>((resolve) => realTimeout(resolve, 20)));
  const slide = createElement(editor.MDXEditor, {
    ref,
    markdown: '',
    plugins: [
      ...editor.slidePlugins(),
      editor.writeCheckPlugin({
        slideTitle: 'Tides',
        checkRef,
        hasOpenDialog: () => false,
        onEditRefused: () => undefined,
        onReplace: () => undefined,
        onReplaced: () => undefined,
        onUndoFailed: () => undefined,
      }),
    ],
  });
  await act(async () => root.render(editor.withProviders(slide)));
  await act(async () => ref.current?.setMarkdown(text));
  await wait();
  const lexical = (inside?: string) => {
    const fields = container.querySelectorAll('[contenteditable=true]');
    const field = inside
      ? Array.from(fields).find((item) => item.textContent === inside)
      : fields[0];
    const instance = field && editor.getNearestEditorFromDOMNode(field);
    if (!instance) throw new Error('The slide is not in the editor');
    return instance;
  };
  return {
    shown: () => container.querySelector('[contenteditable=true]')?.textContent,
    saved: () => ref.current?.getMarkdown(),
    part: () => checkRef.current?.getUnwritablePart(),
    notice: () =>
      Array.from(container.querySelectorAll('[role=alert]'))
        .map((element) => element.textContent)
        .join(' '),
    async replace(next: string) {
      const result = checkRef.current?.replaceText(
        next,
        () => ref.current?.getMarkdown() ?? '',
        () => undefined,
      );
      await wait();
      return result;
    },
    /** Adds a letter to the last paragraph once every field was left. */
    async edit() {
      const editable = '[contenteditable=true]';
      await act(async () =>
        container
          .querySelectorAll(`${editable} ${editable}`)
          .forEach((field) =>
            editor
              .getNearestEditorFromDOMNode(field)
              ?.dispatchCommand(
                editor.NESTED_EDITOR_UPDATED_COMMAND,
                undefined,
              ),
          ),
      );
      await act(async () =>
        lexical().update(() => editor.$getRoot().selectEnd().insertText('!'), {
          discrete: true,
        }),
      );
      await wait();
    },
    async removeWord(word: string) {
      await act(async () =>
        lexical().update(
          () => {
            editor
              .$getRoot()
              .getAllTextNodes()
              .find((node) => node.getTextContent().trim() === word)
              ?.remove();
          },
          { discrete: true },
        ),
      );
    },
    /** Pastes at the end, or over the given letters of the first text. */
    async paste(
      html: string,
      over?: [number, number],
      inside?: string,
      lineBreak = false,
    ) {
      const field = lexical(inside);
      await act(async () => {
        field.update(
          () => {
            const text = editor.$getRoot().getFirstDescendant();
            if (over && editor.$isTextNode(text)) text.select(...over);
            else if (lineBreak) editor.$getRoot().selectEnd().insertLineBreak();
            else editor.$getRoot().selectEnd();
          },
          { discrete: true },
        );
        const clipboardData = {
          types: ['text/html'],
          files: [],
          items: [{ type: 'text/html' }],
          getData: (type: string) => (type === 'text/html' ? html : ''),
        };
        field.dispatchCommand(
          editor.PASTE_COMMAND,
          Object.assign(new ClipboardEvent('paste'), { clipboardData }),
        );
      });
      await wait();
    },
  };
}

beforeEach(() => {
  errors = [];
  window.addEventListener('error', noteError);
});
afterEach(async () => {
  await close();
  window.removeEventListener('error', noteError);
});

const expression = (tag: string, attribute: string, line = 3) =>
  `The <${tag}> on line ${line} has an expression in curly braces as its ` +
  `${attribute}. Rich text needs a value in quotes there.`;
const noRows = 'The <table> on line 3 has no rows.';

const picture = '<img src="./lake.png" alt="Lake" />';
const listed: Record<string, [string, string[]]> = {
  video: [
    '<video src="./lake.mp4" />',
    ['title', 'data-video-id', 'data-caption-src', 'poster'],
  ],
  audio: [
    '<audio src="./lake.mp3" />',
    ['title', 'data-audio-id', 'data-caption-src', 'data-caption-text'],
  ],
  img: [picture, ['alt', 'title', 'id', 'href']],
};
const attributes = Object.entries(listed).flatMap(([tag, [element, names]]) =>
  names.map((name) => [
    `${name} of a ${tag}`,
    element
      .replaceAll(`${name}="Lake" `, '')
      .replaceAll(' />', ` ${name}={lake} />`),
    expression(tag, name),
  ]),
);

const refused = [
  ['a video', '<video src={clip} />', expression('video', 'src')],
  [
    'a video in a tip',
    ':::tip\n<video src={clip} />\n:::',
    expression('video', 'src', 4),
  ],
  [
    'a video in a table',
    '| Lake |\n| --- |\n| <video src={clip} /> |',
    expression('video', 'src', 5),
  ],
  [
    'the source of a video',
    '<video><source src={clip} /></video>',
    expression('source', 'src'),
  ],
  [
    'the captions of a video',
    '<video src="./lake.mp4"><track kind="captions" src={words} /></video>',
    expression('track', 'src'),
  ],
  [
    'audio in a sentence',
    'Before <audio src={song}>Fallback</audio> after',
    expression('audio', 'src'),
  ],
  [
    'the source of audio',
    '<audio><source src={song} /></audio>',
    expression('source', 'src'),
  ],
  ['a picture', '<img src={picture} />', expression('img', 'src')],
  [
    'a linked picture',
    '<a href="https://example.com"><img src={picture} /></a>',
    expression('img', 'src'),
  ],
  [
    'the link around a picture',
    `<a href={target}>${picture}</a>`,
    expression('a', 'href'),
  ],
  ['a text link', '<a href={target}>the map</a>', expression('a', 'href')],
  ['a table without rows', '<table></table>', noRows],
  [
    'a table with only a caption',
    '<table><caption>Lake</caption></table>',
    noRows,
  ],
  [
    'a list in a cell',
    '<table>\n<tr>\n<td>\n\n- North shore\n- South shore\n\n</td>\n</tr>\n</table>',
    'Move the list on line 7 out of the table cell.',
  ],
  [
    'a code block in a cell',
    '<table>\n<tr>\n<td>\n\n```js\nopen = 6;\nclose = 9;\n```\n\n</td>\n</tr>\n</table>',
    'Move the code block on line 7 out of the table cell.',
  ],
  ...attributes,
];

describe.each(refused)('a slide that rich text would damage: %s', (...row) => {
  const [, block, reason] = row;
  const text = frame(block);

  it('stays as it is and opens in source mode with the reason', async () => {
    const slide = await openSlide(text);
    expect(slide.notice()).toContain(
      'The slide "Tides" cannot be edited in rich text.',
    );
    expect(slide.notice()).toContain(reason);
    expect(slide.notice()).not.toContain('..');
    expect(slide.part()).toBe('slide');
    expect(slide.saved()).toBe(text);
    expect(errors).toEqual([]);
  });
});

it.each([
  ['a video', frame('<video src={clip} />'), expression('video', 'src')],
  ['a table', frame('<table></table>'), noRows],
])('refuses a new text with %s without a change', async (...row) => {
  const [, text, reason] = row;
  const slide = await openSlide('Harbor');
  expect(await slide.replace(text)).toEqual({
    status: 'refused',
    reason: expect.stringContaining(reason.slice(0, -1)),
  });
  expect(slide.shown()).toBe('Harbor');
  expect(slide.saved()).toBe('Harbor');
  expect(slide.part()).toBeNull();
  expect(errors).toEqual([]);
});

it.each([
  ['a width', '<img src="./lake.png" alt="Lake" width={300} />'],
  ['a style', '<video src="./lake.mp4" style={{ width: 300 }} />'],
  ['an example in a code block', '```html\n<video src={clip} />\n```'],
  [
    'a row without cells',
    '<table><tbody><tr><td>Lake</td></tr><tr></tr></tbody></table>',
  ],
  ['quoted addresses', `<a href="https://example.com">${picture}</a>`],
])('still opens a slide with %s', async (_name, block) => {
  const slide = await openSlide(frame(block));
  expect(slide.notice()).toBe('');
  expect(slide.part()).toBeNull();
  expect(slide.shown()).toMatch(/Opening[\s\S]*Ending/);
  expect(errors).toEqual([]);
});

it('pastes a page around a table without rows', async () => {
  const slide = await openSlide('Harbor');
  await slide.paste('<p>Lake</p><table></table><p>Hill</p>');
  expect(slide.shown()).toMatch(/HarborLake[\s\S]*Hill/);
  expect(slide.saved()).toMatch(/HarborLake\s+Hill/);
  expect(slide.part()).toBeNull();
  expect(errors).toEqual([]);
});

const onlyCaption = '<table><caption>Lake</caption></table>';
it.each([
  ['a plain caption', onlyCaption],
  ['a bold caption', onlyCaption.replace('Lake', '<b>Lake</b>')],
])(
  'keeps the selected letters when a table with only %s is pasted',
  async (...row) => {
    const [, html] = row;
    const slide = await openSlide('Harbor');
    await slide.paste(html, [1, 5]);
    expect(slide.shown()).toBe('Harbor');
    expect(slide.saved()).toBe('Harbor');
    expect(errors).toEqual([]);
  },
);

it('pastes only the text around a table with only a caption', async () => {
  const slide = await openSlide('Harbor');
  await slide.paste(`<p>Coast</p>${onlyCaption}<p>Hill</p>`);
  expect(slide.saved()).toMatch(/^HarborCoast\s+Hill$/);
  expect(errors).toEqual([]);
});

// Rich text writes these back as they are, so they are no reason to refuse.
it.each([
  [
    'the source of a picture',
    '<picture>\n  <source src={clip} />\n\n  <img alt="Lake" id="pic" src="./lake.png" />\n</picture>',
  ],
  ['a source on its own', '<source src={clip} />'],
  ['a track on its own', '<track src={words} kind="captions" />'],
  ['the label of an online video', '::youtube[<video src={clip} />]{#lake}'],
])('keeps an expression in %s when the text is edited', async (...row) => {
  const [, block] = row;
  const slide = await openSlide(frame(block));
  expect(slide.notice()).toBe('');
  expect(slide.part()).toBeNull();
  await slide.edit();
  expect(slide.saved()).toBe(frame(block) + '!');
  expect(errors).toEqual([]);
});

it.each([
  [
    'a source deep in a video',
    '<video><picture><source src={clip} /></picture></video>',
  ],
  [
    'a source in a picture in audio',
    '<audio><picture><source src={clip} /></picture></audio>',
  ],
])('still refuses %s', async (...row) => {
  const [, block] = row;
  const slide = await openSlide(frame(block));
  expect(slide.notice()).toContain(expression('source', 'src'));
  expect(slide.saved()).toBe(frame(block));
});

it.each([
  'Water <video src="water.mp4">before <!-- inside --> after</video> here',
  '<table><tr><td>Lake</td></tr><!-- after --></table>',
  '<table><tr><td>start <!-- two\nlines --> end</td></tr></table>',
])(
  'keeps the source of a comment outside editable content in %s',
  async (block) => {
    const text = frame(block);
    const slide = await openSlide(text);
    expect(slide.part()).toBe('slide');
    expect(slide.saved()).toBe(text);
  },
);

const comment = '<!-- c -->';
const besideImage = `![a](x.png) ${comment}`;
const afterTable =
  '<table>\n<tbody>\n<tr>\n<td>x</td>\n</tr>\n</tbody>\n</table>';
const section = (parent: string, child: string, body: string, before = '') =>
  `::::${parent}\n${before}:::${child}\n${body}\n:::\n::::`;
const savedImage = /<img [^>]*src="x\.png" \/> <!-- c -->/;
const commentCases: [string, string, (string | RegExp)?][] = [
  ['a comment alone', comment],
  ['two comments', `${comment}\n\n${comment}`],
  ['several lines', '<!-- c -->\n\n<!-- **Look**\n:::tip -->'],
  ['an inline comment', `one ${comment} two`],
  [
    'a hard break in a tab',
    section('tabs', 'tabContent{title="One"}', `one\\\ntwo\n\n${comment}`),
  ],
  ['a step', section('steps', 'stepContent{title="One"}', `one\n\n${comment}`)],
  ['a column', section('gridContainer', 'grid', `one\n\n${comment}`)],
  ['adjacent comments', `${comment}${comment}`],
  [
    'a quiz marker',
    `${comment}\n\n<!-- rapid-cmi5:quiz id=lake -->\n\n<!-- rapid-cmi5:quiz:end -->`,
  ],
  ['a code example', `${comment}\n\n\`-->\``],
  ['a paragraph', `${comment} one\ntwo`],
  ['a list item', `* ${comment} one\n  two`],
  ['a quote', `> ${comment} one\n> two`],
  ['bold words', `${comment} **one\ntwo** x`],
  ['a link', `${comment} [one\ntwo](/x)`],
  ['underlined words', `${comment} <u>one\ntwo</u> x`],
  ['a heading', `${comment} Title\n---`, `## ${comment} Title`],
  [
    'a tip after a comment',
    `${comment} :::tip\none\n:::`,
    `${comment}\n\n:::tip\none\n:::`,
  ],
  [
    'a table after a comment',
    `${comment} ${afterTable}`,
    `${comment}\n\n<table class="rc5-table"><thead><tr><th>x</th></tr></thead></table>`,
  ],
  ['an image', besideImage, savedImage],
  ['an image inside a tip', `:::tip\n${besideImage}\n:::`],
  ['an image in a list', `* ${besideImage}`, savedImage],
  [
    'the first header',
    `| ${comment} |\n| --- |\n| North |`,
    /<th><!-- c --><\/th>/,
  ],
  ['an empty header', `| |\n| --- |\n| ${comment} |`, /<td><!-- c --><\/td>/],
  ['a separate line in a list', `* one\n  ${comment}\n* two`],
  [
    'a colored span',
    `**a ${comment} <span style="color: red">b</span>**`,
    `**a** ${comment} <span style="color: red">**b**</span>`,
  ],
  ['a tip label', `:::tip[Look ${comment} here]\none\n:::`],
  ['a hard break in a tip', `:::tip\none\\\ntwo\n\n${comment}\n:::`],
];
it.each(commentCases)(
  'opens and writes a comment with %s twice',
  async (...row) => {
    const [, block, expected] = row;
    const save = async (text: string) => {
      const slide = await openSlide(text);
      expect(slide.notice()).toBe('');
      expect(slide.part()).toBeNull();
      await slide.edit();
      expect(slide.part()).toBeNull();
      expect(errors).toEqual([]);
      return slide.saved();
    };
    const first = await save(frame(block));
    if (first === undefined) throw new Error('The slide editor is missing.');
    expect(first).toContain(comment);
    await close();
    expect(await save(first)).toBe(first + '!');
    if (expected instanceof RegExp) expect(first).toMatch(expected);
    else {
      expect(first).toBe(frame(expected ?? block) + '!');
    }
  },
);

it.each([
  ['tabs', 'tabContent{title="A"}'],
  ['accordion', 'accordionContent{title="A"}'],
  ['steps', 'stepContent{title="A"}'],
  ['gridContainer', 'grid'],
  ['quotes', 'quoteContent{author="A"}'],
  ['statements', 'statement'],
  ['quiz', ''],
])('closes rich text for a comment directly in %s', async (...row) => {
  const [parent, child] = row;
  const content = child
    ? section(parent, child, 'One', `${comment}\n\n`)
    : ':::quiz\n<!-- c -->\n\n```json\n{}\n```\n:::';
  const text = frame(content);
  const slide = await openSlide(text);
  expect(slide.notice()).toContain('cannot keep a comment');
  expect(slide.part()).toBe('slide');
  expect(slide.saved()).toBe(text);
});

it('closes rich text for adjacent comments before a tab', async () => {
  const text = frame(
    section('tabs', 'tabContent{title="A"}', 'One', `${comment}${comment}\n\n`),
  );
  const slide = await openSlide(text);
  expect(slide.notice()).toContain('cannot keep a comment');
  expect(slide.part()).toBe('slide');
  expect(slide.saved()).toBe(text);
});

it.each([
  ['tip', 'block', '<!-- one\n:::\ntwo -->'],
  ['tab', 'block', '<!-- one\n  ::::  \ntwo -->'],
  ['tip', 'inline', '<!-- one\n\ntwo -->'],
  ['tab', 'inline', '<!-- one\n \ntwo -->'],
])(
  'keeps the surrounding paste in a %s when the %s comment would end it',
  async (...row) => {
    const [name, kind, source] = row;
    const block =
      name === 'tip'
        ? ':::tip\nBay\n:::'
        : section('tabs', 'tabContent{title="A"}', 'Bay');
    const slide = await openSlide(frame(block));
    const marker = document.createElement('span');
    marker.setAttribute('data-rc5-comment', kind);
    marker.textContent = source;
    await slide.paste(
      `<p>Before ${marker.outerHTML} after</p>`,
      undefined,
      'Bay',
    );
    await slide.edit();
    const saved = slide.saved();
    expect(saved).toContain('Before');
    expect(saved).toContain('after');
    expect(saved).not.toContain('one');
    expect(slide.notice()).toContain(
      'Rich text cannot paste this comment here.',
    );
    await close();
    const again = await openSlide(saved ?? '');
    expect(again.part()).toBeNull();
    expect(again.saved()).toBe(saved);
  },
);

it.each(commentPositions)('keeps the comment for %s, %s', async (...row) => {
  const [name, place, block] = row;
  const input = frame(block);
  const slide = await openSlide(input);
  const refused =
    (place === 'after' &&
      [
        'tabs',
        'gridContainer',
        'steps',
        'accordion',
        'quotes',
        'statements',
        'quiz',
        'block JSX',
      ].includes(name)) ||
    (name === 'definition' && place !== 'after') ||
    (name === 'quiz' && place === 'inside');
  if (refused) {
    expect(slide.part()).toBe('slide');
    expect(slide.saved()).toBe(input);
    return;
  }
  expect(slide.part()).toBeNull();
  await slide.edit();
  const first = slide.saved();
  expect(first).toContain(note);
  // A comment after a closing fence makes that line part of the block.
  // A comment before its opening fence must leave the final paragraph outside.
  if (place === 'before') expect(first).toMatch(/Ending!$/);
  if (
    place === 'before' &&
    [
      'heading',
      'math block',
      'code fence',
      'tip',
      'second comment before tip',
      'table',
      'rule',
    ].includes(name)
  ) {
    expect(first).toContain(note + '\n\n');
  }
  if (['hard break', 'bold', 'italic'].includes(name) && place === 'inside')
    expect(first).toContain(block);
  await close();
  const again = await openSlide(first ?? '');
  expect(again.part()).toBeNull();
  await again.edit();
  expect(again.saved()).toBe(first + '!');
});

it.each(fieldPositions)('keeps a comment in a %s field, %s', async (...row) => {
  const [, , block, text] = row;
  const slide = await openSlide(frame(block));
  expect(slide.part()).toBeNull();
  await slide.edit();
  const first = slide.saved();
  expect(first).toContain(text);
  await close();
  const again = await openSlide(first ?? '');
  expect(again.part()).toBeNull();
  await again.edit();
  expect(again.saved()).toBe(first + '!');
});

it.each([
  [note, ''],
  [`${note} ${note}`, ''],
  [note, '\ntwo'],
])(
  'drops a dangling hard break before %s when the words are deleted, %s',
  async (comments, rest) => {
    const slide = await openSlide(
      frame(`zero\\\n${comments} one${rest && '\\' + rest}`),
    );
    await slide.removeWord('one');
    await slide.edit();
    expect(slide.saved()).toBe(frame(`zero ${comments}${rest}`) + '!');
  },
);

it('leaves no backslash when a comment follows Shift+Enter', async () => {
  const slide = await openSlide('zero');
  await slide.paste(
    '<span data-rc5-comment="inline">&lt;!-- c --&gt;</span>',
    undefined,
    undefined,
    true,
  );
  expect(slide.saved()).toBe(`zero ${note}`);
});

it('keeps an empty line in a comment pasted into a quote', async () => {
  const slide = await openSlide('> Bay');
  await slide.paste(
    '<span data-rc5-comment="inline">&lt;!-- one\n\ntwo --&gt;</span>',
    [3, 3],
  );
  const saved = slide.saved();
  expect(saved).toContain('<!-- one\n>\n> two -->');
  expect(slide.notice()).toBe('');
  await close();
  const again = await openSlide(saved ?? '');
  expect(again.part()).toBeNull();
  expect(again.saved()).toBe(saved);
});

it('pastes merged headings and measurements with a table in one cell', async () => {
  const slide = await openSlide('Harbor');
  await slide.paste(
    '<p><b>Forecast</b></p><table><thead><tr><th colspan="2">Station</th><th>Time</th></tr></thead><tbody><tr><th scope="row" rowspan="2">A</th><td><strong>Dry</strong></td><td>5 s</td></tr><tr><td>Rain<table><tr><td>Cold</td></tr></table></td><td>4 s</td></tr></tbody></table>',
  );
  const saved = slide.saved();
  expect(saved).toContain('<th colspan="2">Station</th><th>Time</th>');
  expect(saved).toMatch(
    /<th (?=[^>]*scope="row")(?=[^>]*rowspan="2")[^>]+>A<\/th><td><strong>Dry<\/strong><\/td><td>5 s<\/td>/,
  );
  expect(saved).toMatch(
    /<td>Rain<table[^>]*><thead><tr><th>Cold<\/th><\/tr><\/thead><\/table><\/td><td>4 s<\/td>/,
  );
  expect(saved?.match(/Cold/g)).toHaveLength(1);
  expect(slide.part()).toBeNull();
  expect(errors).toEqual([]);
});

it.each([
  [
    'Word',
    '<table class="MsoTableGrid"><tr style="mso-yfti-irow:0"><td colspan="2"><p class="MsoNormal"><b>Station</b></p></td><td>Time</td></tr>',
  ],
  [
    'Excel',
    '<table x:str=""><colgroup><col span="3"></colgroup><tr><td colspan="2" class="xl65">Station</td><td>Time</td></tr>',
  ],
  [
    'Docs',
    '<table style="border-collapse:collapse"><tbody><tr><td colspan="2"><p dir="ltr"><span>Station</span></p></td><td>Time</td></tr>',
  ],
  [
    'LibreOffice',
    '<table cellspacing="0"><tbody><tr><td colspan="2"><font>Station</font></td><td>Time</td></tr>',
  ],
])('keeps the columns of a table pasted from %s', async (_, start) => {
  const slide = await openSlide('Harbor');
  await slide.paste(
    start +
      '<tr><td rowspan="2">A</td><td>Dry</td><td>5 s</td></tr><tr><td>Rain</td><td>4 s</td></tr></tbody></table>',
  );
  expect(slide.saved()).toContain('<td colspan="2">');
  expect(slide.saved()).toContain(
    '<td rowspan="2">A</td><td>Dry</td><td>5 s</td></tr><tr><td>Rain</td><td>4 s</td>',
  );
  expect(errors).toEqual([]);
});

it('keeps measurements in place when overlapping spans need plain cells', async () => {
  const slide = await openSlide('Harbor');
  await slide.paste(
    '<table><tr><td>A</td><td rowspan="2">B</td><td>Time</td></tr><tr><td colspan="2">Dry</td><td>5 s</td></tr></table>',
  );
  expect(slide.saved()).toContain('<td>Dry</td><td></td><td>5 s</td>');
  expect(slide.saved()).not.toContain('rowspan');
  expect(slide.notice()).toContain('Check the cells');
});

it('keeps lines and linked words when pasting a list in a cell', async () => {
  const slide = await openSlide('Harbor');
  await slide.paste(
    '<table><tr><td><ul><li>Dry</li><li><a href="https://example.com">Rain</a></li></ul></td><td>5 s</td></tr></table>',
  );
  expect(slide.saved()).toContain(
    '<th>Dry<br /><a href="https://example.com">Rain</a></th><th>5 s</th>',
  );
  expect(slide.notice()).toContain('Check the cells');
});

it.each([
  ['<img alt="Dry" /> land', 'Dry land'],
  ['See <img alt="Lake" /> now', 'See Lake now'],
  ['<span> Do </span> <span> not </span>', 'Do not'],
  ['<b>5</b><span> </span>km', '<strong>5</strong> km'],
  ['<span>Do</span><span> </span><span>not</span>', 'Do not'],
  ['  <b>Dry</b>\n  <i>land</i>  ', '<strong>Dry</strong> <em>land</em>'],
  ['<pre>A\nB\n\nC</pre>', 'A<br />B<br /><br />C'],
])(
  'keeps the word and line boundaries of pasted cells containing %s',
  async (content, expected) => {
    const slide = await openSlide('Harbor');
    await slide.paste(
      `<table><tr><th>Notes</th></tr><tr><td>${content}</td></tr></table>`,
    );
    expect(slide.saved()).toContain(`<td>${expected}</td>`);
    expect(errors).toEqual([]);
  },
);

it('ignores the empty Office paragraph wrapper without a warning', async () => {
  const slide = await openSlide('Harbor');
  await slide.paste(
    '<table><tr><th>Notes</th></tr><tr><td><p>Dry<o:p></o:p></p></td></tr></table>',
  );
  expect(slide.saved()).toContain('<td>Dry</td>');
  expect(slide.notice()).toBe('');
});

const cellTables = [
  (cell: string) =>
    `<table><tr><th>Place</th></tr><tr><td>${cell}</td></tr></table>`,
  (cell: string) => `| Place |\n| --- |\n| ${cell} |`,
];
for (const table of cellTables) {
  describe(table('cell'), () => {
    it.each([
      ['Use <div>this</div> host', 'Use this host'],
      [
        '<center><label><tt><strike>Lake</strike></tt></label></center>',
        'Lake',
      ],
      ['<pre>Lake</pre>', 'Lake'],
      ['<font color="red"><big>Red</big></font>', 'Red'],
      ['<ul><li>Lake</li></ul>', 'Lake'],
      ['<>Lake</>', 'Lake'],
      ['<p>Lake</p><p>Bay</p>', 'Lake<br />Bay'],
      ['<p>Lake</p> <p>Bay</p>', 'Lake<br />Bay'],
      ['Use <div>red</div> <div>blue</div> cars', 'Use red blue cars'],
      ['<div>Hel</div><div>lo</div> there', 'Hello there'],
      ['<dl><dt>Lake</dt><dd>Bay</dd></dl>', 'Lake<br />Bay'],
      ['Lake<p>Bay</p>Sea', 'Lake<br />Bay<br />Sea'],
      ['Lake<br /><p>Bay</p>', 'Lake<br />Bay'],
      ['<p>Lake</p><br /><p>Bay</p>', 'Lake<br />Bay'],
      ['<FONT color="red">Red</FONT>', 'Red'],
      ['<header class="wide">Lake</header>', 'Lake'],
      ['<h3>Lake</h3><div>Bay</div>', 'Lake<br />Bay'],
      ['<p></p><p>Bay</p>', 'Bay'],
      [
        'x:list[int] app:latest[beta] a:hover{color:red}',
        'x&#58;list&#91;int&#93; app&#58;latest&#91;beta&#93; a&#58;hover{color&#58;red}',
      ],
    ])('keeps the words in %s when saving a slide', async (cell, saved) => {
      const slide = await openSlide(frame(table(cell)));
      expect(slide.notice()).toBe('');
      await slide.edit();
      expect(slide.saved()).toContain(`<td>${saved}</td>`);
    });
    it.each([
      '<ul><li>Lake</li><li>Bay</li></ul>',
      '<ul><li>Lake<ul><li>Bay</li></ul></li></ul>',
      '<hr />',
      '<iframe src="map" />',
      '<svg />',
      '<input value="Lake" />',
      '<place name="Lake" />',
      `<picture><source src="map.png" />${picture}</picture>`,
    ])('leaves %s in source when the cell would lose content', async (cell) => {
      const text = frame(table(cell));
      const slide = await openSlide(text);
      expect(slide.part()).toBe('slide');
      expect(slide.saved()).toBe(text);
    });
  });
}

it('keeps text with a colon in a caption', async () => {
  const slide = await openSlide(
    frame(
      '<table><caption>x:list[int]</caption><tr><td>Lake</td></tr></table>',
    ),
  );
  expect(slide.notice()).toBe('');
  await slide.edit();
  expect(slide.saved()).toMatch(/<caption>x.*list.*int.*<\/caption>/);
});

it('adds no blank line to text and a paragraph on separate source lines', async () => {
  const slide = await openSlide(frame(cellTables[0]('Lake\n<p>Bay</p>\nSea')));
  await slide.edit();
  expect(slide.saved()).toMatch(
    /<td>Lake\s*<br \/>\s*Bay\s*<br \/>\s*Sea<\/td>/,
  );
});

it('keeps one break between paragraphs on separate source lines', async () => {
  const slide = await openSlide(
    frame(cellTables[0]('<p>Lake</p>\n<p>Bay</p>')),
  );
  await slide.edit();
  expect(slide.saved()).toContain('<td>Lake<br />Bay</td>');
});
