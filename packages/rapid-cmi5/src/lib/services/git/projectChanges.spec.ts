import { execFileSync } from 'node:child_process';
import { compileFunction } from 'node:vm';
import * as git from 'isomorphic-git';
import { createFsFromVolume, Volume } from 'memfs';
import * as YAML from 'yaml';
import { GitFS } from '../storage/fileSystem';
import { fsType, getRepoPath } from '../storage/repository';
import { getGitDirectory } from './gitMetadata';
import { GitOperations } from './gitOperations';
import type { ChangeRow } from './projectChanges';

// The editor test setup replaces the Markdown parser that reads scenarios. The
// bundler refuses the byte arrays of the test page, so it runs on its own.
const bundle = execFileSync(
  process.execPath,
  [
    '-e',
    `process.stdout.write(require('esbuild').buildSync({
      entryPoints: ['projectChanges.ts'],
      platform: 'node',
      bundle: true,
      format: 'cjs',
      write: false,
    }).outputFiles[0].text)`,
  ],
  { cwd: __dirname, encoding: 'utf8', maxBuffer: 2 ** 26 },
);
const core: { exports?: typeof import('./projectChanges') } = {};
compileFunction(bundle, ['module', 'require'])(core, require);
if (!core.exports) throw new Error('The bundle has no exports.');
const { describeChanges } = core.exports;

type Files = Record<string, string>;
interface Lesson {
  slides: Files;
  folder?: string;
  block?: string;
  fields?: object;
}

/** Makes the files of a course from its lessons, by name. */
function course(
  lessons: Record<string, Lesson>,
  {
    folder = 'birds',
    slideFields = {},
    ...fields
  }: Record<string, unknown> & {
    folder?: string;
    slideFields?: object;
  } = {},
): Files {
  const files: Files = {};
  const blocks = new Map<string, object[]>();
  for (const [auName, lesson] of Object.entries(lessons)) {
    const dirPath = `${folder}/${lesson.folder ?? auName.toLowerCase()}`;
    const aus = blocks.get(lesson.block ?? 'Part') ?? [];
    blocks.set(lesson.block ?? 'Part', aus);
    aus.push({
      auName,
      dirPath,
      ...lesson.fields,
      slides: Object.entries(lesson.slides).map(([slideTitle, text]) => {
        const filepath = `${dirPath}/${slideTitle.toLowerCase()}.md`;
        files[filepath] = text;
        return { slideTitle, filepath, content: '', ...slideFields };
      }),
    });
  }
  files[`${folder}/RC5.yaml`] = YAML.stringify({
    courseTitle: 'Birds',
    courseId: 'https://example.com/birds',
    ...fields,
    blocks: [...blocks].map(([blockName, aus]) => ({ blockName, aus })),
  });
  return files;
}

const snapshot = (files: Files) =>
  new Map(
    Object.entries(files).map(([path, text]) => [
      path,
      new TextEncoder().encode(text),
    ]),
  );
const compare = (before: Files, current: Files) =>
  describeChanges(snapshot(before), snapshot(current));

/** One line for each row, as an author would read it out. */
const read = (rows: ChangeRow[]) =>
  rows.map((row) =>
    [
      `${row.kind} ${row.title}: ${row.changes.join(', ')}`,
      row.oldTitle && `was ${row.oldTitle}`,
      row.from && `from ${row.from}`,
      row.settings?.join(', '),
    ]
      .filter(Boolean)
      .join(' | '),
  );
const lines = ({ courses, files }: ReturnType<typeof compare>) => [
  ...courses.flatMap((item) => [
    ...read(item.rows),
    ...item.lessons.flatMap(({ title, rows }) =>
      read(rows).map((line) => `${title} > ${line}`),
    ),
  ]),
  ...read(files),
];

const slides = { One: 'one', Two: 'two', Three: 'three', Four: 'four' };
const lesson = (fields: object, text = 'one') =>
  course({ Owls: { slides: { One: text }, fields } });

