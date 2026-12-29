import { fireEvent } from '@testing-library/dom';
import {
  addBrowserGaps,
  loadEditor,
  realTimeout,
} from './editorBundle.spec.helper';
import type * as EditorModule from '@mdxeditor/editor';
import type * as Lexical from 'lexical';
import type * as React from 'react';
import type * as ReactDom from 'react-dom/client';

type Editor = Pick<typeof React, 'act' | 'createRef'> &
  Pick<typeof ReactDom, 'createRoot'> &
  Pick<typeof Lexical, '$getRoot' | 'UNDO_COMMAND'> & {
    slide: (
      ref: React.RefObject<EditorModule.MDXEditorMethods>,
    ) => React.ReactElement;
  };

const entry = `
import { createElement } from 'react';
import { linkPlugin, MDXEditor, realmPlugin } from '@mdxeditor/editor';
import { ThemeProvider } from '@mui/material/styles';
import { editorInPlayback$, htmlPlugin, lightTheme } from '@rapid-cmi5/ui';
import { imagePlugin } from '../design-tools/rapidcmi5_mdx/plugins/image';
import { videoPlugin } from '../design-tools/rapidcmi5_mdx/plugins/video';
export { act, createRef } from 'react';
export { createRoot } from 'react-dom/client';
export { $getRoot, UNDO_COMMAND } from 'lexical';
const preview = async (source) => source;
const authoring = realmPlugin({ init: (realm) => realm.pub(editorInPlayback$, false) });
export const slide = (ref) =>
  createElement(ThemeProvider, { theme: lightTheme },
    createElement(MDXEditor, {
      ref,
      markdown: '',
      plugins: [
        authoring(),
        linkPlugin(),
        imagePlugin({ imagePreviewHandler: preview }),
        videoPlugin({ videoPreviewHandler: preview }),
        htmlPlugin(),
      ],
    }),
  );
`;

let editor: Editor;
let removeBrowserGaps: () => void;
let close: () => Promise<void>;
const imageSource = Object.getOwnPropertyDescriptor(
  HTMLImageElement.prototype,
  'src',
);

beforeAll(() => {
  removeBrowserGaps = addBrowserGaps();
  // jsdom loads no pictures, and the editor shows media only after a load.
  Object.defineProperty(HTMLImageElement.prototype, 'src', {
    configurable: true,
    get(this: HTMLImageElement) {
      return this.getAttribute('src') ?? '';
    },
    set(this: HTMLImageElement, value: string) {
      this.setAttribute('src', value);
      realTimeout(() => this.dispatchEvent(new Event('load')));
    },
  });
  editor = loadEditor<Editor>(entry);
  Object.assign(window, { IS_REACT_ACT_ENVIRONMENT: true });
}, 60_000);

afterAll(() => {
  Reflect.deleteProperty(window, 'IS_REACT_ACT_ENVIRONMENT');
  Reflect.deleteProperty(document, 'caretRangeFromPoint');
  if (imageSource) {
    Object.defineProperty(HTMLImageElement.prototype, 'src', imageSource);
  }
  removeBrowserGaps();
});

jest.setTimeout(30_000);
afterEach(() => close());

/** Holds the data of a drag, which jsdom does not supply. */
class DragData {
  items = [];
  private readonly values = new Map<string, string>();
  setData = (type: string, value: string) => this.values.set(type, value);
  getData = (type: string) => this.values.get(type) ?? '';
  setDragImage = () => undefined;
}

async function openSlide(slide: string) {
  const { act } = editor;
  const container = document.body.appendChild(document.createElement('div'));
  const root = editor.createRoot(container);
  const ref = editor.createRef<EditorModule.MDXEditorMethods>();
  close = async () => {
    await act(async () => root.unmount());
    container.remove();
  };
  const wait = () =>
    act(() => new Promise<void>((resolve) => realTimeout(resolve, 30)));
  await act(async () => root.render(editor.slide(ref)));
  await act(async () => ref.current?.setMarkdown(slide));
  await wait();

  const find = (selector: string) => {
    const element = container.querySelector(selector);
    if (!element) throw new Error(`The slide shows no ${selector}`);
    return element;
  };
  const lexical: Lexical.LexicalEditor = Reflect.get(
    find('[contenteditable=true]'),
    '__lexicalEditor',
  );
  return {
    find,
    /** Changes the last words of the slide. */
    edit: async (words: string) => {
      await act(async () =>
        lexical.update(() => {
          editor.$getRoot().getAllTextNodes().at(-1)?.setTextContent(words);
        }),
      );
      await wait();
    },
    undo: async () => {
      await act(async () => {
        lexical.dispatchCommand(editor.UNDO_COMMAND, undefined);
      });
      await wait();
      return ref.current?.getMarkdown() ?? '';
    },
    /** Finds the text node that holds the words. */
    words: (words: string) => {
      const span = Array.from(
        container.querySelectorAll('[data-lexical-text]'),
      ).find((element) => element.textContent === words);
      if (!span?.firstChild) throw new Error(`The slide shows no ${words}`);
      return span.firstChild;
    },
    /** Selects the media, then drops it where the page reports the caret. */
    drag: async (tag: string, caret: [Node, number] | null) => {
      const media = find(tag);
      await act(async () => {
        fireEvent.click(media);
      });
      await wait();
      Object.defineProperty(document, 'caretRangeFromPoint', {
        configurable: true,
        value: () => {
          if (!caret) return null;
          const range = document.createRange();
          range.setStart(...caret);
          return range;
        },
      });
      const dataTransfer = new DragData();
      const dispatch = (type: string, target: Element | null) =>
        act(async () => {
          const event = new MouseEvent(type, {
            bubbles: true,
            cancelable: true,
          });
          Object.assign(event, { dataTransfer });
          target?.dispatchEvent(event);
        });
      await dispatch('dragstart', media.parentElement);
      expect(dataTransfer.getData('application/x-lexical-drag')).not.toBe('');
      await dispatch('drop', find('[contenteditable=true] p'));
      await wait();
      return ref.current?.getMarkdown() ?? '';
    },
  };
}

