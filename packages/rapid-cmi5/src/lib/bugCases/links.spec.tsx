import { fireEvent, screen, waitFor } from '@testing-library/dom';
import {
  addBrowserGaps,
  loadEditor,
  realTimeout,
} from './editorBundle.spec.helper';
import type * as EditorModule from '@mdxeditor/editor';
import type { LinkNode } from '@lexical/link';
import type * as Lexical from 'lexical';
import type * as React from 'react';
import type * as ReactDom from 'react-dom/client';

type Editor = Pick<typeof React, 'act' | 'createRef'> &
  Pick<typeof ReactDom, 'createRoot'> &
  Pick<typeof Lexical, '$getRoot' | 'getNearestEditorFromDOMNode'> & {
    slide: (
      ref: React.RefObject<EditorModule.MDXEditorMethods>,
    ) => React.ReactElement;
  };

const entry = `
import { createElement } from 'react';
import { MDXEditor, realmPlugin, directivesPlugin, linkPlugin, listsPlugin, quotePlugin } from '@mdxeditor/editor';
import { ThemeProvider } from '@mui/material/styles';
import { Provider } from 'react-redux';
import * as ui from '@rapid-cmi5/ui';
import { store } from '../state/store/store';
import { rc5TablePlugin } from '../../../../ui/src/lib/cmi5/mdx/plugins/table';
import { audioPlugin } from '../design-tools/rapidcmi5_mdx/plugins/audio';
import { imagePlugin } from '../design-tools/rapidcmi5_mdx/plugins/image';
import { videoPlugin } from '../design-tools/rapidcmi5_mdx/plugins/video';
export { act, createRef } from 'react';
export { createRoot } from 'react-dom/client';
export { $getRoot, getNearestEditorFromDOMNode } from 'lexical';
const preview = async (source) => source;
const authoring = realmPlugin({ init: (realm) => realm.pub(ui.editorInPlayback$, false) });
const directiveDescriptors = Object.entries(ui).filter(([key]) => key.endsWith('DirectiveDescriptor')).map(([, value]) => value);
export const slide = (ref) =>
  createElement(ThemeProvider, { theme: ui.lightTheme },
   createElement(Provider, { store },
    createElement(MDXEditor, {
      ref,
      markdown: '',
      plugins: [
        authoring(),
        directivesPlugin({ directiveDescriptors, escapeUnknownTextDirectives: true }),
        ui.keepBlockPlugin(),
        imagePlugin({ imagePreviewHandler: preview }),
        videoPlugin({ videoPreviewHandler: preview }),
        audioPlugin({ audioPreviewHandler: preview }),
        ui.htmlPlugin(), listsPlugin(), linkPlugin(), quotePlugin(), rc5TablePlugin(), ui.headingsPlugin(),
      ],
    }),
   ),
  );
`;

let editor: Editor;
let removeBrowserGaps: () => void;
let close: () => Promise<void>;
const browserFetch = window.fetch;
const imageSource = Object.getOwnPropertyDescriptor(
  HTMLImageElement.prototype,
  'src',
);

beforeAll(() => {
  removeBrowserGaps = addBrowserGaps();
  // jsdom loads no pictures, and the editor shows media only after a load.
  Object.defineProperties(HTMLImageElement.prototype, {
    src: {
      configurable: true,
      get(this: HTMLImageElement) {
        return this.getAttribute('src') ?? '';
      },
      set(this: HTMLImageElement, value: string) {
        this.setAttribute('src', value);
        const result = value ? 'load' : 'error';
        realTimeout(() => this.dispatchEvent(new Event(result)));
      },
    },
    naturalWidth: { configurable: true, value: 200 },
    naturalHeight: { configurable: true, value: 100 },
  });
  window.fetch = jest.fn(async () => new Response('Lake'));
  editor = loadEditor<Editor>(entry);
  Object.assign(window, { IS_REACT_ACT_ENVIRONMENT: true });
}, 60_000);

