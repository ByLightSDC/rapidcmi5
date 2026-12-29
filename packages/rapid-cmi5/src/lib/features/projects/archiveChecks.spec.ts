import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import { crc32 as nodeCrc32, deflateRawSync } from 'node:zlib';
import JSZip from 'jszip';
import { CourseData } from '@rapid-cmi5/cmi5-build-common';
import {
  ArchiveLimits,
  ArchiveRefusal,
  ArchiveRefusedError,
  checkBackup,
  checkCoursePackage,
  crc32,
  OPEN_BACKUP_LIMITS,
} from './archiveChecks';
import {
  bytesOf,
  courseFiles,
  courseYaml,
  CraftedEntry,
  craftBackup,
  craftPackage,
  craftZip,
  Files,
  historyFiles,
} from './test/zipFixtures';
import { installNodeFiles } from './test/nodeFiles';

installNodeFiles();

async function refusalOf(check: Promise<unknown>): Promise<ArchiveRefusal> {
  try {
    await check;
  } catch (error) {
    if (error instanceof ArchiveRefusedError) return error.refusal;
    throw error;
  }
  throw new Error('The archive was accepted.');
}

/** Bounds for a package, unlike those of a backup so that the two cannot be mixed up. */
const packageLimits: ArchiveLimits = {
  bytes: 90_000_000,
  entries: 9_000,
  depth: 20,
};

const checkPackage = (file: File, folder = 'new-course') =>
  checkCoursePackage(file, folder, packageLimits);

const backupWith = (...extraEntries: CraftedEntry[]) =>
  craftBackup(courseFiles, { extraEntries });

const loadZip = async (file: File) =>
  JSZip.loadAsync(Buffer.from(await file.arrayBuffer()));

/** The name in the archive as JSZip found it, before it cleaned the name. */
async function originalNames(file: File) {
  const zip = await loadZip(file);
  return Object.values(zip.files).map((entry) => entry.unsafeOriginalName);
}

describe('an intact backup', () => {
  it('gives the project files byte for byte, with the courses it holds', async () => {
    const files = { ...courseFiles, ...historyFiles };
    const checked = await checkBackup(await craftBackup(files));

    expect(checked.manifest.projectName).toBe('Network essentials');
    expect(checked.manifest.history).toBe(true);
    expect(checked.courses).toEqual([
      {
        path: 'network/RC5.yaml',
        courseId: 'https://example.com/network-essentials',
        title: 'Network essentials',
      },
    ]);
    const read = await Promise.all(
      checked.files.map(async (file) => [
        file.path,
        Array.from(await file.read()),
      ]),
    );
    expect(Object.fromEntries(read)).toEqual(
      Object.fromEntries(
        Object.entries(files).map(([path, content]) => [
          path,
          Array.from(bytesOf(content)),
        ]),
      ),
    );
  });

  it('is read the same when a ZIP library compressed it', async () => {
    const zip = await loadZip(await craftBackup());
    const bytes = await zip.generateAsync({
      type: 'uint8array',
      compression: 'DEFLATE',
      platform: 'UNIX',
    });
    const checked = await checkBackup(
      new File([new Uint8Array(bytes)], 'backup.zip'),
    );

    expect(checked.files.map((file) => file.path).sort()).toEqual(
      Object.keys(courseFiles).sort(),
    );
  });

  it('may be a project without a course', async () => {
    const empty = await checkBackup(await craftBackup({}));
    expect(empty.files).toEqual([]);
    expect(empty.courses).toEqual([]);

    const notes = await checkBackup(await craftBackup({ 'notes.md': 'x' }));
    expect(notes.courses).toEqual([]);
  });

  it('keeps a course file that the app cannot read, and names it', async () => {
    const logged = jest.spyOn(console, 'error').mockImplementation(() => {
      // The course reader also logs what it could not read.
    });
    const checked = await checkBackup(
      await craftBackup({ 'a/RC5.yaml': 'blocks: [', 'b/RC5.yaml': 'x: 1' }),
    );
    logged.mockRestore();

    expect(checked.courses).toEqual([]);
    expect(checked.unreadableCourses).toEqual(['a/RC5.yaml', 'b/RC5.yaml']);
    expect(checked.files).toHaveLength(2);
  });

  it('stops when the check is no longer wanted', async () => {
    const stop = new AbortController();
    stop.abort(new Error('closed'));
    await expect(
      checkBackup(await craftBackup(), { signal: stop.signal }),
    ).rejects.toThrow('closed');
  });
});