describe('rows in the words of the author', () => {
  it.each(['Departure', 'Lesson 1'])(
    'follows the retained id when %s starts with the old text',
    (added) => {
      const before = course({ 'Lesson 1': { slides: { One: 'Start' } } });
      const current = course({
        Arrival: {
          fields: { keptId: 'part/lesson_1' },
          slides: { One: 'Welcome' },
        },
        [added]: {
          fields: { keptId: 'part/lesson_1_87654321' },
          slides: { One: 'Start' },
        },
      });
      const { lessons } = compare(before, current).courses[0];
      const rows = (name: string) =>
        lessons.find(({ title }) => title === name)?.rows;
      expect(rows('Arrival')).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ kind: 'lesson', oldTitle: 'Lesson 1' }),
          expect.objectContaining({ kind: 'slide', changes: ['edited'] }),
        ]),
      );
      expect(rows(added)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ kind: 'lesson', changes: ['added'] }),
          expect.objectContaining({ kind: 'slide', changes: ['added'] }),
        ]),
      );
    },
  );

  it.each([
    ['part/owls', ['lesson Hawks: renamed | was Owls']],
    ['part/other', ['lesson Hawks: edited, renamed | was Owls | Lesson ID']],
  ])('shows a renamed lesson with the ID %s', (keptId, rows) => {
    const lesson = { slides: { One: 'one' } };
    const before = course({
      Owls: { ...lesson, fields: { keptId: 'part/owls' } },
    });
    const plain = course({ Owls: lesson });
    const after = course({ Hawks: { ...lesson, fields: { keptId } } });
    const { lessons } = compare(keptId === 'part/owls' ? plain : before, after)
      .courses[0];
    expect(
      read(lessons[0].rows.filter((row) => row.kind === 'lesson')),
    ).toEqual(rows);
  });

  it('shows one edited slide when its course and lesson both change folders', () => {
    const before = course({ Owls: { slides: { One: 'before' } } });
    const after = course(
      {
        Arrival: { fields: { keptId: 'part/owls' }, slides: { One: 'after' } },
      },
      { folder: 'hawks', courseTitle: 'Hawks' },
    );
    const { lessons } = compare(before, after).courses[0];
    expect(lessons.map(({ title }) => title)).toEqual(['Arrival']);
    expect(read(lessons[0].rows.filter((row) => row.kind === 'slide'))).toEqual(
      ['slide One: edited'],
    );
  });

  const cases: [string, Files, Files, string[]][] = [
    [
      'an edited, an added and a removed slide',
      course({ Owls: { slides: { One: 'one', Two: 'two' } } }),
      course({ Owls: { slides: { One: 'new', Three: 'three' } } }),
      [
        'Owls > slide One: edited',
        'Owls > slide Three: added',
        'Owls > slide Two: removed',
      ],
    ],
    [
      'a renamed slide',
      course({ Owls: { slides: { One: 'one' } } }),
      course({ Owls: { slides: { First: 'one' } } }),
      ['Owls > slide First: renamed | was One'],
    ],
    [
      'a slide in another lesson',
      course({ Owls: { slides }, Ducks: { slides: { Five: 'five' } } }),
      course({
        Owls: { slides: { One: 'one', Two: 'two', Three: 'three' } },
        Ducks: { slides: { Five: 'five', Four: 'four' } },
      }),
      ['Ducks > slide Four: moved | from Owls'],
    ],
    [
      'a renamed lesson, without a row for each of its slides',
      course({ Owls: { slides } }),
      course({ Hawks: { slides } }),
      ['Hawks > lesson Hawks: renamed | was Owls'],
    ],
    [
      'the one slide that was dragged',
      course({ Owls: { slides } }),
      course({
        Owls: {
          slides: { Four: 'four', One: 'one', Two: 'two', Three: 'three' },
        },
      }),
      ['Owls > slide Four: order'],
    ],
    [
      'a slide added in the middle, without an order',
      course({ Owls: { slides: { One: 'one', Three: 'three' } } }),
      course({ Owls: { slides: { One: 'one', Two: 'two', Three: 'three' } } }),
      ['Owls > slide Two: added'],
    ],
    [
      'a lesson in another block',
      course({
        Owls: { slides: { One: 'one' } },
        Ducks: { slides: { Two: 'two' }, block: 'Water' },
      }),
      course({
        Ducks: { slides: { Two: 'two' }, block: 'Water' },
        Owls: { slides: { One: 'one' }, block: 'Water' },
      }),
      ['block Part: removed', 'Owls > lesson Owls: moved | from Part'],
    ],
    [
      'settings by their names, and by the key without a name',
      course({ Owls: { slides, fields: { slideDwellSeconds: 5 } } }),
      course(
        { Owls: { slides, fields: { slideDwellSeconds: 9, constructor: 1 } } },
        { author: 'Kim' },
      ),
      [
        'course Birds: edited | Author',
        'Owls > lesson Owls: edited | Slide dwell time (seconds), Another setting (constructor)',
      ],
    ],
    [
      'a new course with its lesson',
      {},
      course({ Owls: { slides: { One: 'one' } } }),
      [
        'course Birds: added',
        'block Part: added',
        'Owls > lesson Owls: added',
        'Owls > slide One: added',
      ],
    ],
    [
      'a renamed course, which has a new folder, with one edit',
      course({ Owls: { slides } }),
      course(
        { Owls: { slides: { ...slides, Two: 'new' } } },
        { folder: 'hawks', courseTitle: 'Hawks' },
      ),
      ['course Hawks: renamed | was Birds', 'Owls > slide Two: edited'],
    ],
    [
      'the file name of a slide without a title',
      course(
        { Owls: { slides: { One: 'one' } } },
        { slideFields: { slideTitle: '' } },
      ),
      course(
        { Owls: { slides: { One: 'new' } } },
        { slideFields: { slideTitle: '' } },
      ),
      ['Owls > slide one.md: edited'],
    ],
  ];
  it.each(cases)('shows %s', (_name, before, current, expected) => {
    const result = compare(before, current);
    expect(lines(result)).toEqual(expected);
    expect(result).toMatchObject({ problems: [], hasAppData: false });
  });

  it('gives both texts of an edited slide with the path of each version', () => {
    const { courses } = compare(
      course({ Owls: { slides: { One: 'one' } } }),
      course({ Owls: { slides: { One: 'new' } } }, { folder: 'hawks' }),
    );
    expect(courses[0].lessons[0].rows[0]).toMatchObject({
      before: { path: 'birds/owls/one.md', text: 'one' },
      after: { path: 'hawks/owls/one.md', text: 'new' },
    });
  });
});