afterAll(() => {
  Reflect.deleteProperty(window, 'IS_REACT_ACT_ENVIRONMENT');
  window.fetch = browserFetch;
  if (imageSource) {
    Object.defineProperty(HTMLImageElement.prototype, 'src', imageSource);
  }
  Reflect.deleteProperty(HTMLImageElement.prototype, 'naturalWidth');
  Reflect.deleteProperty(HTMLImageElement.prototype, 'naturalHeight');
  removeBrowserGaps();
});

jest.setTimeout(30_000);
afterEach(() => close());

async function openSlide(block: string) {
  const { act } = editor;
  const container = document.body.appendChild(document.createElement('div'));
  const root = editor.createRoot(container);
  const ref = editor.createRef<EditorModule.MDXEditorMethods>();
  close = async () => {
    await act(async () => root.unmount());
    container.remove();
  };
  const wait = () =>
    act(() => new Promise<void>((resolve) => realTimeout(resolve, 60)));
  await act(async () => root.render(editor.slide(ref)));
  await act(async () =>
    ref.current?.setMarkdown(`Opening\n\n${block}\n\nEnding`),
  );
  await wait();

  const click = async (element: Element) => {
    await act(async () => {
      fireEvent.mouseOver(element);
      fireEvent.click(element);
    });
    await wait();
  };
  const clickPicture = async () => {
    const picture = container.querySelector('img[alt="Map"]');
    if (!picture) throw new Error('The slide shows no picture');
    await click(picture);
  };
  const linkField = () => {
    const field = document.querySelector<HTMLInputElement>(
      '[role=dialog] input[type=url]',
    );
    if (!field) throw new Error('The form has no field for the link');
    return field;
  };
  return {
    container,
    /** Adds a mark to the last text with these words, in its own editor. */
    type: async (words: string) => {
      const text = Array.from(
        container.querySelectorAll<HTMLElement>('[data-lexical-text]'),
      )
        .filter((element) => element.textContent?.includes(words))
        .pop();
      const field = text?.closest<HTMLElement>('[contenteditable]');
      const target = text && editor.getNearestEditorFromDOMNode(text);
      if (!field || !target) throw new Error(`The slide shows no ${words}`);
      await act(async () => {
        target.update(() => {
          const node = editor
            .$getRoot()
            .getAllTextNodes()
            .find((item) => item.getTextContent().includes(words));
          node?.setTextContent(`${node.getTextContent()}!`);
        });
      });
      // A nested field hands over its text when the author leaves it.
      await act(async () => field.dispatchEvent(new FocusEvent('blur')));
      await wait();
    },
    /** Points the link with these words to another page, as its form does. */
    changeLink: async (words: string, address: string, title: string) => {
      const text = Array.from(
        container.querySelectorAll<HTMLElement>('a [data-lexical-text]'),
      ).find((element) => element.textContent === words);
      const target = text && editor.getNearestEditorFromDOMNode(text);
      if (!target) throw new Error(`The slide shows no link ${words}`);
      await act(async () => {
        target.update(() => {
          const node = editor
            .$getRoot()
            .getAllTextNodes()
            .find((item) => item.getTextContent() === words);
          const link = node?.getParent<LinkNode>();
          link?.setURL(address);
          link?.setTitle(title);
        });
      });
      await wait();
    },
    /** Adds words at the end of the field that holds this element. */
    typeAtEnd: async (selector: string, words: string) => {
      const shown = container.querySelector(selector);
      const field = shown?.closest<HTMLElement>('[data-lexical-editor]');
      const target = field && editor.getNearestEditorFromDOMNode(field);
      if (!field || !target) throw new Error(`The slide shows no ${selector}`);
      await act(async () => {
        target.update(() => {
          editor.$getRoot().selectEnd().insertText(words);
        });
      });
      await act(async () => field.dispatchEvent(new FocusEvent('blur')));
      await wait();
    },
    /** Goes into each field of the block and leaves it without typing. */
    visitFields: async () => {
      const fields = container.querySelectorAll(
        '[data-lexical-editor] [data-lexical-editor]',
      );
      expect(fields.length).toBeGreaterThan(1);
      for (const field of Array.from(fields)) {
        await act(async () => field.dispatchEvent(new FocusEvent('focus')));
        await act(async () => field.dispatchEvent(new FocusEvent('blur')));
      }
      await wait();
    },
    /** Gives the block as it is saved, without the names given to pictures. */
    save: () =>
      (ref.current?.getMarkdown() ?? '')
        .replace('Opening\n\n', '')
        .replace(/\n\nEnding!*$/, '')
        .replace(/ id="\d{14}-[\da-f-]+"/g, '')
        .replace(/ id=&#x22;\d{14}-[\da-f-]+&#x22;/g, ''),
    clickPicture,
    openPicture: async () => {
      await clickPicture();
      await click(screen.getByRole('button', { name: 'edit' }));
      return linkField().value;
    },
    linkPicture: async (address: string) => {
      await act(async () => {
        fireEvent.change(linkField(), { target: { value: address } });
      });
      await click(screen.getByRole('button', { name: 'Apply' }));
    },
  };
}

/** Edits the words beside a block, and then once more after opening the result. */
async function editBeside(block: string) {
  const saved: string[] = [];
  for (const input of [block, undefined]) {
    const slide = await openSlide(input ?? saved[0]);
    await slide.type('Ending');
    saved.push(slide.save());
    await close();
  }
  expect(saved[1]).toBe(saved[0]);
  return saved[0];
}

const picture = '<img src="./map.png" alt="Map" title="Map picture" />';
const savedPicture = '<img alt="Map" title="Map picture" src="./map.png" />';
const svg = '<svg viewBox="0 0 8 8"><path d="M0 0h8v8H0z" /></svg>';
const icon = '<i class="icon" style="color: red" />';
const notes =
  '<a href="./notes.pdf" download="notes.pdf" id="n" target="_blank" rel="noopener">the notes</a>';

describe('what is inside a link', () => {
  it.each([
    [
      'each item of a nested list once',
      `- <a href="./guide.html">\n  - one\n  - two\n\n  ${svg}\n  </a>\n- outer`,
      '* * [one](./guide.html)\n  * [two](./guide.html)\n* outer',
    ],
    [
      'the words of a picture without a file beside an icon',
      'See <a href="./guide.html"><svg/><img alt="Guide"/></a> here.',
      'See [Guide](./guide.html) here.',
    ],
    [
      'the words of a picture without a file',
      'See <a href="./guide.html"><img alt="Guide"/></a> here.',
      'See [Guide](./guide.html) here.',
    ],
    [
      'the words of a picture without a file on its own line',
      '<a href="./guide.html"><img alt="Guide"/></a>',
      '[Guide](./guide.html)',
    ],
    [
      'the address of an icon on its own line',
      `<a href="./next.html">${icon}</a>`,
      `[${icon}](./next.html)`,
    ],
    [
      'the address of an icon in a list item',
      `- <a href="./next.html">${icon}</a>\n- two`,
      `* [${icon}](./next.html)\n* two`,
    ],
  ])('keeps %s', async (_name, block, saved) => {
    expect(await editBeside(block)).toBe(saved);
  });

  it.each(['<svg/><img/>', '<img/>', ' <img alt=" "/> '])(
    'leaves no empty link for a picture without a file and words: %s',
    async (content) => {
      const saved = await editBeside(
        `See <a href="./guide.html">${content}</a> here.`,
      );
      expect(saved).not.toContain('guide.html');
    },
  );

  it('keeps the address of an icon in a tip that is edited', async () => {
    const slide = await openSlide(
      `:::note{title="Tip"}\n<a href="./next.html">${icon}</a>\n\nwords\n:::`,
    );
    await slide.type('words');
    expect(slide.save()).toBe(
      `:::note{title="Tip"}\n[${icon}](./next.html)\n\nwords!\n:::`,
    );
  });
});

describe('the attributes of a link', () => {
  it.each([
    ['in a sentence', `See ${notes} here.`],
    ['in a heading', `## Read ${notes}`],
    ['in a quote', `> See ${notes} here.`],
    ['in a list', `* ${notes}\n* two`],
  ])('stay %s', async (_name, block) => {
    expect(await editBeside(block)).toBe(block);
  });

  it('stay in a tip that is edited', async () => {
    const slide = await openSlide(
      `:::note{title="Tip"}\nSee ${notes} here.\n:::`,
    );
    await slide.type('here.');
    expect(slide.save()).toBe(`:::note{title="Tip"}\nSee ${notes} here.!\n:::`);
  });

  it.each([
    ['class and data', 'class="note" data-step="2" target="_blank"'],
    ['a target of the author', 'id="n" target="_self"'],
    [
      'a title among them',
      'id="n" title="The &quot;notes&quot;" rel="help" target="_blank"',
    ],
    ['an ampersand', 'data-query="a=1&amp;copy;=2" target="_blank"'],
  ])('keep %s', async (_name, attributes) => {
    const block = `See <a href="./notes.pdf" ${attributes}>the notes</a> here.`;
    const saved = await editBeside(block);
    expect(saved.replace(/&#x22;|&#34;/g, '&quot;')).toBe(block);
  });

  it('keep their order when the address is not the first', async () => {
    const block =
      'See <a id="n" target="_blank" href="./n.pdf">notes</a> here.';
    expect(await editBeside(block)).toBe(block);
  });

  it('stay when the link gets another address and title', async () => {
    const slide = await openSlide(`See ${notes} here.`);
    await slide.changeLink('the notes', './new.pdf', 'New');
    expect(slide.save()).toBe(
      `See ${notes.replace('./notes.pdf', './new.pdf').replace('>the', ' title="New">the')} here.`,
    );
  });

  it('stay in the title of a tip that is edited', async () => {
    const title = (words: string) => `:::note{title='${words}'}\nwords\n:::`;
    const slide = await openSlide(title(`See ${notes} here.`));
    await slide.type('here.');
    expect(
      slide
        .save()
        .replace(/"/g, "'")
        .replace(/&#x22;/g, '"'),
    ).toBe(title(`See ${notes} here.!`));
  });

  it('open a new window when the author wrote no target', async () => {
    expect(
      await editBeside('See <a href="./guide.html" id="n">Guide</a> here.'),
    ).toBe('See <a href="./guide.html" id="n" target="_blank">Guide</a> here.');
  });

  it.each([
    ['a download', 'download', 'download target="_blank"'],
    [
      'a download with a name',
      'download="n.pdf" id="n"',
      'download="n.pdf" id="n" target="_blank"',
    ],
    ['an empty target', 'id="n" target=""', 'id="n" target="_blank"'],
    ['a target without a value', 'id="n" target', 'id="n" target="_blank"'],
    [
      'an empty target in capital letters',
      'TARGET="" id="n"',
      'id="n" target="_blank"',
    ],
    ['a target in capital letters', 'TARGET="_self"', 'TARGET="_self"'],
  ])('open a new window for %s', async (_name, attributes, saved) => {
    const link = (written: string) =>
      `See <a href="https://example.com/n.pdf" ${written}>notes</a> here.`;
    expect(await editBeside(link(attributes))).toBe(link(saved));
  });

  it.each([
    ['HREF="javascript:go()"'],
    ['Href="./other.html"'],
    ['TITLE="Other"'],
    ['href="javascript:go()"'],
  ])('hold one address and title beside %s', async (attribute) => {
    const link = (written: string) =>
      `See <a ${written} target="_blank">notes</a> here.`;
    const written = 'href="./n.html" title="Notes" id="n"';
    expect(await editBeside(link(`${written} ${attribute}`))).toBe(
      link(written),
    );
    if (!attribute.startsWith('href')) {
      expect(await editBeside(link(`${attribute} ${written}`))).toBe(
        link(written),
      );
    }
    expect(
      await editBeside(`See <a href="./n.html" ${attribute}>notes</a> here.`),
    ).toBe('See [notes](./n.html) here.');
  });

  it.each([['notes'], [savedPicture]])(
    'hold one address in a cell around %s',
    async (content) => {
      const table = (attributes: string, end = '') =>
        `<table class="rc5-table"><thead><tr><th>Lake</th></tr></thead><tbody><tr><td><a href="./n.html"${attributes}>${content}</a> more${end}</td></tr></tbody></table>`;
      for (const kept of ['', ' id="n"', ' download']) {
        const slide = await openSlide(
          table(`${kept} HREF="javascript:go()" Href="./other.html"`),
        );
        await slide.type('more');
        expect(slide.save().replace(' download=""', ' download')).toBe(
          table(kept, '!'),
        );
        await close();
      }
    },
  );

  it('stay without a script', async () => {
    expect(
      await editBeside(
        'See <a href="./guide.html" id="n" onclick="go()" onMouseOver="go()" target="_blank">Guide</a> here.',
      ),
    ).toBe('See <a href="./guide.html" id="n" target="_blank">Guide</a> here.');
  });

  it.each([
    ['script', 'javascript:go()'],
    ['script after a space', ' javascript:go()'],
    ['script in capital letters', 'JavaScript:go()'],
    ['script with a line break', 'java&#10;script:go()'],
    ['page in the address', 'data:text/html,go'],
  ])('are not kept with a %s', async (_name, address) => {
    const saved = await editBeside(
      `See <a href="${address}" id="n" target="_blank">Guide</a> here.`,
    );
    expect(saved).toMatch(/^See \[Guide\]\(/);
    expect(saved).not.toContain('<a');
  });

  it('give an id to only one of the links in a list', async () => {
    expect(
      await editBeside(
        '<a href="./guide.html" id="n" target="_blank">\n  - one\n  - two\n</a>',
      ),
    ).toBe(
      '* <a href="./guide.html" id="n" target="_blank">one</a>\n' +
        '* <a href="./guide.html" target="_blank">two</a>',
    );
  });

  it.each([
    ['a relation', 'rel="noopener" target="_blank"', ''],
    ['a target of the author', 'target="_self"', ''],
    ['an id without a target', 'id="n"', ' target="_blank"'],
  ])('stay around a picture with %s', async (_name, attributes, added) => {
    const link = `<a href="./map.html" ${attributes}>`;
    const saved = `<a href="./map.html" ${attributes}${added}>`;
    expect(await editBeside(`${link}${picture}</a>`)).toBe(
      `${saved}${savedPicture}</a>`,
    );
  });

  it('leave a picture with only an address as it is saved today', async () => {
    expect(await editBeside(`<a href="./map.html">${picture}</a>`)).toBe(
      `<a href="./map.html" target="_blank">${savedPicture}</a>`,
    );
  });

  it('stay when the picture gets another address', async () => {
    const link = '<a href="./map.html" rel="help" target="_self">';
    const slide = await openSlide(`${link}${picture}</a>`);
    expect(await slide.openPicture()).toBe('./map.html');
    await slide.linkPicture('./atlas.html');
    expect(slide.save()).toBe(
      `${link.replace('map', 'atlas')}${savedPicture}</a>`,
    );
  });

  it.each([[''], [' target="_self"']])(
    'show the address of a picture that is clicked%s',
    async (attributes) => {
      const slide = await openSlide(
        `<a href="./map.html"${attributes}>${picture}</a>`,
      );
      await slide.clickPicture();
      expect(screen.getByText('./map.html').closest('a')).not.toBeNull();
    },
  );

  it.each([
    ['a link', '<a href="./guide.html" id="n">Guide</a>'],
    ['a link with a target', notes],
    ['a picture', `<a href="./map.html" id="n">${savedPicture}</a>`],
  ])('stay as written for %s in a cell that is edited', async (_name, link) => {
    const table = (words: string) =>
      `<table><thead><tr><th>Lake</th></tr></thead><tbody><tr><td>${link} and ${words}</td></tr></tbody></table>`;
    const slide = await openSlide(table('more'));
    await slide.type('more');
    expect(slide.save().replace(/\s*\n\s*/g, '')).toContain(
      `<td>${link} and more!</td>`,
    );
  });

  it.each([
    ['a link', '<a href="./n.pdf" id="n" target="_blank">notes</a>'],
    [
      'a citation',
      '<a href="#user-content-fn-n" id="user-content-fnref-n" data-footnote-ref>1</a>',
    ],
  ])('stay outside words typed after %s in a cell', async (_name, link) => {
    const table = (end: string) =>
      `<table class="rc5-table"><thead><tr><th>Lake</th></tr></thead><tbody><tr><td>Deep ${link}${end}</td></tr></tbody></table>`;
    const slide = await openSlide(table(''));
    await slide.typeAtEnd('td a', '!');
    expect(slide.save()).toBe(table('!'));
  });

  it('are not added to a link that has none', async () => {
    const block = 'See [Guide](./guide.html) and [N](./n.pdf "Notes") here.';
    expect(await editBeside(block)).toBe(block);
  });
});

describe('the link in the form of a picture', () => {
  it.each([
    [
      'with a title',
      `<a href="./map.html" title="Map page">${picture}</a>`,
      `[${savedPicture}](./atlas.html "Map page")`,
      savedPicture,
    ],
    [
      'with an empty title',
      `<a href="./map.html" title="">${picture}</a>`,
      `[${savedPicture}](./atlas.html)`,
      savedPicture,
    ],
    [
      'written as Markdown',
      '[![Map](./map.png "Map picture")](./map.html)',
      `[${savedPicture}](./atlas.html)`,
      savedPicture,
    ],
    [
      'shared with words',
      `See <a href="./map.html">${picture} the map</a> here.`,
      `See [${savedPicture} the map](./atlas.html) here.`,
      `See ${savedPicture} the map here.`,
    ],
  ])('changes and removes one %s', async (_name, block, changed, removed) => {
    let slide = await openSlide(block);
    expect(await slide.openPicture()).toBe('./map.html');
    await slide.linkPicture('./atlas.html');
    expect(slide.save()).toBe(changed);
    await close();

    slide = await openSlide(block);
    await slide.openPicture();
    await slide.linkPicture('');
    expect(slide.save()).toBe(removed);
  });
});

describe('a field that holds only media', () => {
  it.each([
    ['tip title', (media: string) => `:::note{title='${media}'}\nwords\n:::`],
    [
      'label title',
      (media: string) =>
        `<img src="./lake.png" alt="Lake" id="lake" />\n\n:::imageLabel{title='${media}' imageId="lake" x="0" y="0"}\nwords\n:::`,
    ],
    [
      'quote author',
      (media: string) =>
        `::::quotes{preset="1"}\n:::quoteContent{author='${media}'}\nwords\n:::\n::::`,
    ],
  ])('shows a picture as a %s', async (_name, block) => {
    const slide = await openSlide(block(picture));
    // A label is drawn once its picture is on the page.
    await waitFor(
      () =>
        expect(slide.container.querySelectorAll('img[alt="Map"]')).toHaveLength(
          1,
        ),
      { timeout: 10_000 },
    );
    expect(slide.container.textContent).not.toContain('<img');
  });

  it.each([
    ['a picture', picture],
    ['a linked picture', `<a href="./map.html" target="_blank">${picture}</a>`],
    ['two pictures', `${picture} ${picture.replace('Map', 'Lake')}`],
    ['a video', '<video src="./lake.mp4" controls></video>'],
  ])(
    'is not changed with the text beside it when it holds %s',
    async (_name, media) => {
      const slide = await openSlide(`:::note{title='${media}'}\nwords\n:::`);
      await slide.type('words');
      const saved = slide.save();
      expect(saved).not.toContain('\\<');
      await close();
      const again = await openSlide(saved);
      expect(again.container.textContent).not.toContain('<');
      await again.type('words');
      expect(again.save()).toBe(saved.replace('words!', 'words!!'));
    },
  );

  it.each([
    ['a linked svg', `<a href="./x.html">${svg}</a>`],
    ['an svg beside a picture', `<a href="./x.html">${svg}${picture}</a>`],
    ['a picture without a file', '<img alt="Guide"/>'],
    ['a linked picture without a file', '<a href="./x"><img alt="Guide"/></a>'],
    ['a picture beside one without a file', `${picture}<img alt="Guide"/>`],
    ['a link without content', '<a href="./x.html"></a>'],
    ['a picture in an anchor', `<a id="n">${picture}</a>`],
    ['a video without a file', '<video controls></video>'],
  ])('is kept when an author only visits %s', async (_name, media) => {
    const blocks = [
      `:::note{title='${media}'}\nwords\n:::`,
      `::::quotes{preset='1'}\n:::quoteContent{author='${media}'}\nwords\n:::\n::::`,
    ];
    const saved: string[] = [];
    for (const block of blocks) {
      const slide = await openSlide(block);
      await slide.visitFields();
      await slide.type('Ending');
      saved.push(
        slide
          .save()
          .replace(/"/g, "'")
          .replace(/&#x22;/g, '"'),
      );
      await close();
    }
    expect(saved).toEqual(blocks);
  });

  it.each([
    ['a video with its file inside', '<video><source src="./l.mp4" /></video>'],
    ['a linked icon', `<a href="./next.html">${icon}</a>`],
  ])('shows %s', async (_name, media) => {
    const slide = await openSlide(`:::note{title='${media}'}\nwords\n:::`);
    expect(slide.container.textContent).not.toContain('<');
  });

  it.each([
    ['a space', ' '],
    ['nothing', ''],
  ])('keeps %s between two pictures', async (_name, space) => {
    const lake = picture.replace('Map', 'Lake');
    const slide = await openSlide(
      `:::note{title='${picture}${space}${lake}'}\nwords\n:::`,
    );
    await slide.typeAtEnd('img[alt="Map"]', '!');
    expect(slide.save()).toContain(`/>${space}<img`);
  });

  it('keeps the picture when words are added to it', async () => {
    const slide = await openSlide(`:::note{title='${picture}'}\nwords\n:::`);
    await slide.typeAtEnd('img[alt="Map"]', ' of the lake');
    const saved = slide.save();
    await close();
    const again = await openSlide(saved);
    expect(again.container.querySelectorAll('img[alt="Map"]')).toHaveLength(1);
    expect(again.container.textContent).toContain('of the lake');
    expect(again.container.textContent).not.toContain('<');
  });
});

describe('an escaped address beside an edit', () => {
  const link = '<a href="https://example.com/?a=&amp;copy;">Guide</a>';
  it.each([
    ['on the slide', link],
    ['in a tip', `:::tip\n${link}\n:::`],
    [
      'in a cell',
      `<table class="rc5-table"><thead><tr><th>Lake</th></tr></thead><tbody><tr><td>${link}</td></tr></tbody></table>`,
    ],
  ])('keeps the link %s on both saves', async (_place, block) => {
    expect(await editBeside(block)).toBe(block);
  });
});
