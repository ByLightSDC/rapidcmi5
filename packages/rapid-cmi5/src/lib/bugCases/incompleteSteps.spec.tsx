import { fireEvent, screen } from '@testing-library/dom';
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
  | '$createTextNode'
  | '$getRoot'
  | '$isElementNode'
  | 'getNearestEditorFromDOMNode'
> &
  Pick<
    typeof EditorModule,
    'NESTED_EDITOR_UPDATED_COMMAND' | '$isDirectiveNode'
  > &
  Pick<
    typeof UiModule,
    'flushPendingFields' | 'getOpenFieldNames' | 'writeCheckPlugin'
  > &
  Pick<typeof React, 'act' | 'createRef'> &
  Pick<typeof ReactDom, 'createRoot'> & {
    slide: (
      ref: React.RefObject<EditorModule.MDXEditorMethods>,
      check: EditorModule.RealmPlugin,
    ) => React.ReactElement;
  };

const entry = `
import { createElement } from 'react';
import { MDXEditor, codeBlockPlugin, directivesPlugin, listsPlugin, quotePlugin, realmPlugin, toolbarPlugin } from '@mdxeditor/editor';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Provider } from 'react-redux';
import { ThemeProvider } from '@mui/material/styles';
import * as ui from '@rapid-cmi5/ui';
import { store } from '../state/store/store';
import { audioPlugin } from '../design-tools/rapidcmi5_mdx/plugins/audio';
import { imagePlugin } from '../design-tools/rapidcmi5_mdx/plugins/image';
import { videoPlugin } from '../design-tools/rapidcmi5_mdx/plugins/video';
import { ActivityDirectiveDescriptor } from '../design-tools/rapidcmi5_mdx/editors/directives/ActivityDirectiveDescriptor';
import { LayoutBoxDirectiveDescriptor } from '../design-tools/rapidcmi5_mdx/editors/directives/layout-box/LayoutBoxDirectiveDescriptor';
import { useInsertLayoutBox } from '../design-tools/rapidcmi5_mdx/toolbar/components/InsertLayoutBox';
export { $createTextNode, $getRoot, $isElementNode, getNearestEditorFromDOMNode } from 'lexical';
export { act, createRef } from 'react';
export { createRoot } from 'react-dom/client';
export { $isDirectiveNode, NESTED_EDITOR_UPDATED_COMMAND } from '@mdxeditor/editor';
export { flushPendingFields, getOpenFieldNames, writeCheckPlugin } from '@rapid-cmi5/ui';
const preview = async (source) => source;
const authoring = realmPlugin({ init: (realm) => realm.pub(ui.editorInPlayback$, false) });
const directiveDescriptors = [
  ActivityDirectiveDescriptor,
  LayoutBoxDirectiveDescriptor,
  ...Object.entries(ui)
    .filter(([name]) => name.endsWith('DirectiveDescriptor'))
    .map(([, descriptor]) => descriptor),
];
const within = (component, props) => (child) => createElement(component, props, child);
export const slide = (ref, check) =>
  [
    within(QueryClientProvider, { client: new QueryClient() }),
    within(Provider, { store }),
    within(ThemeProvider, { theme: ui.lightTheme }),
  ].reduce(
    (child, wrap) => wrap(child),
    createElement(MDXEditor, {
      ref,
      markdown: '',
      plugins: [
        authoring(), directivesPlugin({ directiveDescriptors, escapeUnknownTextDirectives: true }),
        ui.keepBlockPlugin(), listsPlugin(), quotePlugin(),
        imagePlugin({ imagePreviewHandler: preview }),
        videoPlugin({ videoPreviewHandler: preview }),
        audioPlugin({ audioPreviewHandler: preview }),
        codeBlockPlugin({ codeBlockEditorDescriptors: [
          { priority: 0, match: () => true, Editor: ({ code }) => code },
        ] }),
        ui.htmlPlugin(), ui.rc5TablePlugin(), ui.diffSourcePlugin(), check,
        toolbarPlugin({ toolbarContents: () => createElement('button', { 'aria-label': 'Layout Box', onClick: useInsertLayoutBox() }) }),
      ],
    }),
  );
`;

let editor: Editor;
let removeBrowserGaps: () => void;
let close: () => Promise<void>;
let errors: string[];
const browserFetch = window.fetch;
const noteError = ({ error }: ErrorEvent) => errors.push(String(error));

