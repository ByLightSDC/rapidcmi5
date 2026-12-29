import {
  addBrowserGaps,
  loadEditor,
  realTimeout,
} from './editorBundle.spec.helper';
import type * as EditorModule from '@mdxeditor/editor';
import type * as Lexical from 'lexical';
import type * as React from 'react';
import type * as ReactDom from 'react-dom/client';

type MediaNode = Lexical.LexicalNode & { setTitle: (title: string) => void };

type Editor = Pick<typeof React, 'act' | 'createRef'> &
  Pick<typeof ReactDom, 'createRoot'> &
  Pick<
    typeof Lexical,
    | '$getRoot'
    | '$parseSerializedNode'
    | 'getNearestEditorFromDOMNode'
    | 'REDO_COMMAND'
    | 'UNDO_COMMAND'
  > & {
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
export { $getRoot, $parseSerializedNode, getNearestEditorFromDOMNode, REDO_COMMAND, UNDO_COMMAND } from 'lexical';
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

  /** Changes the last text with these words, or what stands beside it. */
  const edit = async (
    words: string,
    change: (text: Lexical.TextNode) => void,
  ) => {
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
        if (node) change(node);
      });
    });
    // A nested field hands over its text when the author leaves it.
    await act(async () => field.dispatchEvent(new FocusEvent('blur')));
    await wait();
  };

  return {
    container,
    /** Adds a mark to the last text with these words, in its own editor. */
    type: (words: string) =>
      edit(words, (text) => text.setTextContent(`${text.getTextContent()}!`)),
    /** Gives the media beside these words another title, as its form does. */
    setTitle: (words: string, title: string) =>
      edit(words, (text) => text.getNextSibling<MediaNode>()?.setTitle(title)),
    /** Copies the media beside the first words to the end of the second. */
    copyMedia: async (from: string, to: string) => {
      let copy: Lexical.SerializedLexicalNode | undefined;
      await edit(from, (text) => {
        copy = text.getNextSibling()?.exportJSON();
      });
      await edit(to, (text) => {
        if (copy) text.insertAfter(editor.$parseSerializedNode(copy));
      });
    },
    /** Enters the field with these words and leaves it again. */
    visit: async (words: string) => {
      const field = Array.from(
        container.querySelectorAll<HTMLElement>('[contenteditable]'),
      )
        .filter((element) => element.textContent?.includes(words))
        .pop();
      if (!field) throw new Error(`The slide shows no ${words}`);
      await act(async () => field.focus());
      await act(async () => field.blur());
      await wait();
    },
    undoAndRedo: async () => {
      const field = container.querySelector<HTMLElement>('[contenteditable]');
      const target = field && editor.getNearestEditorFromDOMNode(field);
      if (!target) throw new Error('The slide shows no text');
      for (const command of [editor.UNDO_COMMAND, editor.REDO_COMMAND]) {
        await act(async () => {
          target.dispatchCommand(command, undefined);
        });
        await wait();
      }
    },
    save: () => ref.current?.getMarkdown() ?? '',
  };
}

const htmlTable = (cell: string) =>
  '<table class="rc5-table"><thead><tr><th>Lake</th></tr></thead>' +
  `<tbody><tr><td>${cell}</td></tr></tbody></table>`;

/** The places where a cell can stand. Each is saved as an HTML table. */
const places: [string, (cell: string) => string][] = [
  ['an HTML table', htmlTable],
  ['a Markdown table', (cell) => `| Lake |\n| --- |\n| ${cell} |`],
  ['a table in a tip', (cell) => `:::tip\n${htmlTable(cell)}\n:::`],
];

const readCell = (slide: string) => {
  const cell = /<td>(.*?)<\/td>/s.exec(slide)?.[1];
  if (cell === undefined) throw new Error(`No cell was saved in ${slide}`);
  return cell;
};

/** Reads the files and the titles as a browser does. */
const readValues = (html: string) =>
  Array.from(
    new DOMParser()
      .parseFromString(html, 'text/html')
      .querySelectorAll('video, source, track'),
    (element) => [element.getAttribute('src'), element.getAttribute('title')],
  );