describe('a path that is a slide in one version only', () => {
  const before = course({ Owls: { slides: { One: 'one' } } });
  const renamed = course({ Owls: { slides: { Two: 'one' } } });

  it('lists the notes left in the old file of a renamed slide', () => {
    expect(
      lines(compare(before, { ...renamed, 'birds/owls/one.md': 'notes' })),
    ).toEqual([
      'Owls > slide Two: renamed | was One',
      'file birds/owls/one.md: edited',
    ]);
  });

  it('lists a file that was there before a slide took its name', () => {
    expect(
      lines(compare({ ...before, 'birds/owls/two.md': 'notes' }, renamed)),
    ).toEqual([
      'Owls > slide Two: renamed | was One',
      'file birds/owls/two.md: edited',
    ]);
  });
});

describe('data that the app writes', () => {
  const [first, second] = [
    '2026-01-02T03:04:05.678Z',
    '2026-01-03T03:04:05.678Z',
  ];
  const labId = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
  const lab = (name: string) =>
    `:::scenario\n\`\`\`json\n${JSON.stringify({ name, uuid: labId, moveOnCriteria: 'completed', promptClass: true, rc5id: 'lab', ksats: [{ title: 'K1' }] })}\n\`\`\`\n:::`;

  it('hides a new build time and says that the app changed its data', () => {
    const result = compare(
      course({ Owls: { slides } }, { buildTime: first }),
      course({ Owls: { slides } }, { buildTime: second }),
    );
    expect(result).toEqual({
      courses: [],
      files: [],
      problems: [],
      hasAppData: true,
    });
  });

  it('hides lesson values only while they match the slides', () => {
    const before = lesson({ rangeosScenarioName: 'Old' }, lab('New'));
    const copied = {
      rangeosScenarioName: 'New',
      rangeosScenarioUUID: labId,
      promptClassId: true,
      teamSSOEnabled: false,
      ksats: [{ title: 'K1' }],
    };
    const matching = compare(before, lesson(copied, lab('New')));
    expect(lines(matching)).toEqual([]);
    expect(matching.hasAppData).toBe(true);
    expect(
      lines(
        compare(
          before,
          lesson(
            { ...copied, ksats: [{ title: 'K2' }], teamSSOEnabled: true },
            lab('New'),
          ),
        ),
      ),
    ).toEqual(['Owls > lesson Owls: edited | Team sign-in, KSATs']);
  });

  const plain = {
    promptClassId: undefined,
    teamSSOEnabled: false,
    ksats: [],
  };
  it.each<[string, object, object, string]>([
    ['a class ID that was added', {}, { promptClassId: false }, 'Class Id'],
    [
      'a class ID that was changed',
      { promptClassId: true },
      { promptClassId: false },
      'Class Id',
    ],
    [
      'an empty list as a scenario name',
      {},
      { rangeosScenarioName: [] },
      'Scenario Name',
    ],
    [
      'a team sign-in that was taken out',
      { teamSSOEnabled: true },
      { teamSSOEnabled: undefined },
      'Team sign-in',
    ],
  ])(
    'shows %s when no slide has a scenario',
    (_name, before, current, setting) => {
      const result = compare(
        lesson({ ...plain, ksats: ['K1'], ...before }),
        lesson({ ...plain, ...current }),
      );
      expect(lines(result)).toEqual([
        `Owls > lesson Owls: edited | ${setting}`,
      ]);
      // The list of KSATs is what the save writes.
      expect(result.hasAppData).toBe(true);
    },
  );

  it('hides the values that a save adds to an older course', () => {
    const result = compare(lesson({}), lesson(plain));
    expect(lines(result)).toEqual([]);
    expect(result.hasAppData).toBe(true);
  });

  it('shows text that was cleared from the course file, and not an empty text', () => {
    const withContent = (content?: string) =>
      course(
        { Owls: { slides: { One: 'one' } } },
        { slideFields: { content } },
      );
    expect(lines(compare(withContent('text'), withContent('')))).toEqual([
      'Owls > slide One: edited | Another setting (content)',
    ]);
    expect(lines(compare(withContent(undefined), withContent('')))).toEqual([]);
  });

  it.each(['soon', '2026-13-01T00:00:00.000Z', '2026-02-30T00:00:00.000Z'])(
    'shows the build time %s, which no save writes',
    (time) => {
      const at = (buildTime: unknown) =>
        course({ Owls: { slides } }, { buildTime });
      expect(lines(compare(at(first), at(time)))).toEqual([
        'course Birds: edited | Another setting (buildTime)',
      ]);
    },
  );

  it.each([
    ['added', '', '# A note\n'],
    ['removed', '# A note\n', ''],
    ['changed', '# A note\n', '# Another note\n'],
  ])(
    'lists the course file when a comment was %s beside a new build time',
    (_name, old, now) => {
      const at = (buildTime: string, comment: string) => {
        const files = course({ Owls: { slides } }, { buildTime });
        return {
          ...files,
          'birds/RC5.yaml': comment + files['birds/RC5.yaml'],
        };
      };
      const result = compare(at(first, old), at(second, now));
      expect(lines(result)).toEqual(['file birds/RC5.yaml: edited']);
      expect(result.hasAppData).toBe(true);
    },
  );

  /** The course with a comment put into the text of its course file. */
  const noted = (buildTime: string, place: RegExp, text: string): Files => {
    const files = course({ Owls: { slides } }, { buildTime });
    const yaml = files['birds/RC5.yaml'];
    expect(yaml).toMatch(place);
    return { ...files, 'birds/RC5.yaml': yaml.replace(place, text) };
  };

  it.each<[string, RegExp, string]>([
    ['another field', /auName: Owls/, '$& # verify'],
    ['the line above its field', /courseTitle: Birds/, '# verify\n$&'],
    ['another slide', /slideTitle: One/, '$& # verify'],
  ])(
    'lists the course file when a comment moved to %s',
    (_name, place, text) => {
      const result = compare(
        noted(first, /courseTitle: Birds/, '$& # verify'),
        noted(second, place, text),
      );
      expect(lines(result)).toEqual(['file birds/RC5.yaml: edited']);
      expect(result.hasAppData).toBe(true);
    },
  );

  it('lists the course file when a comment moved between two slides', () => {
    const [one, two] = Object.keys(slides).map(
      (title) => new RegExp(`slideTitle: ${title}`),
    );
    expect(
      lines(
        compare(
          noted(first, one, '$& # verify'),
          noted(second, two, '$& # verify'),
        ),
      ),
    ).toEqual(['file birds/RC5.yaml: edited']);
  });

  it('keeps a comment that stayed at its field out of the list', () => {
    const at = (buildTime: string) =>
      noted(buildTime, /auName: Owls/, '# above\n        $& # verify');
    expect(lines(compare(at(first), at(second)))).toEqual([]);
  });

  it('shows a setting that has the name of a key of another level', () => {
    expect(
      lines(
        compare(
          course({ Owls: { slides } }),
          course(
            { Owls: { slides, fields: { courseTitle: 'x' } } },
            { filepath: 'x', slideFields: { blockName: 'x' } },
          ),
        ),
      ),
    ).toEqual([
      'course Birds: edited | Another setting (filepath)',
      'Owls > lesson Owls: edited | Another setting (courseTitle)',
      ...Object.keys(slides).map(
        (title) =>
          `Owls > slide ${title}: edited | Another setting (blockName)`,
      ),
    ]);
  });

  it('shows the other fields that a save fills in', () => {
    expect(
      lines(
        compare(
          course({ Owls: { slides } }),
          course(
            { Owls: { slides } },
            { rc5Version: '2', gitBranch: 'work', remoteGitUrl: 'x' },
          ),
        ),
      ),
    ).toEqual([
      'course Birds: edited | App version, Branch, Remote Repository URL',
    ]);
  });
});

