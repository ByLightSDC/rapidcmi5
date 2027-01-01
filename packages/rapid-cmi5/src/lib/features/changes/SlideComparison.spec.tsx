import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { getAdmonitionIcon } from '@rapid-cmi5/ui';
import { isOrdinary } from './ComparedDiagram';
import type { SlideComparisonProps } from './SlideComparison';

jest.mock('@rapid-cmi5/ui', () => {
  const actual =
    jest.requireActual<typeof import('@rapid-cmi5/ui')>('@rapid-cmi5/ui');
  return {
    ...actual,
    getAdmonitionIcon: jest.fn(actual.getAdmonitionIcon),
  };
});

// Drawing needs a real page, so a diagram stands here with its code as the text.
jest.mock('mermaid', () => ({
  __esModule: true,
  default: {
    initialize: () => undefined,
    render: async (_: string, code: string) => ({
      svg: '<svg role="img"><text>' + code + '</text></svg>',
    }),
  },
}));

// The editor test preset replaces Markdown with a paragraph. Bundle the installed parser
// as the editor directive specs do, keeping the test page's React and product theme.
function loadComparison() {
  const code = execFileSync(
    process.execPath,
    [
      '-e',
      `
    const result = require('esbuild').buildSync({
      entryPoints: ['SlideComparison.tsx'], bundle: true, jsx: 'automatic',
      platform: 'browser', format: 'iife', globalName: 'comparison', write: false,
      external: ['react', '@mui/*', '@rapid-cmi5/*'],
    });
    process.stdout.write(result.outputFiles[0].text);
  `,
    ],
    { cwd: __dirname, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 },
  );
  const script = document.createElement('script');
  let component: typeof import('./SlideComparison') | undefined;
  Object.assign(script, {
    require,
    ready: (value: typeof component) => {
      component = value;
    },
  });
  script.textContent = `((require) => {
    ${code}
    document.currentScript.ready(comparison);
  })(document.currentScript.require)`;
  try {
    document.head.appendChild(script);
    if (!component) throw new Error('Slide comparison did not load');
    return component;
  } finally {
    script.remove();
  }
}

const { SlideComparison, SlidePreview } = loadComparison();
const root = join(__dirname, '../../../../../../test/old-courses');
const desktop = join(root, 'v0.28.0/projects/fixtures');
const read: SlideComparisonProps['readFile'] = async (_, path) =>
  readFileSync(join(desktop, path));
const side = (label: string, text: string, path = 'lesson/slide.md') => ({
  label,
  slide: { text, path, version: label },
});
const before = () => screen.getByRole('region', { name: 'Before' });
const current = () => screen.getByRole('region', { name: 'Current' });

const urls = new Map<string, Blob>();
const create = URL.createObjectURL;
const revoke = URL.revokeObjectURL;
let count = 0;
beforeAll(() => {
  URL.createObjectURL = (blob) => {
    if (!(blob instanceof Blob)) throw new Error('Expected a picture');
    const url = 'blob:picture-' + count++;
    urls.set(url, blob);
    return url;
  };
  URL.revokeObjectURL = (url) => {
    urls.delete(url);
  };
});
afterAll(() => {
  URL.createObjectURL = create;
  URL.revokeObjectURL = revoke;
});

it('shows a different key on each side with the original choices, feedback and pairs', () => {
  const source = readFileSync(
    join(desktop, 'quizzes/quizzes/slide-2.md'),
    'utf8',
  );
  const changed = source
    .replace('Smell', 'Sound')
    .replace(
      '"correctAnswer": 2',
      '"correctAnswer": 0, "feedback": "Count again"',
    );
  render(
    <SlideComparison
      left={side('Before', source)}
      right={side('Current', changed)}
      readFile={read}
    />,
  );
  const original = before().querySelector('article')?.textContent;
  const update = current().querySelector('article')?.textContent;
  expect(original).toContain('Smell');
  expect(original).not.toContain('Sound');
  expect(update).toContain('Sound');
  expect(update).toContain('Answer · 0');
  expect(update).toContain('Count again');
  for (const key of [
    'Penguin · Correct',
    'False',
    'Rook · Correct',
    'Kite · Correct',
    'Owl → Night',
    'Hawk → Day',
  ]) {
    expect(original).toContain(key);
    expect(update).toContain(key);
  }
});

it('keeps the slide language and text colours without applying other author styles', () => {
  const source =
    '<span lang="fr" style="color: #aa0000;">Oiseau</span> <span style="background-image: url(https://example.com);">Bird</span>';
  render(
    <SlideComparison
      left={side('Before', source)}
      right={side('Current', 'Normal')}
      readFile={read}
    />,
  );
  const word = before().querySelector<HTMLElement>('span[lang="fr"]');
  expect(word?.textContent).toBe('Oiseau');
  expect(word?.style.color).toBe('rgb(170, 0, 0)');
  expect(before().querySelector('[style*="url"]')).toBeNull();
});

it('shows ordinary text between horizontal rules', () => {
  render(
    <SlideComparison
      left={side('Before', '---\nFirst section\n---\nLast section')}
      right={side('Current', 'Normal')}
      readFile={read}
    />,
  );
  expect(before().querySelector('h2')?.textContent).toBe('First section');
});

it('shows a missing side separately from an empty slide', () => {
  render(
    <SlideComparison
      left={{ label: 'Before', slide: null }}
      right={side('Current', '  ')}
      readFile={read}
    />,
  );
  expect(before().textContent).toContain('No slide in this version');
  expect(current().textContent).toContain('Empty slide');
});

it('shows the text of an unsupported slide and still draws the other slide', () => {
  const source = ':::quiz\n```json\n{\n```\n:::';
  render(
    <SlideComparison
      left={side('Before', source)}
      right={side('Current', '# Still here')}
      readFile={read}
    />,
  );
  expect(before().querySelector('pre')?.textContent).toBe(source);
  expect(current().querySelector('h1')?.textContent).toBe('Still here');
});

