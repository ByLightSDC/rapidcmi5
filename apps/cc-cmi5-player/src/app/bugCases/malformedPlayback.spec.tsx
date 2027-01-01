import { type CourseAUProgress } from '@rapid-cmi5/cmi5-build-common';
import { findByText, waitFor } from '@testing-library/dom';
import { execFileSync } from 'node:child_process';

type Player = typeof import('./playbackFixture');
let lesson: unknown;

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

function isPlayer(value: object): value is Player {
  return (
    'mount' in value &&
    typeof value.mount === 'function' &&
    'progress' in value &&
    typeof value.progress === 'function' &&
    'engage' in value &&
    typeof value.engage === 'function'
  );
}

// The test setup substitutes both RC5Player and the Markdown engine. Bundle the
// browser entry here, as in the slide round trip tests, to run the real plugins.
function loadPlayer(): Player {
  const options = {
    entryPoints: ['./playbackFixture.tsx'],
    bundle: true,
    minifyWhitespace: true,
    jsx: 'automatic',
    tsconfig: '../../../../../tsconfig.base.json',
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
    outfile: 'playback.js',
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
  if (!isPlayer(bundle.exports)) throw new Error('Player bundle is incomplete');
  return bundle.exports;
}

async function openLesson(
  contents: unknown[],
  moveOn?: string,
  saved?: CourseAUProgress | 'pending' | 'test',
  title?: number | string,
) {
  const slides = contents.map((content, index) => ({
    content,
    slideTitle: title ?? 'Page ' + index,
    filepath: index + '.md',
  }));
  lesson = { auName: 'Lakes', dirPath: 'lakes', slides, moveOn };
  close = player.mount(container, saved);
  await waitFor(() => expect(container.textContent).toBeTruthy());
  return close;
}

let player: Player;
let container: HTMLDivElement;
let close: (() => void) | undefined;

beforeAll(() => {
  document.queryCommandSupported = () => false;
  HTMLElement.prototype.scrollTo = () => undefined;
  window.structuredClone ??= (value) => JSON.parse(JSON.stringify(value));
  window.history.replaceState(
    null,
    '',
    '?endpoint=test&fetch=test&actor=test&activityId=test&registration=test',
  );
  player = loadPlayer();
}, 60000);

const parseNumber = window.parseInt;
const browserImage = window.Image;
const getElementById = document.getElementById;
const scroll = HTMLElement.prototype.scrollTo;
const support = document.queryCommandSupported;
const clone = window.structuredClone;
const initialUrl = window.location.href;

afterAll(() => {
  window.history.replaceState(null, '', initialUrl);
  HTMLElement.prototype.scrollTo = scroll;
  document.queryCommandSupported = support;
  window.structuredClone = clone;
});

beforeEach(() => {
  window.parseInt = (value, radix) => {
    if (value === 'unreadable') throw new Error('Width conversion failed');
    return parseNumber(value, radix);
  };
  container = document.createElement('div');
  document.body.append(container);
});
afterEach(() => {
  window.parseInt = parseNumber;
  window.Image = browserImage;
  document.getElementById = getElementById;
  close?.();
  close = undefined;
  container?.remove();
});

const quiz = [
  ':::quiz',
  '```json',
  JSON.stringify({
    title: 'Lake quiz',
    cmi5QuizId: 'lake',
    passingScore: 80,
    completionRequired: 'passed',
    moveOnCriteria: 'completed-and-passed',
    rc5id: 'lake-1',
    questions: [
      {
        question: 'Lake Como is in Italy.',
        type: 'trueFalse',
        cmi5QuestionId: 'q1',
        typeAttributes: { correctAnswer: 'True', grading: 'exact' },
      },
    ],
  }),
  '```',
  ':::',
].join('\n');
// The fixture makes a block with this attribute fail while it is drawn.
const steps = ':::steps{broken}\nText\n:::';
const nested = '::::steps{broken}\nText\n\n' + quiz + '\n::::';
const short = 'This part of the slide could not be shown.';
const blocked =
  short + ' You cannot complete this lesson until it is repaired.';
const importFailure = '<video src="./movie.mp4" width="unreadable" />';
const quizData = (json: string) =>
  [':::quiz', '```json', json, '```', ':::'].join('\n');
const invalid = ':::quiz\n```json\n{"title":"Untitled"}\n```\n:::';
const check = ':::constructor\n```json\n{}\n```\n:::';

const main = () => container.querySelector('main')?.textContent;
const message = () =>
  container.querySelector('main [role="status"]')?.textContent;
async function moveOn() {
  container
    .querySelector<HTMLButtonElement>('button[aria-label="Next Slide"]')
    ?.click();
  await waitFor(() => expect(main()).toContain('Lake Garda'));
}

describe('The style of a grid', () => {
  const grid = (style: string) =>
    `::::gridContainer{style="${style}"}\n:::grid\nLake Como\n:::\n::::`;
  const drawn = () =>
    container.querySelector<HTMLElement>('[data-testid="directive-grid"]');

  // A browser refuses a rule under a number, but the test DOM takes it. The test DOM keeps
  // the names of the rules there, so only the value of the rule below is refused.
  const styles: object = Object.getPrototypeOf(
    document.createElement('span').style,
  );
  beforeEach(() => {
    Object.defineProperty(styles, '0', {
      configurable: true,
      set(value) {
        if (value === 'red') throw new TypeError('Indexed property');
        Object.defineProperty(this, '0', {
          configurable: true,
          enumerable: true,
          writable: true,
          value,
        });
      },
    });
  });
  afterEach(() => {
    Reflect.deleteProperty(styles, '0');
  });

  // The test DOM also takes a length and then loses rules, so the whole style is compared.
  ['0: red', 'length: 3', 'parent-rule: red'].forEach((rule) => {
    it('shows the grid and its other rules beside ' + rule, async () => {
      await openLesson([grid('margin: 4px; ' + rule + '; color: red')]);
      await waitFor(() => expect(main()).toContain('Lake Como'));
      expect(message()).toBeUndefined();
      expect(drawn()?.getAttribute('style')).toBe(
        'position: relative; margin: 4px; padding: 0px; box-sizing: border-box; list-style-position: inside; color: red;',
      );
    });
  });

  it('keeps a background that a later rule with a comment repeats', async () => {
    await openLesson([
      grid(
        'background-color: navy; color: white; /* higher contrast */ background-color: black !important',
      ),
    ]);
    await waitFor(() => expect(main()).toContain('Lake Como'));
    expect(drawn()?.style.backgroundColor).toBe('navy');
    expect(drawn()?.style.color).toBe('white');
  });

  // The value ends at the second colon, as it does in the editor.
  it('reads a full image address as the editor does', async () => {
    await openLesson([
      grid('background-image: url(https://example.com/lakes.png); color: red'),
    ]);
    await waitFor(() => expect(main()).toContain('Lake Como'));
    expect(drawn()?.getAttribute('style')).not.toContain('example.com');
    expect(drawn()?.style.color).toBe('red');
  });

  it('keeps the rules that a grid could already have', async () => {
    await openLesson([
      grid('margin: 4px; background-color: red; maxWidth: 90px;'),
    ]);
    await waitFor(() => expect(main()).toContain('Lake Como'));
    expect(drawn()?.style).toMatchObject({
      position: 'relative',
      margin: '4px',
      padding: '0px',
      backgroundColor: 'red',
      maxWidth: '90px',
    });
  });
});

describe('A click on a link of a slide', () => {
  const page = 'https://example.com/guide';
  const picture = '<img src="./map.png" alt="Map" />';
  const cell = (text: string) =>
    `<table class="rc5-table"><tbody><tr><td>Lake ${text}</td></tr></tbody></table>`;
  const question = (text: string) =>
    quiz.replace('Lake Como is in Italy.', text);

  /** Clicks what the link holds and tells what the browser is left to do. */
  async function follow(text: string, address: string | null = page) {
    const open = jest.spyOn(window, 'open').mockReturnValue(null);
    let isRefused: boolean | undefined;
    const last = (event: Event) => {
      isRefused = event.defaultPrevented;
      // The test DOM cannot open a page.
      event.preventDefault();
    };
    try {
      await openLesson([text]);
      const link = await waitFor(() => {
        const found = Array.from(container.querySelectorAll('main a')).find(
          (one) => one.getAttribute('href') === address,
        );
        if (!found?.childNodes.length) throw new Error('No link is shown');
        return found;
      });
      // Some blocks keep a click to themselves, so it is read at the link.
      link.addEventListener('click', last);
      // A picture shows its own editor for labels above it.
      (
        link.querySelector('[id^="image-labels"]') ??
        link.querySelector('*') ??
        link
      ).dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true }),
      );
      return {
        target: link.getAttribute('target'),
        rel: link.getAttribute('rel'),
        isRefused,
        windows: open.mock.calls.length,
      };
    } finally {
      open.mockRestore();
    }
  }

  it.each([
    ['a Markdown link', `[Guide](${page})`],
    ['an element', `Lake <a href="${page}">Guide</a>`],
    ['the target _self', `Lake <a href="${page}" target="_self">Guide</a>`],
    ['a heading', `## Lake <a href="${page}">Guide</a>`],
    ['a tip', `:::note[Tip]\nLake [Guide](${page})\n:::`],
    ['an element in a tip', `:::note\nLake <a href="${page}">Guide</a>\n:::`],
    ['a tip title', `:::note[Lake <a href="${page}">Guide</a>]\nText\n:::`],
    ['a linked picture', `<a href="${page}">${picture}</a>`],
    ['a titled linked picture', `[${picture}](${page} "Map page")`],
    ['a table cell', cell(`<a href="${page}">Guide</a>`)],
    ['a table cell with an id', cell(`<a href="${page}" id="n">Guide</a>`)],
    ['a picture in a cell', cell(`<a href="${page}">${picture}</a>`)],
    ['a quiz question', question(`Lake [Guide](${page})`)],
    ['a quiz button', question(`<button href='${page}'>Guide</button>`)],
    ['a download', `Lake <a href="${page}" download="g.pdf">Guide</a>`],
  ])('opens one new window for %s', async (_, text) => {
    expect(await follow(text)).toEqual({
      target: '_blank',
      rel: 'noopener noreferrer',
      isRefused: false,
      windows: 0,
    });
  });

  it.each([
    ['a Markdown link', 'Lake [Place](#place)'],
    ['an element', 'Lake <a href="#place" target="_blank">Place</a>'],
    ['a picture', `[${picture}](#place)`],
    ['a table cell', cell('<a href="#place" id="n">Place</a>')],
    ['a quiz question', question('Lake [Place](#place)')],
    ['a quiz animation', question('<animate>[Place](#place)</animate>')],
  ])('stays in the lesson for a place in %s', async (_, text) => {
    expect(await follow(text, '#place')).toEqual({
      target: null,
      rel: null,
      isRefused: false,
      windows: 0,
    });
  });

  const script = 'javascript:void(0)';
  it.each([
    ['a Markdown link', `Lake [Guide](${script})`, 'about:blank'],
    ['a Markdown picture', `[${picture}](${script})`, 'about:blank'],
    ['an element', `Lake <a href="${script}">Guide</a>`, script],
    ['a table cell', cell(`<a href="${script}" id="n">Guide</a>`), script],
  ])('does nothing without a page in %s', async (_, text, address) => {
    expect(await follow(text, address)).toMatchObject({
      isRefused: true,
      windows: 0,
    });
  });
});

