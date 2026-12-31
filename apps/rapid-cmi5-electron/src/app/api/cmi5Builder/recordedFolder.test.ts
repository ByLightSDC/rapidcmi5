import { build } from 'esbuild';
import fs from 'fs';
import JSZip from 'jszip';
import os from 'os';
import path from 'path';
import YAML from 'yaml';
import type { CourseData, SlideType } from '@rapid-cmi5/cmi5-build-common';
import type { cmi5Builder, savePackage } from './build';
import type { ElectronFsHandler } from '../fileSystem/fileSystem';

interface DesktopExport {
  cmi5Builder: typeof cmi5Builder;
  savePackage: typeof savePackage;
  ElectronFsHandler: typeof ElectronFsHandler;
}

// The course has twelve slides and an Assets folder in one lesson.
const MEDIA_COURSE = path.resolve(
  __dirname,
  '../../../../../../test/old-courses/v0.28.0/projects/fixtures/media',
);
const mediaFiles = fs
  .readdirSync(MEDIA_COURSE, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) =>
    path.relative(MEDIA_COURSE, path.join(entry.parentPath, entry.name)),
  );
const player = {
  'index.html': '<base href="/">',
  'cfg.json': '{}',
  'favicon.ico': 'icon',
};

/** A saved package is flushed, which a busy disk can take seconds for. */
const flushTimeout = 30_000;

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rc5-desktop-export-'));
const project = path.join(root, 'RapidCMI5', 'localFileSystem', 'atlas');
let desktop: DesktopExport;

/**
 * Loads the export with the real course code. Jest cannot load the ES modules
 * that code imports, so the sources are bundled. Only Electron itself and the
 * list of recent projects are replaced.
 */
async function loadExport(): Promise<DesktopExport> {
  const bundle = path.join(root, 'export.js');
  await build({
    stdin: {
      contents: `export { cmi5Builder, savePackage } from './build';
        export { ElectronFsHandler } from '../fileSystem/fileSystem';`,
      resolveDir: __dirname,
      loader: 'ts',
    },
    bundle: true,
    platform: 'node',
    format: 'cjs',
    outfile: bundle,
    plugins: [
      {
        name: 'replace-electron',
        setup(builder) {
          const replaced: Record<string, string> = {
            electron: `export const app = {
                getPath: () => ${JSON.stringify(root)},
                isPackaged: false,
              };
              export const dialog = {};`,
            '../userSettings/recentProjects': `export const recentProjectsStore = { get: () => [] };
              export const addRecentProject = () => undefined;
              export const removeRecentProject = () => undefined;`,
          };
          builder.onResolve(
            { filter: /^(electron|\.\.\/userSettings\/recentProjects)$/ },
            (args) => ({ path: args.path, namespace: 'replaced' }),
          );
          builder.onLoad({ filter: /.*/, namespace: 'replaced' }, (args) => ({
            contents: replaced[args.path],
            loader: 'js',
          }));
        },
      },
    ],
  });
  return jest.requireActual(bundle);
}

/** Copies the media course to a folder of the project. */
function copyCourse(
  folder: string,
  change: (course: CourseData) => void = () => undefined,
) {
  const course = path.join(project, folder);
  fs.cpSync(MEDIA_COURSE, course, { recursive: true });
  const courseFile = path.join(course, 'RC5.yaml');
  const data: CourseData = YAML.parse(fs.readFileSync(courseFile, 'utf8'));
  change(data);
  fs.writeFileSync(courseFile, YAML.stringify(data));
  return course;
}

/** Exports a course as the main process does and returns the package file. */
async function exportCourse(folder: string) {
  const coursePath = `localFileSystem/atlas/${folder}`;
  const handler = new desktop.ElectronFsHandler(false);
  return new desktop.cmi5Builder().buildZip(
    path.join(project, folder),
    () => handler.getExportTree(coursePath),
    'atlas',
    folder,
    project,
  );
}