describe('the size limits', () => {
  it('refuses a file over the size limit before reading any of it', async () => {
    const file = await craftBackup();
    Object.defineProperty(file, 'size', {
      value: OPEN_BACKUP_LIMITS.bytes + 1,
    });
    const slice = jest.spyOn(file, 'slice');
    const readAll = jest.spyOn(file, 'arrayBuffer');

    expect(await refusalOf(checkBackup(file))).toEqual({
      kind: 'too-large',
      limit: 'bytes',
      allowed: OPEN_BACKUP_LIMITS.bytes,
    });
    expect(slice).not.toHaveBeenCalled();
    expect(readAll).not.toHaveBeenCalled();
  });

  it('refuses too many entries by the count in the end record', async () => {
    const file = craftZip([], { count: OPEN_BACKUP_LIMITS.entries + 1 });
    expect(await refusalOf(checkBackup(file))).toEqual({
      kind: 'too-large',
      limit: 'entries',
      allowed: OPEN_BACKUP_LIMITS.entries,
    });
  });

  it('counts the entries itself when the end record gives a lower count', async () => {
    const entries = ['a', 'b', 'c'].map((name) => ({ name }));
    const limits = { ...OPEN_BACKUP_LIMITS, entries: 2 };
    expect(
      await refusalOf(checkBackup(craftZip(entries, { count: 1 }), { limits })),
    ).toEqual({ kind: 'too-large', limit: 'entries', allowed: 2 });
    expect(
      await refusalOf(checkBackup(craftZip(entries, { count: 1 }))),
    ).toEqual({ kind: 'damaged' });
  });

  it.each([
    ['one entry', [OPEN_BACKUP_LIMITS.bytes + 1]],
    [
      'the entries together',
      [OPEN_BACKUP_LIMITS.bytes / 2, OPEN_BACKUP_LIMITS.bytes / 2 + 1],
    ],
  ])('refuses an expanded size over the limit in %s', async (_, sizes) => {
    const file = craftZip(
      sizes.map((declaredSize, index) => ({ name: `${index}`, declaredSize })),
    );
    expect(await refusalOf(checkBackup(file))).toMatchObject({
      kind: 'too-large',
      limit: 'bytes',
    });
  });

  it('stops expanding an entry that holds more than it declares', async () => {
    const bomb = new Uint8Array(deflateRawSync(new Uint8Array(20_000_000)));
    const file = await craftBackup({ 'a.txt': 'abc' }, { leaveOut: ['a.txt'] });
    const manifest = await (
      await loadZip(file)
    ).files['rapidcmi5-backup.json'].async('string');
    const crafted = craftZip([
      { name: 'rapidcmi5-backup.json', content: manifest },
      { name: 'Network essentials/a.txt', deflated: bomb, declaredSize: 3 },
    ]);
    expect(await refusalOf(checkBackup(crafted))).toEqual({
      kind: 'damaged',
      entry: 'Network essentials/a.txt',
    });
  });

  it('refuses folders nested deeper than the limit and accepts the limit', async () => {
    // The project folder and the file name are levels too.
    const path = (levels: number) => `${'d/'.repeat(levels - 2)}file.md`;
    const { depth } = OPEN_BACKUP_LIMITS;
    await expect(
      checkBackup(await craftBackup({ [path(depth)]: 'x' })),
    ).resolves.toBeDefined();
    expect(
      await refusalOf(
        checkBackup(await craftBackup({ [path(depth + 1)]: '' })),
      ),
    ).toEqual({ kind: 'too-large', limit: 'depth', allowed: depth });
  });

  it('treats a ZIP64 archive as larger than the limits', async () => {
    expect(
      await refusalOf(checkBackup(craftZip([], { count: 0xffff }))),
    ).toMatchObject({ kind: 'too-large', limit: 'entries' });
    expect(
      await refusalOf(
        checkBackup(craftZip([], { directoryStart: 0xffffffff })),
      ),
    ).toMatchObject({ kind: 'too-large', limit: 'bytes' });
  });

  it('uses the bounds given for a course package and not those of a backup', async () => {
    const check = (limits: Partial<ArchiveLimits>) =>
      refusalOf(
        checkCoursePackage(craftPackage(), 'new-course', {
          ...packageLimits,
          ...limits,
        }),
      );
    expect(await check({ entries: 2 })).toEqual({
      kind: 'too-large',
      limit: 'entries',
      allowed: 2,
    });
    expect(await check({ bytes: 10 })).toMatchObject({ limit: 'bytes' });
    expect(await check({ depth: 3 })).toMatchObject({ limit: 'depth' });
  });
});

