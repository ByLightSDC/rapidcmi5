import {
  CourseAU,
  CourseData,
  generateBlockId,
  generateCmi5Xml,
  getLessonId,
} from '@rapid-cmi5/cmi5-build-common';
import { renameLesson, startNewIds, withOwnId } from './lessonIds';

type Lesson = Pick<CourseAU, 'auName' | 'keptId'>;

const makeLesson = (lesson: Lesson, folder: string): CourseAU => ({
  ...lesson,
  dirPath: `course/${folder}`,
  slides: [],
});

const makeCourse = (...blocks: [string, ...Lesson[]][]): CourseData => ({
  courseId: 'https://example.com/course',
  courseTitle: 'Course',
  courseDescription: '',
  blocks: blocks.map(([blockName, ...lessons], block) => ({
    blockName,
    aus: lessons.map((lesson, i) => makeLesson(lesson, `${block}-${i}`)),
  })),
});

const add = (course: CourseData, auName: string, block = 0): CourseData => ({
  ...course,
  blocks: course.blocks.map((target, i) =>
    i === block
      ? {
          ...target,
          aus: [
            ...target.aus,
            withOwnId(course, target.blockName, makeLesson({ auName }, auName)),
          ],
        }
      : target,
  ),
});

const remove = (course: CourseData, lesson: number): CourseData => ({
  ...course,
  blocks: course.blocks.map((block, i) =>
    i === 0
      ? { ...block, aus: block.aus.filter((_, j) => j !== lesson) }
      : block,
  ),
});

const rename = (course: CourseData, lesson: number, name: string) =>
  renameLesson(course, 0, lesson, name);

/** Gives the name and the id of every lesson, without the course id. */
const idsOf = ({ courseId, blocks }: CourseData) =>
  blocks.flatMap(({ blockName, aus }) =>
    aus.map((au) => [
      au.auName,
      getLessonId({
        blockId: generateBlockId({ courseId, blockName }),
        au,
      }).slice(courseId.length + 1),
    ]),
  );
const linesOf = ({ blocks }: CourseData) =>
  blocks.flatMap(({ aus }) => aus.map(({ keptId }) => keptId));

const ownId = expect.stringMatching(/^net\/intro_[0-9a-f]{8}$/);
const intro = { auName: 'Intro' };
const start = { auName: 'Start', keptId: 'net/intro' };

describe('a renamed lesson', () => {
  it('keeps its first id through every name, and loses the line at the first name', () => {
    let course = makeCourse(['net', intro]);
    for (const name of ['Start', 'Begin']) {
      course = rename(course, 0, name);
      expect(idsOf(course)).toEqual([[name, 'net/intro']]);
    }

    course = rename(course, 0, 'Intro');

    expect(course).toEqual(makeCourse(['net', intro]));
    expect(course.blocks[0].aus[0]).not.toHaveProperty('keptId');
  });

  it('gets the line right after its name, wherever it stood', () => {
    const course = makeCourse(['net', intro]);
    const { auName, ...rest } = course.blocks[0].aus[0];
    course.blocks[0].aus[0] = { auName, ...rest, keptId: 'net/old' };

    const [lesson] = rename(course, 0, 'Start').blocks[0].aus;

    expect(Object.entries(lesson).slice(0, 2)).toEqual([
      ['auName', 'Start'],
      ['keptId', 'net/old'],
    ]);
  });

  it('gets no line when the new name gives the same id', () => {
    expect(linesOf(rename(makeCourse(['net', intro]), 0, 'intro'))).toEqual([
      undefined,
    ]);
  });

  it('keeps its own id when two lessons swap their names', () => {
    let course = makeCourse(['net', intro, { auName: 'Lab' }]);
    course = rename(course, 0, 'Other');
    course = rename(course, 1, 'Intro');
    course = rename(course, 0, 'Lab');

    expect(idsOf(course)).toEqual([
      ['Lab', 'net/intro'],
      ['Intro', 'net/lab'],
    ]);
  });

  it('keeps a line that the build refuses, so that the build names it', () => {
    const wrong = { auName: 'Start', keptId: 'https://example.test/y' };

    const course = rename(makeCourse(['net', wrong, intro]), 0, 'Begin');

    expect(linesOf(course)).toEqual(['https://example.test/y', undefined]);
    expect(() => generateCmi5Xml(course)).toThrow(
      'The keptId "https://example.test/y" of the lesson "Begin" in RC5.yaml is not allowed.',
    );
  });

  it('leaves the other lessons as they are', () => {
    const course = makeCourse(
      ['net', intro, { auName: 'Lab' }],
      ['web', intro],
    );

    const next = rename(course, 0, 'Start');

    expect(next.blocks[0].aus[1]).toBe(course.blocks[0].aus[1]);
    expect(next.blocks[1].aus[0]).toBe(course.blocks[1].aus[0]);
  });
});