/** Edits the slide at these words, and then once more after opening the result. */
async function saveCell(block: string, words: string) {
  const slide = await openSlide(block);
  await slide.type(words);
  const saved = slide.save();
  await close();
  const again = await openSlide(saved);
  await again.type('Opening');
  expect(readCell(again.save())).toBe(readCell(saved));
  return readCell(saved);
}

const source = '<source src="./lake.webm" type="video/webm" />';
const track = '<track kind="captions" src="./lake.vtt" srclang="en" />';
const video = 'video src="./Assets/lake.webm" controls="true"';
const audio = 'audio src="./Assets/lake.mp3" controls="true"';
const media: [string, string][] = [
  ['a video', `<${video} data-video-id="a"></video>`],
  ['an audio', `<${audio} data-audio-id="a"></audio>`],
  ['a video with words', `<${video} data-video-id="a">Ask a guide</video>`],
  ['an audio with words', `<${audio} data-audio-id="a">Ask a guide</audio>`],
  [
    'a video with files, captions, a link and two lines',
    `<video controls="true" data-video-id="a">${source}${track}` +
      'Read <a href="./guide.md">the guide</a><br />or <strong>ask</strong></video>',
  ],
];

describe.each(places)('A cell of %s', (_place, table) => {
  it.each(media)(
    'keeps %s when the text beside the table changes',
    async (_name, element) => {
      const cell = `Boat ${element}`;
      expect(await saveCell(table(cell), 'Ending')).toBe(cell);
    },
  );

  it.each(media)(
    'keeps %s when its own words change',
    async (_name, element) => {
      expect(await saveCell(table(`Boat ${element}`), 'Boat')).toBe(
        `Boat !${element}`,
      );
    },
  );

  it('shows the video', async () => {
    const slide = await openSlide(table(`Boat ${media[0][1]}`));
    expect(slide.container.querySelectorAll('td video')).toHaveLength(1);
  });

  it('keeps the switches of a video, with and without a value', async () => {
    const cell = (loop: string) =>
      `Boat <${video} data-video-id="a" ${loop} muted preload="none"></video>`;
    expect(await saveCell(table(cell('loop=""')), 'Ending')).toBe(cell('loop'));
  });

  it('refuses the same elements inside a video as outside', async () => {
    const refused =
      '<iframe src="https://example.com"></iframe><script>go()</script>' +
      '<button>Go</button>';
    expect(
      await saveCell(
        table(`Boat ${refused}<${video} data-video-id="a">${refused}</video>`),
        'Ending',
      ),
    ).toBe(`Boat Go<${video} data-video-id="a">Go</video>`);
  });

  it.each(['onplay', 'onPlay', 'ONERROR'])(
    'leaves out %s of a media when its own words change',
    async (name) => {
      const cell = (attribute: string) =>
        `<${video} data-video-id="a"${attribute}></video>` +
        `<${audio} data-audio-id="a"${attribute}></audio>` +
        `<${video} data-video-id="b"${attribute}>Ask a guide</video>`;
      expect(
        await saveCell(table(`Boat ${cell(` ${name}="go()"`)}`), 'Boat'),
      ).toBe(`Boat !${cell('')}`);
    },
  );

  it.each(['javascript:go()', 'ftp://example.com/lake'])(
    'holds no media and no setting with the address %s when its own words change',
    async (address) => {
      const cell = (attribute: string) =>
        `<${video} data-video-id="a"${attribute}></video>` +
        `<${audio} data-audio-id="a"${attribute}></audio>`;
      const refused =
        `<video src="${address}" controls="true"></video>` +
        `<audio controls="true"><source src="${address}" />Ask</audio>`;
      expect(
        await saveCell(
          table(
            `Boat ${cell(` poster="${address}" data-caption-src="${address}"`)}${refused}`,
          ),
          'Boat',
        ),
      ).toBe(`Boat !${cell('')}Ask`);
    },
  );

  it.each(['', 'Ask a guide'])(
    'leaves out the same in a media with the words "%s" that is copied into it',
    async (words) => {
      const element = (attribute: string) =>
        `<${video} data-video-id="a"${attribute}>${words}</video>`;
      const slide = await openSlide(
        `River ${element(' onplay="go()" poster="ftp://example.com/lake"')}\n\n${table('Boat')}`,
      );
      await slide.copyMedia('River', 'Boat');
      expect(readCell(slide.save())).toBe(`Boat${element('')}`);
    },
  );

  it.each(['Ending', 'Boat'])(
    'keeps a media with its names in capital letters when %s changes',
    async (words) => {
      const cell = (src: string) =>
        `<video ${src}="./lake.webm" controls="true" data-video-id="a">Ask</video>` +
        `<audio controls="true" data-audio-id="a"><source ${src}="./lake.mp3" />a guide</audio>` +
        `<${video} data-video-id="b"><track ${src}="./lake.vtt" default /></video>`;
      const mark = words === 'Boat' ? '!' : '';
      for (const src of ['SRC', 'SrC']) {
        expect(await saveCell(table(`Boat ${cell(src)}`), words)).toBe(
          `Boat ${mark}${cell('src')}`,
        );
        await close();
      }
    },
  );

  it.each([
    ['a switch', `<${video} data-video-id="a" loop></video>`],
    ['no controls', '<video src="./lake.webm" data-video-id="a"></video>'],
    [
      'a transcript beside its file',
      `<${audio} data-audio-id="a" data-caption-kind="text" data-caption-text="Read me" data-caption-src="./lake.vtt"></audio>`,
    ],
    ['no id', `<${video}></video><${audio}>Ask a guide</audio>`],
  ])(
    'keeps a media with %s as it is when its cell is visited or its words change',
    async (_name, element) => {
      const slide = await openSlide(table(`Boat ${element}`));
      const opened = slide.save();
      expect(readCell(opened)).toBe(`Boat ${element}`);
      await slide.visit('Boat');
      expect(slide.save()).toBe(opened);
      await slide.type('Boat');
      expect(readCell(slide.save())).toBe(`Boat !${element}`);
      await slide.undoAndRedo();
      await slide.type('Boat');
      expect(readCell(slide.save())).toBe(`Boat !!${element}`);
    },
  );

  it('keeps the new title of a media and leaves the others as they are', async () => {
    const slide = await openSlide(
      table(`Boat <${video} data-video-id="a"></video><${audio}></audio>`),
    );
    await slide.setTitle('Boat', 'Lake');
    const saved = `Boat <${video} data-video-id="a" title="Lake"></video><${audio}></audio>`;
    expect(readCell(slide.save())).toBe(saved);
    await slide.visit('Boat');
    expect(readCell(slide.save())).toBe(saved);
  });

  it.each(['', 'Ask'])(
    'keeps an ampersand in the files and texts of a media with the words "%s"',
    async (words) => {
      const file = './a&amp;amp;b';
      const element =
        `<video src="${file}.webm" controls="true" data-video-id="a" title="A &amp;copy;">` +
        (words &&
          `<source src="${file}.mp4" /><track src="${file}.vtt" />${words}`) +
        '</video>';
      expect(
        readValues(await saveCell(table(`Boat ${element}`), 'Boat')),
      ).toEqual(readValues(element));
      await close();
      const slide = await openSlide(table(`Boat ${element}`));
      await slide.setTitle('Boat', 'B &copy;');
      expect(readValues(slide.save())).toEqual(
        readValues(element.replace('A &amp;', 'B &amp;')),
      );
    },
  );

  it.each(['Ending', 'Boat'])(
    'can be read again when an attribute holds an empty line and %s changes',
    async (words) => {
      const cell =
        `<${video} data-video-id="a" title="One&#10;&#10;two"></video>` +
        `<${audio} data-audio-id="a" data-caption-text="One&#10;&#10;two">Ask</audio>`;
      const mark = words === 'Boat' ? '!' : '';
      expect(await saveCell(table(`Boat ${cell}`), words)).toBe(
        `Boat ${mark}${cell}`,
      );
    },
  );

  it.each([
    ['controls', [' controls="true"', '']],
    ['a transcript', [' controls="true" data-caption-text="Read me"', '']],
  ])(
    'keeps %s on the one of two media with the same id that has it',
    async (_name, settings) => {
      const [first, second] = settings.map(
        (setting) =>
          `<audio src="./lake.mp3" data-audio-id="a" data-caption-src="./lake.vtt"${setting}></audio>`,
      );
      for (const cell of [
        `Boat ${first} and ${second}`,
        `Boat ${second} and ${first}`,
      ]) {
        const slide = await openSlide(table(cell));
        const opened = slide.save();
        await slide.visit('Boat');
        expect(slide.save()).toBe(opened);
        await slide.type('Boat');
        expect(readCell(slide.save())).toBe(cell.replace('Boat ', 'Boat !'));
        await close();
      }
    },
  );

  it.each([
    [
      'the space after bold words in a text effect',
      ':fx[<strong>Big </strong>words]{type=highlight}',
    ],
    [
      'the space before slanted words in a text effect',
      ':fx[See<em> this</em> now]{type=highlight}',
    ],
  ])('keeps %s when another part changes', async (_name, content) => {
    expect(await saveCell(table(`Boat ${content}`), 'Ending')).toBe(
      `Boat ${content}`,
    );
  });

  it('holds a source and a track only inside a media', async () => {
    expect(
      await saveCell(
        table(`Boat ${source}<span>${track}Lake</span>`),
        'Ending',
      ),
    ).toBe('Boat <span>Lake</span>');
  });

  it.each(['onplay', 'onPlay', 'ONERROR'])(
    'leaves out %s of a media and of its files',
    async (name) => {
      const files = (attribute: string) =>
        `Boat <${video} data-video-id="a"${attribute}>` +
        `<source src="./lake.webm"${attribute} />` +
        `<track src="./lake.vtt"${attribute} /></video>`;
      expect(await saveCell(table(files(` ${name}="go()"`)), 'Ending')).toBe(
        files(''),
      );
    },
  );

  it.each([
    ['a script', 'javascript:go()'],
    ['a script after a space', ' javascript:go()'],
    ['a script in capital letters', 'JavaScript:go()'],
    ['a script with a line break', 'java&#10;script:go()'],
    ['a page in the address', 'data:text/html,go'],
  ])('does not hold a media whose file is %s', async (_name, address) => {
    const cell =
      `Boat <video src="${address}" controls="true">Ask</video>` +
      `<audio controls="true"><source src="${address}" /> a guide</audio>`;
    expect(await saveCell(table(cell), 'Ending')).toBe('Boat Ask a guide');
    const other = (file: string, attribute: string) =>
      `Boat <${video} data-video-id="a"${attribute}>${file}Ask</video>`;
    expect(
      await saveCell(
        table(
          other(
            `<source src="${address}" /><track src="${address}" />`,
            ` poster="${address}" SRC="${address}"`,
          ),
        ),
        'Ending',
      ),
    ).toBe(other('', ''));
  });

  it('keeps the words of a media without a file', async () => {
    expect(
      await saveCell(
        table('Boat <video controls="true">Ask a guide</video>'),
        'Ending',
      ),
    ).toBe('Boat Ask a guide');
  });
});