beforeAll(() => {
  removeBrowserGaps = addBrowserGaps();
  window.fetch = jest.fn(async () => new Response('Lake'));
  editor = loadEditor<Editor>(entry);
  Object.assign(window, { IS_REACT_ACT_ENVIRONMENT: true });
}, 60_000);

afterAll(() => {
  Reflect.deleteProperty(window, 'IS_REACT_ACT_ENVIRONMENT');
  window.fetch = browserFetch;
  removeBrowserGaps();
});

jest.setTimeout(30_000);

beforeEach(() => {
  errors = [];
  window.addEventListener('error', noteError);
});
afterEach(async () => {
  await close();
  window.removeEventListener('error', noteError);
  expect(errors).toEqual([]);
});

const frame = (block: string) => `Opening\n\n${block}\n\nEnding`;
const editable = '[contenteditable=true]';
/** The text field of a tip comes after the field for its title. */
const lastField = () =>
  Array.from(document.querySelectorAll(`${editable} ${editable}`)).pop() ??
  null;

async function openSlide(text: string) {
  const { act } = editor;
  const container = document.body.appendChild(document.createElement('div'));
  const root = editor.createRoot(container);
  const ref = editor.createRef<EditorModule.MDXEditorMethods>();
  const checkRef: { current: UiModule.WriteCheck | null } = { current: null };
  close = async () => {
    await act(async () => root.unmount());
    container.remove();
  };
  const wait = () =>
    act(() => new Promise<void>((resolve) => realTimeout(resolve, 30)));
  const check = editor.writeCheckPlugin({
    slideTitle: 'Tides',
    checkRef,
    hasOpenDialog: () => false,
    onEditRefused: () => undefined,
    onReplace: () => undefined,
    onReplaced: () => undefined,
    onUndoFailed: () => undefined,
  });
  await act(async () => root.render(editor.slide(ref, check)));
  await act(async () => ref.current?.setMarkdown(text));
  await wait();

  const lexical = (field: Element | null) => {
    const instance = field && editor.getNearestEditorFromDOMNode(field);
    if (!instance) throw new Error('The field is not in the editor');
    return instance;
  };
  const slide = () => lexical(container.querySelector(editable));
  const saved = () => ref.current?.getMarkdown() ?? '';
  /** Adds text at the end of a field, where the focus stays. */
  const type = async (field: Element | null, added: string, line = -1) => {
    await act(async () => {
      lexical(field).update(
        () => {
          const last = editor.$getRoot().getChildren().at(line);
          if (!editor.$isElementNode(last)) throw new Error('Missing text');
          last.append(editor.$createTextNode(added));
        },
        { discrete: true },
      );
    });
  };
  return {
    saved,
    type,
    press: async (label: string) => {
      await act(async () => {
        fireEvent.click(screen.getByLabelText(label));
      });
      await wait();
    },
    /** Puts the cursor at the end of a paragraph of the slide. */
    select: async (line: number) => {
      await act(async () => {
        slide().update(
          () => {
            const block = editor.$getRoot().getChildren().at(line);
            if (!editor.$isElementNode(block)) throw new Error('Missing text');
            block.selectEnd();
          },
          { discrete: true },
        );
      });
    },
    /** The words that no hidden panel around them keeps from the author. */
    visible: () => {
      const texts = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
      const words: string[] = [];
      while (texts.nextNode()) {
        let element = texts.currentNode.parentElement;
        while (element && element.style.display !== 'none') {
          element = element.parentElement;
        }
        if (!element) words.push(texts.currentNode.textContent ?? '');
      }
      return words.join(' ');
    },
    heading: () =>
      container.querySelector('h3[data-section=step]')?.textContent,
    alerts: () =>
      screen.queryAllByRole('alert').map((item) => item.textContent),
    /** Edits the last paragraph once every field has passed on its content. */
    leaveFieldsAndEdit: async () => {
      await act(async () => {
        // The inner fields come last, and each one writes to the field around it.
        Array.from(container.querySelectorAll(`${editable} ${editable}`))
          .reverse()
          .forEach((field) =>
            lexical(field).dispatchCommand(
              editor.NESTED_EDITOR_UPDATED_COMMAND,
              undefined,
            ),
          );
      });
      await wait();
      await type(container.querySelector(editable), '!');
      await wait();
    },
    saveWhileTyping: async () => {
      await act(async () => editor.flushPendingFields(slide()));
      return saved();
    },
    unsaved: () => editor.getOpenFieldNames(slide()),
    settle: async () => {
      let result: UiModule.SettleResult | undefined;
      await act(async () => {
        result = await checkRef.current?.settleFields();
      });
      return result;
    },
    replace: async (next: string) => {
      let result: UiModule.ReplaceResult | undefined;
      await act(async () => {
        result = await checkRef.current?.replaceText(
          next,
          saved,
          () => undefined,
        );
      });
      return result;
    },
  };
}