describe('Playing the animations of a slide', () => {
  const lakes = ['Como', 'Garda', 'Iseo'];
  const entry = (lake: string, order: string, key = `"${lake}"`) =>
    [
      `  - id: entry_${lake}`,
      `    order: ${order}`,
      `    targetNodeKey: ${key}`,
      `    directiveId: anim_${lake}`,
      '    entranceEffect: fadeIn',
      '    trigger: onPreviousComplete',
      '    duration: 0.01',
      '    delay: 0',
      '    enabled: true',
    ].join('\n');
  const slideWith = (...entries: string[]) =>
    [
      '---\nanimations:',
      ...entries,
      '---\n\n# Lake Orta\n',
      ...lakes.map((lake) => `:::anim{#anim_${lake}}\nLake ${lake}\n:::\n`),
    ].join('\n');
  const block = (lake: string) =>
    container.querySelector(`[data-anim-directive-id="anim_${lake}"]`);

  beforeEach(() => {
    // The outline needs its real place instead of the test stub.
    document.getElementById = Document.prototype.getElementById;
    // The test DOM cannot tell whether a learner asks for less motion.
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: () => ({
        matches: false,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }),
    });
  });
  afterEach(() => {
    Reflect.deleteProperty(window, 'matchMedia');
  });

  /** Opens the slide and gives the text of each block in the order they start. */
  async function play(slide: string, count: number) {
    const started: string[] = [];
    const observer = new MutationObserver((changes) => {
      for (const { target } of changes) {
        const text = target.textContent?.trim() ?? '';
        if (
          target instanceof Element &&
          target.className.includes('anim-entrance-') &&
          !started.includes(text)
        ) {
          started.push(text);
        }
      }
    });
    observer.observe(container, {
      attributeFilter: ['class'],
      subtree: true,
    });
    try {
      await openLesson([slide]);
      await waitFor(() => expect(started).toHaveLength(count), {
        timeout: 4000,
      });
      // The last block has played when nothing is left to pause.
      await waitFor(() =>
        expect(
          container.querySelector('button[aria-label*="eplay"]'),
        ).not.toBeNull(),
      );
    } finally {
      observer.disconnect();
    }
    return started;
  }

  Object.entries({
    'no enabled field': entry('Garda', '2').replace('\n    enabled: true', ''),
    'an unknown trigger': entry('Garda', '2').replace(
      'onPreviousComplete',
      'onClick',
    ),
    'a word as order': entry('Garda', 'later'),
  }).forEach(([name, garda]) => {
    it('shows the block and keeps the order beside ' + name, async () => {
      const slide = slideWith(entry('Iseo', '3'), garda, entry('Como', '1'));
      expect(await play(slide, 2)).toEqual(['Lake Como', 'Lake Iseo']);
      expect(block('Garda')?.textContent).toContain('Lake Garda');
      expect(container.querySelector('.anim-hidden')).toBeNull();
    });
  });

  it('plays beside entries that hold no settings', async () => {
    const slide = slideWith('  - null', '  - false', entry('Como', '1'));
    expect(await play(slide, 1)).toEqual(['Lake Como']);
  });

  it('leaves the target to an older entry that shares its key', async () => {
    const older = entry('Como', '1', '"5"').replace(
      'directiveId: anim_Como',
      'stableId: heading\n    targetLabel: "Heading: Lake Orta"',
    );
    const unreadable = slideWith(entry('Garda', 'later', '"5"'), older);
    expect(await play(unreadable, 1)).toEqual(['Lake Orta']);
    close?.();
    const quoted = slideWith(entry('Garda', '"2"', '"5"'), older);
    expect(await play(quoted, 2)).toEqual(['Lake Orta', 'Lake Garda']);
  });

  it('plays effects that the editor does not know', async () => {
    const effects = (order: number, text: string) =>
      entry(lakes[order - 1], `${order}`).replace(
        'entranceEffect: fadeIn',
        text,
      );
    const slide = slideWith(
      effects(1, 'entranceEffect: zoomIn'),
      effects(2, 'entranceEffect: slideIn\n    direction: left'),
      effects(3, 'entranceEffect: fadeIn\n    exitEffect: zoomOut'),
    );
    await play(slide, 3);
    expect(lakes.map((lake) => block(lake)?.className)).toEqual([
      expect.stringMatching(/ anim-entrance-zoomIn$/),
      expect.stringMatching(/ anim-entrance-slideIn-left$/),
      expect.stringMatching(/ anim-exit-zoomOut$/),
    ]);
  });

  it('plays entries with a quoted order, without an id or a delay', async () => {
    const slide = slideWith(
      entry('Iseo', '"3"'),
      entry('Garda', '2').replace('- id: entry_Garda\n    ', '- '),
      // The next animation does not wait for one without a delay.
      entry('Como', '1')
        .replace('duration: 0.01', 'duration: 60')
        .replace('\n    delay: 0', ''),
    );
    expect(await play(slide, 3)).toEqual(lakes.map((lake) => `Lake ${lake}`));
    expect(container.querySelector('.anim-hidden')).toBeNull();
  });

  it('finds the block of each entry without a key of its own', async () => {
    const slide = slideWith(
      entry('Como', '1', '""'),
      entry('Garda', '2', '6'),
      entry('Iseo', '3', '7'),
    );
    expect(await play(slide, 3)).toEqual(lakes.map((lake) => `Lake ${lake}`));
  });
});