describe('a new lesson', () => {
  it('gets an id of its own when a renamed lesson keeps the id of that name', () => {
    const course = add(makeCourse(['net', start]), 'Intro');

    expect(idsOf(course)).toEqual([
      ['Start', 'net/intro'],
      ['Intro', ownId],
    ]);
    expect(() => generateCmi5Xml(course)).not.toThrow();
  });

  it('keeps that id after the renamed lesson is deleted, and through its own renames', () => {
    let course = remove(add(makeCourse(['net', start]), 'Intro'), 0);
    const [[, id]] = idsOf(course);
    expect(id).toEqual(ownId);

    course = rename(rename(course, 0, 'Welcome'), 0, 'Intro');

    expect(idsOf(course)).toEqual([['Intro', id]]);
  });

  it('gets no line when its id is free', () => {
    const course = add(makeCourse(['net', intro]), 'Lab');

    expect(linesOf(course)).toEqual([undefined, undefined]);
  });

  // This is how the ids always worked. The course file does not know which lessons
  // were deleted, so it cannot tell that learners have taken one.
  it.each([
    ['a deleted lesson', intro],
    ['a deleted lesson that was renamed', start],
  ])('takes the id of %s when it has its first name', (_name, deleted) => {
    const course = remove(makeCourse(['net', deleted, { auName: 'Lab' }]), 0);

    expect(idsOf(add(course, 'Intro'))).toEqual([
      ['Lab', 'net/lab'],
      ['Intro', 'net/intro'],
    ]);
  });

  it('drops a line that came with it', () => {
    const course = makeCourse(['net', intro]);

    expect(
      withOwnId(
        course,
        'net',
        makeLesson({ ...start, auName: 'Copy' }, 'copy'),
      ),
    ).not.toHaveProperty('keptId');
  });

  it('keeps its random ending when the name is long', () => {
    const name = 'a'.repeat(80);
    const course = add(
      makeCourse(['net', { auName: 'Start', keptId: `net/${name}` }]),
      name,
    );

    expect(linesOf(course)[1]).toMatch(/^net\/a{41}_[0-9a-f]{8}$/);
  });
});

describe('a lesson that is not in the course file yet', () => {
  const renameNew = (course: CourseData, lesson: number, name: string) =>
    renameLesson(course, 0, lesson, name, true);

  it('gets the id of its new name and no line', () => {
    const course = add(makeCourse(['net', intro]), 'New lesson');

    const next = renameNew(course, 1, 'Routers');

    expect(idsOf(next)[1]).toEqual(['Routers', 'net/routers']);
    expect(linesOf(next)).toEqual([undefined, undefined]);
  });

  it('loses the line of its first name when the new name has a free id', () => {
    const course = add(makeCourse(['net', start]), 'Intro');
    expect(idsOf(course)[1]).toEqual(['Intro', ownId]);

    expect(linesOf(renameNew(course, 1, 'Lab'))).toEqual([
      'net/intro',
      undefined,
    ]);
  });

  it('gets an id of its own when another lesson has the id of the new name', () => {
    const course = add(makeCourse(['net', start]), 'Lab');

    expect(idsOf(renameNew(course, 1, 'Intro'))).toEqual([
      ['Start', 'net/intro'],
      ['Intro', ownId],
    ]);
  });
});