it('takes the checksum that every ZIP program takes', () => {
  const content = bytesOf('A course about networks');
  expect(crc32(content)).toBe(nodeCrc32(content));
});

describe('unsafe names', () => {
  it.each([
    ['a parent folder', 'Network essentials/../other/RC5.yaml'],
    ['a parent folder at the start', '../other.md'],
    ['an absolute path', '/etc/passwd'],
  ])('refuses %s that a ZIP library would clean', async (_, name) => {
    const file = await backupWith({ name, content: 'x' });
    expect(await originalNames(file)).toContain(name);
    expect(await refusalOf(checkBackup(file))).toEqual({
      kind: 'unsafe-name',
      entry: name,
    });
  });

  it.each([
    ['a drive letter', 'C:/Windows/a.dll'],
    ['a drive letter inside the project', 'Network essentials/C:a.md'],
    ['a hidden Windows stream', 'Network essentials/a.md:b'],
    ['a backslash path', 'Network essentials\\..\\..\\a.md'],
    ['a network path', '\\\\server\\share\\a.md'],
    ['an empty segment', 'Network essentials//a.md'],
    ['a single dot', 'Network essentials/./a.md'],
    ['a parent folder with a space at the end', 'Network essentials/.. /a.md'],
    ['a folder of dots only', 'Network essentials/.../a.md'],
    [
      'a parent folder with an invisible character',
      'Network essentials/.\u200b./a',
    ],
    ['a control character', 'Network essentials/a\u0000.md'],
  ])('refuses %s', async (_, name) => {
    expect(
      await refusalOf(checkBackup(await backupWith({ name, content: 'x' }))),
    ).toEqual({ kind: 'unsafe-name', entry: name });
  });

  it.each([
    ['a link', 0o120777],
    ['a device', 0o020666],
    ['a named pipe', 0o010666],
    ['a folder with a file name', 0o040755],
  ])('refuses %s', async (_, mode) => {
    const name = 'Network essentials/network/link';
    expect(
      await refusalOf(
        checkBackup(await backupWith({ name, content: '/etc', mode })),
      ),
    ).toEqual({ kind: 'unsafe-name', entry: name });
  });

  it('refuses a listed file that is marked as a folder', async () => {
    const path = 'notes.md';
    const name = `Network essentials/${path}`;
    const marked = { name, content: 'x', dosAttributes: 0x10 };
    const file = await craftBackup(
      { ...courseFiles, [path]: 'x' },
      { leaveOut: [path], extraEntries: [marked] },
    );
    const zip = await loadZip(file);
    expect(Object.values(zip.files).filter(({ dir }) => dir)).toHaveLength(2);
    expect(await refusalOf(checkBackup(file))).toEqual({
      kind: 'unsafe-name',
      entry: name,
    });
  });

  it('accepts a folder with and without the mark of a folder', async () => {
    for (const dosAttributes of [0, 0x10]) {
      const name = 'Network essentials/network/';
      const checked = await checkBackup(
        await backupWith({ name, dosAttributes }),
      );
      expect(checked.files).toHaveLength(Object.keys(courseFiles).length);
    }
  });

  it.each([
    ['case', 'network/start/SLIDE-1.md'],
    ['the case of a folder', 'Network/other.md'],
    ['a dot at the end', 'network/start/slide-1.md.'],
    ['an invisible character', 'network/start/slide\u200d-1.md'],
    ['nothing', 'network/start/slide-1.md'],
    ['being a folder too', 'network/start/slide-1.md/a.md'],
  ])('refuses two names that differ by %s', async (_, path) => {
    const name = `Network essentials/${path}`;
    expect(
      await refusalOf(checkBackup(await backupWith({ name, content: 'x' }))),
    ).toEqual({ kind: 'unsafe-name', entry: name });
  });

  it('refuses two files or two folders of one name, of which a ZIP library keeps one', async () => {
    const folder = { name: 'Network essentials/network/' };
    const file = { name: 'Network essentials/network/start/slide-1.md' };
    for (const entries of [[file], [folder, folder]]) {
      const crafted = await backupWith(...entries);
      const names = Object.keys((await loadZip(crafted)).files);
      expect(names.filter((name) => name === entries[0].name)).toHaveLength(1);
      expect(await refusalOf(checkBackup(crafted))).toEqual({
        kind: 'unsafe-name',
        entry: entries[0].name,
      });
    }
  });

  it('refuses an unsafe folder, whose first name a ZIP library drops', async () => {
    const name = 'Network essentials/../other/';
    const file = await backupWith({ name });
    expect((await loadZip(file)).files[name]).toBeUndefined();
    expect(await originalNames(file)).not.toContain(name);
    expect(await refusalOf(checkBackup(file))).toEqual({
      kind: 'unsafe-name',
      entry: name,
    });
  });

  it('refuses two names that differ only by how an accent is written', async () => {
    const file = await craftBackup({
      'caf\u00e9.md': 'a',
      'cafe\u0301.md': 'b',
    });
    expect(await refusalOf(checkBackup(file))).toEqual({
      kind: 'unsafe-name',
      entry: 'Network essentials/cafe\u0301.md',
    });
  });

  it('refuses a name that is not valid text', async () => {
    const file = await craftBackup({ 'aXb.md': 'x' });
    const bytes = new Uint8Array(await file.arrayBuffer());
    const text = Buffer.from(bytes).toString('latin1');
    for (const match of text.matchAll(/essentials\/aXb\.md/g)) {
      bytes[match.index + 'essentials/a'.length] = 0xff;
    }
    expect(
      await refusalOf(
        checkBackup(new File([new Uint8Array(bytes)], 'backup.zip')),
      ),
    ).toMatchObject({ kind: 'unsafe-name' });
  });

  it('refuses an entry with another name beside its data', async () => {
    const files = { 'a.md': 'x' };
    const file = await craftBackup(files);
    const bytes = new Uint8Array(await file.arrayBuffer());
    // Only the first of the two names is the one beside the data.
    bytes[Buffer.from(bytes).indexOf('/a.md') + 1] = 'b'.charCodeAt(0);
    expect(
      await refusalOf(
        checkBackup(new File([new Uint8Array(bytes)], 'backup.zip')),
      ),
    ).toEqual({ kind: 'damaged', entry: 'Network essentials/a.md' });
  });
});

