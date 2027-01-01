import { readdirSync, readFileSync } from 'fs';
import { join as joinOnDisk, relative, resolve } from 'path';
import { CourseData, SlideType } from '@rapid-cmi5/cmi5-build-common';
import JSZip from 'jszip';
import { createFsFromVolume, Volume } from 'memfs';
import YAML from 'yaml';

import { GitFS } from './fileSystem';
import { fsType } from './repository';
import { loadEditor } from '../../bugCases/editorBundle.spec.helper';

// The editor test preset replaces the Markdown parser, so load the exporter with its parser.
const bundled = loadEditor<{ GitFS: typeof GitFS }>(
  "export { GitFS } from '../services/storage/fileSystem';",
);

const repo = { repoName: 'atlas', fileSystemType: fsType.inBrowser };
const buildFolder = '/gitfs/export';
const player = {
  'index.html': '<base href="/">',
  'cfg.json': '{}',
  'favicon.ico': 'icon',
};

// The course has twelve slides and an Assets folder in one lesson.
const MEDIA_COURSE = resolve(
  __dirname,
  '../../../../../../test/old-courses/v0.28.0/projects/fixtures/media',
);
const mediaFiles = readdirSync(MEDIA_COURSE, {
  recursive: true,
  withFileTypes: true,
})
  .filter((entry) => entry.isFile())
  .map((entry) => joinOnDisk(entry.parentPath, entry.name));

/** Puts the media course in a project folder and returns that project. */
function createProject(
  folder: string,
  change: (course: CourseData) => void = () => undefined,
  FileSystem = GitFS,
) {
  const volume = new Volume();
  const files = createFsFromVolume(volume);
  const fs = new FileSystem();
  fs.fs = files;
  volume.fromJSON(player, buildFolder);
  for (const file of mediaFiles) {
    const path = `/inBrowser/atlas/${folder}/${relative(MEDIA_COURSE, file)}`;
    files.mkdirSync(path.slice(0, path.lastIndexOf('/')), { recursive: true });
    files.writeFileSync(path, readFileSync(file));
  }
  const courseFile = `/inBrowser/atlas/${folder}/RC5.yaml`;
  const course: CourseData = YAML.parse(
    files.readFileSync(courseFile, 'utf8').toString(),
  );
  change(course);
  files.writeFileSync(courseFile, YAML.stringify(course));
  return { fs, files };
}