const step = (title: string, text: string) =>
  `:::stepContent{title="${title}"}\n${text}\n:::`;
const stepsOf = (...parts: string[]) =>
  `::::steps\n${parts.join('\n\n')}\n::::`;
const one = step('One', 'Lake');
const two = step('Two', 'Hill');

describe.each([
  ['text before one step', [['One', 'Lake']], stepsOf('Intro', one)],
  [
    'text before two steps',
    [
      ['One', 'Lake'],
      ['Two', 'Hill'],
    ],
    stepsOf('Intro', one, two),
  ],
  [
    'two texts before two steps',
    [
      ['One', 'Lake'],
      ['Two', 'Hill'],
    ],
    stepsOf('Intro', 'More', one, two),
  ],
  [
    'text between two steps',
    [
      ['One', 'Lake'],
      ['Two', 'Hill'],
    ],
    stepsOf(one, 'Intro', two),
  ],
  [
    'a tip between two steps',
    [
      ['One', 'Lake'],
      ['Two', 'Hill'],
    ],
    stepsOf(one, ':::tip\nIntro\n:::', two),
  ],
  [
    'text after two steps',
    [
      ['One', 'Lake'],
      ['Two', 'Hill'],
    ],
    stepsOf(one, two, 'Intro'),
  ],
])('Steps with %s', (_name, expected, block) => {
  it('show every step in turn with its own title', async () => {
    const slide = await openSlide(frame(block));
    for (const [index, [title, words]] of expected.entries()) {
      if (index > 0) await slide.press('Next step');
      expect(slide.heading()).toBe(title);
      expect(slide.visible()).toContain(words);
      expect(slide.visible()).toContain('Intro');
      for (const [, other] of expected) {
        if (other !== words) expect(slide.visible()).not.toContain(other);
      }
    }
    expect(screen.getByLabelText('Next step').closest('button')?.disabled).toBe(
      true,
    );
    await slide.leaveFieldsAndEdit();
    expect(slide.saved()).toBe(frame(block) + '!');
  });
});

describe.each([
  ['Steps without a step', ':::steps\nLake\n:::', 'Lake shore'],
  ['empty Steps', ':::steps\n:::', ' shore'],
  ['Steps with text around a step', stepsOf(one, 'Lake'), 'Lake shore'],
])('text typed in %s', (_name, block, words) => {
  const field = () => {
    const [outer] = screen.getAllByLabelText(/step content$/i);
    outer.focus();
    return outer;
  };

  it('is saved while the focus stays there', async () => {
    const slide = await openSlide(frame(block));
    const typed = field();
    await slide.type(typed, ' shore');
    expect(slide.unsaved()).toHaveLength(1);
    expect(await slide.saveWhileTyping()).toContain(words.trim());
    expect(slide.unsaved()).toEqual([]);
    expect(typed.isConnected).toBe(true);
  });

  it('stays when the assistant replaces the slide', async () => {
    const slide = await openSlide(frame(block));
    await slide.type(field(), ' shore');
    expect(await slide.settle()).toEqual({ status: 'settled' });
    expect(slide.saved()).toContain(words.trim());
    const next = slide.saved().replace('Ending', 'Finish');
    expect(await slide.replace(next)).toMatchObject({ status: 'replaced' });
    expect(slide.saved()).toContain(words.trim());
    expect(slide.saved()).toContain('Finish');
  });
});

const film =
  '<video src="./a.mp4" controls="true" data-video-id="v">My fallback</video>';
const song =
  '<audio src="./a.mp3" controls="true" data-audio-id="s">My transcript</audio>';

