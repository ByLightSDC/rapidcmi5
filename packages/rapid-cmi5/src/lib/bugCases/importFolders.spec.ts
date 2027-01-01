import { Operation, parseCourseDataYaml } from '@rapid-cmi5/cmi5-build-common';
import { installNodeFiles } from '../features/projects/test/nodeFiles';
import {
  type CraftedEntry,
  craftZip,
} from '../features/projects/test/zipFixtures';
import {
  Files,
  ImportStore,
  importStores,
} from '../services/storage/test/importStores';
import {
  computeCourseFromJsonFs,
  createCourseInFs,
  findAllCourses,
} from '../services/course/useCourseOperationsUtils';
import { Course } from '../services/storage/repository';

// The package's test setup replaces the storage libraries with stand-ins, so
// this spec loads the real ones through Node, outside Jest's module registry.
jest.mock('@zenfs/core', () =>
  process.getBuiltinModule('node:module').createRequire(__filename)(
    '@zenfs/core',
  ),
);
jest.mock('@zenfs/dom', () =>
  process.getBuiltinModule('node:module').createRequire(__filename)(
    '@zenfs/dom',
  ),
);
installNodeFiles();

const courseId = 'https://example.com/training';
const mine = '# My draft';
const image = new Uint8Array([0x89, 0x50, 0, 0xff, 13, 10]);
const blocks = 'compiled_course/blocks';

const courseFile = (
  dirPath = 'source/intro',
  filepath = `${dirPath}/start.md`,
) => `courseId: https://example.com/source
courseTitle: Source
rc5Version: 0.0.1
blocks:
  - blockName: Source
    aus:
      - auName: Intro
        dirPath: ${JSON.stringify(dirPath)}
        slides:
          - slideTitle: Start
            filepath: ${JSON.stringify(filepath)}
`;

/** A package as the app makes it. */
const ordinary: CraftedEntry[] = [
  { name: 'cmi5.xml', content: '<courseStructure/>' },
  { name: `${blocks}/source/RC5.yaml`, content: courseFile() },
  { name: `${blocks}/source/intro/start.md`, content: '# Welcome' },
  { name: `${blocks}/source/intro/config.json`, content: '{}' },
  { name: `${blocks}/source/intro/Assets/map.png`, content: image },
];
const withEntry = (name: string, content = 'x') => [
  ...ordinary,
  { name, content },
];

/** The ordinary package with another course file. */
const withCourseFile = (content: string): CraftedEntry[] =>
  ordinary.map((entry) =>
    entry.name.endsWith('RC5.yaml') ? { ...entry, content } : entry,
  );

let store: ImportStore;

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  // The encoder of the test environment returns an array of another realm,
  // which the storage libraries do not take for bytes.
  const { encode } = TextEncoder.prototype;
  jest.spyOn(TextEncoder.prototype, 'encode').mockImplementation(function (
    this: TextEncoder,
    text,
  ) {
    return Uint8Array.from(encode.call(this, text));
  });
});

afterEach(async () => {
  jest.restoreAllMocks();
  await store.close();
});

const importCourse = async (
  courseTitle: string,
  entries: CraftedEntry[] = ordinary,
  availableCourses: Course[] = [],
) => {
  const bytes = Buffer.from(await craftZip(entries).arrayBuffer());
  // The library takes no array buffer of the test environment, only a Buffer.
  const zipFile = Object.assign(new File([], 'course.zip'), {
    arrayBuffer: async () => bytes,
  });
  return createCourseInFs({
    availableCourses,
    courseTitle,
    zipFile,
    fsInstance: store.fsInstance,
    r: store.r,
    courseAu: '',
    courseId,
    courseDescription: '',
  });
};

/** Expects a refusal that leaves everything as it was, and returns its text. */
async function refusal(
  courseTitle: string,
  entries?: CraftedEntry[],
  availableCourses?: Course[],
) {
  const before = await store.all();
  const error = await importCourse(courseTitle, entries, availableCourses).then(
    () => null,
    (reason: unknown) => reason,
  );
  expect(await store.all()).toEqual(before);
  if (!(error instanceof Error)) throw new Error('The import was not refused.');
  return error.message;
}