/** Returns the bytes of every file of the package, in hex, by path. */
async function exportFiles({ fs }: { fs: GitFS }, folder: string) {
  const zip = await JSZip.loadAsync(
    await fs.buildCmi5CourseBlob(repo, folder, buildFolder),
  );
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

const runner = ':::codeRunner\n```json\n{}\n```\n:::';
const loader = 'assets/vs/loader.js';

describe('the text editor in an exported course', () => {
  it.each([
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
  ] as const)(
    'packages the expected files for %s',
    async (_, slide, include) => {
      const course = createProject(
        'media',
        slide === undefined ? missFrom(11) : undefined,
        bundled.GitFS,
      );
      course.files.mkdirSync(buildFolder + '/assets/vs', { recursive: true });
      course.files.writeFileSync(buildFolder + '/' + loader, 'editor');
      if (slide !== undefined)
        course.files.writeFileSync(
          '/inBrowser/atlas/media/media/slide-12.md',
          slide,
        );
      const files = await exportFiles(course, 'media');
      expect(files[loader]).toBe(
        include ? Buffer.from('editor').toString('hex') : undefined,
      );
      expect(text(files['index.html'])).toBe(player['index.html']);
    },
  );
});

it.each([
  ['without the text editor', '# Welcome', false],
  ['with the packed text editor', runner, true],
])(
  'tells the size of a package %s before it is built',
  async (_, slide, includeEditor) => {
    const { fs, files } = createProject('media', undefined, bundled.GitFS);
    files.writeFileSync('/inBrowser/atlas/media/media/slide-12.md', slide);
    const zip = new JSZip();
    const page = '<base href="/">'.padEnd(1_000_000);
    for (const [name, body] of Object.entries({
      ...player,
      'index.html': page,
      [loader]: 'editor'.repeat(50_000),
    }))
      zip.file(`player/${name}`, body);
    const bytes = await zip.generateAsync({
      type: 'arraybuffer',
      compression: 'DEFLATE',
    });
    const blob = new Blob([bytes]);
    blob.arrayBuffer = async () => bytes;
    const download = async () => ({ blob: async () => blob });
    await fs.downloadCmi5PlayerIfNeeded(download, buildFolder);

    const size = await fs.measurePackage(repo, 'media', download, {
      lessons: 1,
      includeEditor,
    });
    const built = await fs.buildCmi5CourseBlob(repo, 'media', buildFolder);
    expect(Math.abs(size / built.size - 1)).toBeLessThan(0.02);
  },
);

describe('the browser export and the course folder recorded in RC5.yaml', () => {
  it.each(['project', 'course'])(
    'keeps the course layout for paths relative to the %s',
    async (base) => {
      const setPaths = (course: CourseData) => {
        if (base === 'course') {
          for (const slide of course.blocks[0].aus[0].slides)
            slide.filepath = slide.filepath.slice('media/'.length);
        }
      };
      const files = await exportFiles(
        createProject('media', setPaths),
        'media',
      );

      const blocks = 'compiled_course/blocks/media';
      const page = ['config.json', ...Object.keys(player)];
      expect(Object.keys(files).sort()).toEqual(
        [
          ...Object.keys(player),
          'UCC_Schema.json',
          'cmi5.xml',
          ...mediaFiles.map(
            (file) => `${blocks}/${relative(MEDIA_COURSE, file)}`,
          ),
          ...page.map((name) => `${blocks}/media/${name}`),
        ].sort(),
      );
      const { slides } = JSON.parse(text(files[`${blocks}/media/config.json`]));
      expect(slides).toHaveLength(12);
      for (const { filepath, content } of slides) {
        expect(content).toBe(
          readFileSync(
            joinOnDisk(MEDIA_COURSE, base === 'course' ? '.' : '..', filepath),
            'utf8',
          ),
        );
      }
    },
  );

  test('exports the slide beside RC5.yaml in a flat course', async () => {
    const project = createProject('flat', (course) => {
      const lesson = course.blocks[0].aus[0];
      lesson.dirPath = 'flat';
      lesson.slides = [{ slideTitle: 'Start', filepath: 'flat/start.md' }];
    });
    project.files.writeFileSync('/inBrowser/atlas/flat/start.md', '# Start');

    const files = await exportFiles(project, 'flat');
    const { slides } = JSON.parse(
      text(files['compiled_course/blocks/flat/config.json']),
    );
    expect(slides[0].content).toBe('# Start');
  });

  it.each([
    ['all files', 3, 'slide-1.md'],
    ['one missing file', 2, 'slide-1.md'],
    ['only saved text', 0, 'page-1.md'],
  ])(
    'keeps relative slides with a same-named root file and %s',
    async (_, firstMissing, rootFile) => {
      const project = createProject('course', (course) => {
        const lesson = course.blocks[0].aus[0];
        lesson.dirPath = 'course/media';
        lesson.slides = lesson.slides.slice(0, 3);
        missFrom(firstMissing)(course);
        lesson.slides.forEach((slide, index) => {
          slide.filepath = slide.filepath.slice('media/'.length);
          if (firstMissing === 0) slide.content = `# Saved ${index + 1}`;
        });
      });
      project.files.writeFileSync(
        `/inBrowser/atlas/course/${rootFile}`,
        '# Root',
      );

      const files = await exportFiles(project, 'course');
      const root = 'compiled_course/blocks/course';
      const { slides } = JSON.parse(text(files[`${root}/media/config.json`]));
      expect(slides[0].content).toBe(
        firstMissing === 0
          ? '# Saved 1'
          : readFileSync(joinOnDisk(MEDIA_COURSE, 'media/slide-1.md'), 'utf8'),
      );
      expect(text(files[`${root}/${rootFile}`])).toBe('# Root');
      expect(files).toHaveProperty([`${root}/RC5.yaml`]);
    },
  );

  it.each(['odd', 'group/odd'])(
    'exports the same files from a folder named %s',
    async (folder) => {
      const expected = await exportFiles(createProject('media'), 'media');

      expect(await exportFiles(createProject(folder), folder)).toEqual(
        expected,
      );
    },
  );

  test('keeps the package folder when every slide matches by suffix', async () => {
    const files = await exportFiles(createProject('my-media'), 'my-media');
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

  it('exports a course without slides under its name on disk', async () => {
    const project = createProject('odd', (course) => {
      course.blocks[0].aus[0].slides = [];
    });

    const files = Object.keys(await exportFiles(project, 'odd'));

    expect(files).toContain('compiled_course/blocks/odd/RC5.yaml');
    expect(files).toContain('compiled_course/blocks/media/media/config.json');
  });

  for (const { source, hasFile, saved } of [
    { source: 'another saved slide', hasFile: false, saved: '# First' },
    { source: 'an empty slide', hasFile: false, saved: '' },
    { source: 'a slide file', hasFile: true, saved: '# Older' },
  ]) {
    const firstText = hasFile
      ? readFileSync(joinOnDisk(MEDIA_COURSE, 'media/slide-1.md'), 'utf8')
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
      const project = createProject('media', (course) => {
        const lesson = course.blocks[0].aus[0];
        lesson.slides = lesson.slides.slice(0, 2);
        missFrom(hasFile ? 1 : 0)(course);
        lesson.slides[0].content = saved;
        lesson.slides[1].content = '# Second';
      });

      const named: string[] = [];
      const warn = jest.spyOn(console, 'warn').mockImplementation((message) => {
        named.push(message);
      });
      const files = await exportFiles(project, 'media').finally(() =>
        warn.mockRestore(),
      );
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

  it('stops before writing when slides have neither files nor saved text', async () => {
    const project = createProject('odd', missFrom(0));
    const write = jest.spyOn(project.files.promises, 'writeFile');

    await expect(exportFiles(project, 'odd')).rejects.toHaveProperty(
      'message',
      noSlideFile,
    );

    expect(write).not.toHaveBeenCalled();
  });

  it('names each slide without a file when only one is found', async () => {
    const warn = jest.spyOn(console, 'warn').mockReturnValue(undefined);
    const project = createProject('media', missFrom(1));

    const files = await exportFiles(project, 'media');

    const { slides } = JSON.parse(
      text(files['compiled_course/blocks/media/media/config.json']),
    );
    const named = warn.mock.calls.map(([message]) => message);
    warn.mockRestore();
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
    const project = createProject('media', (course) => {
      const lesson = course.blocks[0].aus[0];
      lesson.slides = [{ slideTitle: 'Start', filepath: 'media/media/Assets' }];
    });
    const write = jest.spyOn(project.files.promises, 'writeFile');
    await expect(exportFiles(project, 'media')).rejects.toHaveProperty(
      'message',
      noSlideFile.replace('"odd"', '"media"'),
    );
    expect(write).not.toHaveBeenCalled();
  });

  test('stops when a copy has only some of its files', async () => {
    const project = createProject('odd', missFrom(1));
    await expect(exportFiles(project, 'odd')).rejects.toHaveProperty(
      'message',
      noSlideFile,
    );
  });

  test('stops when the slide paths require different course folders', async () => {
    const project = createProject('odd', disagree);
    await expect(exportFiles(project, 'odd')).rejects.toHaveProperty(
      'message',
      noSlideFile,
    );
  });

  it.each(['media', 'odd'])(
    'keeps a lesson beside the course folders in a folder named %s',
    async (folder) => {
      const files = await exportFiles(
        createProject(folder, placeBeside),
        folder,
      );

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
    },
  );
});