const settings =
  'loop="" preload="none" poster="./Assets/lake.png" data-caption-src="./Assets/lake.vtt"';

describe('The path and the settings of a media stay after Undo and Redo', () => {
  const elements: [string, string][] = [
    ['video', `<${video} data-video-id="a" width="50%" ${settings}></video>`],
    ['audio', `<${audio} data-audio-id="a" loop="" preload="none"></audio>`],
  ];
  const blocks: [string, (content: string) => string][] = [
    ['a tip', (content) => `:::tip\n${content}\n:::`],
    [
      'a step',
      (content) =>
        `::::steps\n:::stepContent{title="One"}\n${content}\n:::\n::::`,
    ],
  ];

  it.each(
    elements.flatMap(([name, element]) =>
      places.map(
        ([place, table]) => [name, place, table(`Boat ${element}`)] as const,
      ),
    ),
  )('for %s in %s', async (name, _place, block) => {
    const slide = await openSlide(block);
    await slide.type('Boat');
    const cell = readCell(slide.save());
    await slide.undoAndRedo();
    await slide.type('Boat');
    expect(cell).toContain(`<${name} src="./Assets/lake.`);
    expect(readCell(slide.save())).toBe(cell.replace('Boat !', 'Boat !!'));
  });

  it.each(
    elements.flatMap(([name, element]) =>
      blocks.map(
        ([place, block]) => [name, place, block(`Boat ${element}`)] as const,
      ),
    ),
  )('for %s in the text of %s', async (name, _place, block) => {
    const slide = await openSlide(block);
    await slide.type('Boat');
    const saved = slide.save();
    await slide.undoAndRedo();
    await slide.type('Boat');
    expect(saved).toContain(`<${name} src="./Assets/lake.`);
    expect(slide.save()).toBe(saved.replace('Boat !', 'Boat !!'));
  });
});