it('uses the lesson directory and version for pictures, including a space in the file name', async () => {
  const path = 'media/media/slide-7.md';
  const source = readFileSync(join(desktop, path), 'utf8');
  const view = render(
    <SlideComparison
      left={side('Before', source, path)}
      right={side('Current', source, 'moved/birds.md')}
      readFile={async (version, file) => {
        if (version === 'Before') return read(version, file);
        if (
          version === 'Current' &&
          file === 'moved/Assets/Images/name with spaces.png'
        ) {
          return read(version, 'media/media/Assets/Images/pattern.png');
        }
        return null;
      }}
    />,
  );
  await waitFor(() =>
    expect(view.container.querySelectorAll('img')).toHaveLength(5),
  );
  expect(before().querySelectorAll('img')).toHaveLength(4);
  const old = before().querySelector<HTMLImageElement>('img[alt="Spaces"]');
  const moved = current().querySelector<HTMLImageElement>('img[alt="Spaces"]');
  expect(urls.get(old?.src ?? '')?.size).toBe(
    readFileSync(
      join(desktop, 'media/media/Assets/Images/name with spaces.png'),
    ).length,
  );
  expect(urls.get(moved?.src ?? '')?.size).toBe(
    readFileSync(join(desktop, 'media/media/Assets/Images/pattern.png')).length,
  );
  expect(current().textContent).toContain('Picture unavailable · Linked');
  fireEvent.error(moved ?? current());
  expect(current().textContent).toContain('Picture unavailable · Spaces');
  view.unmount();
  expect(urls.size).toBe(0);
});

it('ignores a late picture and reports a failed read without showing its error', async () => {
  let finish: (value: Uint8Array) => void = () => {
    throw new Error('No pending read');
  };
  const pending = new Promise<Uint8Array>((resolve) => {
    finish = resolve;
  });
  const props = (version: string) => (
    <SlideComparison
      left={side(version, '![Bird](./bird.png)')}
      right={side('Current', 'Hello')}
      readFile={async (name) => {
        if (name === 'Before') return pending;
        throw new Error('Internal path');
      }}
    />
  );
  const view = render(props('Before'));
  expect(before().textContent).toContain('Loading picture');
  view.rerender(props('Original'));
  await act(async () => finish(new Uint8Array([123])));
  expect(view.container.textContent).toContain('Picture unavailable · Bird');
  expect(view.container.textContent).not.toContain('Internal path');
  expect(view.container.querySelector('img')).toBeNull();
  expect(urls.size).toBe(0);
});

it('keeps markup, remote media, links and paths outside the lesson inactive', () => {
  const paths: string[] = [];
  const sources = [
    'https://example.com/a.png',
    '//example.com/a.png',
    './../a.png',
    './%2e%2e/a.png',
    './a.svg',
    '/a.png',
    'data:image/png;base64,A',
    './a\\b.png',
  ];
  const source = [
    ...sources.map((src) => '<img src="' + src + '" onerror="alert(1)" />'),
    '<p style="background:url(https://example.com)" contenteditable="true">Here</p>',
    '<audio autoplay src="https://example.com/sound"></audio>',
    '[Movie](https://example.com/movie)',
  ].join('\n\n');
  const active =
    '<script>alert(1)</script>\n\n<iframe src="https://example.com"></iframe>';
  const view = render(
    <SlideComparison
      left={side('Before', source)}
      right={side('Current', active)}
      readFile={async (_, path) => {
        paths.push(path);
        return null;
      }}
    />,
  );
  expect(before().textContent).toContain('Picture not shown');
  expect(current().querySelector('pre')?.textContent).toBe(active);
  expect(
    view.container.querySelector(
      'script,iframe,img,video,audio,a,button,[src],[onerror],[contenteditable],p[style]',
    ),
  ).toBeNull();
  expect(paths).toEqual([]);
});

const compare = (left: string, right: string, readFile = read) => (
  <SlideComparison
    left={side('Before', left)}
    right={side('Current', right)}
    readFile={readFile}
  />
);
const disclosure = (region: HTMLElement) => {
  const details = region.parentElement?.parentElement?.querySelector('details');
  if (!details) throw new Error('Expected the slide text');
  return details;
};
const sourceOf = (region: Element) => {
  const source = region.parentElement?.parentElement?.querySelector(
    'details pre[aria-label="' + region.getAttribute('aria-label') + ' text"]',
  );
  if (!source) throw new Error('Expected the source for this side');
  return source;
};
const label = (region: HTMLElement) =>
  disclosure(region).querySelector('summary')?.textContent;
const marked = (region: HTMLElement) =>
  Array.from(sourceOf(region).querySelectorAll('mark')).map(
    (mark) => mark.textContent,
  );
const drawn = (region: HTMLElement) =>
  Array.from(region.cloneNode(true).childNodes)
    .filter((child) => child.nodeName !== 'DETAILS')
    .map((child) => {
      if (child instanceof Element)
        child
          .querySelectorAll('.change-label')
          .forEach((label) => label.remove());
      return child.textContent;
    })
    .slice(1)
    .join(' ');

const quizSource = readFileSync(
  join(desktop, 'quizzes/quizzes/slide-2.md'),
  'utf8',
);
it.each([
  [
    'when the learner may move on',
    quizSource,
    '"moveOnCriteria": "completed"',
    '"moveOnCriteria": "not-applicable"',
  ],
  ['a comment', '# Birds\n\n<!-- Wren -->\n\nEnd', 'Wren', 'Swift'],
  ['the code language', '```python\nfly()\n```', 'python', 'ruby'],
  ['an unclosed comment', 'Birds\n\n<!--\nWren', 'Wren', 'Swift'],
])('marks a difference in %s that the slide does not draw', (_, text, a, b) => {
  render(compare(text, text.replace(a, b)));
  expect(drawn(before())).toBe(drawn(current()));
  expect(marked(before())).toEqual([expect.stringContaining(a)]);
  expect(marked(current())).toEqual([expect.stringContaining(b)]);
  for (const region of [before(), current()]) {
    expect(label(region)).toBe(
      'More changes in the slide text · 1 line differs',
    );
    expect(disclosure(region).open).toBe(true);
  }
});

it('keeps the text closed and unmarked when both versions are the same', () => {
  render(compare('# Birds\n\nWren', '# Birds\n\nWren'));
  for (const region of [before(), current()]) {
    expect(label(region)).toBe('View slide text');
    expect(marked(region)).toEqual([]);
    expect(disclosure(region).open).toBe(false);
  }
});

it('says where lines are missing and marks a moved line', () => {
  const view = render(compare('A\n\nB\n\nC\n', 'A\n\nC\n'));
  expect(marked(before()).join('').trim()).toBe('B');
  expect(marked(current())).toEqual([]);
  expect(disclosure(current()).textContent).toContain(
    '2 lines only in the other version',
  );
  expect(label(before())).toBe('View slide text · 2 lines differ');
  expect(label(current())).toBe('View slide text · 2 lines differ');

  view.rerender(compare('A\nB\n', 'B\nA\n'));
  expect(label(before())).toBe('View slide text · 2 lines differ');
  expect(marked(before())).toHaveLength(1);
  expect(marked(current())).toHaveLength(1);
});