/** What an import added, once everything from before is found unchanged. */
async function added(courseTitle: string, entries?: CraftedEntry[]) {
  const before = await store.all();
  const course = await importCourse(courseTitle, entries);
  const after = await store.all();
  expect(after).toMatchObject(before);
  const files: Files = {};
  for (const [path, text] of Object.entries(after)) {
    if (!(path in before)) files[path] = text;
  }
  return { course, files };
}

const courseFiles = (folder: string) => ({
  [`/library/${folder}/`]: '',
  [`/library/${folder}/RC5.yaml`]: expect.any(String),
  [`/library/${folder}/intro/`]: '',
  [`/library/${folder}/intro/start.md`]: '# Welcome',
  [`/library/${folder}/intro/Assets/`]: '',
  [`/library/${folder}/intro/Assets/map.png`]:
    Buffer.from(image).toString('latin1'),
});

/** Opens a kind of storage that holds a project beside another one. */
async function openProjects(open: () => Promise<ImportStore>) {
  store = await open();
  await store.put('library/notes.md', 'notes');
  await store.put('other/RC5.yaml', 'other');
}

// The names, titles and paths of an import are checked the same way for every
// kind of storage, so these cases run on one of them.
describe('the names, titles and paths of an import', () => {
  beforeEach(() => openProjects(importStores['the desktop app']));

  it.each([
    ['My Course', 'my-course'],
    ['Curso Básico', 'curso-basico'],
    ['a/b', 'ab'],
    ['a\\b', 'ab'],
    ['../lessons', 'lessons'],
  ])('keeps the title %s and names the folder %s', async (title, folder) => {
    const { course, files } = await added(title);
    expect(files).toEqual(courseFiles(folder));
    const bytes = Buffer.from(files[`/library/${folder}/RC5.yaml`], 'latin1');
    const data = parseCourseDataYaml(bytes.toString());
    expect(data.courseTitle).toBe(title);
    expect(data.blocks[0].aus[0].dirPath).toBe(`${folder}/intro`);
    expect(course).toMatchObject({
      basePath: folder,
      courseData: { courseTitle: title },
    });
  });

  it('can open a course again when its names read as numbers', async () => {
    const lesson = courseFile().replace('auName: Intro', "auName: '1_000'");
    const { files } = await added('1_000', withCourseFile(lesson));
    expect(files).toEqual(courseFiles('1000'));
    expect(await findAllCourses(store)).toEqual([
      { basePath: '1000', courseTitle: '1_000' },
    ]);
    const data = parseCourseDataYaml(files['/library/1000/RC5.yaml']);
    expect(data.courseTitle).toBe('1_000');
    expect(data.blocks[0].aus[0].auName).toBe('1_000');
  });

  it('names the folder of a course that is in the list of courses', async () => {
    await store.put('library/my-course/RC5.yaml', mine);
    const listed = [{ basePath: 'my-course', courseData: null }];
    const message = await refusal('My Course', ordinary, listed);
    expect(message).toContain('already in use');
    expect(message).toContain('"my-course"');
  });

  it.each(['', '   ', '.', '..', '...'])(
    'asks for a name when the title is "%s"',
    async (title) => {
      expect(await refusal(title)).toMatch(/give the course a name/i);
    },
  );

  it.each([
    `${blocks}/source/../../../../other/lesson.md`,
    `${blocks}/source/../lesson.md`,
    '../lesson.md',
    '/lesson.md',
    `${blocks}/source/..\\..\\lesson.md`,
    `${blocks.replace('/', '\\')}\\source\\lesson.md`,
    'C:/lesson.md',
    `${blocks}/source/C:/lesson.md`,
    `${blocks}/source/.. /lesson.md`,
    `${blocks}/source/.../lesson.md`,
  ])(
    'names an entry that has no place in the course, case %#',
    async (entry) => {
      const message = await refusal('training', withEntry(entry));
      expect(message).toContain(`"${entry}"`);
      expect(message).toContain('was not imported');
    },
  );

  it.each([
    ['a file in another case', 'source/intro/START.md'],
    ['a folder in another case', 'source/Intro/next.md'],
    ['another form of an accent', 'source/cafe\u0301.md'],
    ['a file with a dot at the end', 'source/intro/start.md.'],
    ['a folder with a space at the end', 'source/intro /next.md'],
    ['a file where a folder is', 'source/intro'],
    ['a file of a second course folder', 'second/intro/start.md'],
  ])('refuses %s of the same name', async (_, path) => {
    const entries = [
      ...withEntry(`${blocks}/source/caf\u00e9.md`),
      { name: `${blocks}/${path}`, content: 'x' },
    ];
    const message = await refusal('training', entries);
    expect(message).toContain(`"${blocks}/${path}"`);
    expect(message).toContain('same name');
  });

  it('keeps the last file that Finder left in two course folders', async () => {
    const { files } = await added('training', [
      ...ordinary,
      { name: `${blocks}/source/.DS_Store`, content: 'first' },
      { name: `${blocks}/source/intro/.DS_Store`, content: 'first' },
      { name: `${blocks}/second/intro/.DS_Store`, content: 'last' },
      { name: `${blocks}/second/.DS_Store`, content: 'last' },
    ]);
    expect(files).toEqual({
      ...courseFiles('training'),
      '/library/training/.DS_Store': 'last',
      '/library/training/intro/.DS_Store': 'last',
    });
  });

  it.each(['/', './'])('skips the folder entry %s', async (entry) => {
    const { files } = await added('training', [{ name: entry }, ...ordinary]);
    expect(files).toEqual(courseFiles('training'));
  });

  it.each([
    'source/../../other',
    'source/../other',
    'source/..\\..\\other',
    'source/..\\other',
    'source/intro\\..\\..\\other',
  ])(
    'refuses a course file with a lesson elsewhere, case %#',
    async (dirPath) => {
      const entries = withCourseFile(courseFile(dirPath));
      const message = await refusal('training', entries);
      expect(message).toContain('RC5.yaml');
      expect(message).toContain('was not imported');
    },
  );

  it('refuses a course file with a slide elsewhere', async () => {
    const slide = 'source/intro/..\\..\\other\\start.md';
    const entries = withCourseFile(courseFile('source/intro', slide));
    expect(await refusal('training', entries)).toContain('RC5.yaml');
  });

  it.each([
    ['one course file', []],
    ['a second course file in a folder', ['source/part/RC5.yaml']],
  ])('imports a package with %s', async (_, others) => {
    const { files } = await added('training', [
      ...ordinary,
      ...others.map((path) => ({
        name: `${blocks}/${path}`,
        content: courseFile(),
      })),
    ]);
    expect(files).toMatchObject(courseFiles('training'));
    const written = Object.keys(files).filter((path) => /RC5/.test(path));
    expect(written).toHaveLength(1 + others.length);
    for (const path of written) {
      expect(files[path]).toContain('dirPath: training/intro\n');
      expect(files[path]).toContain('filepath: training/intro/start.md\n');
    }
  });

  it.each([
    ['first', ['source/RC5.yaml', 'source/part/RC5.yaml']],
    ['last', ['source/part/RC5.yaml', 'source/RC5.yaml']],
  ])(
    'checks every course file when the main one is the %s',
    async (_, paths) => {
      const lessons = ordinary.filter(({ name }) => !name.endsWith('RC5.yaml'));
      const content = courseFile('source/../other');
      const message = await refusal('training', [
        ...paths.map((path) => ({ name: `${blocks}/${path}`, content })),
        ...lessons,
      ]);
      expect(message).toContain(`"${blocks}/${paths[0]}"`);
    },
  );

  it('looks for a slide of another folder in the folder of its lesson', async () => {
    const slide = 'other/intro/start.md';
    const entries = withCourseFile(courseFile('source/intro', slide));
    const { course, files } = await added('training', entries);
    expect(files).toEqual(courseFiles('training'));
    expect(course.courseData?.blocks[0].aus[0].slides[0]).toMatchObject({
      filepath: 'training/intro/start.md',
      content: '# Welcome',
    });
  });

  it('imports a lesson in the course folder itself', async () => {
    const { course, files } = await added('training', [
      { name: `${blocks}/source/RC5.yaml`, content: courseFile('source') },
      { name: `${blocks}/source/start.md`, content: '# Welcome' },
    ]);
    expect(files).toEqual({
      '/library/training/': '',
      '/library/training/RC5.yaml': expect.any(String),
      '/library/training/start.md': '# Welcome',
    });
    expect(course.courseData?.blocks[0].aus[0]).toMatchObject({
      dirPath: 'training',
      slides: [{ filepath: 'training/start.md', content: '# Welcome' }],
    });
  });
});