describe('lessons that already share an id', () => {
  it.each([
    [0, 'Start', ['net/start', 'net/intro_']],
    [1, 'Start', ['net/intro', 'net/start']],
  ])(
    'get two ids and no line when lesson %i is renamed',
    (lesson, name, ids) => {
      // Both names give "net/intro_".
      const course = makeCourse([
        'net',
        { auName: lesson ? 'Intro' : 'Intro!' },
        { auName: lesson ? 'intro' : 'Intro?' },
      ]);
      expect(() => generateCmi5Xml(course)).toThrow('Rename one of them');

      const next = rename(course, lesson, name);

      expect(idsOf(next).map(([, id]) => id)).toEqual(ids);
      expect(linesOf(next)).toEqual([undefined, undefined]);
      expect(() => generateCmi5Xml(next)).not.toThrow();
    },
  );

  it('still share it, without a line, when the new name gives the same id', () => {
    const course = makeCourse([
      'net',
      { auName: 'Intro!' },
      { auName: 'Intro?' },
    ]);

    const next = rename(course, 0, 'Intro.');

    expect(linesOf(next)).toEqual([undefined, undefined]);
    expect(() => generateCmi5Xml(next)).toThrow('Rename one of them');
  });

  it.each([
    ['the lesson with the line', [start, intro], 0],
    ['the lesson without the line', [start, intro], 1],
    ['the lesson with the line, which is last', [intro, start], 1],
    ['the lesson without the line, which is first', [intro, start], 0],
  ])(
    'keep it until the author decides, when %s is renamed',
    (_name, lessons, renamed) => {
      const course = makeCourse(['net', ...lessons]);

      const next = rename(course, renamed, 'Begin');

      expect(idsOf(next).map(([, id]) => id)).toEqual([
        'net/intro',
        'net/intro',
      ]);
      expect(next.blocks[0].aus[1 - renamed]).toBe(
        course.blocks[0].aus[1 - renamed],
      );
      expect(() => generateCmi5Xml(next)).toThrow(
        'Only the author knows which of them learners have taken.',
      );
    },
  );

  it.each([
    ['the renamed lesson', 0, ['net/intro', 'net/basics']],
    ['the other lesson', 1, ['net/start', 'net/intro']],
  ])(
    'leave it to %s when the author removes the line of the other one',
    (_name, taken, ids) => {
      const course = rename(makeCourse(['net', start, intro]), 1, 'Basics');
      delete course.blocks[0].aus[1 - taken].keptId;

      expect(idsOf(course).map(([, id]) => id)).toEqual(ids);
      expect(() => generateCmi5Xml(course)).not.toThrow();
    },
  );

  it('still stop the build when both have the line', () => {
    const course = makeCourse(['net', start, { ...start, auName: 'Copy' }]);

    const next = rename(course, 1, 'Second');

    expect(linesOf(next)).toEqual(['net/intro', 'net/intro']);
    expect(() => generateCmi5Xml(next)).toThrow('"Start" and "Second"');
  });

  it('are not changed when a third lesson is renamed', () => {
    const course = makeCourse(['net', start, intro, { auName: 'Lab' }]);

    const next = rename(course, 2, 'Final');

    expect(next.blocks[0].aus.slice(0, 2)).toEqual(
      course.blocks[0].aus.slice(0, 2),
    );
  });
});

describe('a course that starts under a new course id', () => {
  it('has no line and takes the ids from its names', () => {
    const course = startNewIds(
      makeCourse(['copy', start, { ...intro, keptId: 'net/intro_9c41e07b' }]),
    );

    expect(linesOf(course)).toEqual([undefined, undefined]);
    expect(idsOf(course)).toEqual([
      ['Start', 'copy/start'],
      ['Intro', 'copy/intro'],
    ]);
  });

  it('drops a line that the build would refuse', () => {
    const wrong = { auName: 'Start', keptId: 'https://example.test/y' };

    expect(linesOf(startNewIds(makeCourse(['copy', wrong])))).toEqual([
      undefined,
    ]);
  });

  it('gives the second lesson its own id when two blocks get one name', () => {
    const course = startNewIds(makeCourse(['copy', intro], ['copy', intro]));

    expect(idsOf(course)).toEqual([
      ['Intro', 'copy/intro'],
      ['Intro', expect.stringMatching(/^copy\/intro_[0-9a-f]{8}$/)],
    ]);
  });

  it('accepts a name that YAML reads as a number', () => {
    const number = { auName: 101 as unknown as string };

    expect(linesOf(startNewIds(makeCourse(['copy', number])))).toEqual([
      undefined,
    ]);
  });
});

/** Makes the same random numbers for the same seed. */
const randomFrom = (seed: number) => {
  let state = seed;
  return (limit: number) => {
    state = (state * 48271) % 2147483647;
    return state % limit;
  };
};

// Some names differ only in what an id drops, so that they get close to each other.
const names = ['Intro', 'Intro!', 'Intro 2', 'intro_2', 'Start', 'Lab', 'Lab?'];

it.each([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])(
  'never gives the id of one lesson to another in any order of actions, run %i',
  (seed) => {
    const random = randomFrom(seed);
    let course = makeCourse(['net', intro, { auName: 'Lab' }]);
    let created = 0;
    // Every lesson has a folder of its own here, which stands for the lesson.
    const read = () =>
      new Map(
        course.blocks[0].aus.map((au, i) => [au.dirPath, idsOf(course)[i][1]]),
      );

    for (let step = 0; step < 300; step++) {
      const before = read();
      const { aus } = course.blocks[0];
      const lesson = random(aus.length);
      const name = names[random(names.length)];
      const isUsed = aus.some(
        ({ auName }, i) =>
          i !== lesson && auName.toLowerCase() === name.toLowerCase(),
      );
      const action = random(3);
      if (action === 0 && aus.length > 1) course = remove(course, lesson);
      else if (action === 1 && !isUsed) course = rename(course, lesson, name);
      else if (!aus.some(({ auName }) => auName === name)) {
        course = add(course, name);
        const last = course.blocks[0].aus.length - 1;
        course.blocks[0].aus[last].dirPath = `course/new-${created++}`;
      }

      const after = read();
      expect(new Set(after.values()).size).toBe(after.size);
      for (const [folder, id] of after) {
        expect(before.get(folder) ?? id).toBe(id);
        if (!before.has(folder)) {
          expect([...before.values()]).not.toContain(id);
        }
      }
    }
  },
);
