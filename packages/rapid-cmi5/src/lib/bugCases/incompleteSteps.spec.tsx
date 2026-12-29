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
import { MDXEditor, codeBlockPlugin, directivesPlugin, realmPlugin } from '@mdxeditor/editor';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Provider } from 'react-redux';
import { ThemeProvider } from '@mui/material/styles';
import * as ui from '@rapid-cmi5/ui';
import { store } from '../state/store/store';
import { audioPlugin } from '../design-tools/rapidcmi5_mdx/plugins/audio';
import { imagePlugin } from '../design-tools/rapidcmi5_mdx/plugins/image';
import { videoPlugin } from '../design-tools/rapidcmi5_mdx/plugins/video';
import { ActivityDirectiveDescriptor } from '../design-tools/rapidcmi5_mdx/editors/directives/ActivityDirectiveDescriptor';
export { $createTextNode, $getRoot, $isElementNode, getNearestEditorFromDOMNode } from 'lexical';
export { act, createRef } from 'react';
export { createRoot } from 'react-dom/client';
export { $isDirectiveNode, NESTED_EDITOR_UPDATED_COMMAND } from '@mdxeditor/editor';
export { flushPendingFields, getOpenFieldNames, writeCheckPlugin } from '@rapid-cmi5/ui';
const preview = async (source) => source;
const authoring = realmPlugin({ init: (realm) => realm.pub(ui.editorInPlayback$, false) });
const directiveDescriptors = [
  ActivityDirectiveDescriptor,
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
        ui.keepBlockPlugin(),
        imagePlugin({ imagePreviewHandler: preview }),
        videoPlugin({ videoPreviewHandler: preview }),
        audioPlugin({ audioPreviewHandler: preview }),
        codeBlockPlugin({ codeBlockEditorDescriptors: [
          { priority: 0, match: () => true, Editor: ({ code }) => code },
        ] }),
        ui.htmlPlugin(), ui.rc5TablePlugin(), ui.diffSourcePlugin(), check,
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
  const type = async (field: Element | null, added: string) => {
    await act(async () => {
      lexical(field).update(
        () => {
          const last = editor.$getRoot().getLastChild();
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
    heading: () => container.querySelector('h2')?.textContent,
    alerts: () =>
      screen.queryAllByRole('alert').map((item) => item.textContent),
    /** Edits the last paragraph once every field has passed on its content. */
    leaveFieldsAndEdit: async () => {
      await act(async () => {
        // The inner fields come last, and each one writes to the field around it.
        [...container.querySelectorAll(`${editable} ${editable}`)]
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
      if (index > 0) await slide.press('next-step');
      expect(slide.heading()).toBe(title);
      expect(slide.visible()).toContain(words);
      expect(slide.visible()).toContain('Intro');
      for (const [, other] of expected) {
        if (other !== words) expect(slide.visible()).not.toContain(other);
      }
    }
    expect(screen.getByLabelText('next-step').closest('button')?.disabled).toBe(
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

it('offers only to add a step to empty Steps', async () => {
  const slide = await openSlide(frame(':::steps\n:::'));
  for (const label of ['Rename step', 'Move step up', 'Move step down']) {
    expect(screen.getByLabelText(label).getAttribute('aria-disabled')).toBe(
      'true',
    );
    await slide.press(label);
  }
  expect(slide.alerts()).toEqual([]);
  expect(
    screen.queryByRole('textbox', { name: 'Name of the step' }),
  ).toBeNull();
  await slide.press('Add step');
  expect(slide.saved()).toContain(':::stepContent');
  expect(slide.alerts()).toEqual([]);
});
