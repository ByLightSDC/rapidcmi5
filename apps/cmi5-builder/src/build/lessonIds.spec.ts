import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { readdirSync } from 'node:fs';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Command } from 'commander';
import YAML from 'yaml';
import {
  CourseAU,
  CourseData,
  generateCmi5Xml,
} from '@rapid-cmi5/cmi5-build-common';
import { generateAllAuMappings } from '../commands/generateAuMappings';
import { registerGenerateAuTerraform } from '../commands/generateAuTerraform';
import { AuMappingService } from '../services/auMappingService';
import { buildCmi5 } from './buildCmi5';
import { applyOverrides } from './courseOverrides';

const COURSE_ID = 'https://example.test/course';

const OLD_COURSE_IDS: Record<string, string[]> = {
  'v0.28.0-web/blocks': ['new_name/text', 'new_name/containers'],
  'v0.28.0-web/media': ['new_name/media'],
  'v0.28.0-web/nested': ['new_name/nested'],
  'v0.28.0-web/twin-one': ['new_name/start'],
  'v0.28.0-web/twin-two': ['new_name/start'],
  'v0.28.0/animations': ['new_name/animations'],
  'v0.28.0/blocks': ['new_name/text', 'new_name/containers'],
  'v0.28.0/lab': ['new_name/lab', 'new_name/team'],
  'v0.28.0/media': ['new_name/media'],
  'v0.28.0/nested': ['new_name/nested'],
  'v0.28.0/odd-text': ['new_name/odd_text'],
  'v0.28.0/quizzes': ['new_name/quizzes'],
  'v0.28.0/twin-one': ['new_name/start'],
  'v0.28.0/twin-two': ['new_name/start'],
  'v0.28.0/windows-lines': ['new_name/lines'],
};

type Lesson = Pick<CourseAU, 'auName' | 'keptId'>;

const start = { auName: 'Start', keptId: 'net/intro' };

const makeCourse = (blocks: Record<string, Lesson[]>): CourseData => ({
  courseId: COURSE_ID,
  courseTitle: 'Networks',
  courseDescription: '',
  blocks: Object.entries(blocks).map(([blockName, lessons], block) => ({
    blockName,
    blockDescription: '',
    aus: lessons.map((lesson, index) => ({
      ...lesson,
      dirPath: `networks/${block}-${index}`,
      slides: [],
      rangeosScenarioUUID: `lab-${block}-${index}`,
    })),
  })),
});

const listIds = (manifest: string) =>
  [...manifest.matchAll(/<au id="([^"]*)"/g)].map(([, id]) => id);
const idsOf = (course: CourseData) =>
  listIds(generateCmi5Xml(course)).map((id) =>
    id.replace(`${course.courseId}/`, ''),
  );

const log = vi.spyOn(console, 'log');
const warn = vi.spyOn(console, 'warn');

beforeEach(() => {
  log.mockReset().mockReturnValue(undefined);
  warn.mockReset().mockReturnValue(undefined);
});

describe('building with another course name', () => {
  const build = (blocks: Record<string, Lesson[]>, courseName = 'Ops') =>
    applyOverrides(makeCourse(blocks), { courseName });
  /** The warnings about lessons. Blocks with one name always give another one. */
  const lessonWarnings = () =>
    warn.mock.calls.map(([text]) => text).filter((text) => /keptId/.test(text));

  it('gives a renamed lesson the id that it had with that name before', () => {
    const before = build({ net: [{ auName: 'Intro' }, { auName: 'Lab' }] });
    const after = build({ net: [start, { auName: 'Lab' }] });

    expect(idsOf(before)).toEqual(['ops/intro', 'ops/lab']);
    expect(idsOf(after)).toEqual(idsOf(before));
    expect(lessonWarnings()).toEqual([]);
  });

  it('keeps the ids apart when a new lesson has the old name', () => {
    const lesson = { auName: 'Intro', keptId: 'net/intro_9c41e07b' };

    expect(idsOf(build({ net: [start, lesson] }))).toEqual([
      'ops/intro',
      'ops/intro_9c41e07b',
    ]);
  });

  it('uses the name when a lesson of another block has the id, and says so', () => {
    const course = build({ net: [start], web: [{ auName: 'Intro' }] });

    expect(idsOf(course)).toEqual(['ops/start', 'ops/intro']);
    expect(lessonWarnings()).toEqual([
      'The lesson "Start" cannot use its keptId line with the courseName "Ops", because another lesson has the same id there. ' +
        'It gets the id from its name, so learners start it without their credit. ' +
        'The other lesson can show the credit that they earned in it.',
    ]);
  });

  it('goes on until no lesson takes the kept id of a third one', () => {
    const course = build({
      net: [start],
      web: [{ auName: 'Intro' }],
      mail: [{ auName: 'Final', keptId: 'mail/start' }],
    });

    expect(idsOf(course)).toEqual(['ops/start', 'ops/intro', 'ops/final']);
    expect(lessonWarnings()).toHaveLength(2);
  });

  it('gives the same ids when it is applied twice', () => {
    const once = build({ net: [start], web: [{ auName: 'Intro' }] });

    expect(idsOf(applyOverrides(once, { courseName: 'Ops' }))).toEqual(
      idsOf(once),
    );
  });

  it.each<[string, Lesson[], string]>([
    ['share a line', [start, { ...start, auName: 'Copy' }], 'remove the line'],
    ['share the kept id', [start, { auName: 'Intro' }], 'Only the author'],
    ['have a wrong line', [{ auName: 'Start', keptId: 'x' }], 'is not allowed'],
  ])('still stops when lessons %s', (_name, lessons, message) => {
    expect(() => build({ net: lessons })).toThrow(message);
  });

  it('changes no line without a course name', () => {
    const result = applyOverrides(makeCourse({ net: [start] }), {
      courseDescription: 'New',
    });

    expect(result.blocks[0].aus[0].keptId).toBe('net/intro');
  });
});

