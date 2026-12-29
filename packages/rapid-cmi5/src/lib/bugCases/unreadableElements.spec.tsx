import { configureStore } from '@reduxjs/toolkit';
import {
  addBrowserGaps,
  loadEditor,
  realTimeout,
} from './editorBundle.spec.helper';
import type * as EditorModule from '@mdxeditor/editor';
import type * as LexicalModule from 'lexical';
import type * as React from 'react';
import type * as ReactDom from 'react-dom/client';
import type * as ReduxModule from 'react-redux';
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
  Provider: typeof ReduxModule.Provider;
  writeCheckPlugin: typeof UiModule.writeCheckPlugin;
  slidePlugins: () => EditorModule.RealmPlugin[];
};

const entry = `
import { directivesPlugin, linkPlugin, codeBlockPlugin } from '@mdxeditor/editor';
import * as ui from '@rapid-cmi5/ui';
import { audioPlugin } from '../design-tools/rapidcmi5_mdx/plugins/audio';
import { imagePlugin } from '../design-tools/rapidcmi5_mdx/plugins/image';
import { videoPlugin } from '../design-tools/rapidcmi5_mdx/plugins/video';
export { $getRoot, $isTextNode, getNearestEditorFromDOMNode, PASTE_COMMAND } from 'lexical';
export { act, createElement, createRef } from 'react';
export { createRoot } from 'react-dom/client';
export { MDXEditor, NESTED_EDITOR_UPDATED_COMMAND } from '@mdxeditor/editor';
export { Provider } from 'react-redux';
export { writeCheckPlugin } from '@rapid-cmi5/ui';
const preview = async (source: string) => source;
export const slidePlugins = () => [
  directivesPlugin({ directiveDescriptors: [
    ui.AdmonitionDirectiveDescriptor, ui.YoutubeDirectiveDescriptor,
  ] }),
  imagePlugin({ imagePreviewHandler: preview }),
  videoPlugin({ videoPreviewHandler: preview }),
  audioPlugin({ audioPreviewHandler: preview }),
  codeBlockPlugin({ codeBlockEditorDescriptors: [
    { priority: 0, match: () => true, Editor: ({ code }) => code },
  ] }),
  ui.htmlPlugin(), linkPlugin(), ui.rc5TablePlugin(), ui.diffSourcePlugin(),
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
  const store = configureStore({ reducer: () => ({}) });
  await act(async () =>
    root.render(createElement(editor.Provider, { store, children: slide })),
  );
  await act(async () => ref.current?.setMarkdown(text));
  await wait();
  const lexical = () => {
    const field = container.querySelector('[contenteditable=true]');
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
    /** Pastes at the end, or over the given letters of the first text. */
    async paste(html: string, over?: [number, number]) {
      await act(async () => {
        lexical().update(
          () => {
            const text = editor.$getRoot().getFirstDescendant();
            if (over && editor.$isTextNode(text)) text.select(...over);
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
        lexical().dispatchCommand(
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