it.each([
  [
    'a video in a statement in a tip',
    `::::tip\n:::statement\n${film}\n:::\n::::`,
  ],
  [
    'audio in a quote in a step',
    `:::::steps\n::::stepContent{title="One"}\n:::quoteContent{author="Alex"}\n${song}\n:::\n::::\n:::::`,
  ],
  ['a video in Steps without a step', `:::steps\n${film}\n:::`],
  [
    'a video beside a picture',
    `:::steps\n${film}\n\n<img src="./lake.png" alt="Lake" />\n:::`,
  ],
])('keeps the words of %s that was only visited', async (_name, block) => {
  const slide = await openSlide(frame(block));
  await slide.leaveFieldsAndEdit();
  expect(slide.saved()).toBe(frame(block) + '!');
});

describe.each([
  ['a video', film],
  ['audio', song],
])('the words inside %s', (_name, media) => {
  const table = '| A | B |\n| - | - |\n| 1 | 2 |';
  const savedTable =
    '<table class="rc5-table"><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table>';

  it.each([
    ['at the top of a slide', media],
    ['in a sentence', `Watch ${media} now`],
    ['in a quote', `> ${media}`],
    ['in a list', `* ${media}`],
    ['in a step with a table', stepsOf(step('One', `${table}\n\n${media}`))],
  ])('stay %s when the slide is edited', async (_place, block) => {
    const slide = await openSlide(frame(block));
    await slide.leaveFieldsAndEdit();
    expect(slide.saved()).toBe(`${frame(block).replace(table, savedTable)}!`);
  });

  it('stay in a tip that is edited', async () => {
    const tip = `:::tip\n${media}\n\nLake\n:::`;
    const slide = await openSlide(frame(tip));
    await slide.type(lastField(), ' shore');
    await slide.leaveFieldsAndEdit();
    expect(slide.saved()).toBe(frame(tip.replace('Lake', 'Lake shore')) + '!');
  });
});

it('writes one span outside a media as before', async () => {
  const slide = await openSlide(
    frame('<div class="box"><span lang="en">Words</span></div>'),
  );
  await slide.leaveFieldsAndEdit();
  expect(slide.saved()).toContain('<div class="box" lang="en">Words</div>');
});

describe.each([
  ['video', 'src="./a.mp4" controls="true" data-video-id="v"'],
  ['audio', 'src="./a.mp3" controls="true" data-audio-id="s"'],
])('one span inside %s keeps its attributes', (name, attributes) => {
  const start = `<${name} ${attributes} title="Tides" style="width: 40%">`;
  const span =
    '<span class="note" title="Text" lang="en" hidden="" style="display: none; width: 1px">Words</span>';
  const media = `${start}${span}</${name}>`;

  it.each([
    ['at the top of a slide', media],
    ['in a sentence', `Watch ${media} now`],
    ['in a quote', `> ${media}`],
    ['in a list', `* ${media}`],
    ['in a box', `<div class="box">${media}</div>`],
    ['in a tip', `:::tip\n${media}\n:::`],
    ['in a paragraph of its own', `${start}<p>${span}</p></${name}>`],
    ['in another span', `${start}<span id="outer">${span}</span></${name}>`],
  ])('%s', async (_place, block) => {
    const text = frame(block);
    const slide = await openSlide(text);
    // The fields inside the slide stay closed for the first save.
    await slide.type(document.querySelector(editable), '!');
    expect(slide.saved()).toBe(`${text}!`);
    await slide.leaveFieldsAndEdit();
    expect(slide.saved()).toBe(`${text}!!`);
    await close();
    const again = await openSlide(`${text}!!`);
    await again.leaveFieldsAndEdit();
    expect(again.saved()).toBe(`${text}!!!`);
  });

  it('on a line of its own in a quote', async () => {
    const slide = await openSlide(
      frame(`> ${start}\n>   ${span}\n> </${name}>`),
    );
    await slide.leaveFieldsAndEdit();
    expect(slide.saved()).toBe(`${frame(`> ${media}`)}!`);
  });

  it('in a paragraph that is put into a layout box', async () => {
    const slide = await openSlide(frame(`Watch ${media} now`));
    await slide.select(1);
    await slide.press('Layout Box');
    await slide.leaveFieldsAndEdit();
    expect(slide.saved()).toContain(`\nWatch ${media} now\n:::`);
  });

  it('in a tip that is edited', async () => {
    const tip = `:::tip\n${media}\n\nLake\n:::`;
    const slide = await openSlide(frame(tip));
    await slide.type(lastField(), ' shore');
    await slide.leaveFieldsAndEdit();
    expect(slide.saved()).toBe(frame(tip.replace('Lake', 'Lake shore')) + '!');
  });
});