// These courses were written by an older release. Learners can have credit in a
// package that was built from them with another course name.
const oldCourses = path.resolve(__dirname, '../../../../test/old-courses');

it('gives the lessons of old courses their ids with another course name', async () => {
  const ids: Record<string, string[]> = {};
  for (const release of ['v0.28.0', 'v0.28.0-web']) {
    const projects = path.join(oldCourses, release, 'projects');
    for (const project of readdirSync(projects)) {
      for (const name of readdirSync(path.join(projects, project))) {
        const file = path.join(projects, project, name, 'RC5.yaml');
        const course: CourseData = YAML.parse(await fs.readFile(file, 'utf8'));
        ids[`${release}/${name}`] = idsOf(
          applyOverrides(course, { courseName: 'New Name' }),
        );
      }
    }
  }

  expect(ids).toEqual(OLD_COURSE_IDS);
});

it('gives a renamed lesson its old names under another course id', () => {
  const course = applyOverrides(makeCourse({ net: [start] }), {
    courseBaseId: 'https://example.test/other',
  });

  expect(listIds(generateCmi5Xml(course))).toEqual([
    'https://example.test/other/net/intro',
  ]);
});

describe('the Terraform file', () => {
  const linksOf = (course: CourseData) => {
    const links = generateAllAuMappings([course]).resource
      .rangeos_cmi5aumapping;
    return Object.fromEntries(
      Object.entries(links).map(([key, { au_id: id }]) => [
        key,
        id.replace(`${COURSE_ID}/`, ''),
      ]),
    );
  };

  it('has the old key and the old id for a renamed lesson', () => {
    const before = linksOf(makeCourse({ 'My net': [{ auName: 'Intro (1)' }] }));
    const after = linksOf(
      makeCourse({
        'My net': [{ auName: 'Start', keptId: 'my_net/intro__1_' }],
      }),
    );

    expect(before).toEqual({ 'networks-my-net-intro-1': 'my_net/intro__1_' });
    expect(after).toEqual(before);
  });

  it('keeps the link of every lesson when two old names give one key', () => {
    expect(linksOf(makeCourse({ net: [start, { auName: 'Intro!' }] }))).toEqual(
      {
        'networks-net-start': 'net/intro',
        'networks-net-intro': 'net/intro_',
      },
    );
  });
});