describe('Showing a media inside a block', () => {
  const media =
    '<video src="./Assets/lake.webm" controls="true" width="50%" loop data-video-id="v"></video>' +
    '<audio src="./Assets/lake.mp3" controls="true" loop title="Waves" data-audio-id="a"></audio>';

  beforeEach(() => {
    // The player shows a video once its file was tried, which the test DOM never does.
    window.Image = class extends browserImage {
      constructor() {
        super();
        setTimeout(() => this.dispatchEvent(new Event('error')));
      }
    };
  });

  Object.entries({
    'a table cell': `<table class="rc5-table"><thead><tr><th>Lake</th></tr></thead><tbody><tr><td>Boat ${media}</td></tr></tbody></table>`,
    'a tip': `:::tip\nBoat ${media}\n:::`,
    'a step': `::::steps\n:::stepContent{title="One"}\nBoat ${media}\n:::\n::::`,
  }).forEach(([name, block]) => {
    it('keeps its path, name and size in ' + name, async () => {
      await openLesson([block]);
      const find = (tag: string) =>
        container.querySelector<HTMLElement>(`main ${tag}`);
      await waitFor(() => expect(find('video')).not.toBeNull());
      expect(find('video')?.getAttribute('src')).toBe('./Assets/lake.webm');
      expect(find('video')?.dataset['videoId']).toBe('v');
      expect(find('video')?.closest('[style*="50%"]')).not.toBeNull();
      expect(find('audio')?.getAttribute('src')).toBe('./Assets/lake.mp3');
      expect(find('audio')?.getAttribute('title')).toBe('Waves');
      expect(message()).toBeUndefined();
    });
  });
});