it('names different line breaks without marking every line', () => {
  const view = render(compare('A\nB\nC\n', 'A\r\nB\r\nC\r\n'));
  expect(label(before())).toBe('View slide text · line breaks differ');
  expect(marked(current())).toEqual([]);
  view.rerender(compare('A\nB\nC\n', 'A\r\nD\r\nC\r\n'));
  expect(label(before())).toBe(
    'View slide text · 1 line differs · line breaks differ',
  );
  expect(marked(current()).join('').trim()).toBe('D');
  for (const changed of ['C\nB\n', 'A\nC\n']) {
    view.rerender(compare('A\nB', changed));
    expect(label(before())).toBe(
      'View slide text · 1 line differs · line breaks differ',
    );
  }
  expect(disclosure(before()).open).toBe(false);
});

it('shows how two empty slides differ and does not mark an added slide', () => {
  const view = render(compare('', ' \n'));
  expect(before().textContent).toContain('Empty slide');
  expect(label(before())).toBe(
    'More changes in the slide text · 1 line differs',
  );
  expect(marked(current())).toEqual([' \n']);
  view.rerender(
    <SlideComparison
      left={{ label: 'Before', slide: null }}
      right={side('Current', 'Wren')}
      readFile={read}
    />,
  );
  expect(label(current())).toBe('View slide text');
  expect(marked(current())).toEqual([]);
});

it('opens the text again when the next slide differs', () => {
  const view = render(compare('A', 'B\r\n'));
  disclosure(before()).open = false;
  view.rerender(compare('A', 'B\r\n'));
  expect(disclosure(before()).open).toBe(false);
  view.rerender(compare('A', 'C\r\n'));
  expect(disclosure(before()).open).toBe(true);
});

it.each([
  [2000, 'View slide text · 2 lines differ', 2],
  [2001, 'View slide text · detailed comparison unavailable', 0],
])('compares %i lines with two edits', (length, summary, marks) => {
  const lines = Array.from({ length }, (_, index) => 'Bird ' + index);
  const text = lines.join('\n');
  const changed = ['Wren', ...lines.slice(1, -1), 'Swift'].join('\n');
  render(compare(text, changed));
  for (const [region, source] of [
    [before(), text],
    [current(), changed],
  ] as const) {
    expect(label(region)).toBe(summary);
    expect(marked(region)).toHaveLength(marks);
    expect(disclosure(region).open).toBe(length === 2001);
    expect(sourceOf(region).textContent).toBe(source);
  }
});

const notShown = 'Picture not shown in this comparison';
it.each([
  ['https://a.example/bird.png', 'https://b.example/bird.png', notShown],
  ['./swan.svg', './wren.svg', notShown],
  ['./missing-swan.png', './missing-wren.png', 'Picture unavailable'],
  ['data:image/png;base64,AAAA', 'data:image/png;base64,BBBB', notShown],
])('says why and which picture is not drawn, %s', async (a, b, state) => {
  const picture = (src: string) => '<img alt="Bird" src="' + src + '" />';
  render(compare(picture(a), picture(b), async () => null));
  await waitFor(() => expect(drawn(current())).toBe(state + ' · Bird · ' + b));
  expect(drawn(before())).toBe(state + ' · Bird · ' + a);
});

it('does not present an unchanged SVG picture as missing or changed', () => {
  const text = '![Bird](./swan.svg)';
  render(compare(text, text));
  for (const region of [before(), current()]) {
    expect(drawn(region)).toBe(notShown + ' · Bird · ./swan.svg');
    expect(marked(region)).toEqual([]);
    expect(disclosure(region).open).toBe(false);
  }
});

it('reads Markdown pictures by the address the author wrote', async () => {
  const paths = new Set<string>();
  const source = [
    '![Bird](./Assets/Images/vögel.png)',
    '![Bird](<./a b.png>)',
    '![Bird][photo]',
    '![Bird](./Secrets/owl.png)',
    '![Bird](&#46;/&#46;&#46;/outside.png)',
    '[photo]: <./c d.png>',
  ].join('\n\n');
  render(
    compare(source, 'Normal', async (_, path) => {
      paths.add(path);
      return read('Before', 'media/media/Assets/Images/pattern.png');
    }),
  );
  await waitFor(() => expect(before().querySelectorAll('img')).toHaveLength(4));
  expect([...paths]).toEqual([
    'lesson/Assets/Images/vögel.png',
    'lesson/a b.png',
    'lesson/c d.png',
    'lesson/Secrets/owl.png',
  ]);
  expect(before().textContent).toContain('Bird · ./../outside.png');
});

it('keeps the pictures when the parent renders again', async () => {
  let reads = 0;
  const readFile: SlideComparisonProps['readFile'] = async () => {
    reads++;
    return read('Before', 'media/media/Assets/Images/pattern.png');
  };
  const text =
    '![Bird](./bird.png)\n\n:::quoteContent{author="A" avatar="./a.png"}\nHi\n:::';
  const view = render(compare(text, text, readFile));
  await waitFor(() =>
    expect(view.container.querySelectorAll('img')).toHaveLength(4),
  );
  const pictures = Array.from(view.container.querySelectorAll('img'));
  for (let i = 0; i < 5; i++) view.rerender(compare(text, text, readFile));
  expect(Array.from(view.container.querySelectorAll('img'))).toEqual(pictures);
  expect(pictures.every((picture) => picture.isConnected)).toBe(true);
  expect(reads).toBe(4);
});

it('never takes a missing picture from the other version', async () => {
  const picture = '![Bird](./bird.png)';
  render(
    compare(picture, picture, async (version) =>
      version === 'Current'
        ? read(version, 'media/media/Assets/Images/pattern.png')
        : null,
    ),
  );
  await waitFor(() => expect(current().querySelector('img')).not.toBeNull());
  await waitFor(() =>
    expect(before().textContent).toContain('Picture unavailable · Bird'),
  );
  expect(before().querySelector('img')).toBeNull();
});

it('shows where a link goes', () => {
  render(compare('[Birds](https://a.example/)', '[Birds](https://b.example/)'));
  expect(drawn(before())).toBe('Birds (https://a.example/)');
  expect(drawn(current())).toBe('Birds (https://b.example/)');
});

it('shows the passing score and which questions are ungraded', () => {
  render(
    compare(
      quizSource,
      quizSource
        .replace('"passingScore": 80', '"passingScore": 65')
        .replace('"grading": "exact"', '"grading": "none"'),
    ),
  );
  expect(drawn(before())).toContain('Passing score · 80%');
  expect(drawn(before())).not.toContain('Ungraded');
  expect(drawn(current())).toContain('Passing score · 65%');
  const ungraded = Array.from(current().querySelectorAll('article li')).filter(
    (item) => item.textContent?.includes('Ungraded'),
  );
  expect(ungraded).toHaveLength(1);
  expect(ungraded[0].textContent).toContain(
    'Name the sense a kiwi hunts with.',
  );
});