describe('the Terraform keys of lessons that want the same one', () => {
  const linksOf = (...courses: CourseData[]) =>
    Object.entries(
      generateAllAuMappings(courses).resource.rangeos_cmi5aumapping,
    ).map(([key, { au_id: id }]) => [key, id]);
  const final = { auName: 'Final', keptId: 'net/start' };
  const inOrders = [
    [start, final, { auName: 'Intro!' }],
    [{ auName: 'Intro!' }, final, start],
    [final, { auName: 'Intro!' }, start],
  ];

  it.each(inOrders)(
    'are all different when a new name is the old name of a third lesson, order %#',
    (...lessons) => {
      expect(Object.fromEntries(linksOf(makeCourse({ net: lessons })))).toEqual(
        {
          'networks-net-start': `${COURSE_ID}/net/intro`,
          'networks-net-final': `${COURSE_ID}/net/start`,
          'networks-net-intro': `${COURSE_ID}/net/intro_`,
        },
      );
    },
  );

  it('are different across the courses of one file', () => {
    const other = { ...makeCourse({ net: [{ auName: 'Intro' }] }) };
    other.courseId = 'https://example.test/other';

    expect(linksOf(makeCourse({ net: [start] }), other)).toEqual([
      ['networks-net-start', `${COURSE_ID}/net/intro`],
      ['networks-net-intro', 'https://example.test/other/net/intro'],
    ]);
  });

  it('leave the old key to a lesson that can have no other one', () => {
    // Both renamed lessons want the old key, and only "Lab" can take another one.
    const lessons = [
      { auName: 'Web', keptId: 'net/intro' },
      { auName: 'Lab', keptId: 'net/intro_' },
      { auName: 'Web!' },
    ];

    expect(Object.fromEntries(linksOf(makeCourse({ net: lessons })))).toEqual({
      'networks-net-intro': `${COURSE_ID}/net/intro`,
      'networks-net-lab': `${COURSE_ID}/net/intro_`,
      'networks-net-web': `${COURSE_ID}/net/web_`,
    });
  });

  it('are found when thousands of lessons have to change their key for the last one', () => {
    const nameOf = (index: number) => `lab${String(index).padStart(5, '0')}`;
    const lessons: Lesson[] = Array.from({ length: 4000 }, (_, index) => ({
      auName: nameOf(index),
      keptId: `net/${nameOf(index + 1)}`,
    }));
    lessons.push({ auName: `${nameOf(4000)}!` });

    expect(linksOf(makeCourse({ net: lessons }))).toEqual([
      ...lessons
        .slice(0, 4000)
        .map(({ auName, keptId }) => [
          `networks-net-${auName}`,
          `${COURSE_ID}/${keptId}`,
        ]),
      ['networks-net-lab04000', `${COURSE_ID}/net/lab04000_`],
    ]);
  });

  it('stop with the names of the lessons when no key is left', () => {
    const course = makeCourse({
      net: [{ auName: 'Intro' }, { auName: 'Intro!' }],
    });

    expect(() => linksOf(course)).toThrow(
      'The Terraform file cannot be made, because the lesson "Intro" of the course "Networks" and the lesson "Intro!" of the course "Networks" ' +
        'would have the same key, "networks-net-intro", and one lab link would replace the other.',
    );
  });

  it.each<[string, Lesson]>([
    ['has the same key', { auName: 'Intro!' }],
    // YAML reads a name such as 101 without quotes as a number.
    ['has a number as its name', { auName: 101 as unknown as string }],
  ])('do not count a lesson without a lab that %s', (_name, lesson) => {
    const course = makeCourse({ net: [{ auName: 'Intro' }, lesson] });
    delete course.blocks[0].aus[1].rangeosScenarioUUID;

    expect(linksOf(course)).toEqual([
      ['networks-net-intro', `${COURSE_ID}/net/intro`],
    ]);
  });
});

describe('the Terraform command', () => {
  let folder: string;

  beforeEach(async () => {
    folder = await fs.mkdtemp(path.join(tmpdir(), 'builder-terraform-'));
  });

  afterEach(() => fs.rm(folder, { recursive: true, force: true }));

  const run = async (course: CourseData) => {
    const source = path.join(folder, 'courses');
    await fs.mkdir(path.join(source, 'networks'), { recursive: true });
    await fs.writeFile(
      path.join(source, 'networks/RC5.yaml'),
      YAML.stringify(course),
    );
    const program = new Command();
    registerGenerateAuTerraform(program);
    await program.parseAsync(
      ['generate-au-terraform', source, path.join(folder, 'links.tf.json')],
      { from: 'user' },
    );
    return JSON.parse(
      await fs.readFile(path.join(folder, 'links.tf.json'), 'utf8'),
    ).resource.rangeos_cmi5aumapping;
  };

  it('writes the file when a lesson without a lab has a number as its name', async () => {
    const number = { auName: 101 as unknown as string };
    const course = makeCourse({ net: [{ auName: 'Intro' }, number] });
    delete course.blocks[0].aus[1].rangeosScenarioUUID;

    expect(Object.keys(await run(course))).toEqual(['networks-net-intro']);
  });

  it('stops and writes no file when a lab link would be lost', async () => {
    const names = [{ auName: 'Intro' }, { auName: 'Intro!' }];

    await expect(run(makeCourse({ net: names }))).rejects.toThrow(
      'The Terraform file cannot be made',
    );
    expect(await fs.readdir(folder)).toEqual(['courses']);
  });
});