/** Returns the bytes of every file of the package, in hex, by path. */
async function exportFiles(folder: string, warnings: string[] = []) {
  const result = await exportCourse(folder);
  warnings.push(...result.warnings);
  const zip = await JSZip.loadAsync(fs.readFileSync(result.tempPath));
  const files: Record<string, string> = {};
  for (const { dir, name } of Object.values(zip.files)) {
    if (!dir)
      files[name] = (await zip.files[name].async('nodebuffer')).toString('hex');
  }
  return files;
}

/** Renames the slides in RC5.yaml, from the given one on, to files that are missing. */
const missFrom = (first: number) => (course: CourseData) => {
  for (const slide of course.blocks[0].aus[0].slides.slice(first))
    slide.filepath = slide.filepath.replace('slide-', 'page-');
};
const disagree = (course: CourseData) => {
  course.blocks[0].aus[0].slides[4].filepath = 'other/media/slide-5.md';
};
const placeBeside = (course: CourseData) => {
  course.blocks[0].aus[0].dirPath = '../x';
};
const noSlideFile =
  'No slide file was found in the course folder "odd", so the course cannot be exported. ' +
  'Check the slide paths in RC5.yaml.';

const text = (hex: string) => Buffer.from(hex, 'hex').toString('utf8');

const playerFolder = path.join(root, 'assets', 'cc-cmi5-player-dist');

beforeAll(async () => {
  desktop = await loadExport();
  // An unpacked app reads the player beside its own script.
  fs.mkdirSync(playerFolder, { recursive: true });
  fs.mkdirSync(path.join(playerFolder, 'assets/vs'), { recursive: true });
  fs.writeFileSync(path.join(playerFolder, loader), 'editor');
  for (const [name, content] of Object.entries(player))
    fs.writeFileSync(path.join(playerFolder, name), content);
}, 60_000);

afterEach(() => {
  for (const folder of [project, path.join(root, 'rapid-cmi5-builds')])
    fs.rmSync(folder, { recursive: true, force: true });
});

afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const runner = ':::codeRunner\n```json\n{}\n```\n:::';
const loader = 'assets/vs/loader.js';

test('a missing player tells the author how to repair the installation', async () => {
  copyCourse('media');
  const saved = path.join(root, 'saved-player');
  fs.renameSync(playerFolder, saved);
  try {
    await expect(exportCourse('media')).rejects.toThrow(
      new Error(
        'The course player is missing. Reinstall RapidCMI5 and try exporting again.',
      ),
    );
  } finally {
    fs.renameSync(saved, playerFolder);
  }
});

describe('the text editor in an exported course', () => {
  function prepareSlide(slide: string | undefined) {
    const folder = copyCourse(
      'media',
      slide === undefined ? missFrom(11) : undefined,
    );
    if (slide !== undefined)
      fs.writeFileSync(path.join(folder, 'media/slide-12.md'), slide);
  }
  for (const [name, slide, include] of [
    ['a plain slide', '# Welcome', false],
    ['an example', '````md\n' + runner + '\n````', false],
    ['a code runner', runner, true],
    ['a tab', `:::::tabs\n::::tabContent\n${runner}\n::::\n:::::`, true],
    ['a grid', `:::::gridContainer\n::::grid\n${runner}\n::::\n:::::`, true],
    [
      'an accordion',
      `:::::accordion\n::::accordionContent\n${runner}\n::::\n:::::`,
      true,
    ],
    ['an unreadable slide', '<div>', true],
    ['a missing slide', undefined, true],
  ] as const) {
    const expected = include
      ? Buffer.from('editor').toString('hex')
      : undefined;
    test(`packages the expected files for ${name}`, async () => {
      prepareSlide(slide);
      const files = await exportFiles('media');
      expect(files[loader]).toBe(expected);
      expect(text(files['index.html'])).toBe(player['index.html']);
    });
  }
});