describe('the manifest', () => {
  it('sends a course package to the import', async () => {
    expect(await refusalOf(checkBackup(craftPackage()))).toEqual({
      kind: 'course-package',
    });
  });

  it.each([
    ['a ZIP without a manifest', () => craftZip([{ name: 'a.md' }])],
    [
      'a manifest of another program',
      () => craftBackup(courseFiles, { manifest: { format: 'other' } }),
    ],
  ])('refuses %s as not a backup', async (_, craft) => {
    expect(await refusalOf(checkBackup(await craft()))).toEqual({
      kind: 'not-a-backup',
    });
  });

  it('refuses a newer version without reading its other fields', async () => {
    const manifest = { formatVersion: 2, projectName: undefined };
    expect(
      await refusalOf(
        checkBackup(await craftBackup(courseFiles, { manifest })),
      ),
    ).toEqual({ kind: 'newer-version' });
  });

  it('checks the names before the version, so a newer backup is refused for its names', async () => {
    const name = 'Network essentials/../other.md';
    const file = await craftBackup(courseFiles, {
      manifest: { formatVersion: 2 },
      extraEntries: [{ name }],
    });
    expect(await refusalOf(checkBackup(file))).toEqual({
      kind: 'unsafe-name',
      entry: name,
    });
  });

  it.each([
    ['text', 'not a ZIP'],
    ['nothing', ''],
  ])('refuses a file that holds %s', async (_, content) => {
    const file = new File([content], 'backup.zip');
    expect(await refusalOf(checkBackup(file))).toEqual({ kind: 'not-a-zip' });
  });

  it.each([
    ['broken JSON', { manifestText: '{"format":' }],
    ['a list', { manifestText: '[]' }],
    ['no version', { manifest: { formatVersion: undefined } }],
    ['a version that never was', { manifest: { formatVersion: 0 } }],
    ['no name', { manifest: { projectName: ' ' } }],
    ['a name that is too long', { manifest: { projectName: 'a'.repeat(256) } }],
    ['no date', { manifest: { createdAt: 'yesterday' } }],
    ['no app version', { manifest: { appVersion: 1 } }],
    ['no word on history', { manifest: { history: 'yes' } }],
    ['no inventory', { manifest: { inventory: {} } }],
    [
      'an inventory line without a hash',
      { manifest: { inventory: [{ path: 'a', size: 1, sha256: 'x' }] } },
    ],
    ['no list of exclusions', { manifest: { excluded: [1] } }],
    ['a malformed author', { manifest: { author: { name: 'A' } } }],
    ['a malformed remote', { manifest: { remote: 5 } }],
  ])('refuses a manifest with %s', async (_, options) => {
    expect(
      await refusalOf(checkBackup(await craftBackup(courseFiles, options))),
    ).toEqual({ kind: 'manifest-unreadable' });
  });
});