describe('courses with the same ID', () => {
  const make = (folder: string, text = 'one') =>
    course(
      { Owls: { slides: { One: text } } },
      { folder, courseTitle: folder },
    );

  it('does not pair a removed and an added course while a copy stays', () => {
    const copy = make('copy');
    const rows = lines(
      compare({ ...make('birds'), ...copy }, { ...make('hawks'), ...copy }),
    );
    expect(rows).toContain('course birds: removed');
    expect(rows).toContain('course hawks: added');
  });
});

describe('course files that cannot be compared', () => {
  const good = course({ Owls: { slides: { One: 'one' } } });
  const other = (text: string) =>
    course(
      { Ducks: { slides: { Two: text } } },
      { folder: 'water', courseId: 'w' },
    );
  const manifest = 'birds/RC5.yaml';
  const rewrite = (from: string, to: string) => ({
    ...good,
    [manifest]: good[manifest].replace(from, to),
  });

  it.each([
    [
      'damaged',
      { ...good, [manifest]: 'blocks: [' },
      'cannot be read in the project',
    ],
    ['naming a missing slide', rewrite('one.md', 'gone.md'), 'names something'],
    [
      'naming a file elsewhere',
      rewrite('birds/owls/one.md', '../one.md'),
      'names something',
    ],
  ])(
    'lists one as files when it is %s, and not the others',
    (_name, broken, reason) => {
      const result = compare(
        { ...good, ...other('a') },
        { ...broken, ...other('b') },
      );
      expect(lines(result)).toEqual([
        'Ducks > slide Two: edited',
        `file ${manifest}: edited`,
      ]);
      expect(result.problems).toEqual([expect.stringContaining(reason)]);
    },
  );

  it('names the last commit when that version is damaged', () => {
    expect(compare({ ...good, [manifest]: '[' }, good).problems).toEqual([
      expect.stringContaining('cannot be read in the last commit'),
    ]);
  });

  it('lists a course file with only a new layout as a file', () => {
    const current = { ...good, [manifest]: '# A note\n' + good[manifest] };
    expect(lines(compare(good, current))).toEqual([`file ${manifest}: edited`]);
  });
});

