import AdmZip from 'adm-zip';
import { execFileSync } from 'child_process';
import { Command } from 'commander';
import fs from 'fs/promises';
import { tmpdir } from 'os';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerGenerateAuTerraform } from '../commands/generateAuTerraform';
import { buildCmi5 } from './buildCmi5';

const COURSE_FILE = `courseTitle: Example
courseId: https://example.com/demo
blocks:
  - blockName: Introduction
    aus:
      - auName: Start
        rangeosScenarioUUID: lab-one
        dirPath: demo/block/start
        slides:
          - slideTitle: Hello
            filepath: demo/block/start/hello.md
      - auName: End
        dirPath: demo/end
        slides:
          - slideTitle: Bye
            filepath: demo/end/bye.md
`;

let root: string;
let course: string;
let player: string;
let warnings: string[];

const inCourse = (file: string) => path.join(course, file);
const outside = (file: string) => path.join(root, 'outside', file);

async function write(file: string, content: string) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, content);
}

/** Puts a link in the place of what is there. */
async function link(target: string, place: string) {
  await fs.rm(place, { recursive: true, force: true });
  await fs.mkdir(path.dirname(place), { recursive: true });
  await fs.symlink(target, place);
}

/** Builds the course and returns the text of each course file in the package. */
async function build(convert = false) {
  const zipPath = path.join(root, 'course.zip');
  await buildCmi5(course, player, undefined, convert, zipPath);
  const folder = 'compiled_course/blocks/';
  const added = ['config.json', 'index.html', 'cfg.json', 'favicon.ico'];
  return Object.fromEntries(
    new AdmZip(zipPath)
      .getEntries()
      .filter(({ entryName, isDirectory }) => {
        const isAdded = added.includes(path.basename(entryName));
        return !isDirectory && entryName.startsWith(folder) && !isAdded;
      })
      .map((entry) => [
        entry.entryName.slice(folder.length),
        entry.getData().toString(),
      ]),
  );
}

const leftOut = (file: string) =>
  `The link "${inCourse(file)}" leads outside the course folder, so it was left out.`;

/** Expects one error that names all these places, and an unchanged output. */
async function expectStop(places: string[], convert = false) {
  const earlier = path.join(player, 'compiled_course/blocks/earlier.txt');
  await write(earlier, 'earlier');

  await expect(build(convert)).rejects.toThrow(
    new Error(
      'The build needs files that are outside the course folder:\n' +
        places.map((place) => `- ${place}\n`).join('') +
        'Put a copy of each file or folder into the course folder and use the copy instead.',
    ),
  );

  expect(await fs.readFile(earlier, 'utf8')).toBe('earlier');
  expect(await fs.readdir(player)).not.toContain('cmi5.xml');
  expect(await fs.readdir(root)).not.toContain('course.zip');
  expect(warnings).toEqual([]);
}

beforeEach(async () => {
  root = await fs.realpath(
    await fs.mkdtemp(path.join(tmpdir(), 'cmi5-links-test-')),
  );
  course = path.join(root, 'checkout');
  player = path.join(root, 'player');
  warnings = [];
  vi.spyOn(console, 'log').mockReturnValue(undefined);
  vi.spyOn(console, 'warn').mockImplementation((text) => {
    warnings.push(text);
  });
  for (const file of ['index.html', 'cfg.json', 'favicon.ico'])
    await write(path.join(player, file), '{}');
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await fs.rm(root, { recursive: true, force: true });
});