it('shows the text of a slide that cannot be drawn', () => {
  const deep = '> '.repeat(5000) + 'Wren';
  render(compare(deep, '# Still here'));
  expect(before().querySelector('pre')?.textContent).toBe(deep);
  expect(disclosure(before()).textContent).toContain(deep);
  expect(current().querySelector('h1')?.textContent).toBe('Still here');
});

// Check the preview independently of the complete source inside the disclosure.
const samples = new Map([
  ['fixtures/blocks/containers/slide-10.md', 'Cell 4'],
  ['fixtures/blocks/containers/slide-12.md', 'A keeper'],
  ['fixtures/blocks/containers/slide-13.md', 'Every bird has one good hour.'],

  ['fixtures/blocks/text/slide-11.md', 'a^2 + b^2'],
  ['fixtures/blocks/text/slide-12.md', 'Penguins have dense bones.'],
  ['fixtures/nested/nested/slide-2.md', 'Text of the danger box.'],
  ['fixtures/nested/nested/slide-10.md', 'Animated text in the left column.'],
  ['fixtures/media/media/slide-6.md', 'worksheet.txt'],
  ['fixtures/media/media/slide-9.md', 'clip.webm'],
  ['fixtures/media/media/slide-10.md', 'The tone starts and ends.'],
  ['fixtures/media/media/slide-11.md', 'aaaaaaaaaaa'],
  ['fixtures/lab/lab/slide-1.md', 'Invented scenario'],
  ['fixtures/lab/team/slide-1.md', 'Invented team exercise'],
  ['fixtures/quizzes/quizzes/slide-9.md', 'FLAG{feather}'],
  ['fixtures/quizzes/quizzes/slide-11.md', 'assert wings(2) == 4'],
  ['fixtures/odd-text/odd-text/slide-5.md', 'No questions'],
]);