const media = {
  img: '<img width="40%" height="60" alt="Harbour" title="Boats" id="harbour" style="border: 1px" data-note="kept" src="harbour.svg" />',
  video:
    '<video src="tour.webm" controls="true" data-video-id="tour" height="100" width="200" title="Tour" style="border: 1px" preload="none" data-caption-src="tour.vtt">Words inside</video>',
};
const markdownLink = (content: string) =>
  `[${content}](https://example.com/map "Map")`;
const elementLink = (content: string) =>
  `<a href="https://example.com/map" data-note="route" target="_blank">${content}</a>`;

describe.each(Object.entries(media))('a drag of a %s', (tag, block) => {
  const slideWith = (...parts: string[]) => parts.join('\n\n');

  it.each([
    ['no link', (content: string) => content],
    ['a link', markdownLink],
    ['a link with attributes', elementLink],
  ])('keeps everything with %s', async (_, link) => {
    const slide = await openSlide(
      slideWith('Opening', `${link(block)}Beside`, 'Ending'),
    );
    expect(await slide.drag(tag, [slide.words('Ending'), 0])).toBe(
      slideWith('Opening', 'Beside', `${link(block)}Ending`),
    );
  });

  it.each([
    ['Markdown', markdownLink],
    ['an element', elementLink],
  ])('leaves the words of a link in %s in their link', async (_, link) => {
    const slide = await openSlide(
      slideWith('Opening', link(`${block}Beside`), 'Ending'),
    );
    expect(await slide.drag(tag, [slide.words('Ending'), 0])).toBe(
      slideWith('Opening', link('Beside'), `${link(block)}Ending`),
    );
  });

  it('puts it between the words of its own paragraph', async () => {
    const slide = await openSlide(
      slideWith('Opening', `${markdownLink(block)}Beside`, 'Ending'),
    );
    expect(await slide.drag(tag, [slide.words('Beside'), 6])).toBe(
      slideWith('Opening', `Beside${markdownLink(block)}`, 'Ending'),
    );
  });

  it.each([
    ['Markdown', markdownLink],
    ['an element', elementLink],
  ])(
    'keeps a link in %s between the words of another link',
    async (_, link) => {
      const other = (content: string) =>
        `[${content}](https://example.com/port)`;
      const slide = await openSlide(
        slideWith('Opening', `${link(block)}Beside`, other('Ending')),
      );
      expect(await slide.drag(tag, [slide.words('Ending'), 3])).toBe(
        slideWith(
          'Opening',
          'Beside',
          `${other('End')}${link(block)}${other('ing')}`,
        ),
      );
    },
  );

  it('stays linked between the words of its own link', async () => {
    const slide = await openSlide(
      slideWith('Opening', markdownLink(`${block}Beside`), 'Ending'),
    );
    expect(await slide.drag(tag, [slide.words('Beside'), 3])).toBe(
      slideWith(
        'Opening',
        ['Bes', block, 'ide'].map(markdownLink).join(''),
        'Ending',
      ),
    );
  });

  it.each([
    ['no link', (content: string) => content],
    ['a link', markdownLink],
    ['a link with attributes', elementLink],
  ])('has an Undo step of its own with %s', async (_, link) => {
    const before = slideWith('Opening', link(block), 'Ending');
    const slide = await openSlide(before);
    await slide.edit('Ending!');
    expect(await slide.drag(tag, [slide.words('Opening'), 0])).toContain(
      `${link(block)}Opening`,
    );
    expect(await slide.undo()).toBe(`${before}!`);
    expect(await slide.undo()).toBe(before);
  });

  it.each(['frame', 'link'])(
    'leaves the slide alone when it is dropped on its own %s',
    async (part) => {
      const before = slideWith('Opening', markdownLink(block), 'Ending');
      const slide = await openSlide(before);
      const media = slide.find(tag);
      const place = part === 'frame' ? media.parentElement : media.closest('a');
      if (!place) throw new Error(`The media has no ${part}`);
      expect(await slide.drag(tag, [place, 0])).toBe(before);
    },
  );

  it.each(['nowhere', 'outside the slide'])(
    'leaves the slide alone when the caret is %s',
    async (place) => {
      const before = slideWith('Opening', `${block}Beside`, 'Ending');
      const slide = await openSlide(before);
      expect(
        await slide.drag(tag, place === 'nowhere' ? null : [document.body, 0]),
      ).toBe(before);
    },
  );
});