describe.each([
  ['video', 'data-video-id="v"', './a.webm', './a.mp4'],
  ['audio', 'data-audio-id="s"', './a.ogg', './a.mp3'],
])('the sources and tracks of %s', (name, id, first, second) => {
  const inside = [
    `<source src="${first}" type="one" />`,
    `<source src="${second}" type="two" />`,
    '<track kind="captions" src="./a.vtt" srclang="en" label="English" />',
    'My fallback',
  ];
  const media = `<${name} controls="true" ${id}>\n${inside.map((line) => `  ${line}`).join('\n\n')}\n</${name}>`;

  it('stay when the slide is edited and opened again', async () => {
    const written = media.replaceAll('\n\n', '\n');
    const slide = await openSlide(frame(written));
    await slide.leaveFieldsAndEdit();
    const saved = slide.saved();
    expect(saved).toBe(frame(media) + '!');
    await close();
    const again = await openSlide(saved);
    await again.leaveFieldsAndEdit();
    expect(again.saved()).toBe(frame(media) + '!!');
  });

  it('stay when words are typed next to it', async () => {
    const slide = await openSlide(media);
    await slide.type(document.querySelector(editable), 'Lake', 0);
    const saved = slide.saved();
    expect(saved).toBe(
      `<${name} controls="true" ${id}>${inside.join(' ')}</${name}>Lake`,
    );
    await close();
    const again = await openSlide(saved);
    await again.type(document.querySelector(editable), '!', 0);
    expect(again.saved()).toBe(`${saved}!`);
  });
});

it('writes media without content and untouched pictures as before', async () => {
  const blocks = [
    '<video src="./a.mp4?a=1&amp;b=2" controls="true" data-video-id="v" height="90" width="160" title="Tides" autoplay="true" muted="true" poster="./a.png" data-caption-src="./a.vtt"></video>',
    '<audio src="./a.mp3" controls="true" data-audio-id="s" title="Tides" preload="none" data-caption-text="Hello"></audio>',
    '<img width="320" height="200" alt="Lake" title="Tides" id="i" style="margin: 4px" data-text-align="center" data-content-width="small" src="./lake.png" />',
    '<a href="https://example.com/" target="_blank"><img alt="Hill" id="j" src="./hill.png" /></a>',
  ];
  const text = frame(blocks.join('\n\n'));
  const slide = await openSlide(text);
  await slide.leaveFieldsAndEdit();
  expect(slide.saved()).toBe(`${text}!`);
});

it('keeps attributes without a value and sizes that are not numbers', async () => {
  const text = frame(
    [
      '<video src="./a.mp4" controls="true" data-video-id="v" height="auto" width="50%" loop="" muted=""></video>',
      '<audio src="./a.mp3" controls="true" data-audio-id="s" loop=""></audio>',
      '<img width="50%" height="auto" alt="Lake" id="i" hidden="" src="./lake.png" />',
      '<a href="https://example.com/" target="_blank"><img width="50%" alt="Hill" id="j" src="./hill.png" /></a>',
      ':::tip\n<img width="50%" alt="Reef" id="k" src="./reef.png" />\n\nLake\n:::',
    ].join('\n\n'),
  );
  const slide = await openSlide(text.replaceAll('=""', ''));
  await slide.type(lastField(), ' shore');
  await slide.leaveFieldsAndEdit();
  expect(slide.saved()).toBe(`${text.replace('\nLake', '\nLake shore')}!`);
});

it('offers only to add a step to empty Steps', async () => {
  const slide = await openSlide(frame(':::steps\n:::'));
  expect(screen.getByLabelText('Rename step').hasAttribute('disabled')).toBe(
    true,
  );
  await slide.press('Rename step');
  await slide.press('Guided steps settings');
  for (const label of ['Move step up', 'Move step down']) {
    expect(screen.getByLabelText(label).getAttribute('aria-disabled')).toBe(
      'true',
    );
    await slide.press(label);
  }
  expect(slide.alerts()).toEqual([]);
  expect(
    screen.queryByRole('textbox', { name: 'Name of the step' }),
  ).toBeNull();
  await editor.act(async () => {
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
  });
  await slide.press('Add step');
  expect(slide.saved()).toContain(':::stepContent');
  expect(slide.alerts()).toEqual([]);
});
