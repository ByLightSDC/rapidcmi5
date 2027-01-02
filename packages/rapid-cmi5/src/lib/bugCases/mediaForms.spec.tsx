import { fireEvent, screen } from '@testing-library/dom';
import {
  addBrowserGaps,
  loadEditor,
  realTimeout,
} from './editorBundle.spec.helper';
import type * as EditorModule from '@mdxeditor/editor';
import type * as React from 'react';
import type * as ReactDom from 'react-dom/client';

type Editor = Pick<typeof React, 'act' | 'createRef'> &
  Pick<typeof ReactDom, 'createRoot'> & {
    slide: (
      ref: React.RefObject<EditorModule.MDXEditorMethods>,
    ) => React.ReactElement;
  };

const entry = `
import { createElement } from 'react';
import { MDXEditor, realmPlugin } from '@mdxeditor/editor';
import { ThemeProvider } from '@mui/material/styles';
import { editorInPlayback$, htmlPlugin, lightTheme } from '@rapid-cmi5/ui';
import { audioPlugin } from '../design-tools/rapidcmi5_mdx/plugins/audio';
import { imagePlugin } from '../design-tools/rapidcmi5_mdx/plugins/image';
import { videoPlugin } from '../design-tools/rapidcmi5_mdx/plugins/video';
export { act, createRef } from 'react';
export { createRoot } from 'react-dom/client';
const preview = async (source) => source;
const authoring = realmPlugin({ init: (realm) => realm.pub(editorInPlayback$, false) });
export const slide = (ref) =>
  createElement(ThemeProvider, { theme: lightTheme },
    createElement(MDXEditor, {
      ref,
      markdown: '',
      plugins: [
        authoring(),
        imagePlugin({ imagePreviewHandler: preview }),
        videoPlugin({ videoPreviewHandler: preview }),
        audioPlugin({ audioPreviewHandler: preview }),
        htmlPlugin(),
      ],
    }),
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
        // A browser reports an error for a picture without an address.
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

const buttons = {
  img: ['edit', 'Apply'],
  video: ['Edit Video Settings', 'Apply'],
  audio: ['Edit Audio Settings', 'Apply'],
  palette: ['edit styles', 'Apply'],
};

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
    act(() => new Promise<void>((resolve) => realTimeout(resolve, 30)));
  await act(async () => root.render(editor.slide(ref)));
  await act(async () =>
    ref.current?.setMarkdown(`Opening\n\n${block}\n\nEnding`),
  );
  await wait();

  const field = (name: string) => {
    const input = document.querySelector<HTMLInputElement>(
      `[role=dialog] input[name="${name}"]`,
    );
    if (!input) throw new Error(`The form has no field ${name}`);
    return input;
  };
  const press = async (name: string) => {
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name }));
    });
    await wait();
  };
  return {
    field,
    open: async (form: keyof typeof buttons) => {
      const media = container.querySelector(form === 'palette' ? 'img' : form);
      if (!media) throw new Error('The slide shows no media');
      await act(async () => {
        fireEvent.mouseOver(media);
        fireEvent.click(media);
      });
      await wait();
      await press(buttons[form][0]);
    },
    fill: async (name: string, value: string) => {
      await act(async () => {
        fireEvent.change(field(name), { target: { value } });
      });
    },
    /** Enters a file name in a list that also accepts other addresses. */
    choose: async (name: string, value: string) => {
      await act(async () => {
        fireEvent.change(field(name), { target: { value } });
      });
      await act(async () => {
        fireEvent.keyDown(field(name), { key: 'Enter', code: 'Enter' });
      });
    },
    apply: async (form: keyof typeof buttons) => {
      await press(buttons[form][1]);
      const text = ref.current?.getMarkdown() ?? '';
      return text.replace('Opening\n\n', '').replace('\n\nEnding', '');
    },
  };
}

const source = (kind: string, folder: string, type: string) =>
  `  <source src="./Assets/${folder}/clip.${type}" type="${kind}/${type}" />`;
const track = (folder: string, name = 'clip') =>
  `  <track kind="captions" src="./Assets/${folder}/${name}.vtt" srclang="en" label="English" />`;
const words = '  Read the [notes](./notes.md) instead.';

describe.each([
  ['video', 'Videos', 'webm', 'caption-src'],
  ['audio', 'Audio', 'ogg', 'audio-caption'],
] as const)('the form of a %s', (name, folder, type, captions) => {
  const id = `data-${name}-id="tour"`;
  const inside = (start: string, ...lines: string[]) =>
    `<${name} ${start}>\n${lines.join('\n\n')}\n</${name}>`;

  it('leaves autoplay off while editing', async () => {
    await openSlide(
      `<${name} src="./Assets/${folder}/clip.${type}" controls="true" ${id} autoplay="true" muted="true"></${name}>`,
    );
    const media = document.querySelector<HTMLMediaElement>(name);
    expect(media?.autoplay).toBe(false);
    expect(media?.muted).toBe(false);
  });

  it('changes only the style in one with words, files and captions', async () => {
    const lines = [
      source(name, folder, type),
      source(name, folder, 'mp4'),
      track(folder),
      words,
    ];
    const slide = await openSlide(inside(`controls="true" ${id}`, ...lines));
    await slide.open(name);
    await slide.fill(`${name}-styles`, 'width: 40%');
    expect(await slide.apply(name)).toBe(
      inside(`controls="true" ${id} style="width: 40%"`, ...lines),
    );
  });

  it('changes only its own style when a span inside has one too', async () => {
    const written = (style: string) =>
      `<${name} src="./Assets/${folder}/clip.${type}" controls="true" ${id} style="${style}"><span style="display: none; width: 1px">Words</span></${name}>`;
    const slide = await openSlide(written('width: 40%'));
    await slide.open(name);
    await slide.fill(`${name}-styles`, 'width: 50%');
    expect(await slide.apply(name)).toBe(written('width: 50%'));
  });

  it('replaces every file, and keeps the captions and the words', async () => {
    const slide = await openSlide(
      inside(
        `controls="true" ${id}`,
        source(name, folder, type),
        source(name, folder, 'mp4'),
        track(folder),
        words,
      ),
    );
    await slide.open(name);
    await slide.choose(name, `new.${type}`);
    expect(await slide.apply(name)).toBe(
      inside(
        `src="./Assets/${folder}/new.${type}" controls="true" ${id} title="new"`,
        track(folder),
        words,
      ),
    );
  });

  it.each([
    ['another caption file', 'deep.vtt', [track('X', 'deep')]],
    ['no caption file', '', []],
  ])('writes %s in its track', async (_choice, chosen, tracks) => {
    const slide = await openSlide(
      inside(
        `controls="true" ${id}`,
        source(name, folder, type),
        track(folder),
        words,
      ),
    );
    await slide.open(name);
    await slide.choose(captions, chosen);
    expect(await slide.apply(name)).toBe(
      inside(
        `controls="true" ${id}`,
        source(name, folder, type),
        ...tracks.map((line) => line.replace('/X/', `/${folder}/`)),
        words,
      ),
    );
  });

  it('keeps what it does not show, and puts a new style in its place', async () => {
    const write = (style: string) =>
      `<${name} src="./Assets/${folder}/clip.${type}" controls="true" ${id} aria-label="Harbour"${style} preload="none"></${name}>`;
    const slide = await openSlide(write(' style="width: 100%"'));
    await slide.open(name);
    await slide.fill(`${name}-styles`, 'width: 40%');
    expect(await slide.apply(name)).toBe(write(' style="width: 40%"'));
    await slide.open(name);
    await slide.fill(`${name}-styles`, '');
    expect(await slide.apply(name)).toBe(write(''));
  });
});

const picture = (size: string, rest = '') =>
  `<img${size} alt="Harbour" id="harbour"${rest} src="./Assets/Images/harbour.png" />`;
const clip = (size: string) =>
  `<video src="./Assets/Videos/clip.webm" controls="true" data-video-id="tour"${size}></video>`;

describe.each([
  ['img', 'image', picture, 'alt-text', 'alt="Harbour"', 'alt="Pier"'],
  [
    'video',
    'video',
    clip,
    'video-styles',
    '></video>',
    ' style="Pier"></video>',
  ],
] as const)(
  'a percentage in the form of a %s',
  (form, field, write, other, before, after) => {
    const half = ' width="50%"';

    it('shows as a hint and stays when something else changes', async () => {
      const slide = await openSlide(write(half));
      await slide.open(form);
      expect(slide.field(`${field}-width`)).toMatchObject({
        value: '',
        placeholder: '50%',
      });
      await slide.fill(other, 'Pier');
      expect(await slide.apply(form)).toBe(write(half).replace(before, after));
    });

    it('gives way to a number that is entered', async () => {
      const slide = await openSlide(write(half));
      await slide.open(form);
      await slide.fill(`${field}-width`, '320');
      const saved = await slide.apply(form);
      expect(saved).toContain(' width="320"');
      expect(saved).not.toContain('50%');
    });
  },
);

it('shows the natural size of a picture, and writes it only when it is changed', async () => {
  const slide = await openSlide(picture(''));
  await slide.open('img');
  expect(slide.field('image-width')).toMatchObject({ value: '200' });
  await slide.fill('alt-text', 'Pier');
  expect(await slide.apply('img')).toBe(picture('').replace('Harbour', 'Pier'));
  await slide.open('img');
  await slide.fill('image-width', '100');
  expect(await slide.apply('img')).toBe(
    picture(' width="100" height="50"').replace('Harbour', 'Pier'),
  );
});

describe('the styles of a picture', () => {
  const styled = (style: string) =>
    picture('', style && ` data-text-align="center" style="${style}"`);
  const opacity = () => screen.getByRole('slider', { name: 'Opacity' });
  const setSlider = (name: string, value: string) =>
    editor.act(async () => {
      fireEvent.change(screen.getByRole('slider', { name }), {
        target: { value },
      });
    });

  it('are shown when they open, and stay when nothing changes', async () => {
    const own =
      'margin: 4px; opacity: 0.5; filter: drop-shadow(0 4px 8px rgba(0, 0, 0, 0.4)); border: 1px solid red';
    const slide = await openSlide(styled(own));
    await slide.open('palette');
    expect(opacity()).toMatchObject({ value: '0.5' });
    expect(await slide.apply('palette')).toBe(styled(own));
  });

  it('change only where the author changes them', async () => {
    const own =
      'margin: 4px; opacity: 0.5; filter: blur(2px); transform: rotate(4deg)';
    const slide = await openSlide(styled(own));
    await slide.open('palette');
    await setSlider('Opacity', '0.3');
    const saved = await slide.apply('palette');
    expect(saved).toMatch(/margin: 4px; opacity: 0\.3; /);
    expect(saved).toMatch(/filter: blur\(2px\); transform: rotate\(4deg\)/);
    expect(saved).toContain('data-text-align="center"');
  });

  it('leave the picture when the author clears them', async () => {
    const slide = await openSlide(styled('opacity: 0.5; '));
    await slide.open('palette');
    await setSlider('Opacity', '1');
    expect(await slide.apply('palette')).toBe(
      picture('', ' data-text-align="center"'),
    );
  });

  it('are read again after a change that was cancelled', async () => {
    const slide = await openSlide(styled('opacity: 0.5; '));
    await slide.open('palette');
    await setSlider('Opacity', '0.2');
    await editor.act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    });
    await new Promise((resolve) => realTimeout(resolve, 400));
    await slide.open('palette');
    expect(opacity()).toMatchObject({ value: '0.5' });
    expect(await slide.apply('palette')).toBe(styled('opacity: 0.5; '));
  });
});

it('keeps a tab in a new title when the picture form opens again', async () => {
  const slide = await openSlide(picture(''));
  await slide.open('img');
  await slide.fill('image-title', 'North\tPier');
  const saved = await slide.apply('img');
  expect(saved).toBe(
    picture('').replace('id="harbour"', 'title="North\tPier" id="harbour"'),
  );
  await close();
  const reopened = await openSlide(saved);
  await reopened.open('img');
  expect(reopened.field('image-title').value).toBe('North\tPier');
  expect(await reopened.apply('img')).toBe(saved);
});

it.each(['', ' src=""'])(
  'edits the title of a picture without a file in <img%s />',
  async (src) => {
    const block = `<img alt="Lake" title="Pier"${src} />`;
    const slide = await openSlide(block);
    await slide.open('img');
    await slide.fill('image-title', 'North');
    expect(await slide.apply('img')).toBe(block.replace('Pier', 'North'));
  },
);