/** One cell for each kind of content, in the form that the editor writes. */
const contents = {
  words: 'Boat <strong>Big </strong>words<br /><em>two</em> <del>old</del>',
  effect: ':fx[<strong>Big </strong>words]{type=highlight}',
  span: '<span class="k" style="font-size: 20px"><span style="color: red">big</span></span>',
  key: '<kbd lang="en"><span style="color: red">key</span></kbd>',
  link:
    '<a href="https://example.com/lake" target="_blank" rel="noopener" class="k">Lake</a> ' +
    '<a href="./guide.md" title="Guide">the <strong>guide</strong></a>',
  picture:
    '<img src="./Assets/lake.png" alt="Lake" width="50%" id="p" style="float: left" />',
  video: `<${video} data-video-id="a" loop></video>${media[4][1]}`,
  audio: `<${audio} data-audio-id="a" data-caption-text="Read me" data-caption-src="./lake.vtt"></audio>`,
  code: '<code>a  &#x3C; b</code>',
};

it('keeps each byte of a table when a text outside of it changes', async () => {
  const rows = Object.entries(contents)
    .map(([name, cell]) => `<tr><td>${name}</td><td>${cell}</td></tr>`)
    .join('');
  const table =
    '<table class="rc5-table"><thead><tr><th>Kind</th><th>Content</th></tr></thead>' +
    `<tbody>${rows}</tbody></table>`;
  const slide = await openSlide(table);
  await slide.type('Ending');
  expect(slide.save()).toBe(`Opening\n\n${table}\n\nEnding!`);
});