describe('the desktop export and the course folder recorded in RC5.yaml', () => {
  const relativePaths = (course: CourseData) => {
    for (const slide of course.blocks[0].aus[0].slides)
      slide.filepath = slide.filepath.slice('media/'.length);
  };
  for (const [base, setPaths] of Object.entries({
    project: undefined,
    course: relativePaths,
  }))
    test(`keeps the course layout for paths relative to the ${base}`, async () => {
      copyCourse('media', setPaths);

      const files = await exportFiles('media');

      const blocks = 'compiled_course/blocks/media';
      const page = ['config.json', ...Object.keys(player)];
      expect(Object.keys(files).sort()).toEqual(
        [
          ...Object.keys(player),
          'UCC_Schema.json',
          'cmi5.xml',
          ...mediaFiles.map((file) => `${blocks}/${file}`),
          ...page.map((name) => `${blocks}/media/${name}`),
        ].sort(),
      );
      const { slides } = JSON.parse(text(files[`${blocks}/media/config.json`]));
      expect(slides).toHaveLength(12);
      for (const { filepath, content } of slides) {
        expect(content).toBe(
          fs.readFileSync(
            path.join(MEDIA_COURSE, base === 'course' ? '.' : '..', filepath),
            'utf8',
          ),
        );
      }
    });

  test('exports the slide beside RC5.yaml in a flat course', async () => {
    const folder = copyCourse('flat', (course) => {
      const lesson = course.blocks[0].aus[0];
      lesson.dirPath = 'flat';
      lesson.slides = [
        { slideTitle: 'Start', filepath: 'flat/start.md', content: '# Old' },
      ];
    });
    fs.writeFileSync(path.join(folder, 'start.md'), '# Start');

    const files = await exportFiles('flat');
    const { slides } = JSON.parse(
      text(files['compiled_course/blocks/flat/config.json']),
    );
    expect(slides[0].content).toBe('# Start');
  });

  for (const courseId of [undefined, null])
    test(`asks for a save before it exports a course with the id ${JSON.stringify(courseId)}`, async () => {
      const folder = copyCourse('media', (course) => {
        Object.assign(course, { courseId });
      });
      const courseFile = path.join(folder, 'RC5.yaml');
      const before = fs.readFileSync(courseFile, 'utf8');

      await expect(exportCourse('media')).rejects.toThrow(
        'Save the course first. It has no id yet, and the first save gives it one.',
      );

      expect(fs.readFileSync(courseFile, 'utf8')).toBe(before);
      expect(fs.existsSync(path.join(root, 'rapid-cmi5-builds'))).toBe(false);
    });

  for (const courseId of ['', '  '])
    test(`exports a course with the id ${JSON.stringify(courseId)} as it is`, async () => {
      copyCourse('media', (course) => {
        course.courseId = courseId;
      });

      const files = await exportFiles('media');

      expect(JSON.parse(text(files['UCC_Schema.json'])).id).toBe(courseId);
      expect(text(files['cmi5.xml'])).toContain(`<course id="${courseId}"`);
    });

  for (const [state, firstMissing, rootFile] of [
    ['all files', 3, 'slide-1.md'],
    ['one missing file', 2, 'slide-1.md'],
    ['only saved text', 0, 'page-1.md'],
  ] as const) {
    const saved = firstMissing === 0;
    const expected = saved
      ? '# Saved 1'
      : fs.readFileSync(path.join(MEDIA_COURSE, 'media/slide-1.md'), 'utf8');
    test(`keeps relative slides with a same-named root file and ${state}`, async () => {
      const folder = copyCourse('course', (course) => {
        const lesson = course.blocks[0].aus[0];
        lesson.dirPath = 'course/media';
        lesson.slides = lesson.slides.slice(0, 3);
        missFrom(firstMissing)(course);
        lesson.slides.forEach((slide, index) => {
          slide.filepath = slide.filepath.slice('media/'.length);
          if (saved) slide.content = `# Saved ${index + 1}`;
        });
      });
      fs.writeFileSync(path.join(folder, rootFile), '# Root');

      const files = await exportFiles('course');
      const root = 'compiled_course/blocks/course';
      const { slides } = JSON.parse(text(files[`${root}/media/config.json`]));
      expect(slides[0].content).toBe(expected);
      expect(text(files[`${root}/${rootFile}`])).toBe('# Root');
      expect(files).toHaveProperty([`${root}/RC5.yaml`]);
    });
  }

  for (const folder of ['odd', 'group/odd'])
    test(`exports the same files from a folder named ${folder}`, async () => {
      copyCourse('media');
      copyCourse(folder);

      expect(await exportFiles(folder)).toEqual(await exportFiles('media'));
    });

  test('keeps the package folder when every slide matches by suffix', async () => {
    copyCourse('my-media');
    const files = await exportFiles('my-media');
    expect(files).toHaveProperty(['compiled_course/blocks/my-media/RC5.yaml']);
    const { slides } = JSON.parse(
      text(files['compiled_course/blocks/media/media/config.json']),
    );
    expect(slides).toHaveLength(12);
    for (const { filepath, content } of slides)
      expect(content).toBe(
        text(files[`compiled_course/blocks/my-${filepath}`]),
      );
  });

  test('exports a course without slides under its name on disk', async () => {
    copyCourse('odd', (course) => {
      course.blocks[0].aus[0].slides = [];
    });

    const files = Object.keys(await exportFiles('odd'));

    expect(files).toContain('compiled_course/blocks/odd/RC5.yaml');
    expect(files).toContain('compiled_course/blocks/media/media/config.json');
  });

  for (const { source, hasFile, saved } of [
    { source: 'another saved slide', hasFile: false, saved: '# First' },
    { source: 'an empty slide', hasFile: false, saved: '' },
    { source: 'a slide file', hasFile: true, saved: '# Older' },
  ]) {
    const firstText = hasFile
      ? fs.readFileSync(path.join(MEDIA_COURSE, 'media/slide-1.md'), 'utf8')
      : saved;
    const warnings = [
      'The slide file "media/media/page-2.md" was not found in the course folder. ' +
        'The slide "Slide 2" keeps the text saved in RC5.yaml.',
    ];
    if (!hasFile)
      warnings.unshift(
        'The slide file "media/media/page-1.md" was not found in the course folder. ' +
          (saved
            ? 'The slide "Slide 1" keeps the text saved in RC5.yaml.'
            : 'The slide "Slide 1" is empty.'),
      );

    test(`exports saved text alongside ${source} and names missing files`, async () => {
      copyCourse('media', (course) => {
        const lesson = course.blocks[0].aus[0];
        lesson.slides = lesson.slides.slice(0, 2);
        missFrom(hasFile ? 1 : 0)(course);
        lesson.slides[0].content = saved;
        lesson.slides[1].content = '# Second';
      });

      const named: string[] = [];
      const files = await exportFiles('media', named);
      const { slides } = JSON.parse(
        text(files['compiled_course/blocks/media/media/config.json']),
      );
      expect(slides.map((slide: SlideType) => slide.content)).toEqual([
        firstText,
        '# Second',
      ]);
      expect(named).toEqual(warnings);
    });
  }

  test('stops before writing when slides have neither files nor saved text', async () => {
    copyCourse('odd', missFrom(0));

    await expect(exportCourse('odd')).rejects.toHaveProperty(
      'message',
      noSlideFile,
    );

    expect(fs.existsSync(path.join(root, 'rapid-cmi5-builds'))).toBe(false);
  });

  test('names each slide without a file when only one is found', async () => {
    const named: string[] = [];
    copyCourse('media', missFrom(1));

    const files = await exportFiles('media', named);

    const { slides } = JSON.parse(
      text(files['compiled_course/blocks/media/media/config.json']),
    );
    expect(files).toHaveProperty(['compiled_course/blocks/media/RC5.yaml']);
    expect(slides.map((slide: SlideType) => Boolean(slide.content))).toEqual(
      Array.from({ length: 12 }, (_, index) => index === 0),
    );
    expect(named).toEqual(
      Array.from(
        { length: 11 },
        (_, index) =>
          `The slide file "media/media/page-${index + 2}.md" was not found in the course folder. ` +
          `The slide "Slide ${index + 2}" is empty.`,
      ),
    );
  });

  test('stops when the only recorded slide is a directory', async () => {
    copyCourse('media', (course) => {
      const lesson = course.blocks[0].aus[0];
      lesson.slides = [{ slideTitle: 'Start', filepath: 'media/media/Assets' }];
    });

    await expect(exportCourse('media')).rejects.toHaveProperty(
      'message',
      noSlideFile.replace('"odd"', '"media"'),
    );
    expect(fs.existsSync(path.join(root, 'rapid-cmi5-builds'))).toBe(false);
  });

  test('stops when a copy has only some of its files', async () => {
    copyCourse('odd', missFrom(1));
    await expect(exportCourse('odd')).rejects.toHaveProperty(
      'message',
      noSlideFile,
    );
  });

  test('stops when the slide paths require different course folders', async () => {
    copyCourse('odd', disagree);
    await expect(exportCourse('odd')).rejects.toHaveProperty(
      'message',
      noSlideFile,
    );
  });

  for (const folder of ['media', 'odd'])
    test(`keeps a lesson beside the course folders in a folder named ${folder}`, async () => {
      copyCourse(folder, placeBeside);
      const files = await exportFiles(folder);

      const names = Object.keys(files).filter((name) =>
        name.startsWith('compiled_course/x/'),
      );
      const { slides } = JSON.parse(
        text(files['compiled_course/x/config.json']),
      );
      expect(names.sort()).toEqual(
        ['cfg.json', 'config.json', 'favicon.ico', 'index.html'].map(
          (name) => `compiled_course/x/${name}`,
        ),
      );
      expect(files).toHaveProperty([
        'compiled_course/blocks/media/media/slide-1.md',
      ]);
      expect(slides.every((slide: SlideType) => slide.content)).toBe(true);
    });
});