describe('reading a project', () => {
  const repo = { repoName: 'birds', fileSystemType: fsType.localFileSystem };
  const dir = getRepoPath(repo);
  const gitdir = getGitDirectory(dir);
  const files = {
    ...course({ Owls: { slides: { One: 'one\n', Two: 'two\n' } } }),
    'picture.png': 'old',
    'movie.mp4': 'old',
  };

  async function open(isCommitted = true) {
    const volume = new Volume();
    const storage = new GitFS(false);
    storage.fs = createFsFromVolume(volume);
    const project = { fs: storage.fs, dir, gitdir };
    const operations = new GitOperations(storage);
    const write = (changed: Files) => {
      for (const [path, text] of Object.entries(changed)) {
        volume.mkdirSync(`${dir}/${path}`.replace(/\/[^/]*$/, ''), {
          recursive: true,
        });
        volume.writeFileSync(`${dir}/${path}`, text);
      }
    };
    const commit = async (filepath = Object.keys(files)) => {
      await git.add({ ...project, filepath });
      return git.commit({
        ...project,
        message: 'Course',
        author: { name: 'Author', email: 'author@example.com' },
      });
    };
    await git.init({ ...project, defaultBranch: 'work' });
    write(files);
    const head = isCommitted ? await commit() : null;
    return { volume, storage, operations, write, commit, head };
  }

  it('reads course files and slides, and lists other files without loading them', async () => {
    const { volume, storage, operations, write, head } = await open();
    write({ 'birds/owls/one.md': 'edited', 'picture.png': 'longer' });
    volume.unlinkSync(`${dir}/movie.mp4`);
    const load = jest.spyOn(storage.fs.promises, 'readFile');
    const result = await operations.readChanges(repo);
    expect(result.commit).toBe(head);
    expect(lines(result)).toEqual([
      'Owls > slide One: edited',
      'file movie.mp4: removed',
      'file picture.png: edited',
    ]);
    // Git itself reads a file once to compare it.
    expect(
      load.mock.calls.filter(([path]) => String(path).endsWith('picture.png'))
        .length,
    ).toBeLessThanOrEqual(1);
  });

  it('shows everything as added before the first commit', async () => {
    const { operations } = await open(false);
    const result = await operations.readChanges(repo);
    expect(result.commit).toBeNull();
    expect(lines(result)).toEqual([
      'course Birds: added',
      'block Part: added',
      'Owls > lesson Owls: added',
      'Owls > slide One: added',
      'Owls > slide Two: added',
      'file movie.mp4: added',
      'file picture.png: added',
    ]);
  });

  it('sees a copy in an unchanged folder before it pairs two courses', async () => {
    const { volume, operations, write, commit } = await open();
    const make = (folder: string) =>
      course({ Owls: { slides: { One: 'one\n' } } }, { folder });
    write(make('copy'));
    await commit(Object.keys(make('copy')));
    write(make('hawks'));
    volume.rmSync(`${dir}/birds`, { recursive: true });
    const { courses } = await operations.readChanges(repo);
    expect(courses.map(({ path, rows }) => [path, rows[0].changes])).toEqual([
      ['birds', ['removed']],
      ['hawks', ['added']],
    ]);
  });

  it('does not open a link', async () => {
    const { volume, storage, operations } = await open();
    volume.writeFileSync('/outside', 'private');
    volume.unlinkSync(`${dir}/birds/owls/one.md`);
    volume.symlinkSync('/outside', `${dir}/birds/owls/one.md`);
    const load = jest.spyOn(storage.fs.promises, 'readFile');
    const result = await operations.readChanges(repo);
    expect(lines(result)).toEqual(['file birds/owls/one.md: edited']);
    expect(load.mock.calls.map(([path]) => path)).not.toContain('/outside');
    expect(
      await operations.readVersion(repo, 'current', 'birds/owls/one.md'),
    ).toBeNull();
  });

  /** Runs work once the status is read and the slide itself is opened. */
  const whenOpened = (storage: GitFS, work: () => Promise<unknown>) => {
    const lstat = storage.fs.promises.lstat;
    let calls = 0;
    jest
      .spyOn(storage.fs.promises, 'lstat')
      .mockImplementation(async (...args: unknown[]) => {
        if (String(args[0]).endsWith('owls/one.md') && ++calls === 2)
          await work();
        return Reflect.apply(lstat, storage.fs.promises, args);
      });
  };

  it('fails when a commit is made while it reads', async () => {
    const { storage, operations, write, commit } = await open();
    write({ 'birds/owls/one.md': 'edited' });
    whenOpened(storage, () => commit());
    await expect(operations.readChanges(repo)).rejects.toThrow(
      'The project changed while it was being read.',
    );
  });

  it('fails when a slide cannot be read', async () => {
    const { storage, operations, write } = await open();
    write({ 'birds/owls/one.md': 'edited' });
    whenOpened(storage, async () => {
      throw Object.assign(new Error('Denied'), { code: 'EACCES' });
    });
    await expect(operations.readChanges(repo)).rejects.toThrow('Denied');
  });

  it('does not look through a link on the desktop', async () => {
    const desktop = new GitOperations(new GitFS(true));
    const readFile = jest.fn(async () => new Uint8Array([1]));
    const original = Object.getOwnPropertyDescriptor(window, 'fsApi');
    const entry = (name: string, isFile: boolean) => ({
      name,
      isFile,
      isDirectory: false,
    });
    Object.defineProperty(window, 'fsApi', {
      configurable: true,
      value: {
        stat: async () => ({ isSymbolicLink: false }),
        readdir: async () => [entry('link.png', false), entry('a.png', true)],
        readFile,
      },
    });
    try {
      const load = (path: string) => desktop.readVersion(repo, 'current', path);
      expect(await load('birds/link.png')).toBeNull();
      expect(readFile).not.toHaveBeenCalled();
      expect(await load('birds/a.png')).toEqual(new Uint8Array([1]));
    } finally {
      if (original) Object.defineProperty(window, 'fsApi', original);
      else Reflect.deleteProperty(window, 'fsApi');
    }
  });

  it('reads each version of a file, and nothing outside the project', async () => {
    const { operations, write, head } = await open();
    write({ 'picture.png': 'new' });
    const load = async (version: string, path: string) => {
      const bytes = await operations.readVersion(repo, version, path);
      return bytes && new TextDecoder().decode(bytes);
    };
    expect(await load(String(head), 'picture.png')).toBe('old');
    expect(await load('current', 'picture.png')).toBe('new');
    expect(await load(String(head), 'none.png')).toBeNull();
    expect(await load('current', 'none.png')).toBeNull();
    expect(await load('current', '../outside')).toBeNull();
    expect(await load('current', '.git/config')).toBeNull();
    await expect(load('f'.repeat(40), 'picture.png')).rejects.toThrow();
  });
});
