import {
  configure,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/dom';
import { execFileSync } from 'node:child_process';

// The real slide is drawn here, which takes seconds on a busy computer.
configure({ asyncUtilTimeout: 10_000 });
jest.setTimeout(40_000);

type Fixture = typeof import('./frameLessonFixture');

const lesson = {
  auName: 'Lakes',
  dirPath: 'lakes',
  slides: ['# Lakes\n\n## Depth\n\nText', '# Rivers\n\nText'].map(
    (content, index) => ({
      content,
      slideTitle: `Page ${index + 1}`,
      filepath: `${index}.md`,
    }),
  ),
};
const fetchLesson = async () => ({
  ok: true,
  text: async () =>
    JSON.stringify({
      courseTitle: 'Lakes',
      courseId: 'https://example.com/lakes',
      courseDescription: '',
      blocks: [],
    }),
  json: async () => lesson,
});

const isFixture = (value: object): value is Fixture =>
  'openFramedLesson' in value && 'openLesson' in value && 'bringLab' in value;

// The test setup substitutes the Markdown engine, so the real slide is bundled here,
// as in the playback tests.
function loadFixture(): Fixture {
  const options = {
    entryPoints: ['./frameLessonFixture.tsx'],
    bundle: true,
    minifyWhitespace: true,
    jsx: 'automatic',
    tsconfig: '../../../../../../tsconfig.base.json',
    format: 'cjs',
    platform: 'browser',
    define: { 'process.env.NODE_ENV': '"production"' },
    external: ['os'],
    loader: {
      '.png': 'empty',
      '.svg': 'empty',
      '.woff': 'empty',
      '.woff2': 'empty',
      '.ttf': 'empty',
    },
    outfile: 'lesson.js',
    write: false,
  };
  const script = `
    const result = require('esbuild').buildSync(${JSON.stringify(options)});
    process.stdout.write(result.outputFiles.find(file => file.path.endsWith('.js')).text);
  `;
  const code = execFileSync(process.execPath, ['-e', script], {
    cwd: __dirname,
    encoding: 'utf8',
    maxBuffer: 2 ** 28,
  });
  const bundle = { exports: {} };
  new Function('module', 'exports', 'fetch', code)(
    bundle,
    bundle.exports,
    fetchLesson,
  );
  if (!isFixture(bundle.exports)) throw new Error('The bundle is incomplete');
  return bundle.exports;
}

let fixture: Fixture;
let container: HTMLDivElement;
let close: (() => void) | undefined;

const kept = {
  getElementById: document.getElementById,
  support: document.queryCommandSupported,
  scrollTo: HTMLElement.prototype.scrollTo,
  ResizeObserver: window.ResizeObserver,
  url: window.location.href,
};

/** jsdom has no layout, so nothing here ever changes its size. */
class StillObserver {
  observe() {
    return undefined;
  }
  unobserve() {
    return undefined;
  }
  disconnect() {
    return undefined;
  }
}

beforeAll(() => {
  // The test setup of the player replaces this function.
  document.getElementById = (id) => document.querySelector(`[id="${id}"]`);
  document.queryCommandSupported = () => false;
  HTMLElement.prototype.scrollTo = () => undefined;
  window.ResizeObserver = StillObserver;
  window.history.replaceState(
    null,
    '',
    '?endpoint=test&fetch=test&actor=test&activityId=test&registration=test',
  );
  fixture = loadFixture();
}, 60000);

afterAll(() => {
  document.getElementById = kept.getElementById;
  document.queryCommandSupported = kept.support;
  HTMLElement.prototype.scrollTo = kept.scrollTo;
  window.ResizeObserver = kept.ResizeObserver;
  window.history.replaceState(null, '', kept.url);
});

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
});

afterEach(() => {
  close?.();
  close = undefined;
  container.remove();
});

const main = () => screen.getByRole('main');
const outline = async () => {
  const button = await screen.findByRole('button', { name: 'On this page' });
  expect(main().contains(button)).toBe(true);
  fireEvent.click(button);
  return screen.findByRole('navigation', { name: 'Table of Contents' });
};
const isFocused = (element: () => Element) =>
  waitFor(() => expect(document.activeElement).toBe(element()));
/** The slide takes the focus 150 ms after it is mounted. */
const afterFocusDelay = () => new Promise((done) => setTimeout(done, 300));