describe.each(places)('The styles in %s', (_place, table) => {
  it.each([
    ['a span', `Boat ${contents.span}`],
    ['a key', `Boat ${contents.key}`],
    ['the cell', '<span style="color: red">big</span>'],
  ])('stay in %s when another part changes', async (_name, cell) => {
    expect(await saveCell(table(cell), 'Ending')).toBe(cell);
  });
});

it('reads a media on lines of its own into the one line of a cell', async () => {
  const cell = [
    '',
    'Boat',
    '',
    '<video controls="true" data-video-id="a">',
    `  ${source}`,
    '',
    `  ${track}Ask *a guide*`,
    '</video>',
    '',
    '',
  ].join('\n');
  const table = `<table class="rc5-table">\n<tbody>\n<tr>\n<th>Lake</th>\n</tr>\n<tr>\n<td>\n${cell}</td>\n</tr>\n</tbody>\n</table>`;
  expect(await saveCell(table, 'Ending')).toBe(
    `Boat<video controls="true" data-video-id="a">${source}${track}Ask <em>a guide</em></video>`,
  );
});

it.each(['Ending', 'Boat'])(
  'writes a hard break in a cell on one line when %s changes',
  async (words) => {
    const lines = (end: string) =>
      `Boat <${video} data-video-id="a">One${end}two</video>`;
    expect(await saveCell(htmlTable(lines('  \n')), words)).toBe(
      lines('<br />').replace('Boat ', words === 'Boat' ? 'Boat !' : 'Boat '),
    );
  },
);

it.each(places)(
  'writes nothing for a visit without an edit to a cell of %s',
  async (_place, table) => {
    const slide = await openSlide(
      table(`Boat ${media[0][1]}${media[3][1]}${media[4][1]}`),
    );
    const opened = slide.save();
    await slide.visit('Boat');
    expect(slide.save()).toBe(opened);
    expect(slide.container.querySelectorAll('td video')).toHaveLength(2);
  },
);