for (const release of ['v0.28.0', 'v0.28.0-web']) {
  const projects = join(root, release, 'projects');
  const paths = readdirSync(projects, {
    recursive: true,
    encoding: 'utf8',
  }).filter((path) => path.endsWith('.md'));
  it.each(paths)(
    release + ' shows %s twice without editing or playing it',
    async (path) => {
      const source = readFileSync(join(projects, path), 'utf8');
      const storage = [
        JSON.stringify(localStorage),
        JSON.stringify(sessionStorage),
      ];
      const view = render(
        <SlideComparison
          left={side('Before', source, path)}
          right={side('Current', source, path)}
          readFile={async (_, file) => readFileSync(join(projects, file))}
        />,
      );
      await act(async () => Promise.resolve());
      expect(
        view.container.querySelector(
          'a,button,input,textarea,select,[contenteditable],audio,video,iframe,script',
        ),
      ).toBeNull();
      const regions = view.container.querySelectorAll('section[aria-label]');
      expect(regions).toHaveLength(2);
      for (const region of Array.from(regions)) {
        const heading = /^# (.+)$/m.exec(source)?.[1];
        const fallback = /odd-text\/slide-4\.md$/.test(path);
        if (fallback) {
          expect(region.querySelector(':scope > pre')?.textContent).toBe(
            source,
          );
        } else if (heading) {
          expect(region.querySelector('h1')?.textContent).toBe(heading);
        } else {
          expect(region.textContent).toContain(
            source ? 'A slide without a heading' : 'Empty slide',
          );
        }
        if (!fallback && source.trim()) {
          expect(sourceOf(region).textContent).toBe(source);
          expect(region.querySelectorAll('article')).toHaveLength(
            (
              source.match(
                /^:::(quiz|ctf|scenario|consoles|codeRunner|download)\b/gm,
              ) ?? []
            ).length,
          );
          expect(region.querySelectorAll('[role=note]')).toHaveLength(
            (
              source.match(
                /^:::(abstract|bug|danger|example|failure|info|note|question|quote|success|tip|warning)\b/gm,
              ) ?? []
            ).length,
          );
          expect(region.querySelectorAll('img')).toHaveLength(
            (source.match(/<img |!\[|avatar="/g) ?? []).length,
          );
          expect(region.querySelectorAll('table')).toHaveLength(
            (source.match(/<table\b|^\| --- /gm) ?? []).length,
          );
          const preview = Array.from(region.childNodes)
            .filter((child) => child.nodeName !== 'DETAILS')
            .map((child) => child.textContent)
            .join(' ');
          if (path === 'fixtures/blocks/text/slide-10.md') {
            expect(sourceOf(region).textContent).toContain('Egg --> Chick');
          }
          const sample = samples.get(path);
          if (sample) expect(preview).toContain(sample);
          for (const match of source.matchAll(
            /^:::(?:stepContent|tabContent|accordionContent|imageLabel|imageText)\{title="([^"]+)"/gm,
          )) {
            expect(preview).toContain(
              match[1].replace('&#xA;', '\n').replaceAll('&#x22;', '"'),
            );
          }
        }
      }
      view.unmount();
      expect(urls.size).toBe(0);
      expect([
        JSON.stringify(localStorage),
        JSON.stringify(sessionStorage),
      ]).toEqual(storage);
    },
  );
}

it('marks changed words in the preview and reveals the rest on both sides', () => {
  const tail = '\n\nSecond\n\nThird\n\nFourth\n\nFifth\n\nSixth';
  render(
    <SlideComparison
      left={side('Before', 'An old word' + tail)}
      right={side('Current', 'An extra word' + tail)}
      readFile={read}
    />,
  );
  expect(before().querySelector('p del')?.textContent).toBe('Removed old');
  expect(current().querySelector('p mark')?.textContent).toBe('Added extra');
  expect(before().querySelector('p')?.textContent).toContain('Removed');
  expect(current().querySelector('p')?.textContent).toContain('Added');
  expect(screen.queryByText('Sixth')).toBeNull();
  fireEvent.click(
    screen.getByRole('button', { name: 'Show the rest of the slide' }),
  );
  expect(screen.getAllByText('Sixth')).toHaveLength(2);
});

it('shows removed and added words in reading order in inline paragraphs, lists and cells', () => {
  const body = (word: string) =>
    '# A ' +
    word +
    ' title\n\nA ' +
    word +
    ' paragraph.\n\n* A ' +
    word +
    ' item\n\n| Name |\n| --- |\n| A ' +
    word +
    ' cell |';
  const view = render(
    <SlideComparison
      inline
      left={side('Before', body('red'))}
      right={side('Current', body('blue'))}
      readFile={read}
    />,
  );
  for (const tag of ['h1', 'p', 'li', 'td']) {
    expect(view.container.querySelector(tag + ' del')?.textContent).toBe(
      'Removed red',
    );
    expect(view.container.querySelector(tag + ' mark')?.textContent).toBe(
      'Added blue',
    );
  }
  expect(view.container.querySelectorAll('details')).toHaveLength(1);
});
it('keeps both versions of a changed code block in place in inline view', () => {
  const body = (line: string) => 'Start\n\n```js\n' + line + '\n```\n\nEnd';
  const view = render(
    <SlideComparison
      inline
      left={side('Before', body('one'))}
      right={side('Current', body('two'))}
      readFile={read}
    />,
  );
  expect(view.container.querySelector('section')?.textContent).toMatch(
    /Start.*Removed.*one.*New.*two.*End/s,
  );
  expect(view.container.querySelectorAll('section')).toHaveLength(1);
});

it.each([false, true])(
  'marks a small change to a quiz question and its answer with inline set to %s',
  (inline) => {
    const question = (port: number, protocol: string) =>
      ':::quiz\n```json\n' +
      JSON.stringify({
        title: 'Check yourself',
        passingScore: 80,
        questions: [
          {
            cmi5QuestionId: 'q1',
            question: 'Which port does ' + protocol + ' use?',
            type: 'number',
            typeAttributes: { grading: 'exact', correctAnswer: port },
          },
        ],
      }) +
      '\n```\n:::';
    const view = render(
      <SlideComparison
        inline={inline}
        left={side('Before', question(443, 'HTTPS'))}
        right={side('Current', question(80, 'HTTP'))}
        readFile={read}
      />,
    );
    expect(view.container.querySelectorAll('article')).toHaveLength(
      inline ? 1 : 2,
    );
    expect(
      Array.from(
        view.container.querySelectorAll('article del'),
        (node) => node.textContent,
      ),
    ).toEqual(['Removed HTTPS', 'Removed 443']);
    expect(
      Array.from(
        view.container.querySelectorAll('article mark'),
        (node) => node.textContent,
      ),
    ).toEqual(['Added HTTP', 'Added 80']);
    expect(view.container.querySelector('details')?.open).toBe(false);
  },
);

it('leaves the full stop with the original sentence', () => {
  render(compare('Start here.', 'Stop here. More.'));
  expect(current().querySelector('p mark:last-of-type')?.textContent).toBe(
    'Added More.',
  );
});

it('keeps the two whole tables inline when a new column changes the structure', () => {
  const old = '| Name |\n| --- |\n| Wren |';
  const now = '| Name | Size |\n| --- | --- |\n| Wren | Small |';
  const view = render(
    <SlideComparison
      inline
      left={side('Before', old)}
      right={side('Current', now)}
      readFile={read}
    />,
  );
  const area = view.container.querySelector('section');
  expect(area?.querySelectorAll('table')).toHaveLength(2);
  expect(area?.textContent).toMatch(
    /Removed.*Name.*Wren.*New.*Name.*Size.*Wren.*Small/s,
  );
});

it('draws ordinary diagrams and shows the code of the others', () => {
  const label = (text: string) => `graph TD\nA["${text}"] --> B`;
  const inBird = (line: string) => `classDiagram\nclass Bird {\n  ${line}\n}`;
  const generic = '~1~img src=https:example.com/bird.png~2~';
  const ordinary = [
    label('Wren’s “first” ‘nest’… → 5 € or $5'),
    label('R&D, eggs & more<br>TCP/IP, 50 %, ~10 eggs, 2 < 3'),
    label('Bird #1 in C#; 雀、巣。'),
    '%% The first weeks\n%%without a space\n\ngraph TD\nA --> B',
    'graph TD\nA --> B\nstyle A fill:#fff,stroke:#333;',
    inBird('#List~Egg~ eggs'),
    'journey\ntitle Day\nsection Morning\nSing: 5: Wren',
    'gitGraph\ncommit id: "one"\nbranch nest',
  ];
  const others = [
    label('#60;img#62;'),
    label('#amp;lt;'),
    label('R&lt;D'),
    label('R&ltD'),
    label('ﬂ°°60¶ß'),
    label('é#60;'),
    label("<img src='bird.png'>"),
    label("Bird <img src='/%%{init: {}}%%/example.com/bird.png'>"),
    label("Bird <img srcset=', #47;/example.com/bird.png 1x'>"),
    label('<< img src=https:example.com/bird.png >'),
    label(`<1 <= ${generic}`),
    inBird(`+String${generic} x`),
    inBird(`+fly(${generic} x) int`),
    inBird(generic),
    `classDiagram\nBird --> Owl : ${generic}`,
    `erDiagram\nBIRD {\n  string${generic} x\n}`,
    `erDiagram\nBIRD {\n  string x "${generic}"\n}`,
    'graph TD\nA --> B\nstyle A fill:url(bird.png)',
    'graph TD\nA --> B\nstyle A fill:#fff;#47;',
    'graph TD\nA@{ img: "bird.png" }',
    'graph TD\nclick A href "bird"',
    '%%{init: {"themeCSS": "svg {}"}}%%\ngraph TD\nA --> B',
    '%% graph TD\nC4Context',
    '---\ntitle: Birds\n---\ngraph TD\nA --> B',
  ];
  expect(ordinary.filter((code) => !isOrdinary(code))).toEqual([]);
  expect(others.filter(isOrdinary)).toEqual([]);
});

it('draws both forms of a changed diagram and compares their code on request', async () => {
  const diagram = (bird: string) =>
    [
      '```mermaid',
      'graph TD',
      '%% The first weeks',
      'Nest["50 % sand & clay<br/>wet/dry"] <-->|2 < 3| Egg',
      'style Nest fill:#fff,stroke:#333;',
      'Egg --> ' + bird,
      '```',
    ].join('\n');
  // The page of this test cannot tell what is in view, so nothing waits for it.
  const { IntersectionObserver } = window;
  Reflect.deleteProperty(window, 'IntersectionObserver');
  render(compare(diagram('Chick'), diagram('Gosling')));
  for (const [region, bird] of [
    [before(), 'Chick'],
    [current(), 'Gosling'],
  ] as const)
    expect(
      (await within(region).findByText(RegExp(bird))).closest('[inert]'),
    ).not.toBeNull();
  Object.assign(window, { IntersectionObserver });
  expect(before().querySelector('del')).toBeNull();
  fireEvent.click(within(current()).getByRole('button', { name: 'View code' }));
  expect(before().querySelector('del')?.textContent?.trim()).toBe(
    'Removed Egg --> Chick',
  );
  expect(current().querySelector('mark')?.textContent?.trim()).toBe(
    'Added Egg --> Gosling',
  );
});

const tab = (name: string, text = name) =>
  ':::tabContent{title="' + name + '"}\n' + text + '\n:::';
const tabs = (...parts: string[]) => ['::::tabs', ...parts, '::::'].join('\n');
const note = (...parts: string[]) => ':::note\n' + parts.join('\n\n') + '\n:::';
const code = (...lines: string[]) => ['```js', ...lines, '```'].join('\n');
it.each([
  [
    'blank lines between tabs',
    tabs(tab('Wren'), tab('Owl')),
    tabs('', tab('Wren'), '', '', tab('Owl'), ''),
    '1 spaces',
    [],
  ],
  [
    'a space before the next line',
    'Wren\nand owl',
    'Wren &#x20; \nand owl',
    '1 spaces',
    [],
  ],
  ['a space at the end', 'Wren\n\nOwl', 'Wren\n\nOwl &#x20;', '1 spaces', []],
  [
    'a changed word beside other blank lines',
    tabs(tab('Wren'), tab('Owl')),
    tabs(tab('Wren', 'Robin'), '', tab('Owl')),
    '1 changes',
    ['Removed Wren', 'Added Robin'],
  ],
  [
    'added words in place of a space',
    'See a wren.',
    'See a small brown wren.',
    '1 changes',
    ['Added small brown'],
  ],
  [
    'an added line of code',
    code('one'),
    code('one', 'two'),
    '1 changes',
    ['Added two'],
  ],
  [
    'a removed paragraph in a note',
    note('Wren', 'Owl'),
    note('Wren'),
    '1 changes',
    ['Removed Owl'],
  ],
  [
    'a paragraph in a note that becomes two',
    ':::note\nWren\nOwl\n:::',
    note('Wren', 'Owl'),
    '1 changes',
    ['Removed Owl', 'Added Owl'],
  ],
  [
    'a changed word beside code',
    note('Wren', code('one')),
    note('Owl', code('one')),
    '1 changes',
    ['Removed Wren', 'Added Owl'],
  ],
  [
    'a block that moved up',
    'Wren\n\nOwl\n\nSwift',
    'Swift\n\nWren\n\nOwl',
    '1 changes',
    ['Moved up'],
  ],
  [
    'a block that moved down beside a new one',
    'Wren\n\nOwl\n\nSwift',
    'Robin\n\nOwl\n\nSwift\n\nWren',
    '2 changes',
    ['Added Robin', 'Moved down'],
  ],
])('marks only what %s changes', (_, left, right, heading, marks) => {
  render(
    <SlideComparison
      header={(count, kind) => (
        <h1>
          {count} {kind ?? 'changes'}
        </h1>
      )}
      left={side('Before', left)}
      right={side('Current', right)}
      readFile={read}
    />,
  );
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(heading);
  expect(disclosure(before()).open).toBe(false);
  if (!marks.length)
    expect(current().textContent).toBe(
      before().textContent?.replace('Before', 'Current'),
    );
  const shown = [before(), current()].flatMap((region) =>
    screen
      .queryAllByText(/^(Removed|Added|Moved)/)
      .filter((mark) => region.contains(mark))
      .map((mark) =>
        (mark.textContent?.startsWith('Moved')
          ? mark
          : mark.parentElement
        )?.textContent?.trim(),
      ),
  );
  expect(shown.sort()).toEqual([...marks].sort());
});

it.each([
  ['quiz completion', quizSource, 'attempted', 'passed', 'kiwi', 'robin'],
  ['quiz navigation', quizSource, 'completed', 'passed', 'kiwi', 'robin'],
  [
    'link destination',
    'See [birds][b].\n\n[b]: https://example.com/a\n\nFly fast.',
    '/a',
    '/b',
    'fast',
    'slow',
  ],
  [
    'slide settings',
    '---\ntitle: One\n---\nFly fast.',
    'One',
    'Two',
    'fast',
    'slow',
  ],
  [
    'text colour',
    '<span style="color:#abcabc">Bird</span>\n\nFly fast.',
    'abcabc',
    'defdef',
    'fast',
    'slow',
  ],
])(
  'shows the changed %s as well as a marked word',
  (_, text, old, next, a, b) => {
    const changed = text.replace(old, next).replace(a, b);
    const view = render(
      <SlideComparison
        header={(count) => <h1>{count}</h1>}
        left={side('Before', text)}
        right={side('Current', changed)}
        readFile={read}
      />,
    );
    expect(view.container.querySelector('section mark')?.textContent).toContain(
      b,
    );
    expect(label(before())).toContain('More changes in the slide text');
    expect(disclosure(before()).open).toBe(true);
    expect(view.container.querySelector('h1')?.textContent).toBe('2');
  },
);

it('opens the slide text for an invisible space before punctuation', () => {
  render(compare('Wait, now!', 'Wait, now !'));
  expect(disclosure(before()).open).toBe(true);
  expect(label(before())).toContain('More changes in the slide text');
});

it.each([false, true])(
  'marks an inserted list item with inline set to %s',
  (inline) => {
    const view = render(
      <SlideComparison
        inline={inline}
        left={side('Before', '- Wren\n- Swift')}
        right={side('Current', '- Wren\n- Heron\n- Swift')}
        readFile={read}
      />,
    );
    expect(view.container.querySelector('li mark')?.textContent).toBe(
      'Added Heron',
    );
    expect(view.container.querySelector('li del')).toBeNull();
  },
);

it('marks one word inside the changed accordion part', () => {
  const text =
    '::::accordion\n:::accordionContent{title="Birds"}\n\nSee the wren.\n:::\n::::';
  render(compare(text, text.replace('wren', 'owl')));
  expect(before().querySelector('del')?.textContent).toBe('Removed wren');
  expect(current().querySelector('mark')?.textContent).toBe('Added owl');
});

it('opens the changed source when a slide cannot be drawn', () => {
  const text = ':::quiz\n```json\n{ broken\n```\n:::';
  render(compare(text, text.replace('broken', 'incomplete')));
  expect(disclosure(before()).open).toBe(true);
  expect(marked(current())).toEqual(['{ incomplete\n']);
});

it('describes both pull choices as different without implying a removal', () => {
  render(
    <SlideComparison
      alternatives
      left={side('Before', 'See a wren.\n\n```txt\nWren\n```\n\nExtra')}
      right={side('Current', 'See a robin.\n\n```txt\nRobin\n```')}
      readFile={read}
    />,
  );
  for (const region of [before(), current()]) {
    expect(region.querySelector('p mark')?.textContent).toMatch(/^Different /);
    expect(region.querySelector('code mark')?.textContent).toMatch(
      /^Different /,
    );
    expect(region.textContent).not.toMatch(/Removed|Added/);
    expect(region.querySelector('del')).toBeNull();
  }
  expect(before().textContent).toContain('Different Extra');
});

it('pairs an edited paragraph with its original after an insertion', () => {
  const original = 'The laptop sends a request to the server.';
  const edit = original.replace('laptop', 'phone');
  render(compare(original, 'Here is another idea.\n\n' + edit));
  expect(before().querySelector('del')?.textContent).toBe('Removed laptop');
  expect(current().querySelector('mark')?.textContent).toBe('Added phone');
});

it('uses whole paragraphs for a slide with hundreds of edits', () => {
  const slide = (word: string) =>
    Array.from({ length: 250 }, (_, i) => 'Bird ' + i + ' is ' + word).join(
      '\n\n',
    );
  render(compare(slide('red'), slide('blue')));
  expect(current().querySelectorAll('.changed-block')).toHaveLength(250);
  expect(current().querySelector('mark')).toBeNull();
  expect(current().textContent).toContain('Bird 249 is blue');
});

const scenarioText =
  ':::scenario\n{"name":"Lab","uuid":"aaa","defaultClassId":""}\n:::';
const nestedQuiz = [
  ':::::accordion',
  '::::accordionContent{title="Birds"}',
  'See the wren.',
  '',
  ':::quiz',
  '{ "passingScore": 50, "completionRequired": "attempted", "questions": [] }',
  ':::',
  '',
  '::::',
  ':::::',
].join('\n');
it.each([
  ['lab', scenarioText, 'aaa', 'bbb'],
  ['quiz inside an accordion', nestedQuiz, 'attempted', 'passed'],
  ['video label', '::youtube[Birds]{#abc}', 'Birds', 'Owls'],
])(
  'names a changed setting of a %s that its card does not show',
  (_, text, old, next) => {
    const view = render(compare(text, text.replace(old, next)));
    expect(view.container.querySelectorAll('section > pre')).toHaveLength(0);
    expect(drawn(before())).toBe(drawn(current()));
    expect(label(before())).toBe(
      'More changes in the slide text · 1 line differs',
    );
    expect(disclosure(before()).open).toBe(true);
    expect(marked(current())).toEqual([expect.stringContaining(next)]);
    if (!text.includes('wren')) return;
    view.rerender(
      compare(text, text.replace(old, next).replace('wren', 'owl')),
    );
    expect(label(before())).toContain('More changes in the slide text');
  },
);

const birds = 'See the owl, then go.\n\nSee an owl then go home.';
const list = '3. The wren, an owl\n4. Swift';
it.each([
  ['an added paragraph', 'Wren', 'Wren\n\nA new line.'],
  ['a removed paragraph', 'Wren\n\nOwl\n\nSwift', 'Wren\n\nSwift'],
  ['a new list item', '- Wren\n- Owl', '- Wren\n- A new bird\n- Owl'],
  ['a new numbered item', list, list.replace('4.', '4. Owl\n5.')],
  ['an inserted word', birds, birds.replace('go home', 'the go home')],
  ['an inserted comma', birds, birds.replace('owl then', 'owl, then')],
  ['a deleted word', birds, birds.replace('See an owl', 'See owl')],
  ['another picture', '![Bird](./owl.svg)', '![Bird](./wren.svg)'],
])('leaves the text closed when %s has its mark', (_, left, right) => {
  render(
    <SlideComparison
      header={(count, lines) => (
        <h1>
          {count} {lines ? 'lines' : 'changes'}
        </h1>
      )}
      left={side('Before', left)}
      right={side('Current', right)}
      readFile={async () => null}
    />,
  );
  expect(label(before())).toMatch(/^View slide text · \d lines? differs?$/);
  expect(disclosure(before()).open).toBe(false);
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
    '1 changes',
  );
});

const tradingQuiz = (first: string, second: string, question: string) =>
  ':::quiz\n```json\n' +
  JSON.stringify(
    {
      completionRequired: first,
      moveOnCriteria: second,
      questions: [
        {
          cmi5QuestionId: 'q',
          question,
          type: 'number',
          typeAttributes: { grading: 'exact', correctAnswer: 1 },
        },
      ],
    },
    null,
    1,
  ) +
  '\n```\n:::';
it.each([
  [
    'two settings that trade values',
    quizSource.replace('"attempted"', '"failed"'),
    (text: string) =>
      text
        .replace('"failed"', '"other"')
        .replace('"completed"', '"failed"')
        .replace('"other"', '"completed"')
        .replace('kiwi', 'robin'),
  ],
  [
    'a comment that moved',
    '<!-- Later -->\n\nSee a wren.\n\nFly.',
    () => 'See an owl.\n\n<!-- Later -->\n\nFly.',
  ],
  [
    'a space on another line',
    'See a wren.\nGo now!',
    () => 'See an owl.\nGo now !',
  ],
  ['another list sign', '- Wren', () => '* Wren'],
  ['signs that a bold word brings', 'See the wren.', () => 'See the **wren**.'],
  [
    'another picture description',
    'A wren\n\n![A bird](./a.png)',
    () => 'A wren\n\n![An owl](./a.png)',
  ],
  [
    'another description beside a changed word',
    ':::note\nSee ![a bird](./a.png) here.\n:::',
    () => ':::note\nSee ![an owl](./a.png) there.\n:::',
  ],
  [
    'another picture width',
    '<img src="./a.png" alt="Bird" width="320" />',
    () => '<img src="./a.png" alt="Bird" width="200" />',
  ],
  [
    'another sign in a quiz setting beside a changed word',
    quizSource.replace('"attempted"', '"quiz-1"'),
    (text: string) =>
      text.replace('"quiz-1"', '"quiz_1"').replace('kiwi', 'robin'),
  ],
  [
    'a setting that becomes negative beside a changed word',
    quizSource.replace('"attempted"', '5'),
    (text: string) =>
      text
        .replace('"completionRequired": 5', '"completionRequired": -5')
        .replace('kiwi', 'robin'),
  ],
  [
    'another table alignment beside a changed cell',
    '| Name |\n| --- |\n| Wren |',
    () => '| Name |\n| :-: |\n| Owl |',
  ],
  [
    'settings that trade values in a rewritten quiz',
    tradingQuiz(
      'passed',
      'completed',
      'Which port does the server of the company use when it answers a request?',
    ),
    () =>
      tradingQuiz(
        'completed',
        'passed',
        'Name one bird that lives in the forest and sings before sunrise every day.',
      ),
  ],
])('opens the text for %s', (_, left, change) => {
  const right = change(left);
  expect(right).not.toBe(left);
  render(compare(left, right));
  expect(label(before())).toContain('More changes in the slide text');
  expect(disclosure(before()).open).toBe(true);
});

it('shows a rewritten paragraph whole on both sides', () => {
  render(
    compare(
      'The laptop asks the server for a page, and the server sends it.',
      'Birds move in the autumn because food is hard to find in winter.',
    ),
  );
  expect(before().querySelector('p')?.textContent).toContain('The laptop asks');
  expect(before().querySelector('p del')).toBeNull();
  expect(current().querySelector('p mark')).toBeNull();
  expect(label(before())).toBe('View slide text · 1 line differs');
});

it('shows long rewritten paragraphs whole and still marks a small edit in one', () => {
  const long = (name: string) =>
    Array.from({ length: 900 }, (_, i) => (i % 2 ? name + i : 'bird')).join(
      ' ',
    );
  const text = long('wren');
  const view = render(compare(text, long('owl')));
  expect(current().querySelector('p mark')).toBeNull();
  expect(label(before())).toBe('View slide text · 1 line differs');
  view.rerender(compare(text, text.replace('wren451', 'heron')));
  expect(current().querySelector('p mark')?.textContent).toBe('Added heron');
});

const breaks = readFileSync(join(desktop, 'blocks/text/slide-3.md'), 'utf8');
it.each([
  ['two spaces', breaks, 'break', 'end'],
  ['a backslash', 'Room one\\\nThe laptop asks.', 'laptop', 'phone'],
  ['a tag', 'Room one<br />The laptop asks.', 'laptop', 'phone'],
  ['a tag in a cell', '| A |\n| --- |\n| One<br />two |', 'two', 'three'],
  ['a tag in a note', ':::note\nOne<br />two\n:::', 'two', 'three'],
  ['a picture', 'See ![Bird](./owl.svg) the laptop.', 'laptop', 'phone'],
])('marks a word beside a line break written as %s', (_, text, old, next) => {
  const view = render(compare(text, text.replace(old, next)));
  expect(view.container.querySelector('section > pre')).toBeNull();
  expect(before().querySelector('del')?.textContent).toBe('Removed ' + old);
  expect(current().querySelector('mark')?.textContent).toBe('Added ' + next);
  expect(label(before())).toBe('View slide text · 1 line differs');
});

it.each([false, true])(
  'opens the text when a slide cannot be drawn with inline set to %s',
  (inline) => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    jest.mocked(getAdmonitionIcon).mockImplementation(() => {
      throw new Error('No icon');
    });
    const text = ':::note\nSee a wren.\n:::';
    const view = render(
      <SlideComparison
        inline={inline}
        left={side('Before', text)}
        right={side('Current', text.replace('wren', 'owl'))}
        readFile={read}
      />,
    );
    jest.restoreAllMocks();
    const details = view.container.querySelector('details');
    expect(details?.open).toBe(true);
    expect(details?.textContent).toContain('More changes in the slide text');
  },
);

