import { expect, it, vi } from 'vitest';
import {
  mkdir,
  mkdtemp,
  rm,
  writeFile,
  symlink,
  readFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import AdmZip from 'adm-zip';
import { buildCmi5 } from '../build/buildCmi5';
import { zipCmi5 } from '../build/outputs';

it('packs the course manifest, listed slides and their local media', async () => {
  const root = await mkdtemp(join(tmpdir(), 'course-package-'));
  try {
    const player = join(root, 'player');
    const course = join(root, 'checkout');
    const files = {
      'RC5.yaml': `courseTitle: Example
courseId: https://example.com/demo
blocks:
  - blockName: Introduction
    aus:
      - auName: Start
        dirPath: demo/start
        slides:
          - slideTitle: Hello
            filepath: demo/start/hello.md
`,
      'start/hello.md':
        '![Map](./Assets/Images/a%20map.png)\n<a href="guide.pdf">Read</a>',
      'start/Assets/Images/a map.png': 'map bytes',
      'start/guide.pdf': 'guide bytes',
      'start/Assets/Images/other.png': 'second map',
    };
    const extras = [
      '.git/config',
      '.env',
      'notes.txt',
      'draft.md',
      'start/draft.md',
      'other/Assets/Images/other.png',
      'start/Assets/.cache/file',
      'start/Assets/.entry',
      'start/notes.txt',
      'other/hello.md',
    ];
    for (const [file, content] of Object.entries({
      ...files,
      ...Object.fromEntries(extras.map((file) => [file, 'extra bytes'])),
    })) {
      const target = join(course, file);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, content);
    }
    await writeFile(join(root, 'outside.png'), 'extra bytes');
    await symlink(
      join(root, 'outside.png'),
      join(course, 'start/Assets/alias.png'),
    );
    await mkdir(player);
    for (const file of ['index.html', 'cfg.json', 'favicon.ico']) {
      await writeFile(join(player, file), '{}');
    }
    await buildCmi5(course, player);
    const archive = new AdmZip(zipCmi5(player, join(root, 'demo.zip')));
    const prefix = 'compiled_course/blocks/demo/';
    for (const [file, content] of Object.entries(files)) {
      expect(archive.readAsText(prefix + file)).toBe(content);
    }
    expect(
      archive
        .getEntries()
        .filter(
          (entry) =>
            !entry.isDirectory &&
            archive.readAsText(entry).includes('extra bytes'),
        )
        .map((entry) => entry.entryName),
    ).toEqual([]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

async function fixture(run: (course: string, player: string) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), 'course-files-'));
  const course = join(root, 'source');
  const player = join(root, 'player');
  try {
    await mkdir(join(course, 'start/text'), { recursive: true });
    await mkdir(player);
    for (const name of ['index.html', 'cfg.json', 'favicon.ico'])
      await writeFile(join(player, name), '{}');
    await writeFile(
      join(course, 'RC5.yaml'),
      `courseTitle: Example
courseId: https://example.com/demo
blocks:
  - blockName: Intro
    aus:
      - auName: Start
        dirPath: demo/start
        slides:
          - slideTitle: Welcome
            filepath: demo/start/text/one.md
          - slideTitle: Next
            filepath: two.md
`,
    );
    await writeFile(join(course, 'start/text/one.md'), 'Welcome');
    await writeFile(join(course, 'start/two.md'), 'Next page');
    await run(course, player);
  } finally {
    vi.restoreAllMocks();
    await rm(root, { recursive: true, force: true });
  }
}

const output = (player: string) => join(player, 'compiled_course/blocks/demo');

it('loads a page named by its ending', async () =>
  fixture(async (course, player) => {
    const data = await buildCmi5(course, player);
    expect(data?.blocks[0].aus[0].slides[1].content).toBe('Next page');
    expect(await readFile(join(output(player), 'start/two.md'), 'utf8')).toBe(
      'Next page',
    );
  }));

it.each(['course', 'override'])(
  'resolves both %s logos from the lesson page',
  async (kind) =>
    fixture(async (course, player) => {
      const courseTheme = {
        logo: {
          light: { relativePath: '../light.svg' },
          dark: { relativePath: './night.svg' },
        },
      };
      if (kind === 'course') {
        await writeFile(
          join(course, 'RC5.yaml'),
          'courseTheme: ' + JSON.stringify(courseTheme) + '\n',
          { flag: 'a' },
        );
      }
      for (const file of ['light.svg', 'start/night.svg'])
        await writeFile(join(course, file), file);
      await buildCmi5(
        course,
        player,
        kind === 'override' ? { courseTheme } : undefined,
      );
      for (const file of ['light.svg', 'start/night.svg'])
        expect(await readFile(join(output(player), file), 'utf8')).toBe(file);
    }),
);

it.each(['../../outside.svg', './link.svg'])(
  'checks the course boundary for %s',
  async (relativePath) =>
    fixture(async (course, player) => {
      await writeFile(join(course, '../outside.svg'), 'example');
      await symlink(
        join(course, '../outside.svg'),
        join(course, 'start/link.svg'),
      );
      await expect(
        buildCmi5(course, player, {
          courseTheme: { logo: { light: { relativePath }, dark: {} } },
        }),
      ).rejects.toThrow(relativePath);
    }),
);

it.each([
  ['<img src="R&amp;D.png">', 'R&D.png'],
  ['[image](shot\\(1\\).png)', 'shot(1).png'],
  ['![image](shot%20(1).png)', 'shot (1).png'],
  ['<a href="100% done.pdf">file</a>', '100% done.pdf'],
  ['<iframe src="sim/index.html"></iframe>', 'sim/app.js'],
  ['![a][map]\n\n[map]: ./ref.png', 'ref.png'],
])('packs lesson resources for %s', async (text, file) =>
  fixture(async (course, player) => {
    await mkdir(join(course, 'start/sim'));
    await writeFile(
      join(course, 'start/sim/index.html'),
      '<script src="app.js"></script>',
    );
    await writeFile(join(course, 'start/text/one.md'), text);
    await writeFile(join(course, 'start', file), 'resource');
    await buildCmi5(course, player);
    expect(await readFile(join(output(player), 'start', file), 'utf8')).toBe(
      'resource',
    );
  }),
);

it('names missing local files and counts omitted files', async () =>
  fixture(async (course, player) => {
    const warn = vi.spyOn(console, 'warn');
    const log = vi.spyOn(console, 'log');
    await writeFile(
      join(course, 'start/text/one.md'),
      '[read](missing.pdf) [online](https://example.com)',
    );
    await writeFile(join(course, 'draft.md'), 'draft');
    await buildCmi5(course, player);
    expect(warn.mock.calls.flat().join(' ')).toMatch(/one\.md.*missing\.pdf/);
    expect(warn.mock.calls.flat().join(' ')).not.toContain('example.com');
    expect(log.mock.calls.flat().join(' ')).toContain('1 file left out');
  }));
