import { build } from 'esbuild';
import fs from 'fs';
import JSZip from 'jszip';
import os from 'os';
import path from 'path';
import YAML from 'yaml';
import type { CourseData, SlideType } from '@rapid-cmi5/cmi5-build-common';
import type { cmi5Builder } from './build';
import type { ElectronFsHandler } from '../fileSystem/fileSystem';

interface DesktopExport {
  cmi5Builder: typeof cmi5Builder;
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
      contents: `export { cmi5Builder } from './build';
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
  const files = await new desktop.ElectronFsHandler(false).getFolderStructure(
    coursePath,
    coursePath,
    true,
    true,
  );
  const zip = await new desktop.cmi5Builder().buildZip(
    path.join(project, folder),
    files,
    'atlas',
    folder,
  );
  if (zip === null) throw new Error('The export returned no package');
  return zip;
}

/** Returns the bytes of every file of the package, in hex, by path. */
async function exportFiles(folder: string) {
  const zip = await JSZip.loadAsync(
    fs.readFileSync(await exportCourse(folder)),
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

beforeAll(async () => {
  desktop = await loadExport();
  // An unpacked app reads the player beside its own script.
  const playerFolder = path.join(root, 'assets', 'cc-cmi5-player-dist');
  fs.mkdirSync(playerFolder, { recursive: true });
  for (const [name, content] of Object.entries(player))
    fs.writeFileSync(path.join(playerFolder, name), content);
}, 60_000);

afterEach(() => {
  for (const folder of [project, path.join(root, 'rapid-cmi5-builds')])
    fs.rmSync(folder, { recursive: true, force: true });
});

afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

describe('the desktop export and the course folder recorded in RC5.yaml', () => {
  test('puts the whole course beside the lesson page under its own name', async () => {
    copyCourse('media');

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
        fs.readFileSync(path.join(MEDIA_COURSE, '..', filepath), 'utf8'),
      );
    }
  });

  for (const folder of ['odd', 'my-media', 'group/odd'])
    test(`exports the same files from a folder named ${folder}`, async () => {
      copyCourse('media');
      copyCourse(folder);

      expect(await exportFiles(folder)).toEqual(await exportFiles('media'));
    });

  test('exports a course without slides under its name on disk', async () => {
    copyCourse('odd', (course) => {
      course.blocks[0].aus[0].slides = [];
    });

    const files = Object.keys(await exportFiles('odd'));

    expect(files).toContain('compiled_course/blocks/odd/RC5.yaml');
    expect(files).toContain('compiled_course/blocks/media/media/config.json');
  });

  test('stops before it writes when no slide file is found', async () => {
    copyCourse('odd', missFrom(0));

    await expect(exportCourse('odd')).rejects.toHaveProperty(
      'message',
      noSlideFile,
    );

    expect(fs.existsSync(path.join(root, 'rapid-cmi5-builds'))).toBe(false);
  });

  test('names each slide without a file when only one is found', async () => {
    const warn = jest.spyOn(console, 'warn').mockReturnValue(undefined);
    copyCourse('odd', missFrom(1));

    const files = await exportFiles('odd');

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

  test('uses the name on disk when the slide paths do not agree', async () => {
    const warn = jest.spyOn(console, 'warn').mockReturnValue(undefined);
    copyCourse('odd', disagree);

    const files = await exportFiles('odd');

    const { slides } = JSON.parse(
      text(files['compiled_course/blocks/media/media/config.json']),
    );
    const count = warn.mock.calls.length;
    warn.mockRestore();
    expect(files).toHaveProperty(['compiled_course/blocks/odd/RC5.yaml']);
    expect(slides.filter((slide: SlideType) => slide.content)).toEqual([]);
    expect(count).toBe(12);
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
