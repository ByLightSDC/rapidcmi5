import { setImmediate } from 'timers';
import { execFileSync } from 'child_process';
import { isInaccessible } from '@testing-library/react';
import type * as Editor from '@mdxeditor/editor';
import type * as Lexical from 'lexical';
import type * as React from 'react';
import type * as ReactDom from 'react-dom/client';

type Bundle = Pick<typeof Editor, 'NESTED_EDITOR_UPDATED_COMMAND'> &
  Pick<
    typeof Lexical,
    | '$getRoot'
    | '$createTextNode'
    | '$isElementNode'
    | 'getNearestEditorFromDOMNode'
  > &
  Pick<typeof React, 'act' | 'createRef'> &
  Pick<typeof ReactDom, 'createRoot'> & {
    slide: (
      ref: React.RefObject<Editor.MDXEditorMethods>,
    ) => React.ReactElement;
  };

// Jest substitutes the editor, so bundle the browser modules together outside jsdom.
function loadEditor(): Bundle {
  const options = {
    stdin: {
      contents: `
        import { MDXEditor, directivesPlugin, linkPlugin } from '@mdxeditor/editor';
        import { ThemeProvider } from '@mui/material/styles';
        import * as ui from '@rapid-cmi5/ui';
        import { ErrorBoundary } from '../design-tools/rapidcmi5_mdx/editors/ErrorBoundary';
        import { audioPlugin } from '../design-tools/rapidcmi5_mdx/plugins/audio';
        import { imagePlugin } from '../design-tools/rapidcmi5_mdx/plugins/image';
        import { videoPlugin } from '../design-tools/rapidcmi5_mdx/plugins/video';
        export { NESTED_EDITOR_UPDATED_COMMAND } from '@mdxeditor/editor';
        export { $getRoot, $createTextNode, $isElementNode, getNearestEditorFromDOMNode } from 'lexical';
        export { act, createRef } from 'react';
        export { createRoot } from 'react-dom/client';

        // The slide editor also finds a lesson file by the start of its path.
        const preview = async (source) => source.startsWith('./') ? source.slice(2) : source;
        export function slide(ref) {
          return <ThemeProvider theme={ui.lightTheme}>
            <ErrorBoundary>
              <MDXEditor ref={ref} markdown="Ready" plugins={[
                directivesPlugin({ directiveDescriptors: [ui.AdmonitionDirectiveDescriptor] }),
                imagePlugin({ imagePreviewHandler: preview }),
                videoPlugin({ videoPreviewHandler: preview }),
                audioPlugin({ audioPreviewHandler: preview }),
                ui.htmlPlugin(), linkPlugin(), ui.rc5TablePlugin(),
              ]} />
            </ErrorBoundary>
          </ThemeProvider>;
        }
      `,
      loader: 'jsx',
      resolveDir: __dirname,
    },
    bundle: true,
    format: 'iife',
    globalName: 'installedEditor',
    platform: 'browser',
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"test"', global: 'globalThis' },
    loader: { '.svg': 'dataurl', '.png': 'dataurl', '.ttf': 'empty' },
    external: ['crypto', 'fs', 'os', 'path', 'stream', 'util'],
    outfile: 'editor.js',
    write: false,
  };
  const code = execFileSync(
    process.execPath,
    [
      '-e',
      `
    const result = require('esbuild').buildSync(${JSON.stringify(options)});
    process.stdout.write(result.outputFiles.find(file => file.path.endsWith('.js')).text);
  `,
    ],
    { cwd: __dirname, encoding: 'utf8', maxBuffer: 2 ** 28 },
  );
  const script = document.createElement('script');
  let loaded: Bundle | undefined;
  Object.assign(script, {
    require,
    ready: (modules: Bundle) => {
      loaded = modules;
    },
  });
  script.textContent = `((require) => {
    ${code}
    document.currentScript.ready(installedEditor);
  })(document.currentScript.require);`;
  try {
    document.head.appendChild(script);
    if (!loaded) throw new Error('The editor bundle did not load');
    return loaded;
  } finally {
    script.remove();
  }
}

// React uses a message channel to flush work after each interaction in the browser.
class TaskChannel {
  port1 = { onmessage: () => undefined };
  port2 = { postMessage: () => setImmediate(() => this.port1.onmessage()) };
}

