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
  expect(before().textContent).toContain('Picture unavailable');
  expect(current().querySelector('pre')?.textContent).toBe(active);
  expect(
    view.container.querySelector(
      'script,iframe,img,video,audio,a,button,[src],[onerror],[contenteditable],p[style]',
    ),
  ).toBeNull();
  expect(paths).toEqual([]);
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
