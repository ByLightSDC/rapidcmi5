import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import type { SlideComparisonProps } from './SlideComparison';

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
  let component: typeof import('./SlideComparison').SlideComparison | undefined;
  Object.assign(script, {
    require,
    ready: (value: typeof component) => {
      component = value;
    },
  });
  script.textContent = `((require) => {
    ${code}
    document.currentScript.ready(comparison.SlideComparison);
  })(document.currentScript.require)`;
  try {
    document.head.appendChild(script);
    if (!component) throw new Error('Slide comparison did not load');
    return component;
  } finally {
    script.remove();
  }
}

const SlideComparison = loadComparison();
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
  const details = region.querySelector('details');
  if (!details) throw new Error('Expected the slide text');
  return details;
};
const label = (region: HTMLElement) =>
  disclosure(region).querySelector('summary')?.textContent;
const marked = (region: HTMLElement) =>
  Array.from(disclosure(region).querySelectorAll('mark')).map(
    (mark) => mark.textContent,
  );
const drawn = (region: HTMLElement) =>
  Array.from(region.childNodes)
    .filter((child) => child.nodeName !== 'DETAILS')
    .map((child) => child.textContent)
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
    expect(label(region)).toBe('View slide text · 1 line differs');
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
  view.rerender(compare('A', 'A\n'));
  expect(label(before())).toBe('View slide text · line breaks differ');
  expect(disclosure(before()).open).toBe(true);
});

it('shows how two empty slides differ and does not mark an added slide', () => {
  const view = render(compare('', ' \n'));
  expect(before().textContent).toContain('Empty slide');
  expect(label(before())).toBe('View slide text · 1 line differs');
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
  const view = render(compare('A', 'B'));
  disclosure(before()).open = false;
  view.rerender(compare('A', 'B'));
  expect(disclosure(before()).open).toBe(false);
  view.rerender(compare('A', 'C'));
  expect(disclosure(before()).open).toBe(true);
});

it.each([
  [2000, 'View slide text · 2 lines differ', 2],
  [2001, 'Slide text differs · detailed comparison unavailable', 0],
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
    expect(disclosure(region).open).toBe(true);
    expect(disclosure(region).querySelector('pre')?.textContent).toBe(source);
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
  expect(before().querySelector(':scope > pre')?.textContent).toBe(deep);
  expect(disclosure(before()).textContent).toContain(deep);
  expect(current().querySelector('h1')?.textContent).toBe('Still here');
});

// Check the preview independently of the complete source inside the disclosure.
const samples = new Map([
  ['fixtures/blocks/containers/slide-10.md', 'Cell 4'],
  ['fixtures/blocks/containers/slide-12.md', 'A keeper'],
  ['fixtures/blocks/containers/slide-13.md', 'Every bird has one good hour.'],
  ['fixtures/blocks/text/slide-10.md', 'Egg --> Chick'],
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
          expect(region.querySelector('details pre')?.textContent).toBe(source);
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