describe('the package file of the desktop export', () => {
  const packages = path.join(root, 'rapid-cmi5-builds', 'build-output');
  const chosen = path.join(root, 'chosen', 'atlas.zip');
  const noSpace = Object.assign(
    new Error('ENOSPC: no space left on device, write'),
    { code: 'ENOSPC' },
  );
  type Write = (...args: unknown[]) => unknown;

  /** Changes what the disk does with the bytes of every stream and open file. */
  async function onWrite(run: (write: () => Promise<unknown>) => unknown) {
    const handle = await fs.promises.open(__filename, 'r');
    const ofHandles = Object.getPrototypeOf(handle);
    await handle.close();
    for (const name of ['write', 'writev', 'writeFile']) {
      const write: Write = ofHandles[name];
      jest.spyOn(ofHandles, name).mockImplementation(async function (
        this: unknown,
        ...args
      ) {
        return run(async () => write.apply(this, args));
      });
    }
    for (const name of ['write', 'writev'] as const) {
      const write = fs[name] as Write;
      jest.spyOn(fs, name).mockImplementation(((...args: unknown[]) => {
        const done = args.pop() as (...results: unknown[]) => void;
        const written = () =>
          new Promise<unknown[]>((resolve) =>
            write(...args, (...results: unknown[]) => resolve(results)),
          );
        // A real disk answers later, and never while it is being asked.
        Promise.resolve(written)
          .then(run)
          .then(
            (results) => done(...(results as unknown[])),
            (error) => done(error),
          );
      }) as never);
    }
  }

  /** Runs a step when the packing looks at a slide, before or after it does. */
  function whenPacking(
    moment: 'before' | 'after',
    step: (file: string) => void,
  ) {
    const { lstat } = fs;
    let isDone = false;
    jest.spyOn(fs, 'lstat').mockImplementation(((
      file: string,
      done: (...results: unknown[]) => void,
    ) => {
      if (isDone || path.basename(file) !== 'slide-1.md')
        return lstat(file, done);
      isDone = true;
      if (moment === 'before') step(file);
      lstat(file, (...results) => {
        if (moment === 'after') step(file);
        done(...results);
      });
    }) as never);
  }

  beforeEach(() => {
    copyCourse('media');
    fs.mkdirSync(path.dirname(chosen));
  });

  afterEach(() => {
    jest.restoreAllMocks();
    fs.rmSync(path.join(root, 'chosen'), { recursive: true, force: true });
  });

  test('is complete when a slow disk has the last byte', async () => {
    const expected = await exportFiles('media');
    await onWrite(async (write) => {
      await new Promise((resolve) => setTimeout(resolve, 100));
      return write();
    });

    expect(await exportFiles('media')).toEqual(expected);
  });

  test('is removed when the disk is full, and the export fails', async () => {
    let writes = 0;
    await onWrite((write) => {
      if (writes++) throw noSpace;
      return write();
    });

    await expect(exportCourse('media')).rejects.toHaveProperty(
      'code',
      'ENOSPC',
    );

    expect(writes).toBeGreaterThan(1);
    expect(fs.readdirSync(packages)).toEqual([]);
  });

  for (const moment of ['before', 'after'] as const)
    test(`is removed when a slide is gone ${moment} the packing looks at it`, async () => {
      whenPacking(moment, (file) => fs.rmSync(file));

      await expect(exportCourse('media')).rejects.toHaveProperty(
        'code',
        'ENOENT',
      );

      expect(fs.readdirSync(packages)).toEqual([]);
    });

  test('does not take the place of a file that is already there', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(1);
    fs.mkdirSync(packages, { recursive: true });
    fs.writeFileSync(path.join(packages, 'atlas_1'), 'earlier file');

    await expect(exportCourse('media')).rejects.toHaveProperty(
      'code',
      'EEXIST',
    );

    expect(fs.readFileSync(path.join(packages, 'atlas_1'), 'utf8')).toBe(
      'earlier file',
    );
  });

  test(
    'replaces an earlier package at the chosen place',
    async () => {
      fs.writeFileSync(chosen, 'earlier package');
      const { tempPath } = await exportCourse('media');

      await desktop.savePackage(tempPath, chosen);

      expect(fs.readFileSync(chosen).equals(fs.readFileSync(tempPath))).toBe(
        true,
      );
      expect(fs.readdirSync(path.dirname(chosen))).toEqual(['atlas.zip']);
    },
    flushTimeout,
  );

  for (const earlier of ['earlier package', null])
    test(`leaves ${earlier ? 'the earlier package' : 'nothing'} at the chosen place when the disk is full`, async () => {
      if (earlier) fs.writeFileSync(chosen, earlier);
      const { tempPath } = await exportCourse('media');
      await onWrite(() => {
        throw noSpace;
      });

      await expect(
        desktop.savePackage(tempPath, chosen),
      ).rejects.toHaveProperty('code', 'ENOSPC');

      expect(fs.readdirSync(path.dirname(chosen))).toEqual(
        earlier ? ['atlas.zip'] : [],
      );
      if (earlier) expect(fs.readFileSync(chosen, 'utf8')).toBe(earlier);
    });

  /** Lets the disk fail when it is asked to store a folder, or a file. */
  async function failToStore(what: 'folder' | 'file') {
    const handle = await fs.promises.open(__filename, 'r');
    const ofHandles = Object.getPrototypeOf(handle);
    await handle.close();
    const { sync } = ofHandles;
    jest.spyOn(ofHandles, 'sync').mockImplementation(async function (
      this: fs.promises.FileHandle,
    ) {
      if ((await this.stat()).isDirectory() === (what === 'folder'))
        throw Object.assign(new Error('EIO: i/o error, fsync'), {
          code: 'EIO',
        });
      return sync.call(this);
    });
  }

  // Windows has no call to store a folder.
  (process.platform === 'win32' ? test.skip : test)(
    'says that the new package is in place when only the folder is not stored',
    async () => {
      fs.writeFileSync(chosen, 'earlier package');
      const { tempPath } = await exportCourse('media');
      await failToStore('folder');

      await expect(desktop.savePackage(tempPath, chosen)).rejects.toThrow(
        'The new package "atlas.zip" is in place, but the disk did not confirm that it is stored (EIO).',
      );

      expect(fs.readFileSync(chosen).equals(fs.readFileSync(tempPath))).toBe(
        true,
      );
      expect(fs.readdirSync(path.dirname(chosen))).toEqual(['atlas.zip']);
    },
    flushTimeout,
  );

  test('says that the package was not written when its bytes are not stored', async () => {
    fs.writeFileSync(chosen, 'earlier package');
    const { tempPath } = await exportCourse('media');
    await failToStore('file');

    await expect(desktop.savePackage(tempPath, chosen)).rejects.toThrow(
      'Could not write "atlas.zip" (EIO).',
    );

    expect(fs.readFileSync(chosen, 'utf8')).toBe('earlier package');
    expect(fs.readdirSync(path.dirname(chosen))).toEqual(['atlas.zip']);
  });
});