describe('the inventory', () => {
  it('refuses a backup that lacks its only course', async () => {
    const file = await craftBackup(
      { 'network/RC5.yaml': courseYaml() },
      { leaveOut: ['network/RC5.yaml'] },
    );
    expect(await refusalOf(checkBackup(file))).toEqual({
      kind: 'damaged',
      entry: 'network/RC5.yaml',
    });
  });

  it.each([
    ['an entry it does not list', { name: 'Network essentials/new.md' }],
    ['a folder it does not list', { name: 'Network essentials/new/' }],
    ['a second project folder', { name: 'Second/a.md' }],
    ['a file beside the project folder', { name: 'a.md' }],
  ])('refuses %s', async (_, entry) => {
    expect(await refusalOf(checkBackup(await backupWith(entry)))).toMatchObject(
      { kind: 'damaged' },
    );
  });

  it.each([
    ['other bytes of the same size', '# Welcoma'],
    ['another size', '# Welcome!'],
  ])('refuses a file with %s', async (_, content) => {
    const path = 'network/start/slide-1.md';
    const file = await craftBackup(courseFiles, {
      replace: { [path]: content },
    });
    expect(await refusalOf(checkBackup(file))).toEqual({
      kind: 'damaged',
      entry: path,
    });
  });

  it('refuses a ZIP that was cut short', async () => {
    const file = await craftBackup();
    const cut = new File([file.slice(100)], 'backup.zip');
    expect(await refusalOf(checkBackup(cut))).toEqual({ kind: 'damaged' });
  });

  it('refuses an encrypted entry', async () => {
    const { name, content } = { name: 'rapidcmi5-backup.json', content: '{}' };
    expect(
      await refusalOf(checkBackup(craftZip([{ name, content, flags: 1 }]))),
    ).toEqual({ kind: 'damaged', entry: name });
  });
});