describe('Reading a lesson', () => {
  Object.entries({
    missing: undefined,
    list: [],
    number: 5,
    object: {},
    blank: null,
  }).forEach(([name, content]) => {
    it('opens a lesson with ' + name + ' content', async () => {
      await openLesson([content, 'Lake Garda']);
      await waitFor(() =>
        expect(message()).toBe(content === undefined ? short : blocked),
      );
      expect(player.engage(0)).toBe(content === undefined ? 50 : 0);
      expect(player.engage(1)).toBe(50);
    });
  });

  it('still requires a title in the lesson config', async () => {
    await openLesson([[]], undefined, undefined, 5);
    await waitFor(() =>
      expect(container.textContent).toBe(
        'The lesson files could not be opened.',
      ),
    );
  });

  it('shows a regular quiz and moves on', async () => {
    await openLesson([quiz, 'Lake Garda']);
    await waitFor(() => expect(main()).toContain('Lake Como is in Italy.'));
    expect(player.engage(0)).toBe(0);
    await moveOn();
  });

  [
    ['steps', steps],
    ['a single statement', ':::statement{broken}\nText\n:::'],
    ['a video', '<video src={file} />'],
    ['audio', '<audio src={file} />'],
    ['an activity', invalid],
    ['unreadable activity data', ':::quiz\n```json\n{bad}\n```\n:::'],
    ['a header', '---\na: b: c\n---'],
  ].forEach(([name, text]) => {
    it('retains the body and navigation around ' + name, async () => {
      await openLesson([text + '\n\nLake Como', 'Lake Garda']);
      await waitFor(() =>
        expect(message()).toBe(text === invalid ? blocked : short),
      );
      expect(main()).toContain('Lake Como');
      expect(player.engage(0)).toBe(text === invalid ? 0 : 50);
      await moveOn();
    });
  });

  [
    ['Steps without a step', 'steps'],
    ['a statement on its own', 'statement'],
    ['a quote on its own', 'quoteContent{author="Alex"}'],
  ].forEach(([name, block]) => {
    it('shows the text of ' + name, async () => {
      await openLesson([`:::${block}\nLake Como\n:::`, 'Lake Garda']);
      await waitFor(() => expect(main()).toContain('Lake Como'));
      if (name.includes('quote')) expect(main()).toContain('Alex');
      expect(message()).toBeUndefined();
      expect(player.engage(0)).toBe(50);
      await moveOn();
    });

    it('lets the learner pass a quiz in ' + name, async () => {
      await openLesson([`::::${block}\nText\n\n${quiz}\n::::`, 'Lake Garda']);
      await waitFor(() => expect(main()).toContain('Lake Como is in Italy.'));
      expect(main()).not.toContain(short);
      expect(player.engage(0)).toBe(0);
      const { verbs, records } = await player.studyFirstSlide('True');
      expect(verbs).toContain('activityPassed');
      expect(records.at(-1)?.slideStatus['0.md'].passed).toBe(true);
    });
  });

  [
    ['before the first step', ['Intro', 'One', 'Two']],
    ['between the steps', ['One', 'Intro', 'Two']],
  ].forEach(([place, order]) => {
    it(`lets the learner pass a quiz in the last step with text ${place}`, async () => {
      const parts: Record<string, string> = {
        Intro: 'Intro',
        One: '::::stepContent{title="One"}\nLake Como\n::::',
        Two: `::::stepContent{title="Two"}\n${quiz}\n::::`,
      };
      const body = [...order].map((name) => parts[name]).join('\n\n');
      await openLesson([`:::::steps\n${body}\n:::::`, 'Lake Garda']);
      await waitFor(() => expect(main()).toContain('Lake Como is in Italy.'));
      const open = () =>
        Array.from(container.querySelectorAll<HTMLElement>('[role="tabpanel"]'))
          .filter((panel) => panel.style.display !== 'none')
          .map((panel) => panel.textContent ?? '');
      expect(open()).toEqual([expect.stringContaining('Lake Como')]);
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Next step"]')
        ?.click();
      await waitFor(() =>
        expect(open()).toEqual([
          expect.stringContaining('Lake Como is in Italy.'),
        ]),
      );
      expect(
        container.querySelector('h3[data-section="step"]')?.textContent,
      ).toBe('Two');
      expect(player.engage(0)).toBe(0);
      const { verbs, records } = await player.studyFirstSlide('True');
      expect(verbs).toContain('activityPassed');
      expect(records.at(-1)?.slideStatus['0.md'].passed).toBe(true);
    });
  });

  it('shows Steps without any content and the text around it', async () => {
    await openLesson([':::steps\n:::\n\nLake Como', 'Lake Garda']);
    await waitFor(() => expect(main()).toContain('Lake Como'));
    expect(message()).toBeUndefined();
    await moveOn();
  });

  const privateText = 'Private lake description';
  [
    {
      name: 'a block fails',
      content: steps + '\n\n' + privateText,
      reason: 'block',
    },
    {
      name: 'the content is not text',
      content: [privateText],
      reason: 'content',
      diagnostic: 'Slide content is not text',
    },
    {
      name: 'the activity check throws',
      content: check + '\n\n' + privateText,
      reason: 'content',
      diagnostic: 'Could not check slide activities',
    },
    {
      name: 'the editor rejects Markdown',
      content: '::unavailable\n\n' + privateText,
      reason: 'markdown',
    },
  ].forEach(({ name, content, reason, diagnostic }) => {
    it('logs only the slide number and reason when ' + name, async () => {
      const errors: unknown[][] = [];
      const original = console.error;
      console.error = (...args) => errors.push(args);
      try {
        await openLesson([content], undefined, undefined, privateText);
        await waitFor(() =>
          expect(errors).toContainEqual([
            expect.stringContaining('Could not display slide content'),
            expect.any(String),
            { slide: 1, reason },
          ]),
        );
        if (diagnostic) {
          expect(errors).toContainEqual([
            expect.stringContaining(diagnostic),
            expect.any(String),
            { slide: 1 },
          ]);
        }
        expect(
          JSON.stringify(errors, (_, value) =>
            value instanceof Error ? value.message : value,
          ),
        ).not.toContain(privateText);
      } finally {
        console.error = original;
      }
    });
  });

  it('keeps navigation when a circular header reaches the slide boundary', async () => {
    await openLesson(['---\na: &a [*a]\n---\n\nLake Como', 'Lake Garda']);
    await waitFor(() => expect(message()).toBe(short));
    expect(main()).not.toContain('Lake Como');
    await moveOn();
  });

  it('replaces text whose activity check throws with a notice', async () => {
    // The rejected header would leave readable text if the editor ran anyway.
    await openLesson(['---\na: b: c\n' + check + '\n---\n\nLake Como']);
    await waitFor(() => expect(message()).toBe(blocked));
    expect(main()).not.toContain('Lake Como');
    expect(player.engage(0)).toBe(0);
  });

  it('shows the body without a notice for a comment-only header', async () => {
    await openLesson(['---\n# Description\n---\n\nLake Como']);
    await waitFor(() => expect(main()).toContain('Lake Como'));
    expect(main()).not.toContain('Description');
    expect(message()).toBeUndefined();
  });

  it('keeps rejected header text out of animation diagnostics', async () => {
    const original = console.error;
    const errors: string[] = [];
    console.error = (...args) => errors.push(args.join(' '));
    try {
      await openLesson(['---\nanimations: lake: private\n---\n\nLake Como']);
      await waitFor(() => expect(main()).toContain('Lake Como'));
      expect(message()).toBe(short);
      expect(errors.join('\n')).not.toContain('Error parsing frontmatter YAML');
      expect(errors.join('\n')).not.toContain('lake: private');
    } finally {
      console.error = original;
    }
  });

  it('explains a required quiz inside a failed block in a numbered list', async () => {
    const item = nested.replaceAll('\n', '\n    ');
    await openLesson(['10. item\n\n    ' + item]);
    await waitFor(() => expect(message()).toBe(blocked));
    expect(player.engage(0)).toBe(0);
  });

  const empty = quizData('{}');
  const missing = quizData(
    '{"title":"Lake quiz","cmi5QuizId":"lake","passingScore":80}',
  );
  const optionalMissing = quizData('{"completionRequired":"not-applicable"}');
  const unscored = quizData(
    '{"title":"Lake","cmi5QuizId":"other","questions":[]}',
  );
  const cutOff = quizData('{"title":');
  const failedBlock = (text: string) =>
    '::::statement{broken}\nText\n\n' + text + '\n::::';
  const failedQuote = (text: string) =>
    '::::quoteContent{broken}\n' + text + '\n::::';
  const failedSteps = (text: string) =>
    '::::steps{broken}\nText\n\n' + text + '\n::::';

  [
    ['a quote', '', '> ', empty],
    ['a quote in a list', '- item\n\n', '  > ', missing],
    ['a tab in a list', '- item\n\n', '\t', nested],
    ['a tab before a quiz', '- item\n\n', '\t', empty],
  ].forEach(([name, start, prefix, text]) => {
    it('explains outstanding work with ' + name, async () => {
      await openLesson([start + prefix + text.replaceAll('\n', '\n' + prefix)]);
      await waitFor(() => expect(message()).toBe(blocked));
      expect(player.engage(0)).toBe(0);
    });
  });

  it('announces the notice without a record read in test mode', async () => {
    await openLesson([nested], undefined, 'test');
    await waitFor(() => expect(message()).toBe(blocked));
    expect(
      container
        .querySelector('main [role="status"]')
        ?.getAttribute('aria-busy'),
    ).toBe('false');
    const notice = container.querySelector('main [role="status"]');
    expect(notice && getComputedStyle(notice).fontFamily).toBeTruthy();
  });

  [
    ['alone', '', true],
    ['beside empty quiz data', empty, false],
    ['beside a quiz without questions', missing, false],
    ['beside a failed block with empty quiz data', failedBlock(empty), false],
    ['beside failed Steps with empty quiz data', failedSteps(empty), true],
    ['beside an empty question list without a score', unscored, true],
    ['beside cut-off JSON', cutOff, true],
  ].forEach(([name, extra, passes]) => {
    it('reports the slide result when passing a quiz ' + name, async () => {
      await openLesson([quiz + '\n\n' + extra, 'Lake Garda']);
      await waitFor(() => expect(main()).toContain('Lake Como is in Italy.'));
      const { verbs, records } = await player.studyFirstSlide('True');
      expect(verbs).toContain('activityPassed');
      expect(records.at(-1)?.slideStatus['0.md']).toMatchObject({
        completed: passes,
        passed: passes,
      });
      expect(records.at(-1)?.auProgress).toBe(passes ? 67 : 33);
      expect(
        verbs.filter((verb) =>
          ['slideCompleted', 'slidePassing'].includes(verb),
        ),
      ).toEqual(passes ? ['slideCompleted', 'slidePassing'] : []);
    });
  });

  [
    ['empty quiz data', empty],
    ['missing questions', missing],
  ].forEach(([name, text]) => {
    it('keeps ' + name + ' open after viewing and resuming', async () => {
      const unmount = await openLesson([text]);
      await waitFor(() => expect(message()).toBe(blocked));
      expect(player.engage(0)).toBe(0);
      const saved = structuredClone(player.progress());
      saved.progress.slideStatus['0.md'].viewed = true;
      unmount();
      await openLesson([text], undefined, saved);
      await waitFor(() => expect(message()).toBe(blocked));
      expect(player.engage(0)).toBe(0);
    });

    it('requires ' + name + ' inside a failed block', async () => {
      await openLesson([failedBlock(text)]);
      await waitFor(() => expect(message()).toBe(blocked));
      expect(player.engage(0)).toBe(0);
    });

    it(
      'keeps ' + name + ' open even after the neighboring quiz passes',
      async () => {
        const other = quiz.replaceAll('"lake"', '"other"');
        const unmount = await openLesson([text + '\n\n' + other]);
        await waitFor(() => expect(main()).toContain('Lake Como is in Italy.'));
        const saved = structuredClone(player.progress());
        Object.assign(saved.progress.activityStatus['0.md::other'], {
          completed: true,
          passed: true,
          meetsCriteria: true,
        });
        unmount();
        await openLesson([text + '\n\n' + other], undefined, saved);
        await waitFor(() => expect(main()).toContain(blocked));
        expect(player.engage(0)).toBe(50);
      },
    );

    it('retains earlier credit when a quiz now has ' + name, async () => {
      const unmount = await openLesson([quiz]);
      const saved = structuredClone(player.progress());
      Object.assign(saved.progress.activityStatus['0.md::lake'], {
        completed: true,
        passed: true,
        meetsCriteria: true,
      });
      Object.assign(saved.progress.slideStatus['0.md'], {
        viewed: true,
        completed: true,
        passed: true,
      });
      unmount();
      await openLesson([text], undefined, saved);
      await waitFor(() => expect(message()).toBe(short));
      expect(player.progress().progress.activityStatus).toEqual(
        saved.progress.activityStatus,
      );
      expect(player.engage(0)).toBe(100);
    });
  });

  const flag = quiz
    .replaceAll(':::quiz', ':::ctf')
    .replaceAll('"passingScore":80,', '')
    .replaceAll('trueFalse', 'freeResponse');
  const code = quizData(
    JSON.stringify({
      cmi5QuizId: 'run',
      title: 'Count the lakes',
      student: 'x = 1',
      evaluator: 'print(x)',
      programmingLanguage: 'python',
      languageVersion: '3',
    }),
  ).replaceAll(':::quiz', ':::codeRunner');

  const inside = (parent: string, child: string) =>
    '::::' + parent + '\n' + child + '\n::::';
  const answer = (value: string | number) =>
    flag.replaceAll('"True"', JSON.stringify(value));
  const withScore = (text: string) =>
    text.replaceAll('"lake",', '"lake","passingScore":80,');

  it.each([
    ['unknown block', inside('other', flag)],
    ['an unavailable overlay', inside('imageLabel', flag)],
    ['an orphan tab', inside('tabContent', code)],
    ['video', inside('youtube', code)],
    ['download', inside('download', flag)],
    ['another activity', inside('codeRunner', flag)],
    ['hidden ancestor', ':::::other\n' + inside('note', code) + '\n:::::'],
    ['detached statement', inside('statement', flag)],
    ['detached quote', inside('quoteContent', code)],
    ['empty flag id', flag.replaceAll('"lake"', '""')],
    ['empty code id', code.replaceAll('"run"', '""')],
    ['blank code id', code.replaceAll('"run"', '"  "')],
    ['blank question id', flag.replaceAll('"q1"', '""')],
    ['unencodable id', flag.replaceAll('"lake"', '"\\ud800"')],
    ['empty evaluator', code.replaceAll('print(x)', '')],
    ['blank evaluator', code.replaceAll('print(x)', '  ')],
    ['missing language', code.replaceAll('python', '')],
    ['blank version', code.replaceAll('"3"', '" "')],
    ['numeric answer', answer(3)],
    [
      'one unusable answer among two',
      flag.replaceAll(
        '}]}',
        '},{"question":"Lake","type":"freeResponse","cmi5QuestionId":"q2","typeAttributes":{"correctAnswer":0,"grading":"exact"}}]}',
      ),
    ],
    ['empty answer', answer('')],
    ['spaces only', answer('   ')],
    ['carriage return', answer('a\rb')],
    ['empty answer with a passing mark', withScore(answer(''))],
    ['spaces only with a passing mark', withScore(answer(' '))],
  ])(
    'gives viewing credit for an unusable activity with %s',
    async (_, text) => {
      await openLesson([text, 'Lake Garda']);
      const { verbs, records } = await player.studyFirstSlide();
      expect(verbs).toContain('slidePassing');
      expect(records.at(-1)?.activityStatus).toEqual({});
      expect(records.at(-1)).toMatchObject({
        auProgress: 50,
        totalProgressSteps: 2,
        slideStatus: { '0.md': { completed: true, passed: true } },
      });
    },
  );

  it.each([
    ['a slide that cannot load', inside('other', 'text') + '\n\n' + flag],
    ['a parent that fails to render', failedSteps(code)],
  ])('gives viewing credit for an unusable activity on %s', async (_, text) => {
    await openLesson([text, 'Lake Garda']);
    await waitFor(() => expect(message()).toBe(short));
    const { verbs, records } = await player.studyFirstSlide();
    expect(verbs).toContain('slidePassing');
    expect(records.at(-1)?.auProgress).toBe(50);
  });

  it('keeps the playable requirement beside a failed block', async () => {
    await openLesson([failedSteps(code) + '\n\n' + flag, 'Lake Garda']);
    await waitFor(() => expect(message()).toBe(short));
    expect(Object.keys(player.progress().slideActivitiesMeta['0.md'])).toEqual([
      'lake',
    ]);
    expect(player.engage(0)).toBe(0);
  });

  it('requires a playable flag even with one blank key among ten', async () => {
    const text = quizData(
      JSON.stringify({
        cmi5QuizId: 'flags',
        completionRequired: 'passed',
        passingScore: 70,
        questions: Array.from({ length: 10 }, (_, index) => ({
          question: 'Name a lake',
          cmi5QuestionId: `q${index}`,
          type: 'freeResponse',
          typeAttributes: {
            correctAnswer: index === 0 ? '' : 'Como',
            grading: 'exact',
          },
        })),
      }),
    ).replace(':::quiz', ':::ctf');
    await openLesson([text]);
    const { verbs } = await player.studyFirstSlide();
    expect(verbs).not.toContain('slidePassing');
    expect(verbs).not.toContain('auPassed');
    expect(player.progress().slideActivitiesMeta['0.md'].flags).toBeDefined();
  });

  it('keeps the grade for a previously accepted blank flag', async () => {
    const text = withScore(answer(''));
    const unmount = await openLesson([withScore(flag)]);
    const saved = structuredClone(player.progress());
    const [result] = Object.values(saved.progress.activityStatus);
    Object.assign(result, {
      passed: true,
      completed: true,
      score: { raw: 100, min: 0, max: 100 },
    });
    unmount();
    await openLesson([text], undefined, saved);
    await waitFor(() =>
      expect(
        Object.values(player.progress().progress.activityStatus),
      ).toContainEqual(
        expect.objectContaining({
          passed: true,
          score: expect.objectContaining({ raw: 100 }),
        }),
      ),
    );
  });

  it.each([
    ['a flag in a note', inside('note', answer('0'))],
    [
      'code with no starter in a layout',
      inside('layout', code.replaceAll('x = 1', '')),
    ],
    ['code in a list', '- Item\n\n  ' + code.replaceAll('\n', '\n  ')],
    [
      'a flag beside a hidden one',
      inside('download', answer('')) + '\n\n' + flag,
    ],
  ])('counts a playable requirement for %s', async (_, text) => {
    await openLesson([text, 'Lake Garda']);
    await waitFor(() =>
      expect(container.querySelector('[data-activity-type]')).toBeTruthy(),
    );
    const { verbs, records } = await player.studyFirstSlide();
    expect(verbs).not.toContain('slidePassing');
    expect(records.at(-1)?.auProgress).toBe(0);
  });

  for (const [name, text, id, threshold] of [
    ['a flag without a threshold', flag, 'lake', 70],
    ['code without a description', code, 'run', 100],
  ] as const) {
    it('requires ' + name + ' before giving credit', async () => {
      await openLesson([text, 'Lake Garda']);
      const { verbs, records } = await player.studyFirstSlide();
      expect(verbs).not.toContain('slidePassing');
      expect(records.at(-1)?.auProgress).toBe(0);
      expect(
        player.progress().slideActivitiesMeta['0.md'][id].passingScore,
      ).toBe(threshold);
      expect(player.engage(0)).toBe(0);
    });

    it('keeps earlier viewing credit for ' + name, async () => {
      const unmount = await openLesson(['Lake Como', 'Lake Garda']);
      await player.studyFirstSlide();
      const saved = structuredClone(player.progress());
      expect(saved.progress.activityStatus).toEqual({});
      unmount();
      await openLesson([text, 'Lake Garda'], undefined, saved);
      expect(player.progress().progress.slideStatus['0.md'].passed).toBe(true);
      expect(player.engage(0)).toBeGreaterThanOrEqual(50);
    });
  }

  it('requires both playable activities beside each other', async () => {
    await openLesson([flag + '\n\n' + code]);
    expect(
      Object.keys(player.progress().slideActivitiesMeta['0.md']).sort(),
    ).toEqual(['lake', 'run']);
  });

  ['scenario', 'consoles', 'codeRunner'].forEach((name) => {
    const activity = empty.replaceAll(':::quiz', ':::' + name);
    it(
      'keeps the release statements and record for empty ' + name + ' data',
      async () => {
        await openLesson([activity, 'Lake Garda']);
        await waitFor(() => expect(message()).toBeDefined());
        const { verbs, records } = await player.studyFirstSlide();
        expect(verbs).toEqual([
          'SlideViewed',
          'slideEvent',
          'slideEvent',
          'slideCompleted',
          'slidePassing',
        ]);
        expect(records.at(-1)).toMatchObject({
          auProgress: 50,
          totalProgressSteps: 2,
          slideStatus: {
            '0.md': {
              viewed: true,
              dwellCompleted: true,
              completed: true,
              passed: true,
            },
          },
        });
        expect(records.at(-1)?.activityStatus).toEqual({});
        expect(message()).toBe(short);
      },
    );

    it(
      'credits empty ' + name + ' data by viewing inside a failed block',
      async () => {
        await openLesson([failedBlock(activity)]);
        await waitFor(() => expect(message()).toBe(short));
        expect(player.engage(0)).toBe(100);
      },
    );
  });

  async function expectViewingCredit(text: string) {
    await openLesson([text]);
    await waitFor(() => expect(message()).toBeTruthy());
    expect(player.engage(0)).toBe(100);
    expect(message()).toBe(short);
  }

  const openQuiz = quiz.slice(0, -'\n:::'.length);
  const openDownload = [
    ':::download',
    '```json',
    '{"files":[{"path":"lake.txt","name":"lake.txt"}]}',
    '```',
  ].join('\n');
  const ctfWithoutQuestions = quizData(
    '{"title":"Lake","cmi5QuizId":"flag"}',
  ).replaceAll(':::quiz', ':::ctf');
  [
    ['an empty quiz', empty],
    ['a CTF without questions', ctfWithoutQuestions],
  ].forEach(([name, activity]) => {
    [
      ['in an unknown block', `::::lake\n${activity}\n::::`],
      ['in a YouTube block', `::::youtube{id="abc"}\n${activity}\n::::`],
      ['in a download', `:${openDownload}\n\n${activity}\n::::`],
      ['after an unclosed download', `${openDownload}\n\n${activity}`],
      ['in a passed quiz', `:${openQuiz}\n\n${activity}\n::::`, 'True'],
      ['after an unclosed quiz', `${openQuiz}\n\n${activity}`, 'True'],
    ].forEach(([place, text, answer]) => {
      it(`credits a slide with ${name} ${place} without a repair warning`, async () => {
        let warned = false;
        const observer = new MutationObserver(() => {
          if (main()?.includes(blocked)) warned = true;
        });
        observer.observe(container, {
          childList: true,
          characterData: true,
          subtree: true,
        });
        try {
          await openLesson([text, 'Lake Garda']);
          if (answer) {
            await waitFor(() =>
              expect(main()).toContain('Lake Como is in Italy.'),
            );
          }
          const { verbs, records } = await player.studyFirstSlide(answer);
          if (answer) expect(verbs).toContain('activityPassed');
          expect(records.at(-1)?.slideStatus['0.md'].passed).toBe(true);
          expect(warned).toBe(false);
        } finally {
          observer.disconnect();
        }
      });
    });
  });

  [
    [
      'an empty quiz in a list',
      '- Lake\n\n  ' + empty.replaceAll('\n', '\n  '),
    ],
    ['a CTF without questions', ctfWithoutQuestions],
    [
      'a CTF in a list',
      '- Lake\n\n  ' + ctfWithoutQuestions.replaceAll('\n', '\n  '),
    ],
    ['a CTF outside Statements', failedBlock(ctfWithoutQuestions)],
    ['a CTF outside Quotes', failedQuote(ctfWithoutQuestions)],
    [
      'a CTF after a note',
      `::::note\n${empty}\n::::\n\n${ctfWithoutQuestions}`,
    ],
  ].forEach(([name, text]) => {
    it(`keeps the slide open for ${name}`, async () => {
      await openLesson([text]);
      await waitFor(() => expect(main()).toContain(blocked));
      expect(player.engage(0)).toBe(0);
    });
  });

  const containers = [
    ['steps', 'stepContent{title="One"}'],
    ['tabs', 'tabContent{title="One"}'],
    ['accordion', 'accordionContent{title="One"}'],
    ['quotes', 'quoteContent{author="Alex"}'],
    ['gridContainer', 'grid'],
    ['statements', 'statement'],
    ['layout'],
    ['anim{id="lake"}'],
    ['fx{type="circle"}'],
    ['imageText{imageId="lake" title="Lake" x="10" y="10"}'],
    ['imageLabel{imageId="lake" title="Lake" x="10" y="10"}'],
    ['note'],
  ];
  containers.forEach(([name, child]) => {
    const wrap = (text: string) => {
      const body = child ? `:::::${child}\n${text}\n:::::` : text;
      const block = `::::::${name}\n${body}\n::::::`;
      if (!name.startsWith('image')) return block;
      // The image overlay needs its real portal target instead of the test stub.
      document.getElementById = Document.prototype.getElementById;
      window.Image = class extends browserImage {
        constructor() {
          super();
          queueMicrotask(() => this.dispatchEvent(new Event('load')));
        }
      };
      return (
        '<img width="300" alt="Lake" id="lake" src="./lake.svg" />\n\n' + block
      );
    };
    for (const kind of ['quiz', 'ctf']) {
      for (const [shape, data] of [
        ['empty data', empty],
        ['missing questions', missing],
        ['optional missing questions', optionalMissing],
        ['empty questions', quizData('{"questions":[]}')],
      ]) {
        if (name !== 'steps' && (kind !== 'quiz' || shape !== 'empty data'))
          continue;
        const activity = data.replaceAll(':::quiz', ':::' + kind);
        for (const [place, text] of [
          ['directly', activity],
          ['in a failed block', failedBlock(activity)],
        ]) {
          it(`credits a ${kind} with ${shape} ${place} inside ${name} by viewing`, async () => {
            await expectViewingCredit(wrap(text));
          });
        }
      }
    }

    [
      ['alone', quiz],
      ['beside an empty quiz', empty + '\n\n' + quiz],
    ].forEach(([place, text]) => {
      if (name !== 'steps' && text !== quiz) return;
      it(`requires a readable quiz ${place} inside ${name}`, async () => {
        await openLesson([wrap(text)]);
        await waitFor(() => expect(main()).toContain('Lake Como is in Italy.'));
        if (text !== quiz) expect(message()).toBe(short);
        expect(player.engage(0)).toBe(0);
      });
    });
  });

  it('credits a quiz without questions in failed Steps inside Steps', async () => {
    await expectViewingCredit(
      '::::::steps\n:::::stepContent{title="One"}\n' +
        failedSteps(missing) +
        '\n:::::\n::::::',
    );
  });

  it('credits empty quiz data inside failed Steps by viewing', async () => {
    await expectViewingCredit(failedSteps(empty));
  });

  it('requires an empty quiz in quote content outside Quotes', async () => {
    await openLesson([failedQuote(empty)]);
    await waitFor(() => expect(message()).toBeTruthy());
    expect(player.engage(0)).toBe(0);
    expect(message()).toBe(blocked);
  });

  it('requires an empty quiz after one inside a note', async () => {
    await openLesson(['::::note\n' + empty + '\n::::\n\n' + empty]);
    await waitFor(() => expect(main()).toContain(blocked));
    expect(player.engage(0)).toBe(0);
  });

  it('requires empty CTF data even on its own', async () => {
    await openLesson([empty.replaceAll(':::quiz', ':::ctf')]);
    await waitFor(() => expect(message()).toBe(blocked));
    expect(player.engage(0)).toBe(0);
  });

  it('does not require a quiz shown as a Markdown example', async () => {
    await openLesson(['````markdown\n' + empty + '\n````']);
    await waitFor(() => expect(main()).toContain(':::quiz'));
    expect(player.engage(0)).toBe(100);
  });

  it('credits cut-off quiz JSON by viewing both on its own and inside a failed block', async () => {
    for (const text of [cutOff, failedBlock(cutOff)]) {
      const unmount = await openLesson([text]);
      await waitFor(() => expect(message()).toBe(short));
      expect(player.engage(0)).toBe(100);
      unmount();
      close = undefined;
    }
  });

  const optional = quiz.replaceAll('"passed"', '"not-applicable"');

  it('keeps the release statements and record for an unanswered optional quiz', async () => {
    await openLesson([optional, 'Lake Garda']);
    await waitFor(() => expect(main()).toContain('Lake Como is in Italy.'));
    const { verbs, records } = await player.studyFirstSlide();
    expect(verbs).toEqual(['SlideViewed', 'slideEvent', 'slideEvent']);
    expect(records.at(-1)).toMatchObject({
      auProgress: 0,
      totalProgressSteps: 2,
      slideStatus: {
        '0.md': {
          viewed: true,
          dwellCompleted: true,
          completed: false,
          passed: false,
        },
      },
      activityStatus: { '0.md::lake': { completed: false, passed: false } },
    });
  });

  [
    ['an optional quiz', failedBlock(optional)],
    ['an optional quiz without questions', failedBlock(optionalMissing)],
    ['an optional quiz on a failed slide', importFailure + '\n\n' + optional],
    [
      'an optional quiz without questions on a failed slide',
      importFailure + '\n\n' + optionalMissing,
    ],
  ].forEach(([name, text]) => {
    it('keeps ' + name + ' open when it cannot be shown', async () => {
      await openLesson([text]);
      await waitFor(() => expect(message()).toBe(blocked));
      expect(player.engage(0)).toBe(0);
    });
  });

  it('accepts an incorrect answer to an optional quiz as on the release', async () => {
    await openLesson([optional, 'Lake Garda']);
    await waitFor(() => expect(main()).toContain('Lake Como is in Italy.'));
    const { verbs, records } = await player.studyFirstSlide('False');
    expect(verbs.slice(-3)).toEqual([
      'activityCompleted',
      'slideCompleted',
      'slidePassing',
    ]);
    expect(records.at(-1)).toMatchObject({
      auProgress: 50,
      slideStatus: { '0.md': { completed: true, passed: true } },
      activityStatus: { '0.md::lake': { completed: true, passed: false } },
    });
  });

  ['quiz', 'ctf'].forEach((kind) => {
    const rejected = unscored.replaceAll(':::quiz', ':::' + kind);
    const accepted = quizData(
      '{"cmi5QuizId":"lake","passingScore":80,"questions":[]}',
    ).replaceAll(':::quiz', ':::' + kind);

    it(`credits a ${kind} with an empty question list and no score by viewing`, async () => {
      await expectViewingCredit(rejected);
    });

    it(`requires a ${kind} with a valid empty question list in a note`, async () => {
      await openLesson(['::::note\n' + accepted + '\n::::']);
      await waitFor(() => expect(message()).toBe(blocked));
      expect(player.engage(0)).toBe(0);
    });
  });

  it('leaves a quiz with an empty question list open with a notice', async () => {
    await openLesson([
      quizData('{"cmi5QuizId":"lake","passingScore":80,"questions":[]}'),
    ]);
    await waitFor(() => expect(message()).toBe(blocked));
    expect(player.engage(0)).toBe(0);
  });

  [
    ['null data', quizData('null')],
    ['array data', quizData('[]')],
    ['numeric data', quizData('1')],
    ['no code block', ':::quiz\ntext\n:::'],
    ['no id', quiz.replaceAll('"cmi5QuizId":"lake",', '')],
    [
      'a question without attributes',
      quiz.replaceAll('"typeAttributes"', '"details"'),
    ],
    ['one bad question', quiz.replaceAll('}]', '},null]')],
  ].forEach(([name, text]) => {
    it('allows viewing credit for ' + name + ' in a failed block', async () => {
      await openLesson([failedBlock(text)]);
      await waitFor(() => expect(message()).toBe(short));
      expect(player.engage(0)).toBe(100);
    });
  });

  it('tries the same slide again after leaving it', async () => {
    await openLesson([importFailure + '\n\nLake Como', 'Lake Garda']);
    await waitFor(() => expect(message()).toBe(short));
    await moveOn();
    window.parseInt = parseNumber;
    container
      .querySelector<HTMLButtonElement>('button[aria-label="Previous slide"]')
      ?.click();
    await waitFor(() => expect(main()).toContain('Lake Como'));
    expect(message()).toBeUndefined();
  });

  it('keeps player images and tables with following text', async () => {
    // jsdom does not load images. Deliver the same load error as the browser.
    window.Image = class extends browserImage {
      constructor() {
        super();
        queueMicrotask(() => this.dispatchEvent(new Event('error')));
      }
    };
    await openLesson([
      '<img src={file} alt="Lake" />\n\n<table>text</table>\n\nLake Como',
      'Lake Garda',
    ]);
    await waitFor(() => expect(main()).toContain('Lake Como'));
    expect(main()).toContain('text');
    await waitFor(() =>
      expect(
        container.querySelector('main img[alt="Lake"]')?.getAttribute('src'),
      ).toContain('data:image/svg+xml'),
    );
    expect(
      container.querySelector('main [aria-label="Enlarge image"]'),
    ).toBeNull();
    expect(message()).toBeUndefined();
    await moveOn();
  });

  it('keeps a neighboring quiz available', async () => {
    await openLesson([steps + '\n\n' + quiz]);
    await waitFor(() => expect(main()).toContain('Lake Como is in Italy.'));
    expect(message()).toBe(short);
    expect(player.engage(0)).toBe(0);
  });

  [
    ['a nested quiz', nested],
    ['a quiz after an unknown directive', '::unavailable\n\n' + quiz],
    ['a quiz after a video import error', importFailure + '\n\n' + quiz],
  ].forEach(([name, text]) => {
    it('explains the outstanding requirement for ' + name, async () => {
      await openLesson([text, 'Lake Garda']);
      expect(
        player.progress().slideActivitiesMeta['0.md'].lake.completionRequired,
      ).toBe('passed');
      expect(player.engage(0)).toBe(0);
      await waitFor(() => expect(message()).toBe(blocked));
      await moveOn();
      expect(message()).toBeUndefined();
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Previous slide"]')
        ?.click();
      await waitFor(() => expect(message()).toBe(blocked));
    });
  });

  ['::unavailable', importFailure].forEach((text) => {
    it('counts a reading slide after a notice for ' + text, async () => {
      await openLesson([text, 'Lake Garda']);
      await waitFor(() => expect(message()).toBe(short));
      expect(player.engage(0)).toBe(50);
      await moveOn();
    });
  });

  ['pass', 'missing', 'failed'].forEach((result) => {
    it(
      'announces the notice once after a delayed record read with result ' +
        result,
      async () => {
        const seen = new Set<string>();
        const announcements: string[] = [];
        const observe = () => {
          const notice = container.querySelector('main [role="status"]');
          if (!notice?.textContent) return;
          seen.add(notice.textContent);
          if (
            notice.getAttribute('aria-busy') !== 'true' &&
            announcements.at(-1) !== notice.textContent
          ) {
            announcements.push(notice.textContent);
          }
        };
        const observer = new MutationObserver(observe);
        observer.observe(container, {
          childList: true,
          subtree: true,
          characterData: true,
          attributes: true,
        });
        try {
          await openLesson([nested], undefined, 'pending');
          await waitFor(() => expect(message()).toBe(short));
          expect(announcements).toEqual([]);
          if (result === 'pass') {
            const saved = structuredClone(player.progress());
            Object.assign(saved.progress.activityStatus['0.md::lake'], {
              completed: true,
              passed: true,
              meetsCriteria: true,
            });
            await player.readRecord(saved);
          } else if (result === 'missing') {
            await player.readRecord(404);
          } else {
            await expect(player.readRecord(503)).rejects.toMatchObject({
              status: 503,
            });
          }
          const expected = result === 'missing' ? blocked : short;
          await waitFor(() => expect(announcements).toEqual([expected]));
          expect(message()).toBe(expected);
          expect(seen.has(blocked)).toBe(result === 'missing');
        } finally {
          observer.disconnect();
        }
      },
    );
  });

  it.each(['Completed', 'NotApplicable'] as const)(
    'warns that a missing required activity blocks %s',
    async (rule) => {
      await openLesson([nested], rule);
      await waitFor(() => expect(message()).toBe(blocked));
    },
  );

  it('keeps a saved result when the activity check cannot finish', async () => {
    const unmount = await openLesson([quiz, 'Lake Garda']);
    const saved = structuredClone(player.progress());
    unmount();
    close = undefined;
    Object.assign(saved.progress.activityStatus['0.md::lake'], {
      completed: true,
      passed: true,
      meetsCriteria: true,
    });
    Object.assign(saved.progress.slideStatus['0.md'], {
      viewed: true,
      completed: true,
      passed: true,
    });
    await openLesson([check, 'Lake Garda'], undefined, saved);
    await waitFor(() => expect(message()).toBe(short));
    expect(player.progress().progress.activityStatus).toEqual(
      saved.progress.activityStatus,
    );
    expect(player.progress().progress.totalProgressSteps).toBe(3);
    expect(player.progress().progress.auProgress).toBe(67);
    expect(player.engage(1)).toBe(100);
  });

  it('recognizes a required quiz after a rejected header', async () => {
    await openLesson(['---\na: b: c\n---\n\n' + nested]);
    await waitFor(() => expect(main()).toContain(blocked));
  });

  it('retains a passed quiz when the containing block cannot be shown', async () => {
    const unmount = await openLesson([quiz]);
    const saved = structuredClone(player.progress());
    unmount();
    close = undefined;
    Object.assign(saved.progress.activityStatus['0.md::lake'], {
      completed: true,
      passed: true,
      meetsCriteria: true,
    });
    await openLesson([nested], undefined, saved);
    await waitFor(() => expect(message()).toBe(short));
    expect(player.engage(0)).toBe(100);
  });

  it('keeps the other slides and activities when one check cannot finish', async () => {
    await openLesson([check, 'Lake Garda', quiz]);
    expect(player.engage(0)).toBe(0);
    expect(player.engage(1)).toBe(25);
    expect(player.engage(2)).toBe(0);
    expect(
      player.progress().slideActivitiesMeta['2.md'].lake.completionRequired,
    ).toBe('passed');
    await waitFor(() => expect(message()).toBe(blocked));
    await moveOn();
  });
});