// Making a link needs a right on Windows that the account of a test can lack.
const describeWithLinks =
  process.platform === 'win32' ? describe.skip : describe;

describeWithLinks('the desktop export of a course with links', () => {
  const outside = path.join(root, 'outside');
  const lastPackage = path.join(root, 'downloads', 'atlas.zip');
  const course = path.join(project, 'odd');

  /** Returns the bytes of the files that no export may change. */
  const untouched = () =>
    [
      path.join(outside, 'config.json'),
      path.join(outside, 'Assets', 'note.txt'),
      lastPackage,
    ].map((file) => fs.readFileSync(file, 'utf8'));

  beforeEach(() => {
    copyCourse('odd');
    for (const [folder, file] of [
      [outside, 'config.json'],
      [path.join(outside, 'Assets'), 'note.txt'],
      [path.dirname(lastPackage), path.basename(lastPackage)],
    ]) {
      fs.mkdirSync(folder, { recursive: true });
      fs.writeFileSync(path.join(folder, file), `kept ${file}`);
    }
  });

  afterEach(() => {
    for (const folder of [outside, path.dirname(lastPackage)])
      fs.rmSync(folder, { recursive: true, force: true });
  });

  test('copies files and folders of the project behind links', async () => {
    const shared = path.join(project, 'shared');
    fs.mkdirSync(path.join(shared, 'more'), { recursive: true });
    fs.writeFileSync(path.join(shared, 'config.json'), 'shared file');
    fs.writeFileSync(path.join(shared, 'more', 'note.txt'), 'shared note');
    fs.symlinkSync(
      path.join(shared, 'config.json'),
      path.join(course, 'media', 'config.json'),
    );
    fs.symlinkSync(shared, path.join(course, 'media', 'Shared'));
    copyCourse('media');

    const files = await exportFiles('odd');

    const lesson = 'compiled_course/blocks/media/media';
    const hex = (value: string) => Buffer.from(value).toString('hex');
    expect(files).toEqual({
      ...(await exportFiles('media')),
      [`${lesson}/Shared/config.json`]: hex('shared file'),
      [`${lesson}/Shared/more/note.txt`]: hex('shared note'),
    });
    expect(fs.readFileSync(path.join(shared, 'config.json'), 'utf8')).toBe(
      'shared file',
    );
  });

  test(
    'saves the package to the file that a link at the chosen place leads to',
    async () => {
      const chosen = path.join(outside, 'latest.zip');
      fs.symlinkSync(lastPackage, chosen);
      const { tempPath } = await exportCourse('odd');

      await desktop.savePackage(tempPath, chosen);

      expect(fs.lstatSync(chosen).isSymbolicLink()).toBe(true);
      expect(
        fs.readFileSync(lastPackage).equals(fs.readFileSync(tempPath)),
      ).toBe(true);
    },
    flushTimeout,
  );

  const link = (target: string, name: string) =>
    fs.symlinkSync(target, path.join(course, name));
  for (const name of ['media/slide-1.md', 'media', 'RC5.yaml'])
    test(`exports the same package when ${name} is a link inside the project`, async () => {
      copyCourse('media');
      const expected = await exportFiles('media');
      const target = path.join(project, 'shared');
      fs.renameSync(path.join(course, name), target);
      link(target, name);

      const warnings: string[] = [];
      const files = await exportFiles('odd', warnings);

      expect(warnings).toEqual([]);
      expect(files).toEqual(expected);
    });

  const sibling = path.join(root, 'RapidCMI5', 'localFileSystem', 'atlas-two');
  const leavesProject = 'leads out of the project';
  const isMissing = 'leads to a missing file';
  const stops: [string, () => void, string, string][] = [
    [
      'a file outside the project',
      () => link(path.join(outside, 'config.json'), 'media/config.json'),
      'odd/media/config.json',
      leavesProject,
    ],
    [
      'a folder outside the project',
      () => link(outside, 'more'),
      'odd/more',
      leavesProject,
    ],
    [
      'a project whose name starts with the name of this one',
      () => {
        fs.mkdirSync(sibling);
        link(sibling, 'more');
      },
      'odd/more',
      leavesProject,
    ],
    [
      'a link that ends outside the project',
      () => {
        fs.symlinkSync(outside, path.join(project, 'step'));
        link(path.join(project, 'step'), 'more');
      },
      'odd/more',
      leavesProject,
    ],
    [
      'a folder of the project with a link that leaves it',
      () => {
        fs.mkdirSync(path.join(project, 'shared'));
        fs.symlinkSync(outside, path.join(project, 'shared', 'out'));
        link(path.join(project, 'shared'), 'more');
      },
      'odd/more/out',
      leavesProject,
    ],
    [
      'a missing file',
      () => link(path.join(project, 'none.txt'), 'media/none.txt'),
      'odd/media/none.txt',
      isMissing,
    ],
    [
      'a missing lesson folder',
      () => {
        fs.renameSync(path.join(course, 'media'), path.join(project, 'shared'));
        link(path.join(project, 'absent'), 'media');
      },
      'odd/media',
      isMissing,
    ],
    ['itself', () => link('self', 'self'), 'odd/self', isMissing],
    [
      'the folder of earlier exports',
      () => {
        const builds = path.join(root, 'rapid-cmi5-builds', 'build-output');
        fs.mkdirSync(builds, { recursive: true });
        link(builds, 'latest');
      },
      'odd/latest',
      'leads to the folder that exports are written to',
    ],
    [
      'a file in the linked output folder',
      () => {
        const shared = path.join(project, 'shared');
        fs.mkdirSync(shared);
        fs.writeFileSync(path.join(shared, 'doc.md'), 'previous export');
        const builds = path.join(root, 'rapid-cmi5-builds');
        fs.symlinkSync(shared, builds);
        link(path.join(builds, 'doc.md'), 'previous.md');
      },
      'odd/previous.md',
      'leads to the folder that exports are written to',
    ],
    [
      'the project that holds the course',
      () => link(project, 'media/all'),
      'odd/media/all',
      'leads back to a folder that it is in',
    ],
  ];
  for (const [target, prepare, name, reason] of stops)
    test(`stops before it writes for a link to ${target}`, async () => {
      prepare();
      const builds = path.join(root, 'rapid-cmi5-builds');
      const list = () =>
        fs.existsSync(builds)
          ? fs.readdirSync(builds, { recursive: true })
          : [];
      const before = { files: untouched(), builds: list() };

      await expect(exportCourse('odd')).rejects.toHaveProperty(
        'message',
        `The link "${name}" ${reason}, so the course cannot be exported. ` +
          'Replace the link with the files themselves, or remove it.',
      );

      expect({ files: untouched(), builds: list() }).toEqual(before);
      fs.rmSync(sibling, { recursive: true, force: true });
    });
});