// A video shows its player once an image of it has loaded or failed, which jsdom never reports.
const BrowserImage = window.Image;
function FailingImage() {
  const image = new BrowserImage();
  setImmediate(() => image.dispatchEvent(new Event('error')));
  return image;
}

let editor: Bundle;
beforeAll(() => {
  Object.assign(window, {
    ResizeObserver: IntersectionObserver,
    Image: FailingImage,
    // The transcript panel downloads the caption file that the audio names.
    fetch: async () => ({ ok: true, text: async () => 'Lake' }),
  });
  document.queryCommandSupported = () => false;
  editor = loadEditor();
  Object.assign(window, {
    MessageChannel: TaskChannel,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
}, 60000);

const frame = (block: string) => `Opening\n\n${block}\n\nEnding`;
const editable = '[contenteditable=true]';
const tipBody = '[aria-label="Admonition Content"]';
const firstCell = `th ${editable}`;

function lexicalEditor(element: Element | null) {
  const instance = element && editor.getNearestEditorFromDOMNode(element);
  if (!instance) throw new Error('Missing slide editor');
  return instance;
}

/** Reads the words that the author can see in one place of the slide. */
function visibleText(place: Element) {
  const words: string[] = [];
  const walker = document.createTreeWalker(place, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const { parentElement, textContent } = walker.currentNode;
    if (parentElement && !isInaccessible(parentElement))
      words.push(textContent ?? '');
  }
  return words.join(' ').replace(/\s+/g, ' ').trim();
}

const canPlay = (media: Element) =>
  media.matches('[src], [controls]') || !!media.querySelector('source[src]');

interface Options {
  /** Where the unreadable part sits when it is not the whole block. */
  within?: string;
  /** The error that takes the slide out of the editor today. */
  error?: string;
}

/** Opens a slide around the block, adds "!" at its end and reads the result. */
async function editAround(block: string, options: Options = {}) {
  const container = document.body.appendChild(document.createElement('div'));
  const root = editor.createRoot(container);
  const ref = editor.createRef<Editor.MDXEditorMethods>();
  const unexpected: string[] = [];
  const checkError = ({ error }: ErrorEvent) => {
    const message = String(error);
    if (message !== options.error) unexpected.push(message);
  };
  window.addEventListener('error', checkError);
  try {
    await editor.act(async () => root.render(editor.slide(ref)));
    expect(container.textContent).toBe('Ready');
    await editor.act(async () => ref.current?.setMarkdown(frame(block)));
    // A crash removes the editor, so there is nothing left to edit.
    if (ref.current) {
      // Leaving a nested editor commits its draft before the surrounding paragraph changes.
      await editor.act(async () => {
        container
          .querySelectorAll(`${editable} ${editable}`)
          .forEach((nested) => {
            lexicalEditor(nested).dispatchCommand(
              editor.NESTED_EDITOR_UPDATED_COMMAND,
              undefined,
            );
          });
      });
    }
    if (ref.current) {
      const lexical = lexicalEditor(container.querySelector(editable));
      await editor.act(async () => {
        lexical.update(
          () => {
            const last = editor.$getRoot().getLastChild();
            if (!editor.$isElementNode(last))
              throw new Error('Missing paragraph');
            last.append(editor.$createTextNode('!'));
          },
          { discrete: true },
        );
      });
    }
    expect(container.textContent).toMatch(/Ending!$|^Editor failed to load$/);
    // A player that is still loading would look like a block without one.
    expect(container.textContent).not.toContain('Loading video');
    const body = container.querySelector('[data-lexical-editor=true]');
    // The block is the only thing between the first and the last paragraph.
    const shown = Array.from(body?.children ?? []).slice(1, -1);
    const { within } = options;
    const places = within
      ? shown.flatMap((item) => item.querySelector(within) ?? [])
      : shown;
    const media = shown.flatMap((item) =>
      Array.from(item.querySelectorAll('audio, video')),
    );
    return {
      text: body?.textContent ?? '',
      message: places.map(visibleText).join(' '),
      plays: media.some(canPlay),
      saved: ref.current?.getMarkdown(),
    };
  } finally {
    await editor.act(async () => root.unmount());
    container.remove();
    window.removeEventListener('error', checkError);
    expect(unexpected).toEqual([]);
  }
}

const tip = (video: string) => `:::tip\n${video}\n\nLake\n:::`;
const table = (cell: string) =>
  `<table class="rc5-table"><thead><tr><th>North ${cell} south</th><th>Plain</th></tr></thead></table>`;
const picture = '<img alt="Map" id="lake" src="./map.png" />';
const video =
  '<video src="./lake.mp4" controls="true" data-video-id="lake"></video>';
const audio =
  '<audio src="./lake.mp3" controls="true" data-audio-id="lake"></audio>';
const withCaption = (media: string, caption: string) =>
  media.replace('></', ` ${caption}></`);

const around = /^Opening[\s\S]*Ending!$/;
const aroundLine = /^Opening[\s\S]*Lake[\s\S]*Ending!$/;
const aroundCells =
  /^Opening[\s\S]*North[\s\S]*south[\s\S]*Plain[\s\S]*Ending!$/;
const aroundAudio = /^Opening[\s\S]*Before[\s\S]*after[\s\S]*Ending!$/;
const aroundTranscript = /^Opening[\s\S]*Show transcript[\s\S]*Ending!$/;

const blockNames = [
  'activity',
  'audio',
  'image',
  'link',
  'picture',
  'quiz',
  'scenario',
  'table',
  'tip',
  'video',
];
/** Matches a message with the repair action that does not name another kind of block. */
const repairHelp = (names: string[]) => {
  const others = blockNames.filter((name) => !names.includes(name)).join('|');
  return new RegExp(
    `^(?!.*\\b(?:${others})s?\\b)(?=.*\\bedit markdown\\b)(?=.*\\brepair\\b)`,
    'i',
  );
};

it.each([
  { name: 'a video', block: video, shown: around, message: '', plays: true },
  {
    name: 'a video in a tip',
    block: tip(video),
    within: tipBody,
    shown: aroundLine,
    message: 'Lake',
    plays: true,
  },
  {
    name: 'a picture in a table cell',
    block: table(picture),
    within: firstCell,
    shown: aroundCells,
    message: 'North south',
    plays: false,
  },
  {
    name: 'audio in a sentence',
    block: `Before ${audio} after`,
    shown: aroundAudio,
    message: 'Before after',
    plays: true,
  },
  {
    name: 'a video with captions',
    block: withCaption(video, 'data-caption-src="./lake.vtt"'),
    shown: around,
    message: '',
    plays: true,
  },
  {
    name: 'audio with a transcript file',
    block: withCaption(audio, 'data-caption-src="./lake.vtt"'),
    shown: aroundTranscript,
    message: 'Show transcript',
    plays: true,
  },
  {
    name: 'audio with a written transcript',
    block: withCaption(audio, 'data-caption-text="Lake"'),
    shown: aroundTranscript,
    message: 'Show transcript',
    plays: true,
  },
  {
    name: 'a picture',
    block: picture,
    shown: around,
    message: '',
    plays: false,
  },
  {
    name: 'a linked picture',
    block: `<a href="https://example.com" target="_blank">${picture}</a>`,
    shown: around,
    message: '',
    plays: false,
  },
])(
  'keeps $name through an edit after it',
  async ({ block, within, shown, message, plays }) => {
    const slide = await editAround(block, { within });
    expect(slide.text).toMatch(shown);
    expect(slide.saved).toBe(frame(block) + '!');
    expect(slide.message).toBe(message);
    expect(slide.plays).toBe(plays);
  },
);

const unreadableCaptions = [
  {
    name: 'a video with an expression as its captions',
    block: '<video src="./lake.mp4" data-caption-src={captions} />',
    shown: around,
    names: ['video'],
    error: 'TypeError: source?.startsWith is not a function',
  },
  {
    name: 'audio with an expression as its transcript file',
    block: '<audio src="./lake.mp3" data-caption-src={captions} />',
    shown: around,
    names: ['audio'],
    error: 'TypeError: captionSrc.startsWith is not a function',
  },
];

const unreadableTranscript =
  '<audio src="./lake.mp3" data-caption-text={words} />';

type Slide = Awaited<ReturnType<typeof editAround>>;

// Each of these takes the whole slide out of the editor.
describe.each([
  {
    name: 'a video with an expression as its source',
    block: '<video src={clip} />',
    shown: around,
    names: ['video'],
    error: 'TypeError: src.startsWith is not a function',
  },
  {
    name: 'audio in a sentence with an expression as its source',
    block: 'Before <audio src={song}>Fallback words</audio> after',
    shown: aroundAudio,
    names: ['audio'],
    error: 'TypeError: src.startsWith is not a function',
  },
  ...unreadableCaptions,
  {
    name: 'a table without rows',
    block: '<table></table>',
    shown: around,
    names: ['table'],
    error:
      "TypeError: Cannot read properties of undefined (reading 'children')",
  },
])('$name', ({ block, shown, names, error }) => {
  let slide: Slide;
  beforeAll(async () => {
    slide = await editAround(block, { error });
  });
  // The author can no longer see or edit the text around the block.
  it.failing('leaves the surrounding text in the editor', () => {
    expect(slide.text).toMatch(shown);
  });
  // The author cannot save an edit of the slide together with the original block.
  it.failing('keeps the exact source of the block', () => {
    expect(slide.saved).toBe(frame(block) + '!');
  });
  // The author is not told which block is broken or how to repair it.
  it.failing('shows repair instructions in place of the block', () => {
    expect(slide.message).toMatch(repairHelp(names));
  });
});

// The slide opens with each of these, but leaving the block and editing after it damages it.
describe.each([
  {
    name: 'a video in a tip with an expression as its source',
    block: tip('<video src={clip} />'),
    within: tipBody,
    shown: aroundLine,
    names: ['video'],
    error: 'TypeError: src.startsWith is not a function',
  },
  {
    name: 'a video in a table cell with an expression as its source',
    block: table('<video src={clip} />'),
    within: firstCell,
    shown: aroundCells,
    names: ['video'],
    // A cell drops every video today. Once it keeps them, this one also crashes.
    error: 'TypeError: src.startsWith is not a function',
  },
  {
    name: 'audio with an expression as its written transcript',
    block: unreadableTranscript,
    shown: around,
    names: ['audio'],
  },
  {
    name: 'a table with an empty row',
    block: '<table><tbody><tr></tr></tbody></table>',
    shown: around,
    names: ['table'],
  },
  {
    name: 'a picture with an expression as its source',
    block: '<img src={picture} alt="Map" />',
    shown: around,
    names: ['picture', 'image'],
  },
  {
    name: 'a linked picture with an expression as its source',
    block: '<a href="https://example.com"><img src={picture} alt="Map" /></a>',
    shown: around,
    names: ['picture', 'image', 'link'],
  },
  {
    name: 'a picture with an expression as its link',
    block: '<a href={target}><img src="./map.png" alt="Map" /></a>',
    shown: around,
    names: ['picture', 'image', 'link'],
  },
])('$name', ({ block, within, shown, names, error }) => {
  let slide: Slide;
  beforeAll(async () => {
    slide = await editAround(block, { within, error });
  });
  it('leaves the surrounding text in the editor', () => {
    expect(slide.text).toMatch(shown);
  });
  // Saving the edit rewrites or drops the part that the editor cannot read.
  it.failing('keeps the exact source of the block', () => {
    expect(slide.saved).toBe(frame(block) + '!');
  });
  // The author is not told which block is broken or how to repair it.
  it.failing('shows repair instructions in place of the block', () => {
    expect(slide.message).toMatch(repairHelp(names));
  });
});

// The slide cannot open with these today, so the check guards a repair that stops halfway.
it.each(unreadableCaptions)('does not play $name', async ({ block, error }) => {
  expect((await editAround(block, { error })).plays).toBe(false);
});

describe('playing audio with an expression as its written transcript', () => {
  let slide: Slide;
  beforeAll(async () => {
    slide = await editAround(unreadableTranscript);
  });
  // The player hides from the author that the transcript cannot be read.
  it.failing('leaves the unreadable block without a player', () => {
    expect(slide.plays).toBe(false);
  });
});