it('gives a media without an id none while the slide is only open', async () => {
  const cell = `Boat <${video}></video><${audio}>Ask a guide</audio>`;
  const slide = await openSlide(htmlTable(cell));
  expect(readCell(slide.save())).toBe(cell);
});

/** Reads the attributes of each element as a browser does. */
const readAttributes = (html: string, elements: string) =>
  Array.from(
    new DOMParser()
      .parseFromString(html, 'text/html')
      .querySelectorAll(elements),
    (element) =>
      Array.from(element.attributes, ({ name, value }) => [name, value]),
  );

describe.each(places)('A link in a cell of %s', (_place, table) => {
  const link =
    '<a href="https://example.com/?a=1&amp;amp;b&amp;c=2" title="A &amp;copy;" target="_blank" rel="noopener">';

  it.each(['Ending', 'Boat'])(
    'keeps an ampersand in its attributes each time that %s changes',
    async (words) => {
      const cell = `Boat ${link}guide</a>`;
      const slide = await openSlide(table(cell));
      for (let edits = 0; edits < 3; edits++) {
        await slide.type(words);
        expect(readAttributes(slide.save(), 'td a')).toEqual(
          readAttributes(cell, 'a'),
        );
      }
      const saved = slide.save();
      await close();
      const again = await openSlide(saved);
      await again.type(words);
      expect(readAttributes(again.save(), 'td a')).toEqual(
        readAttributes(cell, 'a'),
      );
    },
  );

  it.each(['', 'Ask'])(
    'keeps an ampersand in a media inside it with the words "%s"',
    async (words) => {
      const cell =
        `Boat ${link}guide <${video} data-video-id="a" title="A &amp;amp;copy;">` +
        `${words && `<source src="./a&amp;amp;amp;b.mp4" />${words}`}</video></a>`;
      const saved = await saveCell(table(cell), 'Boat');
      for (const elements of ['a', 'video', 'source']) {
        expect(readAttributes(saved, elements)).toEqual(
          readAttributes(cell, elements),
        );
      }
      await close();
      const slide = await openSlide(table(cell));
      await slide.setTitle('guide', 'B &amp;copy;');
      expect(readAttributes(slide.save(), 'td video')[0]).toContainEqual([
        'title',
        'B &amp;copy;',
      ]);
    },
  );
});

const events = ['onclick', 'onClick', 'ONERROR'];
const picture = (attribute: string) =>
  `<img src="./lake.png" alt="Lake" id="p"${attribute} style="float: left" />`;

describe.each(places)('A picture in a cell of %s', (_place, table) => {
  it.each(
    events.flatMap((name) => ['Ending', 'Boat'].map((words) => [name, words])),
  )('is written without %s when %s changes', async (name, words) => {
    const cell = (attribute: string) =>
      `${picture(attribute)}<a href="./guide.md" target="_blank">${picture(attribute)}</a>`;
    const saved = await saveCell(
      table(`Boat ${cell(` ${name}="go()"`)}`),
      words,
    );
    expect(readAttributes(saved, 'img')).toEqual(
      readAttributes(cell(''), 'img').map((attributes) =>
        expect.arrayContaining(attributes),
      ),
    );
    expect(saved).not.toMatch(/\son/i);
  });
});

