import AdmZip from 'adm-zip';
import { spawnSync } from 'child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'fs';
import { tmpdir } from 'os';
import { dirname, join, resolve } from 'path';

// The class that adm-zip knows a buffer by, which jsdom changes.
globalThis.Uint8Array = Object.getPrototypeOf(Buffer);

const repository = resolve(__dirname, '../../../..');
const checkout = mkdtempSync(join(tmpdir(), 'load-course-'));
/** Where the server of the player reads the lesson and its course. */
const shown = join(checkout, 'apps/cc-cmi5-player/src/test');
const zipPath = join(checkout, 'course.zip');
const blocks = 'compiled_course/blocks';

/** Runs the npm script in a checkout of its own, so that the lesson of a developer stays. */
function load(...args: string[]) {
  const { scripts } = JSON.parse(
    readFileSync(join(repository, 'package.json'), 'utf8'),
  );
  const { status, stdout, stderr } = spawnSync(
    'bash',
    ['-c', `${scripts['load:course-for-test']} "$@"`, 'load', ...args],
    {
      cwd: checkout,
      encoding: 'utf8',
      env: {
        ...process.env,
        HOME: checkout,
        NODE_PATH: join(repository, 'node_modules'),
      },
    },
  );
  return { status, output: stdout + stderr };
}

/** Saves a zip with these files. A link is an entry with its target as the text. */
function saveZip(files: Record<string, string>, links: string[] = []) {
  const zip = new AdmZip();
  Object.entries(files).forEach(([name, text], index) => {
    zip.addFile(`entry-${index}`, Buffer.from(text));
    const entry = zip.getEntry(`entry-${index}`);
    if (!entry) throw new Error('The entry was not added.');
    entry.entryName = name;
    // The upper half holds the kind and the permissions of a file on Linux.
    if (links.includes(name)) entry.header.attr = (0o120777 << 16) >>> 0;
  });
  writeFileSync(zipPath, zip.toBuffer());
}

const course = {
  [`${blocks}/tides/RC5.yaml`]: 'colour: blue',
  [`${blocks}/tides/Assets/logo.png`]: 'logo',
  [`${blocks}/tides/high/config.json`]: '{"auName":"High"}',
  [`${blocks}/tides/high/Assets/map.png`]: 'map',
  [`${blocks}/tides/low/config.json`]: '{"auName":"Low"}',
};
const earlier = {
  'RC5.yaml': 'colour: red',
  'Assets/old.png': 'old',
  'au/config.json': '{"auName":"Earlier"}',
  'au/Assets/old.png': 'old',
};
const high = {
  'RC5.yaml': 'colour: blue',
  'Assets/logo.png': 'logo',
  'au/config.json': '{"auName":"High"}',
  'au/Assets/map.png': 'map',
};

const shownFiles = () =>
  Object.fromEntries(
    readdirSync(shown, { recursive: true, withFileTypes: true })
      .filter((entry) => !entry.isDirectory())
      .map((entry) => {
        const file = join(entry.parentPath, entry.name);
        return [
          file.slice(shown.length + 1),
          entry.isFile() ? readFileSync(file, 'utf8') : 'link',
        ];
      }),
  );

beforeAll(() => {
  for (const part of ['scripts', 'apps/cc-cmi5-player/devServer'])
    cpSync(join(repository, part), join(checkout, part), { recursive: true });
});

beforeEach(() => {
  rmSync(shown, { recursive: true, force: true });
  for (const [name, text] of Object.entries(earlier)) {
    mkdirSync(dirname(join(shown, name)), { recursive: true });
    writeFileSync(join(shown, name), text);
  }
  saveZip(course);
});

afterAll(() => rmSync(checkout, { recursive: true, force: true }));

it('loads the first lesson and its course where the player reads them', () => {
  const { status, output } = load(zipPath);
  expect(output).toContain(
    `apps/cc-cmi5-player/src/test/au/config.json updated from: ${blocks}/tides/high/config.json`,
  );
  expect(output).toContain(`[1] ${blocks}/tides/low/config.json`);
  expect(status).toBe(0);
  expect(shownFiles()).toEqual(high);
});

it('loads into a checkout that has no lesson yet', () => {
  rmSync(shown, { recursive: true });
  expect(load(zipPath).status).toBe(0);
  expect(shownFiles()).toEqual(high);
});

it('loads the lesson of an index without the pictures of another one', () => {
  expect(load(zipPath, '1').status).toBe(0);
  expect(shownFiles()).toEqual({
    'RC5.yaml': 'colour: blue',
    'Assets/logo.png': 'logo',
    'au/config.json': '{"auName":"Low"}',
  });
});

it('writes the target of a link as text and follows no link', () => {
  const config = `${blocks}/tides/high/config.json`;
  const notes = join(checkout, 'notes.json');
  writeFileSync(notes, 'mine');
  saveZip({ ...course, [config]: notes }, [config]);
  load(zipPath);
  expect(shownFiles()['au/config.json']).toBe(notes);
});

it.each<[string, string[], Record<string, string> | null, string]>([
  ['an index that is too high', [zipPath, '2'], course, 'out of range'],
  ['an index that is no number', [zipPath, '-1'], course, 'out of range'],
  ['a missing zip', [join(checkout, 'gone.zip')], course, 'File not found'],
  ['a missing zip of the default name', [], course, 'sandbox.zip'],
  ['another zip', [zipPath], { 'a.txt': '' }, 'No config.json found'],
  ['a file that is no zip', [zipPath], null, '❌'],
  [
    'a zip with a picture outside its folder',
    [zipPath],
    { ...course, [`${blocks}/tides/Assets/../../../../out.png`]: 'out' },
    'does not fit inside the test folder',
  ],
])('keeps the earlier lesson for %s', (_name, args, files, reason) => {
  if (files) saveZip(files);
  else writeFileSync(zipPath, 'text');
  const { status, output } = load(...args);
  expect(output).toContain(reason);
  expect(output).not.toContain('Done');
  expect(status).toBe(1);
  expect(shownFiles()).toEqual(earlier);
  expect(existsSync(join(checkout, 'out.png'))).toBe(false);
});