describe('A lesson whose token changes', () => {
  const { ResizeObserver } = window;
  beforeEach(() => {
    // jsdom lays nothing out, so there is no size to report.
    window.ResizeObserver = class {
      observe = () => undefined;
      unobserve = () => undefined;
      disconnect = () => undefined;
    };
  });
  afterEach(() => {
    window.ResizeObserver = ResizeObserver;
  });

  it('keeps an answer that was not submitted', async () => {
    player.setToken('first');
    lesson = {
      auName: 'Lakes',
      dirPath: 'lakes',
      slides: [{ slideTitle: 'Page', content: quiz, filepath: '0.md' }],
    };
    close = player.mount(container, undefined, player.MenuLayout);
    const answer = () =>
      container.querySelector<HTMLInputElement>('input[type="radio"]');
    await waitFor(() => expect(answer()).toBeTruthy());
    answer()?.click();
    await waitFor(() => expect(answer()?.checked).toBe(true));
    const chosen = answer();

    // The layout reads the token whenever it renders, as when the record arrives.
    player.setToken('second');
    const reads = player.countTokenReads();
    await player.readRecord(player.progress());
    await waitFor(() =>
      expect(player.countTokenReads()).toBeGreaterThan(reads),
    );

    expect(answer()).toBe(chosen);
    expect(answer()?.checked).toBe(true);
  });
});