describe('the links that are sent to the lab service', () => {
  let server: Server;
  let requests: { method?: string; url?: string; body: string }[];

  beforeEach(async () => {
    requests = [];
    server = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on('data', (chunk) => chunks.push(chunk));
      request.on('end', () => {
        const { method, url = '' } = request;
        requests.push({ method, url, body: Buffer.concat(chunks).toString() });
        const isMissing = method === 'GET' && url.includes('auMapping');
        response.writeHead(isMissing ? 404 : 200, {
          'content-type': 'application/json',
        });
        response.end(JSON.stringify({ uuid: 'lab-0-0', name: 'link' }));
      });
    });
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
  });

  afterEach(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  const send = async (
    course: CourseData,
    ...address: [string, string] | []
  ) => {
    const { port } = server.address() as AddressInfo;
    const service = new AuMappingService({
      baseUrl: `http://127.0.0.1:${port}`,
      jwt: 'token',
    });
    await service.resolveAllAus(course, ...address);
    const created = requests.find(({ method }) => method === 'POST');
    return JSON.parse(created?.body ?? '{}').auId;
  };

  it('have the kept id of a renamed lesson', async () => {
    expect(await send(makeCourse({ net: [start] }))).toBe(
      `${COURSE_ID}/net/intro`,
    );
    expect(
      requests.some(({ url }) =>
        decodeURIComponent(url ?? '').includes(`${COURSE_ID}/net/intro`),
      ),
    ).toBe(true);
  });

  it('still have the folder of the lesson when an upload gives the address', async () => {
    expect(
      await send(makeCourse({ net: [start] }), 'https://lms.test', 'upload-1'),
    ).toBe(
      'https://lms.test/service-arch-api/lms/v1/cmi5/course/upload-1/0/compiled_course/blocks/networks/0-0/index.html',
    );
  });
});

