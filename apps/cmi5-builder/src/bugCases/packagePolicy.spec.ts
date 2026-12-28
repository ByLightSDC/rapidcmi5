import { expect, it, vi } from 'vitest';
import {
  mkdir,
  mkdtemp,
  readdir,
  rm,
  writeFile,
  symlink,
  readFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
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

const LISTED = ['RC5.yaml', 'start/text/one.md', 'start/two.md'];

/** Returns the course files of the package without those of the player. */
async function packed(player: string) {
  const entries = await readdir(output(player), {
    recursive: true,
    withFileTypes: true,
  });
  const added = ['config.json', 'index.html', 'cfg.json', 'favicon.ico'];
  return entries
    .filter((entry) => entry.isFile() && !added.includes(entry.name))
    .map((entry) =>
      relative(output(player), join(entry.parentPath, entry.name)),
    )
    .sort();
}

async function changeCourse(course: string, from: string, to: string) {
  const file = join(course, 'RC5.yaml');
  const text = await readFile(file, 'utf8');
  expect(text).toContain(from);
  await writeFile(file, text.replace(from, to));
}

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

it.each([
  '../../outside.svg',
  './link.svg',
  './missing.svg',
  './text/one.md/logo.svg',
])('names the logo %s that it leaves out', async (relativePath) =>
  fixture(async (course, player) => {
    const warn = vi.spyOn(console, 'warn');
    await writeFile(join(course, '../outside.svg'), 'example');
    await symlink(
      join(course, '../outside.svg'),
      join(course, 'start/link.svg'),
    );
    await buildCmi5(course, player, {
      courseTheme: { logo: { light: { relativePath }, dark: {} } },
    });
    expect(warn.mock.calls.flat().join(' ')).toContain(relativePath);
    expect(await packed(player)).toEqual(LISTED);
  }),
);

it.each([
  ['its generated folder', 'Demo', undefined, ['start/draft.md']],
  ['another folder', 'Intro', undefined, ['notes.txt', 'start/draft.md']],
  ['a renamed block', 'Demo', 'Other', ['notes.txt', 'start/draft.md']],
])(
  'packs a lesson without a path from %s',
  async (_, block, courseName, more) =>
    fixture(async (course, player) => {
      const warn = vi.spyOn(console, 'warn');
      await changeCourse(course, '        dirPath: demo/start\n', '');
      await changeCourse(course, 'blockName: Intro', `blockName: ${block}`);
      const page = courseName || block === 'Intro' ? '../../demo/start/' : './';
      await writeFile(
        join(course, 'start/text/one.md'),
        `![Map](${page}Assets/image.png)`,
      );
      await mkdir(join(course, 'start/Assets'));
      for (const file of [
        'start/logo.svg',
        'start/Assets/image.png',
        'start/draft.md',
        'notes.txt',
        '.env',
      ])
        await writeFile(join(course, file), file);

      await buildCmi5(course, player, {
        courseName,
        courseTheme: {
          logo: { light: { relativePath: `${page}logo.svg` }, dark: {} },
        },
      });

      expect(await packed(player)).toEqual(
        [...LISTED, 'start/logo.svg', 'start/Assets/image.png', ...more].sort(),
      );
      expect(warn).not.toHaveBeenCalled();
    }),
);

it('packs every file that a short slide path can mean', async () =>
  fixture(async (course, player) => {
    await mkdir(join(course, 'archived'));
    await writeFile(join(course, 'archived/two.md'), 'Archived page');
    await writeFile(join(course, 'archived/notes.txt'), 'notes');
    await writeFile(join(course, 'start/extra.png'), 'extra');

    const data = await buildCmi5(course, player);

    expect(await packed(player)).toEqual(
      ['archived/two.md', ...LISTED, 'start/extra.png'].sort(),
    );
    expect(data?.blocks[0].aus[0].slides[1].content).toBe('Archived page');
  }));

it.each(['null', '123'])(
  'builds a course with %s as the text of a missing slide',
  async (content) =>
    fixture(async (course, player) => {
      const warn = vi.spyOn(console, 'warn');
      await changeCourse(
        course,
        'filepath: two.md',
        `filepath: demo/start/gone.md\n            content: ${content}`,
      );
      await writeFile(join(course, 'start/extra.png'), 'extra');

      await buildCmi5(course, player);

      expect(warn.mock.calls.flat().join(' ')).toContain('gone.md');
      expect(await packed(player)).toEqual(
        [...LISTED, 'start/extra.png'].sort(),
      );
    }),
);

it('uses the first of two Markdown definitions with one name', async () =>
  fixture(async (course, player) => {
    await writeFile(
      join(course, 'start/text/one.md'),
      '![p][x]\n\n[x]: first.png\n[x]: second.png',
    );
    for (const file of ['first.png', 'second.png'])
      await writeFile(join(course, 'start', file), file);

    await buildCmi5(course, player);

    expect(await packed(player)).toEqual([...LISTED, 'start/first.png'].sort());
  }));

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

it.each([
  ['beside its script', 'page.html', 'start/page.html', 'start/page.js'],
  ['in sim', 'sim/page.html', 'start/sim/page.html', 'start/shared/x.js'],
  ['in the course root', '../page.html', 'page.html', 'page.js'],
])(
  'packs the files that a web page %s can load',
  async (_, link, page, script) =>
    fixture(async (course, player) => {
      await writeFile(
        join(course, 'start/text/one.md'),
        `<iframe src="${link}"></iframe>`,
      );
      for (const file of [page, script, '.env', 'start/.hidden/x.js']) {
        await mkdir(dirname(join(course, file)), { recursive: true });
        await writeFile(join(course, file), file);
      }

      await buildCmi5(course, player);

      expect(await packed(player)).toEqual([...LISTED, page, script].sort());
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