describe('A media at the top of a slide', () => {
  const elements: [string, (attribute: string) => string][] = [
    ['a picture', picture],
    ['a video', (on) => `<${video} data-video-id="a"${on}></video>`],
    ['an audio', (on) => `<${audio} data-audio-id="a"${on}></audio>`],
    [
      'a video with files and words',
      (on) =>
        `<video controls="true" data-video-id="a"${on}><source src="./lake.webm"${on} />` +
        `<track src="./lake.vtt"${on} />Ask ${picture(on)}</video>`,
    ],
    [
      'an audio with a file and words',
      (on) =>
        `<audio controls="true" data-audio-id="a"${on}><source src="./lake.mp3"${on} />Ask</audio>`,
    ],
  ];
  const blocks: [string, (content: string) => string, string][] = [
    ['beside words', (content) => `Boat ${content}`, 'Ending'],
    ['alone', (content) => content, 'Ending'],
    [
      'in the text of a tip',
      (content) => `:::tip\nBoat ${content}\n:::`,
      'Boat',
    ],
  ];

  it.each(
    elements.flatMap(([kind, element]) =>
      blocks.flatMap(([place, block, words]) =>
        events.map((name) => ({ kind, element, place, block, words, name })),
      ),
    ),
  )(
    'writes $kind $place without $name and keeps the rest',
    async ({ element, block, words, name }) => {
      const save = async (attribute: string) => {
        const slide = await openSlide(block(element(attribute)));
        await slide.type(words);
        const saved = slide.save();
        await close();
        return saved;
      };
      const saved = await save(` ${name}="go()"`);
      expect(saved).toBe(await save(''));
      expect(saved).toContain('./');
    },
  );
});

describe('line breaks in attributes', () => {
  const value = 'One&#10;&#10;two&#13;three&#9;four&#13;&#10;five';
  const withTitle = (title: string, id = 'a') =>
    `<${video} data-video-id="${id}" title="${title}">Ask</video>`;
  const movie = withTitle(value);
  const style = 'Boat <span style="color: red;\nfont-size: 20px">Lake</span>';
  const link =
    'Boat <a href="./map" title="North\nPier" target="_blank">Map</a>';
  const tab = withTitle('North\tPier');
  const starts = [
    '&#13;&#13;two',
    '&#10; two',
    '&#10;&#9;two',
    '&#10;# Heading',
    '&#10;> Quote',
    '&#10;===',
    '&#10;___',
    '&#10;<span>',
    '&#10;```',
    '&#10;~~~',
    '&#10;| Cell |',
    '&#10;:::',
    '&#10;$$',
    '&#10;- item',
    '&#10;+ item',
    '&#10;* item',
    '&#10;---',
    '&#10;***',
    '&#10;-',
    '&#10;1. item',
    '&#10;2) item',
  ];
  it.each([
    ['a multiline style', style],
    ['a multiline style in a tip', `:::tip\n${style}\n:::`],
    ['a multiline link title', link],
    ['a multiline link title in a tip', `:::tip\n${link}\n:::`],
    ['a tab', tab],
    ['a tab in a tip', `:::tip\n${tab}\n:::`],
    [
      'a single line break in a cell beside a tab',
      htmlTable(tab + withTitle('North&#10;Pier', 'b')),
    ],
    ...starts.map((start) => [
      `a block starting with ${start} beside a multiline link in a tip`,
      `:::tip\n${link} ${withTitle('One' + start)}\n:::`,
    ]),
    ['a video', movie],
    ['a video in a tip', `:::tip\n${movie}\n:::`],
    ['a video in a cell', htmlTable(movie)],
    ['a picture', `Boat <img alt="${value}" id="n" src="./lake.jpg" />`],
    ['a link', `Boat <a href="./map" title="${value}" target="_blank">Map</a>`],
    [
      'an audio',
      `<${audio} data-audio-id="a" data-caption-text="${value}"></audio>`,
    ],
  ])('keeps the attributes of %s across two saves', async (_name, block) => {
    let saved = block;
    for (let count = 0; count < 2; count++) {
      const slide = await openSlide(saved);
      await slide.type('Ending');
      const file = slide.save();
      expect(file).toBe(`Opening\n\n${block}\n\nEnding!`);
      saved = file.slice('Opening\n\n'.length, -'\n\nEnding!'.length);
      await close();
    }
  });

  it('can open a title entered in the form again', async () => {
    const slide = await openSlide(
      `Boat <${video} data-video-id="a">Ask</video>`,
    );
    await slide.setTitle('Boat', 'One\n\ntwo\rthree\tfour\r\nfive');
    expect(slide.save()).toBe(`Opening\n\nBoat ${movie}\n\nEnding`);
    await close();
    const next = await openSlide(`Boat ${movie}`);
    await next.type('Ending');
    expect(next.save()).toBe(`Opening\n\nBoat ${movie}\n\nEnding!`);
  });
});
