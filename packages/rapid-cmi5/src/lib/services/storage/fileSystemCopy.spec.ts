import { parseCourseDataYamlForEditor } from '@rapid-cmi5/cmi5-build-common';
import type { Dirent } from 'fs';
import { createFsFromVolume, vol } from 'memfs';
import { basename, dirname } from 'path';

import { PartialCopyError } from '../course/partialSaveError';
import { fsType, RepoAccessObject } from './repository';
import { GitFS } from './fileSystem';
import { createNewFsInstance } from './gitFsInstance';

const uuid = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const oldUuid = '745508c4-71bd-4058-8af7-3cdbc2a01a04';
const oldId = 'https://example.com/field';
const lessons = `blocks:
  - blockName: North
    aus:
      - auName: Map
        dirPath: field/map
        slides:
          - slideTitle: Start
            filepath: field/map/start.md
`;
/** The file of a course, with these lines in place of its course id. */
const courseFile = (idLines = `courseId: ${oldId}\n`) =>
  `courseTitle: Field\n${idLines}${lessons}`;
/** The same text, with the paths of the lessons and slides in another folder. */
const inFolder = (text: string, folder: string) =>
  text.replaceAll(': field/', `: ${folder}/`);
const nothingKept = { ids: [], paths: [] };

const image = Uint8Array.of(0x89, 0x50, 0xff, 0x00, 0xfe);
const text = Uint8Array.from(Buffer.from('# Lesson é\n'));

const volumeFs = createFsFromVolume(vol);
const disk = volumeFs.promises;
// This answers like the main process: a listing has the type of each entry
// itself, and the other calls follow links.
const desktopApi = {
  stat: async (path: string) => {
    const stat = await disk.stat(path).catch(() => null);
    return (
      stat && {
        isFile: stat.isFile(),
        isDirectory: stat.isDirectory(),
        size: stat.size,
        mtimeMs: stat.mtimeMs,
        ctimeMs: stat.ctimeMs,
      }
    );
  },
  readdir: async (path: string) =>
    (vol.readdirSync(path, { withFileTypes: true }) as unknown as Dirent[]).map(
      (entry) => ({
        name: entry.name,
        isFile: entry.isFile(),
        isDirectory: entry.isDirectory(),
      }),
    ),
  mkdir: (path: string, recursive: boolean) => disk.mkdir(path, { recursive }),
  readFile: jest.fn((path: string) => disk.readFile(path)),
  writeFile: (path: string, data: Uint8Array) => disk.writeFile(path, data),
  copyFile: async (
    src: string,
    dest: string,
    isOrdinary = false,
    isNew = false,
  ) => {
    await disk.mkdir(dirname(dest), { recursive: true });
    await disk.writeFile(dest, await disk.readFile(src), {
      flag: isNew ? 'wx' : 'w',
    });
    if (!isOrdinary)
      await disk.chmod(dest, Number((await disk.stat(src)).mode));
  },
  rm: (path: string, recursive: boolean) => disk.rm(path, { recursive }),
  removeEmptyFolder: (path: string) => disk.rmdir(path),
};