describe('a course with an RC5.yaml', () => {
  const hello = 'block/start/hello.md';
  const guide = 'block/start/guide.pdf';

  /** Puts a link to a folder that holds the whole course. */
  async function linkAround(place: string) {
    const folder = path.join(root, 'work');
    await fs.mkdir(folder);
    await fs.rename(course, path.join(folder, 'checkout'));
    course = path.join(folder, 'checkout');
    await link(folder, inCourse(place));
  }

  beforeEach(async () => {
    await write(inCourse('RC5.yaml'), COURSE_FILE);
    await write(inCourse(hello), '[Read](guide.pdf) [More](sub/more.pdf)');
    await write(inCourse(guide), 'guide of the course');
    await write(inCourse('block/start/sub/more.pdf'), 'more of the course');
    await write(inCourse('end/bye.md'), 'Bye');
    await write(inCourse('shared/file.pdf'), 'shared in the course');
    for (const file of ['file.pdf', 'start/hello.md', 'start/more.pdf'])
      await write(outside(file), 'from outside');
  });

  it.each<[string, string, () => Promise<unknown>]>([
    ['slide file', hello, () => link(outside('file.pdf'), inCourse(hello))],
    [
      'slide file with a relative link',
      hello,
      () => link('../../../outside/file.pdf', inCourse(hello)),
    ],
    [
      'slide file that is a pipe',
      hello,
      async () => {
        execFileSync('mkfifo', [outside('pipe')]);
        await link(outside('pipe'), inCourse(hello));
      },
    ],
    [
      'slide file in Assets',
      'block/start/Assets/hello.md',
      async () => {
        await write(
          inCourse('RC5.yaml'),
          COURSE_FILE.replace('start/hello.md', 'start/Assets/hello.md'),
        );
        await link(
          outside('file.pdf'),
          inCourse('block/start/Assets/hello.md'),
        );
      },
    ],
    [
      'slide file that is named without its folder',
      'block/start',
      async () => {
        await write(
          inCourse('RC5.yaml'),
          COURSE_FILE.replace('demo/block/start/hello.md', 'art/hello.md'),
        );
        await link(outside('start'), inCourse('block/start'));
      },
    ],
    [
      'slide file that is not in the linked folder',
      'block/start',
      async () => {
        await fs.rm(outside('start/hello.md'));
        await link(outside('start'), inCourse('block/start'));
      },
    ],
    [
      'numbered page of a lesson without slides',
      'end/slide-1.md',
      async () => {
        await write(
          inCourse('RC5.yaml'),
          COURSE_FILE.replace(/slides:\n.*Bye\n.*\n$/, 'slides: []\n'),
        );
        await link(outside('file.pdf'), inCourse('end/slide-1.md'));
      },
    ],
    [
      'lesson folder',
      'block/start',
      () => link(outside('start'), inCourse('block/start')),
    ],
    [
      'lesson folder without a slide of the course',
      'other',
      async () => {
        await write(
          inCourse('RC5.yaml'),
          COURSE_FILE.replace('dirPath: demo/end', 'dirPath: demo/other'),
        );
        await link(outside('start'), inCourse('other'));
      },
    ],
    ['block folder', 'block', () => link(outside(''), inCourse('block'))],
    [
      'file that a slide uses',
      guide,
      () => link(outside('file.pdf'), inCourse(guide)),
    ],
    [
      'folder that a slide uses',
      'block/start/sub',
      () => link(outside('start'), inCourse('block/start/sub')),
    ],
    [
      'folder around the course that a slide uses',
      'block/start/up',
      async () => {
        await write(inCourse(hello), '[Up](up/file.pdf)');
        await linkAround('block/start/up');
      },
    ],
    [
      'file in a folder behind another link',
      'block/start/sub/more.pdf',
      async () => {
        await link(outside('file.pdf'), inCourse('shared/deep/more.pdf'));
        await link('../../shared/deep', inCourse('block/start/sub'));
      },
    ],
    [
      'file behind two links',
      guide,
      async () => {
        await link(outside('file.pdf'), inCourse('shared/next.pdf'));
        await link('../../shared/next.pdf', inCourse(guide));
      },
    ],
    [
      'file of a lesson that is packed as a whole',
      'block/start/notes.txt',
      async () => {
        await write(
          inCourse('RC5.yaml'),
          COURSE_FILE.replace('        dirPath: demo/block/start\n', ''),
        );
        await link(outside('file.pdf'), inCourse('block/start/notes.txt'));
      },
    ],
    [
      'file of a course that is packed as a whole',
      'shared/notes.txt',
      async () => {
        await write(inCourse(hello), '[Page](page.html)');
        await write(inCourse('block/start/page.html'), '<p>Page</p>');
        await link(outside('file.pdf'), inCourse('shared/notes.txt'));
      },
    ],
    [
      'RC5.yaml',
      'RC5.yaml',
      async () => {
        await write(outside('RC5.yaml'), COURSE_FILE);
        await link(outside('RC5.yaml'), inCourse('RC5.yaml'));
      },
    ],
    [
      'RC5.yaml that is no course',
      'RC5.yaml',
      () => link(outside('file.pdf'), inCourse('RC5.yaml')),
    ],
    [
      'RC5.yaml that is a folder',
      'RC5.yaml',
      () => link(outside('start'), inCourse('RC5.yaml')),
    ],
  ])(
    'stops before the output changes when this leads outside: %s',
    async (_name, place, change) => {
      await change();

      await expectStop([inCourse(place)]);
    },
  );

  it('names every link that the course needs in one message', async () => {
    await write(outside('RC5.yaml'), COURSE_FILE);
    await write(outside('hello.md'), '[Read](guide.pdf) [Get](sub/more.pdf)');
    await link(outside('RC5.yaml'), inCourse('RC5.yaml'));
    await link(outside('hello.md'), inCourse(hello));
    await link(outside('file.pdf'), inCourse(guide));
    await link(outside('start'), inCourse('block/start/sub'));
    await link(outside('start'), inCourse('end'));
    await link(outside('file.pdf'), inCourse('block/start/Assets/map.png'));
    await link(outside('file.pdf'), inCourse('shared/unused.pdf'));

    await expectStop(
      ['RC5.yaml', hello, guide, 'block/start/sub', 'end'].map(inCourse),
    );
  });

  it.each<[string, string, () => Promise<unknown>]>([
    [
      'file in Assets that a slide uses',
      'block/start/Assets/map.png',
      async () => {
        await write(inCourse(hello), '![Map](Assets/map.png)');
        await link(outside('file.pdf'), inCourse('block/start/Assets/map.png'));
      },
    ],
    [
      'Assets folder',
      'block/start/Assets',
      () => link(outside('start'), inCourse('block/start/Assets')),
    ],
    [
      'file that no slide uses',
      'block/start/unused.pdf',
      () => link(outside('file.pdf'), inCourse('block/start/unused.pdf')),
    ],
    [
      'folder that no slide uses',
      'block/start/unused',
      () => link(outside('start'), inCourse('block/start/unused')),
    ],
    [
      'folder around the course that no slide uses',
      'block/start/up',
      async () => {
        await linkAround('block/start/up');
      },
    ],
  ])('leaves out this link with a warning: %s', async (_, place, change) => {
    await change();

    const files = await build();

    expect(Object.keys(files).sort()).toEqual(
      expect.arrayContaining([
        'demo/RC5.yaml',
        'demo/end/bye.md',
        `demo/${hello}`,
      ]),
    );
    expect(Object.keys(files).join()).not.toContain(place);
    expect(Object.values(files)).not.toContain('from outside');
    expect(warnings).toContain(leftOut(place));
  });

  it.each([
    ['its own path', false],
    ['a link to the course folder', true],
  ])('packs what links in the course lead to through %s', async (_, linked) => {
    const absolute = inCourse('shared/file.pdf');
    await fs.rename(inCourse('end'), inCourse('shared/end'));
    await link('shared/end', inCourse('end'));
    await fs.rename(inCourse('RC5.yaml'), inCourse('shared/course.yaml'));
    await link('shared/course.yaml', inCourse('RC5.yaml'));
    await link(outside('back.pdf'), inCourse(guide));
    await link(absolute, outside('back.pdf'));
    if (linked) {
      await fs.rename(course, path.join(root, 'real'));
      await link(path.join(root, 'real'), course);
    }

    expect(await build()).toEqual({
      'demo/RC5.yaml': COURSE_FILE,
      'demo/block/start/hello.md': '[Read](guide.pdf) [More](sub/more.pdf)',
      'demo/block/start/guide.pdf': 'shared in the course',
      'demo/block/start/sub/more.pdf': 'more of the course',
      'demo/end/bye.md': 'Bye',
    });
    expect(warnings).toEqual([]);
  });

  describe('for the lab links', () => {
    const output = () => path.join(root, 'labs.tf.json');
    const run = async () => {
      const program = new Command();
      registerGenerateAuTerraform(program);
      await program.parseAsync(
        ['generate-au-terraform', path.join(root, 'courses'), output()],
        { from: 'user' },
      );
    };

    beforeEach(async () => {
      vi.spyOn(console, 'error').mockReturnValue(undefined);
      await write(outside('RC5.yaml'), COURSE_FILE);
      for (const name of ['first', 'second', 'third']) {
        const copy = path.join(root, 'courses', name);
        await fs.cp(course, copy, { recursive: true });
        await write(
          path.join(copy, 'RC5.yaml'),
          COURSE_FILE.replace('Example', name),
        );
      }
      course = path.join(root, 'courses');
    });

    it.each<[string, string[], () => Promise<unknown>]>([
      [
        'an RC5.yaml',
        ['second/RC5.yaml'],
        () => link(outside('RC5.yaml'), inCourse('second/RC5.yaml')),
      ],
      [
        'a slide',
        [`second/${hello}`],
        () => link(outside('file.pdf'), inCourse(`second/${hello}`)),
      ],
      [
        'a slide that is named without its folder',
        [`second/${hello}`],
        async () => {
          await write(
            inCourse('second/RC5.yaml'),
            COURSE_FILE.replace('demo/block/start/hello', 'start/hello'),
          );
          await link(outside('file.pdf'), inCourse(`second/${hello}`));
        },
      ],
      [
        'a slide in a folder around the course',
        ['second/block'],
        () => link(root, inCourse('second/block')),
      ],
      [
        'files of several courses',
        ['first/RC5.yaml', 'first/end', 'third/block/start'],
        async () => {
          await link(outside('RC5.yaml'), inCourse('first/RC5.yaml'));
          await write(outside('end/bye.md'), 'from outside');
          await link(outside('end'), inCourse('first/end'));
          await link(outside('start'), inCourse('third/block/start'));
        },
      ],
    ])(
      'writes no file when this leads outside: %s',
      async (_name, places, change) => {
        await change();
        await write(output(), 'earlier');

        const error = await run().catch((reason) => reason);

        const named = String(error.message).match(/^- .*$/gm) ?? [];
        expect(named.sort()).toEqual(
          places.map((place) => `- ${inCourse(place)}`),
        );
        expect(error.message).toContain('Put a copy of each file or folder');
        expect(await fs.readFile(output(), 'utf8')).toBe('earlier');
      },
    );

    it('leaves out a link that no lab needs', async () => {
      await link(outside('file.pdf'), inCourse(`second/${guide}`));

      await run();

      const { resource } = JSON.parse(await fs.readFile(output(), 'utf8'));
      expect(Object.keys(resource.rangeos_cmi5aumapping)).toHaveLength(3);
      expect(warnings).toContain(leftOut(`second/${guide}`));
    });
  });
});