describe('Git data in a backup', () => {
  it.each([
    '.git/config',
    '.git/hooks/post-checkout',
    '.git/modules/a/config',
    '.git/worktrees/a/HEAD',
    '.git/objects/info/alternates',
    '.rapid-git/config',
    'network/.git/config',
    '.GIT/config',
    '.git./config',
    'git~1/config',
    'network/.git',
  ])('refuses %s even when the inventory lists it', async (path) => {
    const file = await craftBackup({ ...courseFiles, [path]: 'x' });
    expect(await refusalOf(checkBackup(file))).toEqual({
      kind: 'damaged',
      entry: path,
    });
  });

  it.each(
    ['.git', '.rapid-git'].flatMap((folder) =>
      ['info/notes', 'Info/notes', 'INFO/alternates', 'info./a', 'info'].map(
        (path) => [folder, `${folder}/objects/${path}`] as const,
      ),
    ),
  )('refuses in the history of %s the entry %s', async (folder, path) => {
    const history = Object.fromEntries(
      Object.entries(historyFiles).map(([name, content]) => [
        name.replace('.git', folder),
        content,
      ]),
    );
    const accepted = await checkBackup(await craftBackup(history));
    expect(accepted.files).toHaveLength(Object.keys(history).length);
    const file = await craftBackup({ ...history, [path]: 'x' });
    expect(await refusalOf(checkBackup(file))).toEqual({
      kind: 'damaged',
      entry: path,
    });
  });

  it.each(['ref: ../../../secret', 'ref: refs/../../../a', 'anything'])(
    'refuses a ref that says %s',
    async (content) => {
      const file = await craftBackup({ ...historyFiles, '.git/HEAD': content });
      expect(await refusalOf(checkBackup(file))).toEqual({
        kind: 'damaged',
        entry: '.git/HEAD',
      });
    },
  );

  it('refuses history that the manifest does not announce, and the reverse', async () => {
    const hidden = craftBackup(historyFiles, { manifest: { history: false } });
    const missing = craftBackup(courseFiles, { manifest: { history: true } });
    expect(await refusalOf(checkBackup(await hidden))).toEqual({
      kind: 'damaged',
    });
    expect(await refusalOf(checkBackup(await missing))).toEqual({
      kind: 'damaged',
    });
  });
});

const outsidePaths: [string, Parameters<typeof courseYaml>[0]][] = [
  ['a lesson folder', { dirPath: '../other/start' }],
  ['a slide', { filepath: 'network/../../other/slide.md' }],
  ['a slide with backslashes', { filepath: '..\\other\\slide.md' }],
  ['an absolute slide', { filepath: '/etc/passwd' }],
  ['a slide on a drive', { filepath: 'C:\\a.md' }],
  ['a slide on a server', { filepath: 'https://example.com/a.md' }],
  [
    'a logo',
    {
      extra: `courseTheme:
  logo:
    light:
      relativePath: ../../logo.png
    dark: {}
`,
    },
  ],
];

describe('course references', () => {
  it.each(outsidePaths)(
    'refuses a backup with safe names and %s outside the project',
    async (_, course) => {
      const file = await craftBackup({
        ...courseFiles,
        'network/RC5.yaml': courseYaml(course),
      });
      expect(await refusalOf(checkBackup(file))).toEqual({
        kind: 'outside-reference',
        entry: 'network/RC5.yaml',
      });
    },
  );
});

describe('a course file in another spelling', () => {
  // A host that ignores case opens it as the course file.
  it('is refused in a backup when it points outside the project', async () => {
    const file = await craftBackup({
      ...courseFiles,
      'other/rc5.yaml': courseYaml({ dirPath: '../../elsewhere' }),
    });
    expect(await refusalOf(checkBackup(file))).toEqual({
      kind: 'outside-reference',
      entry: 'other/rc5.yaml',
    });
  });

  it('is kept in a backup without counting as a course', async () => {
    const file = await craftBackup({
      ...courseFiles,
      'other/rc5.yaml': courseYaml(),
      'third/rc5.yaml': 'a: [',
    });
    const checked = await checkBackup(file);
    expect(checked.files).toHaveLength(Object.keys(courseFiles).length + 2);
    expect(checked.courses).toHaveLength(1);
    expect(checked.unreadableCourses).toEqual([]);
  });

  it('is refused in a course package', async () => {
    const check = (files: Files) =>
      refusalOf(checkPackage(craftPackage(files)));
    expect(
      await check({ ...courseFiles, 'network/a/rc5.yaml': courseYaml() }),
    ).toEqual({ kind: 'damaged' });
    expect(await check({ 'network/rc5.yaml': courseYaml() })).toEqual({
      kind: 'no-course',
    });
  });
});