describe.each(['browser', 'desktop'] as const)('copyToDir (%s)', (app) => {
  let instance: GitFS;
  const r: RepoAccessObject = {
    fileSystemType: fsType.inBrowser,
    repoName: 'repo',
  };
  const repoPath = '/inBrowser/repo';

  const write = async (file: string, content: Uint8Array) => {
    const fullPath = `${repoPath}/${file}`;
    const folder = fullPath.substring(0, fullPath.lastIndexOf('/'));
    await disk.mkdir(folder, { recursive: true });
    await disk.writeFile(fullPath, content);
  };

  const read = async (file: string) =>
    Array.from((await disk.readFile(`${repoPath}/${file}`)) as Uint8Array);

  const exists = (file: string) => vol.existsSync(`${repoPath}/${file}`);

  beforeEach(async () => {
    vol.reset();
    if (app === 'desktop') Object.assign(window, { fsApi: desktopApi });
    instance = createNewFsInstance();
    if (app === 'browser') instance.fs = volumeFs;
    await write('assets/img.png', image);
    await write('assets/sub/a.md', text);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    Reflect.deleteProperty(window, 'fsApi');
  });

  it('copies every file byte for byte', async () => {
    desktopApi.readFile.mockClear();
    await instance.copyToDir(r, 'assets', 'dest');
    // The desktop app copies on disk, without loading the files.
    expect(desktopApi.readFile).not.toHaveBeenCalled();

    expect(await read('dest/assets/img.png')).toEqual(Array.from(image));
    expect(await read('dest/assets/sub/a.md')).toEqual(Array.from(text));
  });

  it('copies one file byte for byte into a new folder', async () => {
    desktopApi.readFile.mockClear();
    await instance.copyToDir(r, 'assets/img.png', 'dest/new');
    // The desktop app copies a file of any size on disk.
    if (app === 'desktop') expect(desktopApi.readFile).not.toHaveBeenCalled();

    expect(await read('dest/new/img.png')).toEqual(Array.from(image));
    expect(await read('assets/img.png')).toEqual(Array.from(image));
  });

  it('makes an ordinary file from one that is read only', async () => {
    const mode = (file: string) =>
      Number(vol.statSync(`${repoPath}/${file}`).mode) & 0o777;
    const ordinary = mode('assets/img.png');
    vol.chmodSync(`${repoPath}/assets/img.png`, 0o444);

    await instance.copyToDir(r, 'assets/img.png', 'dest');

    expect(mode('dest/img.png')).toBe(ordinary);
    expect(mode('assets/img.png')).toBe(0o444);
  });

  it('copies the content without the folder itself', async () => {
    await instance.copyToDir(r, 'assets', 'dest', false);

    expect(await read('dest/img.png')).toEqual(Array.from(image));
    expect(await read('dest/sub/a.md')).toEqual(Array.from(text));
    expect(exists('dest/assets')).toBe(false);
  });

  it('copies only regular files and folders', async () => {
    await write('other/note.md', text);
    const link = (target: string, name: string) =>
      vol.symlinkSync(`${repoPath}/${target}`, `${repoPath}/assets/${name}`);
    link('other/note.md', 'file-link.md');
    link('other', 'folder-link');
    link('missing', 'broken-link');
    link('assets', 'sub/parent-link');

    await instance.copyToDir(r, 'assets', 'dest');

    expect(vol.readdirSync(`${repoPath}/dest/assets`)).toEqual([
      'img.png',
      'sub',
    ]);
    expect(vol.readdirSync(`${repoPath}/dest/assets/sub`)).toEqual(['a.md']);
    expect(await read('dest/assets/img.png')).toEqual(Array.from(image));
  });

  // The cases from here to the courses reach no code of one app only, so they
  // run in the browser.
  if (app === 'browser') {
    it('keeps empty files and empty folders', async () => {
      await write('assets/empty.txt', new Uint8Array());
      await instance.createDirRecursive(`${repoPath}/assets/none`);

      await instance.copyToDir(r, 'assets', 'dest');

      expect(await read('dest/assets/empty.txt')).toEqual([]);
      expect(exists('dest/assets/none')).toBe(true);
    });

    it('leaves git metadata out at every level', async () => {
      await write('assets/.git/HEAD', text);
      await write('assets/sub/.rapid-git/HEAD', text);

      await instance.copyToDir(r, 'assets', 'dest');

      expect(exists('dest/assets/sub/a.md')).toBe(true);
      expect(exists('dest/assets/.git')).toBe(false);
      expect(exists('dest/assets/sub/.rapid-git')).toBe(false);
    });

    it.each(['assets', 'assets/sub'])(
      'copies the folder into %s only once',
      async (dest) => {
        await instance.copyToDir(r, 'assets', dest);

        expect(await read(`${dest}/assets/img.png`)).toEqual(Array.from(image));
        expect(await read(`${dest}/assets/sub/a.md`)).toEqual(Array.from(text));
        expect(exists(`${dest}/assets/${dest}/assets`)).toBe(false);
      },
    );

    it('refuses to replace an older copy inside the folder', async () => {
      await write('assets/assets/img.png', text);

      await expect(instance.copyToDir(r, 'assets', 'assets')).rejects.toThrow(
        'A file or folder named "assets" already exists there.',
      );

      expect(await read('assets/img.png')).toEqual(Array.from(image));
      expect(await read('assets/assets/img.png')).toEqual(Array.from(text));
    });

    it('refuses and keeps the bytes when the folder is pasted where it already is', async () => {
      await expect(instance.copyToDir(r, 'assets', '')).rejects.toThrow(
        'A file or folder named "assets" already exists there.',
      );

      expect(await read('assets/img.png')).toEqual(Array.from(image));
      expect(await read('assets/sub/a.md')).toEqual(Array.from(text));
    });
  }

  describe('a course in the copied folder', () => {
    const put = (file: string, content: string) =>
      write(file, Uint8Array.from(Buffer.from(content)));
    const textOf = async (file: string) =>
      Buffer.from(await read(file)).toString();
    const idOf = async (file: string) =>
      parseCourseDataYamlForEditor(await textOf(file)).courseId;

    const calls = {
      browser: {
        read: ['readFile'],
        write: ['writeFile'],
        remove: ['unlink'],
        look: ['stat'],
      },
      desktop: {
        read: ['readFile', 'copyFile'],
        write: ['writeFile', 'copyFile'],
        remove: ['rm'],
        look: ['stat'],
      },
    };

    /** Runs something just before the app does this with one file. */
    const before = (
      action: 'read' | 'write' | 'remove' | 'look',
      file: string,
      run: () => void,
    ) => {
      // The test itself still reads and writes with the calls of the disk.
      const original =
        app === 'desktop' ? Reflect.get(window, 'fsApi') : instance.fs.promises;
      const changed = Object.create(original);
      for (const name of calls[app][action]) {
        // The desktop app gets the path of a new file as the second argument.
        const at = name === 'copyFile' && action === 'write' ? 1 : 0;
        changed[name] = async (...args: unknown[]) => {
          if (args[at] === `${repoPath}/${file}`) run();
          return Reflect.apply(Reflect.get(original, name), original, args);
        };
      }
      if (app === 'desktop') Object.assign(window, { fsApi: changed });
      else
        instance.fs = Object.create(instance.fs, {
          promises: { value: changed },
        });
    };

    /** Refuses one action on one file, as a broken disk does. */
    const refuse = (action: Parameters<typeof before>[0], file: string) =>
      before(action, file, () => {
        throw new Error('Disk error');
      });

    beforeEach(() => {
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    afterEach(() => jest.mocked(console.error).mockRestore());

    it('gets a new id, and the original keeps its own', async () => {
      await put('field/RC5.yaml', courseFile());
      await put('field/map/start.md', '# Start');

      expect(await instance.copyToDir(r, 'field', 'copies')).toEqual(
        nothingKept,
      );

      expect(await idOf('copies/field/RC5.yaml')).toMatch(
        new RegExp(`^${oldId}/${uuid}$`),
      );
      expect(await textOf('copies/field/map/start.md')).toBe('# Start');
      expect(await textOf('field/RC5.yaml')).toBe(courseFile());
    });

    it('keeps its id when only its file is copied', async () => {
      await put('field/RC5.yaml', courseFile());

      expect(await instance.copyToDir(r, 'field/RC5.yaml', 'other')).toEqual(
        nothingKept,
      );

      expect(await textOf('other/RC5.yaml')).toBe(courseFile());
    });

    /** Copies a folder of which one file is refused, and returns the error. */
    const stoppedCopy = async (includeTopLevelFolder?: boolean) => {
      for (const course of ['a', 'b', 'c'])
        await put(`all/${course}/RC5.yaml`, 'blocks: [');
      refuse(
        'write',
        includeTopLevelFolder === false
          ? 'copies/c/RC5.yaml'
          : 'copies/all/c/RC5.yaml',
      );
      return instance
        .copyToDir(r, 'all', 'copies', includeTopLevelFolder)
        .catch((error) => error);
    };
    const partLeft = expect.objectContaining({
      message: expect.stringContaining(
        '"all" could not be copied, and a part of the copy is left in "copies/all".',
      ),
    });

    it('is named only when it is still in a copy that stopped', async () => {
      refuse('remove', 'copies/all/b/RC5.yaml');

      const error = await stoppedCopy();

      expect(error).toBeInstanceOf(PartialCopyError);
      expect(error.failure).toEqual(partLeft);
      expect(error.keptIds).toEqual(['copies/all/b/RC5.yaml']);
      expect(await textOf('copies/all/b/RC5.yaml')).toBe('blocks: [');
      expect(exists('copies/all/a')).toBe(false);
      expect(exists('copies/all/c/RC5.yaml')).toBe(false);
    });

    // What a copied course holds does not depend on the app, so the cases
    // from here on run in the browser.
    if (app === 'desktop') return;

    it('gets an id of its own at every level and in every copy', async () => {
      const courses = ['one', 'one/inner', 'deep/down/two'];
      for (const course of courses)
        await put(`all/${course}/RC5.yaml`, courseFile());

      await instance.copyToDir(r, 'all', 'first');
      await instance.copyToDir(r, 'all', 'second');

      const ids = await Promise.all(
        ['all', 'first/all', 'second/all'].flatMap((folder) =>
          courses.map((course) => idOf(`${folder}/${course}/RC5.yaml`)),
        ),
      );
      expect(ids.slice(0, 3)).toEqual([oldId, oldId, oldId]);
      expect(new Set(ids).size).toBe(7);
    });

    it('gets an id that does not grow with each copy of a copy', async () => {
      await put('field/RC5.yaml', courseFile());

      await instance.copyToDir(r, 'field', 'first');
      await instance.copyToDir(r, 'first/field', 'second');

      const [first, second] = [
        await idOf('first/field/RC5.yaml'),
        await idOf('second/field/RC5.yaml'),
      ];
      expect(second).toMatch(new RegExp(`^${oldId}/${uuid}$`));
      expect(second).not.toBe(first);
    });

    it.each(['field', 'field/map'])(
      'gets a new id when the folder is copied into %s',
      async (dest) => {
        await put('field/RC5.yaml', courseFile());
        await put('field/map/start.md', '# Start');

        await instance.copyToDir(r, 'field', dest);

        expect(await textOf('field/RC5.yaml')).toBe(courseFile());
        expect(await idOf(`${dest}/field/RC5.yaml`)).toMatch(
          new RegExp(`^${oldId}/${uuid}$`),
        );
      },
    );

    it('keeps every other byte of its file', async () => {
      const before = '\uFEFF# Übung, "kept"\r\ncourseTitle:   \'Field\'\r\n';
      const after =
        ' # mine\r\n\r\nownField: [ 1,2 ]\r\nkeptId: old\r\n' +
        lessons.trimEnd().replace(/\n/g, '\r\n');
      const newAfter = inFolder(after, 'copies/field');
      await put('field/RC5.yaml', `${before}courseId: ${oldId}${after}`);

      await instance.copyToDir(r, 'field', 'copies');

      const copy = await textOf('copies/field/RC5.yaml');
      expect(copy.startsWith(`${before}courseId: ${oldId}/`)).toBe(true);
      expect(copy.endsWith(newAfter)).toBe(true);
      expect(copy).toHaveLength(
        before.length +
          `courseId: ${oldId}/${oldUuid}`.length +
          newAfter.length,
      );
    });

    it.each([
      ['ends in a UUID', `${oldId}/${oldUuid}`, `${oldId}/`],
      [
        'ends in a UUID with capitals',
        `${oldId}/${oldUuid.toUpperCase()}`,
        `${oldId}/`,
      ],
      [
        'has a UUID in the middle',
        `https://example.com/${oldUuid}/field`,
        `https://example.com/${oldUuid}/field/`,
      ],
      ['is only a UUID', oldUuid, `${oldUuid}/`],
      ['is a name with a UUID', `field-${oldUuid}`, `field-${oldUuid}/`],
      ['is empty', "''", '/'],
      ['has only spaces', "'  '", '/'],
    ])('gets a new id when the old one %s', async (_name, id, start) => {
      await put('field/RC5.yaml', courseFile(`courseId: ${id}\n`));

      await instance.copyToDir(r, 'field', 'copies');

      const copy = await idOf('copies/field/RC5.yaml');
      expect(copy).toMatch(new RegExp(`^${start}${uuid}$`));
      expect(copy).not.toContain(`/${oldUuid}`.repeat(start === '/' ? 1 : 2));
      expect(copy).not.toBe(id);
    });

    it.each([
      ['single quotes', `courseId: '${oldId}/it''s'\n`, `${oldId}/it's`],
      ['double quotes', `courseId: "${oldId}/\\u00e9"\n`, `${oldId}/é`],
      ['folded lines', `courseId: ${oldId} a\n  b\n`, `${oldId} a b`],
      ['a folded block', `courseId: >-\n  ${oldId} a\n  b\n`, `${oldId} a b`],
      ['a block of text', `courseId: |\n  ${oldId}\n\n`, oldId],
      [
        'a repeated text',
        `courseDescription: &a ${oldId}\ncourseId: *a\n`,
        oldId,
      ],
      ['a type', `courseId: !!str ${oldId}\n`, oldId],
      ['a quoted name', `"courseId": ${oldId}\n`, oldId],
      [
        'a long text with spaces',
        `courseId: ${'long name '.repeat(20)}end\n`,
        `${'long name '.repeat(20)}end`,
      ],
    ])('gets a new id when it is written as %s', async (_name, lines, id) => {
      await put('field/RC5.yaml', courseFile(lines));

      expect(await instance.copyToDir(r, 'field', 'copies')).toEqual(
        nothingKept,
      );

      const before = parseCourseDataYamlForEditor(
        inFolder(courseFile(lines), 'copies/field'),
      );
      const copy = await textOf('copies/field/RC5.yaml');
      const after = parseCourseDataYamlForEditor(copy);
      expect(after.courseId.startsWith(`${id}/`)).toBe(true);
      expect(after.courseId.slice(id.length + 1)).toMatch(
        new RegExp(`^${uuid}$`),
      );
      expect(after).toEqual({ ...before, courseId: after.courseId });
      expect(copy.endsWith(inFolder(lessons, 'copies/field'))).toBe(true);
    });

    it.each(["'", '"', ''])(
      'has %s around its new id when the old one has it',
      async (quote) => {
        const line = `courseId: ${quote}${'long name '.repeat(20)}end`;
        await put('field/RC5.yaml', courseFile(`${line}${quote}\n`));

        await instance.copyToDir(r, 'field', 'copies');

        expect(await textOf('copies/field/RC5.yaml')).toMatch(
          new RegExp(`\n${line}/${uuid}${quote}\n`),
        );
      },
    );

    it.each([
      ['>-', '\n'],
      ['|-', '\n'],
      ['>', '\r\n'],
      ['|2-', '\r\n'],
    ])(
      'keeps a comment beside the mark %s of a block with line ends %j',
      async (mark, end) => {
        const lines = (id: string) =>
          [
            'courseTitle: Field',
            '# Above',
            `courseId: ${id} # Keep: "this" `,
            '',
          ].join(end);
        const rest = `# Below${end}${lessons.replace(/\n/g, end)}`;
        await put(
          'field/RC5.yaml',
          `${lines(mark)}  ${oldId}${end}${end}${rest}`,
        );

        expect(await instance.copyToDir(r, 'field', 'copies')).toEqual(
          nothingKept,
        );

        const id = await idOf('copies/field/RC5.yaml');
        expect(id).toMatch(new RegExp(`^${oldId}/${uuid}$`));
        expect(await textOf('copies/field/RC5.yaml')).toBe(
          inFolder(`${lines(`"${id}"`)}${end}${rest}`, 'copies/field'),
        );
      },
    );

    it('gets a new id when its file is written as JSON', async () => {
      const course = parseCourseDataYamlForEditor(courseFile());
      await put('field/RC5.yaml', JSON.stringify(course));

      await instance.copyToDir(r, 'field', 'copies');

      const copy = JSON.parse(await textOf('copies/field/RC5.yaml'));
      expect(copy.courseId).toMatch(new RegExp(`^${oldId}/${uuid}$`));
      expect({ ...copy, courseId: oldId }).toEqual(
        parseCourseDataYamlForEditor(inFolder(courseFile(), 'copies/field')),
      );
    });

    it.each([
      ['has no line', ''],
      ['has no value', 'courseId:\n'],
      ['is null', 'courseId: null # none\n'],
      [
        'repeats a field without a value',
        'ownField: &empty null\ncourseId: *empty\n',
      ],
    ])(
      'has only new paths in its copy when its id %s',
      async (_name, lines) => {
        await put('field/RC5.yaml', courseFile(lines));

        expect(await instance.copyToDir(r, 'field', 'copies')).toEqual(
          nothingKept,
        );

        expect(await textOf('copies/field/RC5.yaml')).toBe(
          inFolder(courseFile(lines), 'copies/field'),
        );
      },
    );

    it.each<[string, string | Uint8Array]>([
      ['is not YAML', `${courseFile()}blocks: [`],
      [
        'has merge marks',
        courseFile(
          `<<<<<<< ours\ncourseId: a\n=======\ncourseId: b\n>>>>>>> theirs\n`,
        ),
      ],
      ['has its id twice', courseFile('courseId: a\ncourseId: b\n')],
      ['has a number as its id', courseFile('courseId: 1_000\n')],
      ['has no blocks', `courseTitle: Field\ncourseId: ${oldId}\n`],
      ['is empty', ''],
      [
        'is not UTF-8',
        Uint8Array.from(
          Buffer.from(courseFile('courseId: caf\xe9\n'), 'latin1'),
        ),
      ],
    ])('is copied as it is and named when it %s', async (_name, content) => {
      const bytes = Uint8Array.from(Buffer.from(content));
      await write('all/bad/RC5.yaml', bytes);
      await put('all/good/RC5.yaml', courseFile());

      expect(await instance.copyToDir(r, 'all', 'copies')).toEqual({
        ids: ['copies/all/bad/RC5.yaml'],
        paths: ['copies/all/bad/RC5.yaml'],
      });

      expect(await read('copies/all/bad/RC5.yaml')).toEqual(Array.from(bytes));
      expect(await idOf('copies/all/good/RC5.yaml')).not.toBe(oldId);
    });

    it.each([
      [
        'its id is repeated in a field that the app does not know',
        `courseId: &a ${oldId}\nownField: *a\n`,
      ],
      [
        'the name of its id is a repeated text',
        `ownField: &name courseId\n*name : ${oldId}\n`,
      ],
    ])(
      'is named for its id only, with new paths, when %s',
      async (_name, lines) => {
        await put('field/RC5.yaml', courseFile(lines));

        expect(await instance.copyToDir(r, 'field', 'copies')).toEqual({
          ids: ['copies/field/RC5.yaml'],
          paths: [],
        });

        expect(await textOf('copies/field/RC5.yaml')).toBe(
          inFolder(courseFile(lines), 'copies/field'),
        );
      },
    );

    describe('has paths that', () => {
      /** Gives the paths of the lessons and slides, as the app reads them. */
      const pathsOf = async (file: string) =>
        parseCourseDataYamlForEditor(await textOf(file)).blocks.flatMap(
          ({ aus }) =>
            aus.flatMap(({ dirPath, slides }) => [
              dirPath,
              ...slides.map(({ filepath }) => filepath),
            ]),
        );

      /** The file of a course with these lessons, each with its slides. */
      const courseWith = (...aus: [string, ...string[]][]) =>
        `courseTitle: Field\ncourseId: ${oldId}\nblocks:\n  - blockName: North\n    aus:\n` +
        aus
          .map(
            ([dirPath, ...slides]) =>
              `      - auName: Map\n        dirPath: ${dirPath}\n        slides:\n` +
              slides
                .map(
                  (path) =>
                    `          - slideTitle: Start\n            filepath: ${path}\n`,
                )
                .join(''),
          )
          .join('');

      it('name the folder of each copied course, at every level', async () => {
        const courses = ['one', 'one/inner', 'deep/down/two'];
        for (const course of courses)
          await put(
            `all/${course}/RC5.yaml`,
            inFolder(courseFile(), `all/${course}`),
          );

        expect(await instance.copyToDir(r, 'all', 'copies')).toEqual(
          nothingKept,
        );

        for (const course of courses) {
          const file = `${course}/RC5.yaml`;
          const id = await idOf(`copies/all/${file}`);
          expect(await textOf(`copies/all/${file}`)).toBe(
            inFolder(courseFile(`courseId: ${id}\n`), `copies/all/${course}`),
          );
          expect(await textOf(`all/${file}`)).toBe(
            inFolder(courseFile(), `all/${course}`),
          );
        }
      });

      it.each([
        ['field', 'field'],
        ['field', 'field/map'],
        ['field', 'first/second'],
        ['deep/field', ''],
      ])('name the new folder when %j is copied into %j', async (src, dest) => {
        await put(`${src}/RC5.yaml`, inFolder(courseFile(), src));

        await instance.copyToDir(r, src, dest);

        const copy = [dest, 'field'].filter(Boolean).join('/');
        expect(await pathsOf(`${copy}/RC5.yaml`)).toEqual([
          `${copy}/map`,
          `${copy}/map/start.md`,
        ]);
        expect(await textOf(`${src}/RC5.yaml`)).toBe(
          inFolder(courseFile(), src),
        );
      });

      it('name the second folder in a copy of a copy', async () => {
        await put('field/RC5.yaml', courseFile());

        await instance.copyToDir(r, 'field', 'first');
        await instance.copyToDir(r, 'first/field', 'second');

        expect(await pathsOf('second/field/RC5.yaml')).toEqual([
          'second/field/map',
          'second/field/map/start.md',
        ]);
      });

      it('are the only change beside the id', async () => {
        const course = (id: string, folder: string) =>
          [
            '\uFEFF# About field/map',
            `courseTitle: "field/map"`,
            `courseId: ${id}`,
            'ownField: field/map',
            'blocks:',
            `- blockName:   'field/map' # field/map`,
            '  aus:',
            '  - slides:',
            '    - slideTitle: field/map/start.md',
            `      filepath:   '${folder}/map/start.md'   # field/map/start.md`,
            '      type: field/map',
            '    - {slideTitle: End, filepath: "' + folder + '/map/end.md"}',
            '    keptId: old/field/map',
            '    auName: field/map',
            `    dirPath: ${folder}/map`,
            '',
            '# The end',
          ].join('\r\n');
        await put('field/RC5.yaml', course(oldId, 'field'));

        expect(await instance.copyToDir(r, 'field', 'copies')).toEqual(
          nothingKept,
        );

        const id = await idOf('copies/field/RC5.yaml');
        expect(await textOf('copies/field/RC5.yaml')).toBe(
          course(id, 'copies/field'),
        );
      });

      it.each([
        ['in single quotes', "'field/map/start.md'"],
        ['in double quotes', '"field/map/start\\u002emd"'],
        ['as a folded block', '>-\n              field/map/start.md'],
        ['as a block', '|- # note\n              field/map/start.md'],
        ['with a type', '!!str field/map/start.md'],
        ['with a leading dot', './field/map/start.md'],
        ['with a leading slash', '/field/map/start.md'],
        ['with a longer way', 'field/map/../map//start.md'],
      ])('are new when one is written %s', async (_name, path) => {
        await put(
          'field/RC5.yaml',
          courseWith(['field/map', path, 'field/map/end.md']),
        );

        expect(await instance.copyToDir(r, 'field', 'copies')).toEqual(
          nothingKept,
        );

        expect(await pathsOf('copies/field/RC5.yaml')).toEqual([
          'copies/field/map',
          'copies/field/map/start.md',
          'copies/field/map/end.md',
        ]);
      });

      it('are new when one repeats an earlier one', async () => {
        await put(
          'field/RC5.yaml',
          courseWith(
            ['&a field/map', '&b field/map/start.md'],
            ['*a', 'field/map/end.md', '*b'],
          ),
        );

        expect(await instance.copyToDir(r, 'field', 'copies')).toEqual(
          nothingKept,
        );

        expect(await pathsOf('copies/field/RC5.yaml')).toEqual([
          'copies/field/map',
          'copies/field/map/start.md',
          'copies/field/map',
          'copies/field/map/end.md',
          'copies/field/map/start.md',
        ]);
      });

      it.each([
        'new place',
        'number #1',
        'one, two',
        "it's",
        '[draft]',
        '- first',
        '1_000',
        'true',
        'é',
      ])('can be read when the new folder is called %j', async (dest) => {
        const json = parseCourseDataYamlForEditor(
          inFolder(courseFile(), 'json/field'),
        );
        await put('field/RC5.yaml', courseFile());
        await put('json/field/RC5.yaml', JSON.stringify(json));
        await put(
          'flow/field/RC5.yaml',
          courseFile().replace(
            /- auName: Map[^]*$/,
            '- {auName: Map, dirPath: flow/field/map, slides: [{slideTitle: Start, filepath: flow/field/map/start.md}]}\n',
          ),
        );

        for (const [src, to] of [
          ['field', dest],
          ['json/field', `json/${dest}`],
          ['flow/field', `flow/${dest}`],
        ]) {
          expect(await instance.copyToDir(r, src, to)).toEqual(nothingKept);
          expect(await pathsOf(`${to}/field/RC5.yaml`)).toEqual([
            `${to}/field/map`,
            `${to}/field/map/start.md`,
          ]);
        }
      });

      it.each(['1_000', '0x1F', 'null', 'true', '~'])(
        'can be read when the course folder is called %j and holds a lesson',
        async (name) => {
          const folder = `deep/${name}`;
          await put(
            `${folder}/RC5.yaml`,
            courseWith([folder, `${folder}/start.md`]),
          );

          expect(await instance.copyToDir(r, folder, '')).toEqual(nothingKept);

          expect(await pathsOf(`${name}/RC5.yaml`)).toEqual([
            name,
            `${name}/start.md`,
          ]);
        },
      );

      it('stay when they are of a folder whose name only starts the same', async () => {
        await put(
          'field/RC5.yaml',
          courseWith(['field-2/map', 'field-2/map/start.md']),
        );

        expect(await instance.copyToDir(r, 'field', 'copies')).toEqual(
          nothingKept,
        );

        expect(await pathsOf('copies/field/RC5.yaml')).toEqual([
          'field-2/map',
          'field-2/map/start.md',
        ]);
      });

      it('name the copy also for a slide without a file', async () => {
        await put('field/RC5.yaml', courseFile());

        await instance.copyToDir(r, 'field', 'copies');

        expect(exists('copies/field/map/start.md')).toBe(false);
        expect(await pathsOf('copies/field/RC5.yaml')).toEqual([
          'copies/field/map',
          'copies/field/map/start.md',
        ]);
      });

      it('name the copy when they were of an earlier folder and the files are there', async () => {
        await put(
          'field/RC5.yaml',
          courseWith(['older/deep/map', 'older/deep/map/start.md']),
        );
        await put('field/map/start.md', '# Start');

        await instance.copyToDir(r, 'field', 'copies');

        expect(await pathsOf('copies/field/RC5.yaml')).toEqual([
          'copies/field/map',
          'copies/field/map/start.md',
        ]);
      });

      it('stay when they were of an earlier folder and the copy has no such file', async () => {
        await put(
          'field/RC5.yaml',
          courseWith([
            'field/map',
            'older/map/start.md',
            'older/map/sub',
            'field/map/end.md',
          ]),
        );
        await put('field/map/sub/notes.md', 'A folder is not a slide');
        await put('older/map/start.md', '# Start');

        expect(await instance.copyToDir(r, 'field', 'copies')).toEqual(
          nothingKept,
        );

        expect(await pathsOf('copies/field/RC5.yaml')).toEqual([
          'copies/field/map',
          'older/map/start.md',
          'older/map/sub',
          'copies/field/map/end.md',
        ]);
      });

      it('stay when two of an earlier folder would become the same', async () => {
        await put(
          'field/RC5.yaml',
          courseWith(
            ['field/map', 'field/map/start.md', 'older/map/start.md'],
            ['older/one/trail', 'older/one/trail/a.md', 'older/two/trail/a.md'],
            ['older/two/trail', 'older/trail/b.md'],
          ),
        );
        for (const file of ['map/start.md', 'trail/a.md', 'trail/b.md'])
          await put(`field/${file}`, '# Text');

        await instance.copyToDir(r, 'field', 'copies');

        expect(await pathsOf('copies/field/RC5.yaml')).toEqual([
          'copies/field/map',
          'copies/field/map/start.md',
          'older/map/start.md',
          'older/one/trail',
          'older/one/trail/a.md',
          'older/two/trail/a.md',
          'older/two/trail',
          'copies/field/trail/b.md',
        ]);
      });

      it.each<[string, [string, ...string[]], string[]]>([
        [
          'two folders of the course can be the lesson',
          ['older/deep/map', 'older/deep/map/start.md'],
          ['deep/map/start.md', 'map/start.md'],
        ],
        [
          'the lesson can be in a folder with another name',
          ['older/deep/map', 'older/deep/map/start.md'],
          ['other/map/start.md', 'map/start.md'],
        ],
        [
          'only one of two possible lessons has the slide',
          ['older/deep/map', 'older/deep/map/start.md'],
          ['deep/map/notes.md', 'map/start.md'],
        ],
        [
          'the slide can be in its old folder',
          ['field/map', 'older/deep/start.md'],
          ['deep/start.md', 'map/start.md'],
        ],
        [
          'the slide can be beside the course file',
          ['field/map', 'older/start.md'],
          ['start.md', 'map/start.md'],
        ],
        [
          'the lesson of the slide is in another folder',
          ['field/deep/map', 'older/map/start.md'],
          ['deep/map/notes.md', 'map/start.md'],
        ],
        [
          'the only folder with that name is another course',
          ['older/map', 'older/map/start.md'],
          ['map/RC5.yaml', 'map/start.md'],
        ],
        [
          'the only folder with that name is in another course',
          ['older/deep', 'older/deep/start.md'],
          ['map/RC5.yaml', 'map/deep/start.md'],
        ],
      ])('stay when %s', async (_name, paths, copied) => {
        await put('field/RC5.yaml', courseWith(paths));
        for (const file of copied)
          await put(
            `field/${file}`,
            file === 'map/RC5.yaml'
              ? inFolder(courseFile(), 'field/map')
              : '# Text',
          );

        expect(await instance.copyToDir(r, 'field', 'copies')).toEqual(
          nothingKept,
        );

        expect(await pathsOf('copies/field/RC5.yaml')).toEqual(
          paths.map((path) => path.replace(/^field/, 'copies/field')),
        );
      });

      it('name the copy when a folder above it has a course too', async () => {
        await put('all/RC5.yaml', courseWith(['all/map', 'all/map/start.md']));
        await put(
          'all/field/RC5.yaml',
          courseWith(['older/trail', 'older/trail/start.md']),
        );
        await put('all/field/trail/start.md', '# Start');

        await instance.copyToDir(r, 'all', 'copies');

        expect(await pathsOf('copies/all/field/RC5.yaml')).toEqual([
          'copies/all/field/trail',
          'copies/all/field/trail/start.md',
        ]);
      });

      it('never leave the copy', async () => {
        const paths = ['older/..', 'older/../../..', '..'];
        await put('all/field/RC5.yaml', courseWith(['older/..', ...paths]));

        await instance.copyToDir(r, 'all', 'copies');

        expect(await pathsOf('copies/all/field/RC5.yaml')).toEqual([
          'older/..',
          ...paths,
        ]);
      });

      it('stay and are named when another field repeats one', async () => {
        const course = (id: string) =>
          courseWith(['&a field/map', 'field/map/start.md']).replaceAll(
            oldId,
            id,
          ) + 'ownField: *a\n';
        await put('field/RC5.yaml', course(oldId));

        expect(await instance.copyToDir(r, 'field', 'copies')).toEqual({
          ids: [],
          paths: ['copies/field/RC5.yaml'],
        });

        const id = await idOf('copies/field/RC5.yaml');
        expect(id).not.toBe(oldId);
        expect(await textOf('copies/field/RC5.yaml')).toBe(course(id));
      });

      it('stay and are named when another field repeats a lesson', async () => {
        const course = (id: string) =>
          `ownField: &a\n  auName: Map\n  dirPath: field/map\n  slides: []\n` +
          `courseTitle: Field\ncourseId: ${id}\nblocks:\n  - blockName: North\n    aus: [*a]\n`;
        await put('field/RC5.yaml', course(oldId));

        expect(await instance.copyToDir(r, 'field', 'copies')).toEqual({
          ids: [],
          paths: ['copies/field/RC5.yaml'],
        });

        const id = await idOf('copies/field/RC5.yaml');
        expect(id).toMatch(new RegExp(`^${oldId}/${uuid}$`));
        expect(await textOf('copies/field/RC5.yaml')).toBe(course(id));
      });
    });

    it('has a file that can be changed when the original is read only', async () => {
      await put('field/RC5.yaml', courseFile());
      vol.chmodSync(`${repoPath}/field/RC5.yaml`, 0o444);

      await instance.copyToDir(r, 'field', 'copies');

      const mode = vol.statSync(`${repoPath}/copies/field/RC5.yaml`).mode;
      expect(Number(mode) & 0o200).toBe(0o200);
    });

    it.each(['read', 'write'] as const)(
      'has no file in the copy when its %s fails',
      async (action) => {
        await put('field/RC5.yaml', courseFile());
        refuse(
          action,
          action === 'read' ? 'field/RC5.yaml' : 'copies/field/RC5.yaml',
        );

        await expect(instance.copyToDir(r, 'field', 'copies')).rejects.toThrow(
          'Disk error',
        );

        expect(exists('copies/field/RC5.yaml')).toBe(false);
        expect(await textOf('field/RC5.yaml')).toBe(courseFile());
      },
    );

    it('is not named when nothing of a stopped copy is left', async () => {
      expect(await stoppedCopy()).toEqual(new Error('Disk error'));

      expect(exists('copies/all')).toBe(false);
    });

    it('is named when another program changed it before the copy stopped', async () => {
      const theirs = 'blocks: [ # of another program';
      before('write', 'copies/all/b/RC5.yaml', () =>
        vol.writeFileSync(`${repoPath}/copies/all/a/RC5.yaml`, theirs),
      );

      const error = await stoppedCopy();

      expect(error.failure).toEqual(partLeft);
      expect(error.keptIds).toEqual(['copies/all/a/RC5.yaml']);
      expect(await textOf('copies/all/a/RC5.yaml')).toBe(theirs);
    });

    it('is named when the app cannot see whether it is still there', async () => {
      // The disk stops answering as soon as the file is written.
      before('look', 'copies/all/a/RC5.yaml', () => {
        if (exists('copies/all/a/RC5.yaml')) throw new Error('Disk error');
      });

      const error = await stoppedCopy();

      expect(error.failure).toEqual(partLeft);
      expect(error.keptIds).toEqual(['copies/all/a/RC5.yaml']);
      expect(await textOf('copies/all/a/RC5.yaml')).toBe('blocks: [');
    });

    it('is named when a copy without its own folder stopped', async () => {
      // The refused file is not of the copy, although it is there.
      await put('copies/c/RC5.yaml', 'older');

      const error = await stoppedCopy(false);

      expect(error).toBeInstanceOf(PartialCopyError);
      expect(error.failure).toEqual(new Error('Disk error'));
      expect(error.keptIds).toEqual(['copies/a/RC5.yaml', 'copies/b/RC5.yaml']);
      expect(await textOf('copies/a/RC5.yaml')).toBe('blocks: [');
      expect(await textOf('copies/c/RC5.yaml')).toBe('older');
    });

    it('does not replace a file that took its name meanwhile', async () => {
      await put('field/RC5.yaml', courseFile());
      before('read', 'field/RC5.yaml', () =>
        vol.writeFileSync(`${repoPath}/copies/field/RC5.yaml`, 'theirs'),
      );

      await expect(instance.copyToDir(r, 'field', 'copies')).rejects.toThrow(
        '"field" could not be copied, and a part of the copy is left in "copies/field".',
      );

      expect(await textOf('copies/field/RC5.yaml')).toBe('theirs');
    });

    it('has its new id and paths already when a later file stops the copy', async () => {
      await put('field/RC5.yaml', courseFile());
      await put('field/map/RC5.yaml', courseFile());
      refuse('write', 'copies/field/map/RC5.yaml');
      refuse('remove', 'copies/field/RC5.yaml');

      await expect(instance.copyToDir(r, 'field', 'copies')).rejects.toThrow(
        'a part of the copy is left in "copies/field"',
      );

      const id = await idOf('copies/field/RC5.yaml');
      expect(id).toMatch(new RegExp(`^${oldId}/${uuid}$`));
      expect(await textOf('copies/field/RC5.yaml')).toBe(
        inFolder(courseFile(`courseId: ${id}\n`), 'copies/field'),
      );
      expect(exists('copies/field/map/RC5.yaml')).toBe(false);
    });
  });

  /**
   * Has the disk run full at the second file of a paste. A real one keeps no
   * part of a file that it could not write.
   * @param meanwhile What another program does just before that.
   */
  const failHalfway = (meanwhile?: () => void) => {
    const stopAt = (path: string) => {
      if (!path.endsWith('dest/assets/sub/a.md')) return;
      meanwhile?.();
      throw new Error('The disk is full.');
    };
    if (app === 'desktop') {
      const { copyFile } = desktopApi;
      return jest
        .spyOn(desktopApi, 'copyFile')
        .mockImplementation(async (src, dest, isOrdinary, isNew) => {
          stopAt(dest);
          return copyFile(src, dest, isOrdinary, isNew);
        });
    }
    const { writeFile } = disk;
    return jest
      .spyOn(disk, 'writeFile')
      .mockImplementation(async (path, data) => {
        stopAt(String(path));
        return writeFile.call(disk, path, data);
      });
  };

  it('leaves no part of a folder whose copy fails', async () => {
    await write('dest/kept.md', text);
    const before = vol.toJSON();
    const failing = failHalfway();

    await expect(instance.copyToDir(r, 'assets', 'dest')).rejects.toThrow(
      'The disk is full.',
    );
    expect(vol.toJSON()).toEqual(before);
    expect(exists('dest/assets')).toBe(false);

    failing.mockRestore();
    await instance.copyToDir(r, 'assets', 'dest');
    expect(await read('dest/assets/sub/a.md')).toEqual(Array.from(text));
  });

  it('names the folder when a part of a failed copy stays', async () => {
    failHalfway();
    const removing =
      app === 'desktop'
        ? jest.spyOn(desktopApi, 'rm')
        : jest.spyOn(disk, 'unlink');
    removing.mockRejectedValue(new Error('The disk does not answer.'));

    await expect(instance.copyToDir(r, 'assets', 'dest')).rejects.toThrow(
      '"assets" could not be copied, and a part of the copy is left in "dest/assets".',
    );
    expect(await read('dest/assets/img.png')).toEqual(Array.from(image));
  });

  describe('while another program writes', () => {
    const theirs = Uint8Array.from(Buffer.from('of another program'));
    const put = (file: string) => {
      const path = `${repoPath}/${file}`;
      vol.mkdirSync(dirname(path), { recursive: true });
      vol.writeFileSync(path, theirs);
    };
    /** Runs something when the paste lists the last folder of its source. */
    const whenListed = (run: () => void) => {
      if (app === 'desktop') {
        const { readdir } = desktopApi;
        jest.spyOn(desktopApi, 'readdir').mockImplementation(async (path) => {
          if (path.endsWith('assets/sub')) run();
          return readdir(path);
        });
        return;
      }
      const { readdir } = disk;
      jest.spyOn(disk, 'readdir').mockImplementation(async (path, options) => {
        if (String(path).endsWith('assets/sub')) run();
        return readdir.call(disk, path, options);
      });
    };

    if (app === 'browser') {
      it('leaves a folder that was made there before the first write', async () => {
        whenListed(() => {
          put('dest/assets/work.md');
          throw new Error('The folder cannot be read.');
        });

        await expect(instance.copyToDir(r, 'assets', 'dest')).rejects.toThrow(
          'The folder cannot be read.',
        );
        expect(vol.readdirSync(`${repoPath}/dest/assets`)).toEqual(['work.md']);
        expect(await read('dest/assets/work.md')).toEqual(Array.from(theirs));
      });

      it('refuses a folder name that was taken before the first write', async () => {
        whenListed(() => put('dest/assets/work.md'));

        await expect(instance.copyToDir(r, 'assets', 'dest')).rejects.toThrow(
          'A file or folder named "assets" already exists there. Nothing was changed.',
        );
        expect(vol.readdirSync(`${repoPath}/dest/assets`)).toEqual(['work.md']);
        expect(await read('dest/assets/work.md')).toEqual(Array.from(theirs));
      });
    }

    it('refuses a file name that was taken before the first write', async () => {
      const taken = 'dest/img.png';
      if (app === 'desktop') {
        const { copyFile } = desktopApi;
        jest
          .spyOn(desktopApi, 'copyFile')
          .mockImplementation(async (...args) => {
            put(taken);
            return copyFile(...args);
          });
      } else {
        const { readFile } = disk;
        jest.spyOn(disk, 'readFile').mockImplementation(async (...args) => {
          const bytes = await readFile.apply(disk, args);
          put(taken);
          return bytes;
        });
      }

      await expect(
        instance.copyToDir(r, 'assets/img.png', 'dest'),
      ).rejects.toThrow(/already exists|EEXIST/);
      jest.restoreAllMocks();
      expect(await read(taken)).toEqual(Array.from(theirs));
    });

    it.each([
      ['a file that was added', 'dest/assets/sub/work.md', ['sub']],
      ['a file that was changed', 'dest/assets/img.png', ['img.png']],
      [
        'a file that took the next name',
        'dest/assets/sub/a.md',
        ['sub'],
        'no failure of the disk',
      ],
    ])(
      'keeps %s when the paste fails, and removes its own',
      async (_name, file, left, isTaken = '') => {
        const failing = failHalfway(() => put(file));
        if (isTaken) {
          // The name is taken once the source is listed and the folders are made.
          failing.mockRestore();
          const { mkdir } = disk;
          jest.spyOn(disk, 'mkdir').mockImplementation(async (path, mode) => {
            const made = await mkdir.call(disk, path, mode);
            if (String(path).endsWith('dest/assets/sub') && !exists(file))
              put(file);
            return made;
          });
        }

        await expect(instance.copyToDir(r, 'assets', 'dest')).rejects.toThrow(
          '"assets" could not be copied, and a part of the copy is left in "dest/assets".',
        );
        expect(await read(file)).toEqual(Array.from(theirs));
        expect(vol.readdirSync(`${repoPath}/dest/assets`)).toEqual(left);
      },
    );
  });
});

describe('a link in the tree (desktop)', () => {
  const r: RepoAccessObject = {
    fileSystemType: fsType.localFileSystem,
    repoName: 'repo',
  };
  const repoPath = '/localFileSystem/repo';
  const everything = () => vol.toJSON();

  beforeEach(() => {
    vol.reset();
    vol.fromJSON({
      '/elsewhere/note.md': 'a note',
      '/elsewhere/sub/deep.md': 'a deep note',
      [`${repoPath}/assets/a.md`]: 'text',
      [`${repoPath}/dest/kept.md`]: 'kept',
      [`${repoPath}/plain/sub/b.md`]: 'more text',
    });
    vol.symlinkSync('/elsewhere/note.md', `${repoPath}/assets/linked.md`);
    vol.symlinkSync('/elsewhere', `${repoPath}/assets/linked`);
    vol.symlinkSync('/removed.md', `${repoPath}/assets/broken.md`);
    Object.assign(window, { fsApi: desktopApi });
  });

  afterEach(() => {
    Reflect.deleteProperty(window, 'fsApi');
  });

  it.each([
    ['a linked file', 'assets/linked.md', 'assets/linked.md'],
    ['a linked folder', 'assets/linked', 'assets/linked'],
    ['a link to nothing', 'assets/broken.md', 'assets/broken.md'],
    ['a file in a linked folder', 'assets/linked/note.md', 'assets/linked'],
    ['a folder in a linked folder', 'assets/linked/sub', 'assets/linked'],
  ])('refuses to copy %s and writes nothing', async (_name, source, link) => {
    const before = everything();

    await expect(
      createNewFsInstance().copyToDir(r, source, 'dest/new'),
    ).rejects.toThrow(
      `"${link}" is a link to another place, so it cannot be copied. Nothing was changed.`,
    );

    expect(everything()).toEqual(before);
    expect(vol.existsSync(`${repoPath}/dest/new`)).toBe(false);
  });

  it.each([
    ['a linked file', 'assets/linked.md', 'assets/linked.md'],
    ['a linked folder', 'assets/linked', 'assets/linked'],
    ['a link to nothing', 'assets/broken.md', 'assets/broken.md'],
    ['a file in a linked folder', 'assets/linked/note.md', 'assets/linked'],
    ['a folder with a link in it', 'assets', 'assets/broken.md'],
    ['a folder with a link further down', 'outer', 'outer/sub/linked'],
  ])('refuses to rename %s and writes nothing', async (_name, path, link) => {
    vol.mkdirSync(`${repoPath}/outer/sub`, { recursive: true });
    vol.symlinkSync('/elsewhere', `${repoPath}/outer/sub/linked`);
    const before = everything();
    const rename = (newName: string) =>
      createNewFsInstance().renameFileOrFolder(r, path, newName);
    const refusal = `"${link}" is a link to another place, so it cannot be renamed. Nothing was changed.`;

    await expect(rename('renamed')).rejects.toThrow(refusal);
    // Only the case of the name changes, which takes another way.
    await expect(rename(basename(path).toUpperCase())).rejects.toThrow(refusal);

    expect(everything()).toEqual(before);
  });

  it('renames an ordinary file and folder next to a link', async () => {
    const instance = createNewFsInstance();

    await instance.renameFileOrFolder(r, 'assets/a.md', 'c.md');
    await instance.renameFileOrFolder(r, 'plain', 'other');

    expect(vol.readdirSync(`${repoPath}/assets`)).toEqual([
      'broken.md',
      'c.md',
      'linked',
      'linked.md',
    ]);
    expect(vol.readFileSync(`${repoPath}/assets/c.md`, 'utf8')).toBe('text');
    expect(vol.readFileSync(`${repoPath}/other/sub/b.md`, 'utf8')).toBe(
      'more text',
    );
    expect(vol.existsSync(`${repoPath}/plain`)).toBe(false);
  });
});