describe('the real slide', () => {
  it('keeps headings, navigation and focus inside the lesson beside an inert editor', async () => {
    const editor = document.createElement('section');
    editor.setAttribute('inert', '');
    editor.innerHTML =
      '<main id="main-content" tabindex="-1"><div id="page-contents-trigger"></div><h2 id="depth">Depth</h2><div data-contents-panel=""></div></main>';
    container.before(editor);
    const beforeScroll = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = () => undefined;
    try {
      close = fixture.openFramedLesson(container);
      const reader = within(container);
      const slide = await reader.findByRole('main');
      const depth = await reader.findByRole('heading', { name: 'Depth' });
      const twin = editor.querySelector('h2');
      if (!twin) throw new Error('Missing editor heading');
      twin.id = depth.id;
      await isFocused(() => slide);
      // The outline is drawn after the headings that it lists.
      fireEvent.click(
        await reader.findByRole('button', { name: 'On this page' }),
      );
      const list = await reader.findByRole('navigation', {
        name: 'Table of Contents',
      });
      fireEvent.click(within(list).getByText('Depth'));
      await isFocused(() => depth);
      fireEvent.click(reader.getByText('Skip to main content'));
      expect(document.activeElement).toBe(slide);
      expect(editor.querySelector('button, nav, h2[tabindex]')).toBeNull();
    } finally {
      HTMLElement.prototype.scrollIntoView = beforeScroll;
      editor.remove();
    }
  });

  it('keeps its outline and its controls without a frame', async () => {
    close = fixture.openLesson(container);

    expect(container.contains(await outline())).toBe(true);
    expect(container.contains(screen.getByRole('toolbar'))).toBe(true);
  });

  it('hands both to the frame, outside what scrolls', async () => {
    close = fixture.openFramedLesson(container);

    const list = await outline();
    const slide = screen.getByTestId('player-slide-content');
    const controls = screen.getByRole('toolbar', { name: 'Slide controls' });
    expect(slide.contains(main())).toBe(true);
    expect(slide.contains(list)).toBe(false);
    expect(slide.contains(controls)).toBe(false);
    expect(container.querySelectorAll('[data-contents-panel]')).toHaveLength(1);
  });

  it('leaves the focus in the list when a lab arrives', async () => {
    close = fixture.openFramedLesson(container);
    await screen.findByRole('main');
    await isFocused(main);
    const before = main();
    const row = screen.getByRole('button', { name: 'Page 2' });
    row.focus();

    fixture.bringLab();
    await waitFor(() => expect(main()).not.toBe(before));
    await afterFocusDelay();
    expect(document.activeElement).toBe(row);
  });

  it('takes the focus again when the lab removed what had it', async () => {
    close = fixture.openFramedLesson(container);
    await screen.findByRole('main');
    await isFocused(main);
    const before = main();
    screen.getByRole('button', { name: 'Next Slide' }).focus();

    fixture.bringLab();
    await waitFor(() => expect(main()).not.toBe(before));
    await isFocused(main);
  });

  it('takes the focus when the learner chooses another slide', async () => {
    close = fixture.openFramedLesson(container);
    await screen.findByRole('main');
    await isFocused(main);
    const row = screen.getByRole('button', { name: 'Page 2' });
    row.focus();
    row.click();

    await isFocused(main);
  });

  it('hands its slide and its bar to the watcher of the end', async () => {
    const roots: unknown[] = [];
    const before = window.IntersectionObserver;
    // Everything is in view here, so the slide itself becomes the edge for its end.
    class SeeingObserver extends StillObserver {
      constructor(
        private readonly tell: (entries: { isIntersecting: boolean }[]) => void,
        options?: IntersectionObserverInit,
      ) {
        super();
        roots.push(options?.root);
      }
      override observe() {
        queueMicrotask(() => this.tell([{ isIntersecting: true }]));
        return undefined;
      }
    }
    Object.defineProperty(window, 'IntersectionObserver', {
      configurable: true,
      writable: true,
      value: SeeingObserver,
    });
    try {
      close = fixture.openFramedLesson(container);
      await screen.findByRole('main');
      const slide = screen.getByTestId('player-slide-content');
      await waitFor(() => expect(roots).toContain(slide), { timeout: 3000 });
    } finally {
      close?.();
      close = undefined;
      window.IntersectionObserver = before;
    }
  });
});