describe('a course folder', () => {
  let folder: string;
  let source: string;
  let player: string;
  const read = (file: string) => fs.readFile(path.join(player, file), 'utf8');
  const writeCourse = (course: CourseData) =>
    fs.writeFile(path.join(source, 'RC5.yaml'), YAML.stringify(course));

  beforeEach(async () => {
    folder = await fs.mkdtemp(path.join(tmpdir(), 'builder-ids-'));
    source = path.join(folder, 'networks');
    player = path.join(folder, 'player');
    await fs.mkdir(source);
    await fs.mkdir(player);
    await fs.writeFile(path.join(player, 'index.html'), '<base href="/">');
    await fs.writeFile(path.join(player, 'cfg.json'), '{}');
    await fs.writeFile(path.join(player, 'favicon.ico'), 'icon');
  });

  afterEach(() => fs.rm(folder, { recursive: true, force: true }));

  it('is built with the kept ids in every file', async () => {
    const course = makeCourse({ net: [start, { auName: 'Lab' }] });
    await writeCourse(course);

    await buildCmi5(source, player, { courseName: 'Ops' });

    const ids = [`${COURSE_ID}/ops/intro`, `${COURSE_ID}/ops/lab`];
    const { aus } = JSON.parse(await read('UCC_Schema.json'));
    expect(listIds(await read('cmi5.xml'))).toEqual(ids);
    expect(aus.map(({ id }: { id: string }) => id)).toEqual(ids);
    expect(
      YAML.parse(await read('compiled_course/blocks/networks/RC5.yaml')).blocks,
    ).toEqual(course.blocks);
  });

  it.each(['keptId:', "keptId: ''"])(
    'is built with another course name when a lesson has the line "%s"',
    async (line) => {
      const course = makeCourse({ net: [{ auName: 'Intro' }] });
      const text = YAML.stringify(course).replace(
        'auName: Intro',
        `auName: Intro\n        ${line}`,
      );
      expect(YAML.parse(text).blocks[0].aus[0]).toHaveProperty('keptId');
      await fs.writeFile(path.join(source, 'RC5.yaml'), text);

      await buildCmi5(source, player, { courseName: 'Ops' });

      expect(listIds(await read('cmi5.xml'))).toEqual([
        `${COURSE_ID}/ops/intro`,
      ]);
    },
  );

  it.each([undefined, 42])(
    'is built with another course name when a block has the name %s',
    async (blockName) => {
      const course = makeCourse({ net: [{ auName: 'Intro' }] });
      Reflect.set(course.blocks[0], 'blockName', blockName);
      await writeCourse(course);

      await buildCmi5(source, player, { courseName: 'Ops' });

      expect(listIds(await read('cmi5.xml'))).toEqual([
        `${COURSE_ID}/ops/intro`,
      ]);
    },
  );

  describe('with lessons of one name in two blocks', () => {
    const intro = { auName: 'Intro' };
    const failure = async (blocks: Record<string, Lesson[]>) => {
      await writeCourse(makeCourse(blocks));
      return buildCmi5(source, player, { courseName: 'Ops' }).then(
        () => undefined,
        (error: Error) => error.message,
      );
    };

    it('stops with both blocks and the ways out, and changes no output', async () => {
      expect(await failure({ net: [intro], Web: [{ auName: 'INTRO' }] })).toBe(
        'The course cannot be built with the courseName "Ops". It replaces the name of every block, so the lessons "Intro" in block "net" and "INTRO" in block "Web" would have the same cmi5 id, "https://example.test/course/ops/intro". ' +
          'Give one of them another name, best one that learners have not taken yet, or build the course without a courseName. ' +
          'Without it, the ids have the names of the blocks, so learners do not keep the credit of a package with this courseName.',
      );
      expect((await fs.readdir(player)).sort()).toEqual([
        'cfg.json',
        'favicon.ico',
        'index.html',
      ]);
    });

    it.each<[string, Lesson[]]>([
      ['has another name', [{ auName: 'Basics' }]],
      // The editor writes this line for a lesson that is renamed.
      ['is renamed in the editor', [{ auName: 'Basics', keptId: 'web/intro' }]],
    ])('is built when one of them %s', async (_name, web) => {
      expect(await failure({ net: [intro], web })).toBeUndefined();
      expect(listIds(await read('cmi5.xml'))).toEqual([
        `${COURSE_ID}/ops/intro`,
        `${COURSE_ID}/ops/basics`,
      ]);
    });

    it('is built without a course name', async () => {
      await writeCourse(makeCourse({ net: [intro], web: [intro] }));
      await buildCmi5(source, player);

      expect(listIds(await read('cmi5.xml'))).toEqual([
        `${COURSE_ID}/net/intro`,
        `${COURSE_ID}/web/intro`,
      ]);
    });

    it.each<[string, Record<string, Lesson[]>]>([
      ['are in one block', { net: [intro, { auName: 'Intro' }] }],
      ['are in blocks of one name', { net: [intro], NET: [intro] }],
    ])(
      'does not offer a build without a name when they %s',
      async (_, course) => {
        const message = await failure(course);

        expect(message).toMatch(/some names produce the same cmi5 id/);
        expect(message).not.toMatch(/without/);
      },
    );
  });

  it('names no courseName when a block without a name takes the course title', async () => {
    const course = makeCourse({
      net: [{ auName: 'Intro' }],
      web: [{ auName: 'Intro' }],
    });
    const [first, second] = course.blocks;
    Reflect.deleteProperty(first, 'blockName');
    second.blockName = course.courseTitle;
    await writeCourse(course);

    const error = await buildCmi5(source, player, {
      courseDescription: 'Other text',
    }).then(
      () => undefined,
      (reason: Error) => reason.message,
    );

    expect(error).toMatch(/some names produce the same cmi5 id/);
  });

  it('names a lesson that loses its kept id only once', async () => {
    await writeCourse(makeCourse({ net: [start], web: [{ auName: 'Intro' }] }));

    await buildCmi5(source, player, { courseName: 'Ops' });

    const lost = warn.mock.calls.filter(([text]) => /keptId/.test(text));
    expect(lost).toHaveLength(1);
  });

  it.each<[string, Lesson[]]>([
    ['a kept id is wrong', [{ auName: 'Start', keptId: 'x' }]],
    ['two lessons share an id', [start, { auName: 'Intro' }]],
  ])('keeps its last build when %s', async (_name, net) => {
    const lesson = 'compiled_course/blocks/networks/0-0/config.json';
    await writeCourse(makeCourse({ net: [{ auName: 'Intro' }] }));
    await buildCmi5(source, player);
    const before = [await read(lesson), await read('UCC_Schema.json')];

    await writeCourse(makeCourse({ net }));
    await expect(buildCmi5(source, player)).rejects.toThrow();

    expect([await read(lesson), await read('UCC_Schema.json')]).toEqual(before);
  });
});