describe('random edits', () => {
  const slides = readdirSync(desktop, { recursive: true, encoding: 'utf8' })
    .filter((path) => path.endsWith('.md'))
    .map((path) => readFileSync(join(desktop, path), 'utf8'))
    .filter((text) => text.trim() && text.length < 1500);
  const pieces = (text: string) =>
    text.match(/[\p{L}\p{M}\p{N}_]+|[^\s\p{L}\p{M}\p{N}_]|\s+/gu) ?? [];
  // A picture counts by its file alone, and colours or numbers of a list by nothing.
  const picture = async () => null;
  // A diagram is drawn later, so its code stands for it here.
  const drawing = (text: string) =>
    renderToStaticMarkup(
      <SlidePreview
        slide={side('Slide', text.replace('```mermaid', '```text')).slide}
        readFile={picture}
      />,
    )
      .replace(/ [\w-]+="[^"]*"/g, '')
      .replace(/(Loading picture|in this comparison) · [^<]* · /g, '$1 · ');
  // What stays when all marks and all blocks that are marked whole are taken away.
  const unmarkedParts = () => {
    const sides = [before(), current()].map((side) => side.cloneNode(true));
    const isElement = (node: Node): node is HTMLElement =>
      node instanceof HTMLElement;
    const [left, right] = sides.filter(isElement);
    const rows = Array.from(left.children, (row, i) => [
      row,
      right.children[i],
    ]);
    for (const row of rows) {
      const isWhole = row.some((side) =>
        side.querySelector(':scope > .change-label'),
      );
      const hasLines = row.some((side) =>
        side.querySelector('pre code del, pre code mark'),
      );
      if (isWhole && !hasLines) row.forEach((side) => side.remove());
    }
    return [left, right].map((side) => {
      side
        .querySelectorAll(
          'h6.MuiTypography-subtitle2, del, mark, .change-label',
        )
        .forEach((mark) => mark.remove());
      return side.textContent?.replace(/\s/g, '');
    });
  };

  it('are marked in the drawing, or the slide text is open', () => {
    const logged = jest.spyOn(console, 'error');
    let seed = 7;
    const random = (size: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % size;
    };
    const signs = ['-', '_', '*', '!', '5', ':', '"', '|', '#', 'heron'];
    let closed = 0;
    for (let run = 0; run < 400; run++) {
      const text = slides[run % slides.length];
      const parts = pieces(text);
      const places = parts.flatMap((part, i) => (part.trim() ? [i] : []));
      const edits = Array.from({ length: 1 + random(2) }, () => {
        const at = places[random(places.length)],
          other = places[random(places.length)];
        const sign = signs[random(signs.length)];
        const choices: [number, string][][] = [
          [[at, sign]],
          [[at, '']],
          [[at, parts[at] + ' ' + sign]],
          [
            [at, parts[other]],
            [other, parts[at]],
          ],
        ];
        return choices[random(choices.length)];
      });
      const apply = (changes: [number, string][]) => {
        const copy = [...parts];
        for (const [at, part] of changes) copy[at] = part;
        return copy.join('');
      };
      const changed = apply(edits.flat());
      if (changed === text) continue;
      const view = render(compare(text, changed, picture));
      if (!disclosure(before()).open) {
        closed++;
        const where = { text, changed };
        const [left, right] = unmarkedParts();
        expect({ ...where, left }).toEqual({ ...where, left: right });
        const original = drawing(text);
        for (const edit of edits)
          if (apply(edit) !== text)
            expect({
              ...where,
              edit,
              isDrawn: drawing(apply(edit)) !== original,
            }).toEqual({ ...where, edit, isDrawn: true });
      }
      view.unmount();
    }
    // Edits of plain words must not all end in the slide text.
    expect(closed).toBeGreaterThan(30);
    const problems = logged.mock.calls.filter(([message]) =>
      String(message).includes('unique "key"'),
    );
    logged.mockRestore();
    expect(problems).toEqual([]);
  }, 60_000);
});