it('reads the quiz after adjacent comments without a blank paragraph', async () => {
  await openLesson([
    quiz.replace(':::quiz', ':::quiz\n<!-- a --> <!-- b -->\n'),
  ]);
  await waitFor(() => expect(main()).toContain('Lake Como is in Italy.'));
  expect(main()).not.toContain('<!--');
});

it('omits the space between a leading comment and a paragraph', async () => {
  await openLesson(['<!-- note --> North']);
  const text = await findByText(container, 'North');
  expect(text.closest('main p')?.textContent).toBe('North');
});

it.each([
  ['a&#95;1 + b', 'a_1 + b'],
  ['\\{a,b\\}', '\\{a,b\\}'],
  ['a*b*c', 'a*b*c'],
  ['a &#x3C; b', 'a < b'],
])(
  'draws the formula %s of a table that the editor has stored',
  async (stored, value) => {
    const cell = (text: string) => `<tr><td>${text}</td></tr>`;
    const formula = `<code class="language-math math-inline">${stored}</code>`;
    await openLesson([
      `<table class="rc5-table"><tbody>${cell(formula)}${cell('<code>a + b</code>')}</tbody></table>`,
    ]);
    const code = await findByText(container, 'a + b');
    expect(code.closest('code')).toBeTruthy();
    const first = container.querySelector('td');
    await waitFor(() => expect(first?.querySelector('.katex')).toBeTruthy());
    expect(first?.querySelector('annotation')?.textContent).toBe(value);
  },
);