describe.each(Object.entries(importStores))('an import in %s', (name, open) => {
  beforeEach(() => openProjects(open));

  it('writes an ordinary package into its folder', async () => {
    const { course, files } = await added('training');
    expect(files).toEqual(courseFiles('training'));
    expect(files['/library/training/RC5.yaml']).toBe(
      `courseId: ${courseId}
courseTitle: training
rc5Version: 0.0.1
blocks:
  - blockName: training
    aus:
      - auName: Intro
        dirPath: training/intro
        slides:
          - slideTitle: Start
            filepath: training/intro/start.md
courseDescription: ""
`,
    );
    expect(course.basePath).toBe('training');
    expect(course.courseData?.blocks[0].aus[0].slides[0].content).toBe(
      '# Welcome',
    );
  });

  it('keeps the work in a folder that is spelled as the title', async () => {
    await store.put('library/My Course/intro/start.md', mine);
    const { files } = await added('My Course');
    expect(files).toEqual(courseFiles('my-course'));
  });

  it.each([
    ['a course', 'My Course', 'my-course', '/RC5.yaml'],
    ['a course in another spelling', 'my course', 'My-Course', '/RC5.yaml'],
    ['a folder without a course', 'My Course', 'my-course', '/intro/start.md'],
    ['a file', 'My Course', 'my-course', ''],
  ])('refuses a name that %s has', async (_, title, folder, file) => {
    await store.put(`library/${folder}${file}`, mine);
    const message = await refusal(title);
    expect(message).toContain('already in use');
    expect(message).toContain(`"${folder}"`);
  });

  it('writes nothing when the project cannot be listed', async () => {
    const before = await store.all();
    const allowList = store.refuseList();
    await expect(importCourse('training')).rejects.toThrow('not complete');
    allowList();
    expect(await store.all()).toEqual(before);
  });

  it('imports loose files, folder entries and names that start with a dot', async () => {
    const { files } = await added('training', [
      { name: `./${blocks}/` },
      { name: `./${blocks}/source/` },
      { name: `./${blocks}/source/empty/` },
      { name: `./${blocks}/source/../../../../up/` },
      ...ordinary.map((entry) => ({ ...entry, name: `./${entry.name}` })),
      { name: `./${blocks}/source/.DS_Store`, content: 'first' },
      { name: `./${blocks}/.DS_Store`, content: 'last' },
      { name: `./${blocks}/source/intro/12:30.md`, content: 'noon' },
    ]);
    expect(files).toEqual({
      ...courseFiles('training'),
      '/library/training/empty/': '',
      '/library/training/.DS_Store': 'last',
      '/library/training/intro/12:30.md': 'noon',
    });
  });

  it.each<[string, CraftedEntry[], Files]>([
    ['a lesson folder without a course folder around it', [], {}],
    [
      'lessons with the same slide name and a picture',
      [
        { name: `${blocks}/tides/start.md`, content: '# Tides' },
        { name: `${blocks}/_assets/map.png`, content: image },
      ],
      {
        '/library/training/tides/': '',
        '/library/training/tides/start.md': '# Tides',
        '/library/training/_assets/': '',
        '/library/training/_assets/map.png':
          Buffer.from(image).toString('latin1'),
      },
    ],
    [
      'a course with a copy of itself in it',
      [
        { name: `${blocks}/copy/RC5.yaml`, content: courseFile('intro') },
        { name: `${blocks}/copy/intro/start.md`, content: '# Copy' },
      ],
      {
        '/library/training/copy/': '',
        '/library/training/copy/intro/': '',
        '/library/training/copy/intro/start.md': '# Copy',
      },
    ],
  ])('imports and saves %s', async (_, others, otherFiles) => {
    const { course, files } = await added('training', [
      ...others,
      { name: `${blocks}/RC5.yaml`, content: courseFile('intro') },
      { name: `${blocks}/intro/start.md`, content: '# Welcome' },
    ]);
    const expected = (text: string) => ({
      '/library/training/': '',
      '/library/training/RC5.yaml': expect.any(String),
      '/library/training/intro/': '',
      '/library/training/intro/start.md': text,
      ...otherFiles,
    });
    expect(files).toEqual(expected('# Welcome'));
    const { courseData } = course;
    if (!courseData) throw new Error('The import gave no course.');
    const [lesson] = courseData.blocks[0].aus;
    expect(lesson).toMatchObject({
      dirPath: 'training/intro',
      slides: [{ filepath: 'training/intro/start.md', content: '# Welcome' }],
    });

    lesson.slides[0].content = '# Edited';
    await computeCourseFromJsonFs({
      r: store.r,
      fsInstance: store.fsInstance,
      course: { basePath: 'training', courseData },
      courseOperationsSet: { 'training/intro/start.md': Operation.Edit },
    });
    const saved = Object.entries(await store.all()).filter(([path]) =>
      path.startsWith('/library/training/'),
    );
    expect(Object.fromEntries(saved)).toEqual(expected('# Edited'));
  });

  const textOnly = `${courseFile('intro')}            content: '# Only here'\n`;

  it('writes a file for a text that only the course file has', async () => {
    const { files } = await added('training', [
      { name: `${blocks}/RC5.yaml`, content: textOnly },
    ]);
    expect(files).toEqual({
      '/library/training/': '',
      '/library/training/RC5.yaml': expect.any(String),
      '/library/training/intro/': '',
      '/library/training/intro/start.md': '# Only here',
    });
  });

  it('leaves no folder when such a text cannot be stored', async () => {
    store.refuseLessons();
    expect(
      await refusal('training', [
        { name: `${blocks}/RC5.yaml`, content: textOnly },
      ]),
    ).not.toBe('');
  });

  it('leaves no folder when an entry cannot be unpacked', async () => {
    const broken = {
      name: `${blocks}/source/last.md`,
      content: 'last',
      deflated: new Uint8Array([1, 2, 3]),
    };
    expect(await refusal('My Course', [...ordinary, broken])).toContain(
      'Could not complete the course import',
    );
  });

  it('leaves no folder when a lesson cannot be stored', async () => {
    store.refuseLessons();
    expect(await refusal('My Course')).not.toBe('');
  });

  if (name === 'browser storage') return;

  it('names the folder that could not be removed', async () => {
    store.refuseLessons({ andRemoval: true });
    await expect(importCourse('My Course')).rejects.toThrow('"my-course"');
  });

  it('names the new folder when it cannot be looked into', async () => {
    const allowList = store.refuseList('training');
    await expect(importCourse('training')).rejects.toThrow('"training"');
    allowList();
    expect(await store.all()).toHaveProperty(['/library/training/']);
  });

  it.each([
    ['can', () => undefined],
    ['cannot', () => store.refuseLessons()],
  ])(
    'keeps a folder that another program makes when lessons %s be stored',
    async (_, prepare) => {
      const before = await store.all();
      store.makeFirst?.('training', 'intro/start.md', mine);
      prepare();
      const outcome = await importCourse('training').catch(String);
      expect(await store.all()).toEqual({
        ...before,
        '/library/training/': '',
        '/library/training/intro/': '',
        '/library/training/intro/start.md': mine,
      });
      expect(outcome).toContain('already in use');
    },
  );
});