function filesUnder(folder: string): Files {
  return Object.fromEntries(
    readdirSync(folder, { recursive: true, encoding: 'utf8' })
      .map((path) => join(folder, path))
      .filter((path) => statSync(path).isFile())
      .map((path) => [
        relative(folder, path),
        new Uint8Array(readFileSync(path)),
      ]),
  );
}

describe('a course package', () => {
  it('maps its files into the new course folder and leaves out deployment files', async () => {
    const file = craftPackage(courseFiles, [
      { name: 'compiled_course/blocks/network/start/config.json' },
      { name: 'compiled_course/index.html' },
    ]);
    const checked = await checkPackage(file);

    expect(checked.courseData.courseId).toBe(
      'https://example.com/network-essentials',
    );
    expect(checked.files.map(({ path }) => path)).toEqual([
      'new-course/RC5.yaml',
      'new-course/start/slide-1.md',
      'new-course/start/Assets/map.png',
    ]);
  });

  it('keeps the lesson folders of a package that was built from MkDocs', async () => {
    const lessons = ['network', 'cables'].map((folder) => ({
      auName: folder,
      dirPath: folder,
      slides: [{ slideTitle: 'Start', filepath: `${folder}/index.md` }],
    }));
    // This path goes through another lesson and still ends in the course.
    lessons[1].slides[0].filepath = 'network/../cables/index.md';
    const course: CourseData = {
      courseTitle: 'Network',
      courseId: 'https://example.com/network',
      blocks: [{ blockName: 'Network', aus: lessons }],
    };
    const checked = await checkPackage(
      craftPackage({
        'RC5.yaml': JSON.stringify(course),
        'network/index.md': 'a',
        'network/config.json': '{}',
        'cables/index.md': 'b',
        '_assets/map.svg': '<svg />',
      }),
    );

    expect(checked.files.map(({ path }) => path)).toEqual([
      'new-course/RC5.yaml',
      'new-course/network/index.md',
      'new-course/cables/index.md',
      'new-course/_assets/map.svg',
    ]);
  });

  it.each([
    'compiled_course/blocks/network/../../../other/a.md',
    'compiled_course/blocks/../a.md',
  ])('refuses the entry %s, which leaves the course folder', async (name) => {
    const file = craftPackage(courseFiles, [{ name }]);
    expect(await originalNames(file)).toContain(name);
    expect(await refusalOf(checkPackage(file))).toEqual({
      kind: 'unsafe-name',
      entry: name,
    });
  });

  // The import drops the first folder, so names apart in the archive can meet.
  it.each([
    ['the same name', 'other/start/slide-1.md'],
    ['a name in another case', 'other/start/SLIDE-1.md'],
    ['a folder in another case', 'other/Start/slide-2.md'],
    ['another form of an accent', 'other/cafe\u0301.md'],
    ['a file where a folder is', 'other/start'],
    ['a file outside a course folder', 'caf\u00e9.md'],
  ])('refuses two files that meet at %s once mapped', async (_, path) => {
    const name = `compiled_course/blocks/${path}`;
    const files = { ...courseFiles, 'network/caf\u00e9.md': 'x' };
    expect(
      await refusalOf(checkPackage(craftPackage(files, [{ name }]))),
    ).toEqual({ kind: 'unsafe-name', entry: name });
  });

  const image = new Uint8Array([1, 2, 3]);
  it.each<[string, Partial<CraftedEntry>]>([
    ['more bytes than it declares', { declaredSize: 2 }],
    ['fewer bytes than it declares', { declaredSize: 4 }],
    [
      'more bytes than it declares once expanded',
      { deflated: new Uint8Array(deflateRawSync(image)), declaredSize: 2 },
    ],
    [
      'fewer bytes than it declares once expanded',
      { deflated: new Uint8Array(deflateRawSync(image)), declaredSize: 4 },
    ],
    ['compressed bytes that cannot be expanded', { deflated: image }],
    ['other bytes of the same size', { checksum: 1 }],
    ['another name beside its data', { localName: 'b.png' }],
  ])('refuses a file with %s before anything is written', async (_, fields) => {
    const name = 'compiled_course/blocks/network/start/Assets/new.png';
    const file = craftPackage(courseFiles, [
      { name, content: image, ...fields },
    ]);
    expect(await refusalOf(checkPackage(file))).toEqual({
      kind: 'damaged',
      entry: name,
    });
  });

  it('reads its files one at a time', async () => {
    const file = craftPackage();
    let running = 0;
    let most = 0;
    const slice = file.slice.bind(file);
    jest.spyOn(file, 'slice').mockImplementation((...range) => {
      const part = slice(...range);
      const read = part.arrayBuffer.bind(part);
      part.arrayBuffer = async () => {
        running += 1;
        most = Math.max(most, running);
        const bytes = await read();
        running -= 1;
        return bytes;
      };
      return part;
    });
    await checkPackage(file);
    expect(most).toBe(1);
  });

  it('refuses to map files into a folder outside the project', async () => {
    expect(
      await refusalOf(checkPackage(craftPackage(), '../other')),
    ).toMatchObject({ kind: 'outside-reference' });
  });

  it.each([
    ...outsidePaths,
    [
      'a slide in the project but',
      { filepath: 'network/../other/slide.md' },
    ] as const,
  ])('refuses %s outside the course folder', async (_, course) => {
    const file = craftPackage({
      ...courseFiles,
      'network/RC5.yaml': courseYaml(course),
    });
    expect(await refusalOf(checkPackage(file))).toMatchObject({
      kind: 'outside-reference',
    });
  });

  it('refuses a package without a course, with two, or with one it cannot read', async () => {
    const check = (file: File) => refusalOf(checkPackage(file));
    expect(await check(craftZip([{ name: 'a.md' }]))).toEqual({
      kind: 'no-course',
    });
    expect(await check(craftPackage({ 'network/a.md': 'x' }))).toEqual({
      kind: 'no-course',
    });
    expect(
      await check(craftPackage({ ...courseFiles, 'b/RC5.yaml': courseYaml() })),
    ).toEqual({ kind: 'damaged' });
    expect(await check(craftPackage({ 'network/RC5.yaml': 'a: [' }))).toEqual({
      kind: 'course-unreadable',
    });
  });
});