describe('a course that is converted from MkDocs', () => {
  const image = 'docs/assets/map.png';

  beforeEach(async () => {
    await write(
      inCourse('mkdocs.yml'),
      'site_name: Site\nnav:\n  - Part:\n      - One: one.md\n      - Two: two.md\n',
    );
    await write(inCourse('docs/one.md'), 'Page one');
    await write(inCourse('docs/two.md'), 'Page two');
    await write(inCourse(image), 'map of the course');
    for (const file of ['one.md', 'map.png', 'assets/map.png'])
      await write(outside(file), 'from outside');
  });

  it.each<[string, string, () => Promise<unknown>]>([
    [
      'a page',
      'docs/one.md',
      () => link(outside('one.md'), inCourse('docs/one.md')),
    ],
    [
      'a page by its path',
      '../outside/one.md',
      () =>
        write(
          inCourse('mkdocs.yml'),
          'nav:\n  - One: ../../outside/one.md\n  - Two: two.md\n',
        ),
    ],
    ['a docs folder', 'docs', () => link(outside(''), inCourse('docs'))],
    [
      'an assets folder',
      'docs/assets',
      () => link(outside('assets'), inCourse('docs/assets')),
    ],
    [
      'a file in assets',
      image,
      () => link(outside('map.png'), inCourse(image)),
    ],
    [
      'a file in a folder behind a link in assets',
      'docs/assets/more/map.png',
      async () => {
        await link(outside('map.png'), inCourse('shared/map.png'));
        await link('../../shared', inCourse('docs/assets/more'));
      },
    ],
    [
      'a docs_dir',
      '../outside',
      () => fs.appendFile(inCourse('mkdocs.yml'), 'docs_dir: ../outside\n'),
    ],
    [
      'a docs_dir that is not there',
      '../nothing',
      () => fs.appendFile(inCourse('mkdocs.yml'), 'docs_dir: ../nothing\n'),
    ],
    [
      'a docs_dir behind a link',
      'more',
      async () => {
        await fs.appendFile(inCourse('mkdocs.yml'), 'docs_dir: ./more/docs\n');
        await fs.cp(inCourse('docs'), outside('docs'), { recursive: true });
        await link(outside(''), inCourse('more'));
      },
    ],
    [
      'a mkdocs.yml',
      'mkdocs.yml',
      async () => {
        await fs.rename(inCourse('mkdocs.yml'), outside('mkdocs.yml'));
        await link(outside('mkdocs.yml'), inCourse('mkdocs.yml'));
      },
    ],
    [
      'a mkdocs.yml without pages',
      'mkdocs.yml',
      () => link(outside('one.md'), inCourse('mkdocs.yml')),
    ],
  ])(
    'stops before the output changes when this leads outside: %s',
    async (_name, place, change) => {
      await change();

      await expectStop([inCourse(place)], true);
    },
  );

  it('names every link that the pages need in one message', async () => {
    await fs.rename(inCourse('mkdocs.yml'), outside('mkdocs.yml'));
    await link(outside('mkdocs.yml'), inCourse('mkdocs.yml'));
    await link(outside('one.md'), inCourse('docs/one.md'));
    await link(outside('one.md'), inCourse('docs/two.md'));
    await link(outside('map.png'), inCourse(image));
    await link(outside('map.png'), inCourse('docs/unused.png'));

    await expectStop(
      ['mkdocs.yml', 'docs/one.md', 'docs/two.md', image].map(inCourse),
      true,
    );
  });

  it('leaves out a link that no page needs with a warning', async () => {
    await link(outside('one.md'), inCourse('docs/draft.md'));

    const files = await build(true);

    expect(Object.values(files).join()).not.toContain('from outside');
    expect(files['part/one.md']).toContain('Page one');
    expect(warnings).toEqual([leftOut('docs/draft.md')]);
  });

  it('packs the files that links in the course lead to', async () => {
    await write(inCourse('shared/one.md'), 'Shared page');
    await link('../shared/one.md', inCourse('docs/one.md'));
    await fs.rename(inCourse('docs/assets'), inCourse('shared/assets'));
    await link('../shared/assets', inCourse('docs/assets'));

    const files = await build(true);

    expect(files['part/one.md']).toContain('Shared page');
    expect(files['_assets/map.png']).toBe('map of the course');
    expect(warnings).toEqual([]);
  });

  it.each([
    ['is a link to a read only folder', 'media', '../media'],
    ['is a read only folder', 'docs/assets', undefined],
  ])('builds twice into a player when assets %s', async (_, folder, target) => {
    await write(inCourse('docs/assets/sub/icon.png'), 'icon of the course');
    if (target) {
      await fs.rename(inCourse('docs/assets'), inCourse(folder));
      await link(target, inCourse('docs/assets'));
    }
    const temporary = path.join(root, 'temporary');
    await fs.mkdir(temporary);
    vi.stubEnv('TMPDIR', temporary);
    const folders = [inCourse(`${folder}/sub`), inCourse(folder)];
    const setMode = async (mode: number) => {
      for (const place of mode & 0o200 ? [...folders].reverse() : folders)
        await fs.chmod(place, mode);
    };

    try {
      await setMode(0o555);
      expect(await build(true)).toMatchObject({
        '_assets/map.png': 'map of the course',
        '_assets/sub/icon.png': 'icon of the course',
      });
      await setMode(0o755);
      await write(inCourse(`${folder}/map.png`), 'new map');
      await setMode(0o555);

      expect((await build(true))['_assets/map.png']).toBe('new map');
      for (const place of folders)
        expect((await fs.stat(place)).mode & 0o777).toBe(0o555);
      expect(await fs.readdir(temporary)).toEqual([]);
    } finally {
      await setMode(0o755);
    }
  });

  it.each([
    ['to a missing file', 'missing.png', 'ENOENT'],
    ['that leads back to its folder', '.', 'ELOOP'],
  ])(
    'stops without a ZIP for a link in assets %s',
    async (_name, target, message) => {
      vi.spyOn(console, 'error').mockReturnValue(undefined);
      const earlier = path.join(player, 'compiled_course/blocks/earlier.txt');
      await write(earlier, 'earlier');
      await link(target, inCourse('docs/assets/back'));
      const temporary = path.join(root, 'temporary');
      await fs.mkdir(temporary);
      vi.stubEnv('TMPDIR', temporary);
      const readOnly = inCourse('docs/assets/aaa');
      await write(path.join(readOnly, 'icon.png'), 'icon');
      await fs.chmod(readOnly, 0o555);

      try {
        await expect(
          buildCmi5(course, player, undefined, true),
        ).rejects.toThrow(message);
      } finally {
        await fs.chmod(readOnly, 0o755);
      }
      expect(await fs.readFile(earlier, 'utf8')).toBe('earlier');
      expect(await fs.readdir(temporary)).toEqual([]);
    },
  );

  describe('into an output folder in the course', () => {
    const earlier = 'dist/compiled_course/blocks/earlier.txt';

    beforeEach(async () => {
      await fs.rename(player, inCourse('dist'));
      player = inCourse('dist');
      await write(inCourse(earlier), 'earlier');
    });

    it.each<[string, string, () => Promise<unknown>]>([
      [
        'a file',
        'dist/extra.txt',
        () => link(outside('one.md'), inCourse('dist/extra.txt')),
      ],
      [
        'the cmi5.xml',
        'dist/cmi5.xml',
        () => link(outside('one.md'), inCourse('dist/cmi5.xml')),
      ],
      [
        'a cmi5.xml that is not there yet',
        'dist/cmi5.xml',
        () => link(outside('new.xml'), inCourse('dist/cmi5.xml')),
      ],
      [
        'the folder of the last build',
        'dist/compiled_course',
        async () => {
          await write(outside('last/blocks/earlier.txt'), 'earlier');
          await link(outside('last'), inCourse('dist/compiled_course'));
        },
      ],
      [
        'a file in a folder behind a link',
        'shared/extra.txt',
        async () => {
          await link(outside('one.md'), inCourse('shared/extra.txt'));
          await link('../shared', inCourse('dist/more'));
        },
      ],
    ])(
      'stops before the output changes when a link leads outside for %s',
      async (_name, place, change) => {
        await change();

        await expect(build(true)).rejects.toThrow(
          `The link "${inCourse(place)}" in the output folder leads outside the course folder.`,
        );
        expect(await fs.readFile(inCourse(earlier), 'utf8')).toBe('earlier');
        expect(await fs.readFile(outside('one.md'), 'utf8')).toBe(
          'from outside',
        );
        await expect(fs.stat(outside('new.xml'))).rejects.toThrow('ENOENT');
        await expect(fs.stat(path.join(root, 'course.zip'))).rejects.toThrow(
          'ENOENT',
        );
      },
    );

    it('builds with links that stay in the course or that it removes', async () => {
      await write(inCourse('shared/extra.txt'), 'extra of the course');
      await link('../shared', inCourse('dist/more'));
      await link(outside('one.md'), inCourse(earlier));
      await link('compiled_course/blocks', inCourse('dist/last'));

      expect(await build(true)).toHaveProperty(['part/one.md']);

      const zip = new AdmZip(path.join(root, 'course.zip'));
      const names = zip.getEntries().map(({ entryName }) => entryName);
      expect(names).toContain('more/extra.txt');
      expect(zip.readAsText('more/extra.txt')).toBe('extra of the course');
      expect(names).not.toContain('compiled_course/blocks/earlier.txt');
      expect(await fs.readFile(outside('one.md'), 'utf8')).toBe('from outside');
    });

    it('builds when the folder of the last blocks is a link', async () => {
      await write(outside('blocks/kept.txt'), 'kept');
      await link(outside('blocks'), inCourse('dist/compiled_course/blocks'));

      expect(await build(true)).toHaveProperty(['part/one.md']);
      expect(await fs.readdir(outside('blocks'))).toEqual(['kept.txt']);
    });

    it('builds without a ZIP when links lead back to themselves', async () => {
      vi.spyOn(console, 'error').mockReturnValue(undefined);
      await link('.', inCourse('dist/again'));
      await link('itself', inCourse('dist/itself'));

      await buildCmi5(course, player, undefined, true);

      const page = 'dist/compiled_course/blocks/part/one.md';
      expect(await fs.readFile(inCourse(page), 'utf8')).toContain('Page one');
    });
  });

  describe('with the course in the output folder', () => {
    const earlier = () =>
      path.join(player, 'compiled_course/blocks/earlier.txt');

    beforeEach(async () => {
      await fs.rename(course, path.join(player, 'course'));
      course = path.join(player, 'course');
      await write(earlier(), 'earlier');
      await write(inCourse('shared/extra.txt'), 'extra of the course');
    });

    it.each<[string, string, () => Promise<unknown>]>([
      [
        'a file',
        'docs/extra.txt',
        () => link(outside('one.md'), inCourse('docs/extra.txt')),
      ],
      [
        'a file that is not there yet',
        'docs/extra.txt',
        () => link(outside('new.md'), inCourse('docs/extra.txt')),
      ],
      [
        'a file of the player',
        'docs/extra.txt',
        () => link('../../index.html', inCourse('docs/extra.txt')),
      ],
      [
        'a file in a folder behind a link',
        'shared/extra.txt',
        async () => {
          await link(outside('one.md'), inCourse('shared/extra.txt'));
          await link('../shared', inCourse('docs/more'));
        },
      ],
    ])(
      'stops before the output changes when a link leads outside for %s',
      async (_name, place, change) => {
        await change();

        await expect(build(true)).rejects.toThrow(
          `The link "${inCourse(place)}" in the output folder leads outside the course folder.`,
        );
        expect(await fs.readFile(earlier(), 'utf8')).toBe('earlier');
        await expect(fs.stat(path.join(root, 'course.zip'))).rejects.toThrow(
          'ENOENT',
        );
      },
    );

    it('stops when the course is a link in the output folder', async () => {
      const real = path.join(root, 'real');
      await fs.rename(course, real);
      await link(real, course);
      await link(outside('one.md'), inCourse('docs/extra.txt'));

      await expect(build(true)).rejects.toThrow(
        `The link "${path.join(real, 'docs/extra.txt')}" in the output folder`,
      );
      expect(await fs.readFile(earlier(), 'utf8')).toBe('earlier');
    });

    it('stops when another path leads to the course', async () => {
      await link(outside('one.md'), inCourse('docs/extra.txt'));
      const message = `The link "${inCourse('docs/extra.txt')}" in the output folder`;
      course = path.join(root, 'alias');
      await link(path.join(player, 'course'), course);

      await expect(build(true)).rejects.toThrow(message);
      expect(await fs.readFile(earlier(), 'utf8')).toBe('earlier');
    });

    it('stops without --convert too', async () => {
      await write(inCourse('RC5.yaml'), COURSE_FILE);
      await write(inCourse('block/start/hello.md'), 'Hello');
      await write(inCourse('end/bye.md'), 'Bye');
      expect(await build()).toHaveProperty(['demo/end/bye.md']);
      await write(earlier(), 'earlier');
      await fs.rm(path.join(root, 'course.zip'));
      await link(outside('one.md'), inCourse('docs/extra.txt'));

      await expect(build()).rejects.toThrow('in the output folder leads');
      expect(await fs.readFile(earlier(), 'utf8')).toBe('earlier');
    });

    it('builds with links in the course and links of the player', async () => {
      await link('../shared', inCourse('docs/more'));
      await link(outside('map.png'), path.join(player, 'logo.png'));
      await link(outside('assets'), path.join(player, 'theme'));

      expect(await build(true)).toHaveProperty(['part/one.md']);

      const zip = new AdmZip(path.join(root, 'course.zip'));
      const names = zip.getEntries().map(({ entryName }) => entryName);
      expect(names).toEqual(
        expect.arrayContaining([
          'course/docs/more/extra.txt',
          'logo.png',
          'theme/map.png',
        ]),
      );
      expect(zip.readAsText('course/docs/more/extra.txt')).toBe(
        'extra of the course',
      );
      expect(zip.readAsText('course/shared/extra.txt')).toBe(
        'extra of the course',
      );
      expect(zip.readAsText('logo.png')).toBe('from outside');
      expect(zip.readAsText('theme/map.png')).toBe('from outside');
    });
  });

  it('builds a course without assets', async () => {
    await fs.rm(inCourse('docs/assets'), { recursive: true });

    expect(await build(true)).toHaveProperty(['part/one.md']);
  });
});