describe('courses made by earlier versions', () => {
  const root = join(__dirname, '../../../../../../test/old-courses');
  const versions = ['v0.28.0', 'v0.28.0-web'];
  const foldersIn = (kind: string) =>
    versions.flatMap((version) =>
      readdirSync(join(root, version, kind)).map(
        (name) => [`${version}/${kind}/${name}`] as const,
      ),
    );

  it.each(foldersIn('projects'))('backs up and opens %s', async (folder) => {
    const files = filesUnder(join(root, folder));
    const checked = await checkBackup(await craftBackup(files));
    expect(checked.files).toHaveLength(Object.keys(files).length);
    expect(checked.unreadableCourses).toEqual([]);
    expect(checked.courses.length).toBeGreaterThan(0);
  });

  // The stored package holds only the generated files, and lists all of them.
  it.each(foldersIn('packages'))('accepts %s', async (folder) => {
    const course = basename(folder);
    const projects = join(root, folder, '../../projects');
    const project = readdirSync(projects).find((name) =>
      readdirSync(join(projects, name)).includes(course),
    );
    if (!project) throw new Error(`No project holds the course ${course}.`);
    const generated = filesUnder(join(root, folder));
    const courseContent = Object.fromEntries(
      Object.entries(filesUnder(join(projects, project, course))).map(
        ([path, content]) => [
          `compiled_course/blocks/${course}/${path}`,
          content,
        ],
      ),
    );
    const listed: unknown = JSON.parse(
      new TextDecoder().decode(bytesOf(generated['files.json'])),
    );
    expect(Object.keys(Object(listed))).toEqual(
      expect.arrayContaining(Object.keys(courseContent)),
    );
    const file = craftZip(
      Object.entries({ ...generated, ...courseContent }).map(
        ([name, content]) => ({ name, content }),
      ),
    );
    const checked = await checkPackage(file);
    expect(checked.files.map(({ path }) => path).sort()).toEqual(
      Object.keys(courseContent)
        .map((path) =>
          path.replace(`compiled_course/blocks/${course}`, 'new-course'),
        )
        .sort(),
    );
  });
});
