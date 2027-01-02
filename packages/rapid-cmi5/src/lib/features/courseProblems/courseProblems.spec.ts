import {
  CourseAU,
  CourseData,
  RC5ActivityTypeEnum,
  type storeBlocks as StoreBlocks,
} from '@rapid-cmi5/cmi5-build-common';
import type { getDefaultData as GetDefaultData } from '@rapid-cmi5/ui';
import { loadEditor } from '../../bugCases/editorBundle.spec.helper';

// The editor test setup replaces the Markdown parser that reads activities, so
// the modules are bundled with the real one.
const { blockGuide, getDefaultData, inspectCourse, storeBlocks } = loadEditor<
  typeof import('./courseProblems') & {
    blockGuide: string;
    storeBlocks: typeof StoreBlocks;
    getDefaultData: typeof GetDefaultData;
  }
>(`
  export { inspectCourse } from '../features/courseProblems/courseProblems';
  export { blockGuide, storeBlocks } from '@rapid-cmi5/cmi5-build-common';
  export { getDefaultData } from '@rapid-cmi5/ui';
`);

/** The place and text of each problem, in one line as the list shows them. */
const findCourseProblems = async (course: CourseData, signal?: AbortSignal) =>
  ((await inspectCourse(course, signal))?.problems ?? []).map(
    ({ lesson, slide, part, message }) =>
      [
        `Lesson "${lesson}"`,
        ...(slide ? [`slide "${slide.title}"`] : []),
        ...(part ? [part] : []),
      ].join(', ') + `: ${message}`,
  );

const block = (name: string, data: unknown) =>
  `:::${name}\n\`\`\`json\n${JSON.stringify(data)}\n\`\`\`\n:::`;
const question = (type: string, typeAttributes: object) => ({
  type,
  question: 'A',
  typeAttributes: { grading: 'exact', ...typeAttributes },
});
const options = (...marks: unknown[]) => ({
  options: marks.map((correct) => ({ text: 'One', correct })),
});
const lab = { uuid: '123e4567-e89b-42d3-a456-426614174000', name: 'Lab' };

const courseOf = (contents: unknown[], rule: Partial<CourseAU> = {}) => {
  const course = {
    courseTitle: 'Course',
    courseId: 'https://example.com/course',
    blocks: [
      {
        blockName: 'Block',
        aus: [
          {
            auName: 'Basics',
            ...rule,
            slides: contents.map((content, index) => ({
              slideTitle: `Slide ${index + 1}`,
              content,
            })),
          },
        ],
      },
    ],
  };
  return course as CourseData;
};
const mixed =
  'Lesson "Basics": Individual and team labs cannot run in the same lesson. Move one of them to another lesson.';

describe('inspectCourse', () => {
  it('counts each quiz question and each lesson containing labs once', async () => {
    const quiz = block('quiz', {
      questions: [
        question('choice', options(true, false)),
        question('choice', options(true, false)),
      ],
    });
    const report = await inspectCourse(
      courseOf([quiz, block('scenario', lab), block('scenario', lab), quiz]),
    );
    expect(report).toMatchObject({ questions: 4, labLessons: 1 });
  });

  it('names the lesson, the slide and the question', async () => {
    const quiz = block('quiz', {
      questions: [
        question('multipleChoice', options(true, false)),
        question('multipleChoice', options(false, null)),
        question('multipleChoice', options(true, true)),
        question('selectAll', options(false)),
        question('trueFalse', { correctAnswer: '' }),
      ],
    });
    const slide = 'Lesson "Basics", slide "Slide 2", question';

    expect(await findCourseProblems(courseOf(['# Text', quiz]))).toEqual([
      `${slide} 2: Mark at least one option as correct.`,
      `${slide} 3: Mark only one option as correct.`,
      `${slide} 4: Mark at least one option as correct.`,
      `${slide} 5: Choose the correct answer.`,
    ]);
  });

  it('says nothing about questions without grading', async () => {
    const quiz = block('quiz', {
      questions: [
        question('selectAll', { ...options(false), grading: 'none' }),
        question('trueFalse', { correctAnswer: '', grading: 'none' }),
      ],
    });
    expect(await findCourseProblems(courseOf([quiz]))).toEqual([]);
  });

  it('asks for the class id of a class lab only', async () => {
    const slides = [
      { promptClass: true, defaultClassId: '' },
      { promptClass: true, defaultClassId: 'class-a' },
      { promptClass: false },
    ];
    const found = await Promise.all(
      slides.map((fields) =>
        findCourseProblems(
          courseOf([block('scenario', { ...lab, ...fields })]),
        ),
      ),
    );
    expect(found).toEqual([
      ['Lesson "Basics", slide "Slide 1", lab: Enter a class ID.'],
      [],
      [],
    ]);
  });

  it.each([
    ['scenario', 'scenario'],
    ['consoles', 'consoles'],
  ])('reports a %s beside a %s', async (one, two) => {
    expect(
      await findCourseProblems(courseOf([block(one, lab), block(two, lab)])),
    ).toEqual([
      'Lesson "Basics": This lesson has more than one lab. Keep one lab in each lesson.',
    ]);
  });

  it.each<[Partial<CourseAU>, string]>([
    [{}, `${mixed} Learners cannot complete this lesson until you do.`],
    [{ moveOnCriteria: 'not-applicable' } as Partial<CourseAU>, mixed],
    [{ moveOn: 'NotApplicable' } as Partial<CourseAU>, mixed],
  ])('reports mixed labs under the rule %j', async (rule, expected) => {
    const slides = [block('consoles', lab), block('scenario', lab)];
    expect(await findCourseProblems(courseOf(slides, rule))).toEqual([
      expected,
    ]);
  });

  it('starts with the labs of a lesson', async () => {
    const quiz = block('quiz', {
      questions: [question('selectAll', options(false))],
    });
    const course = courseOf([
      quiz,
      block('scenario', lab),
      block('consoles', lab),
    ]);
    expect(await findCourseProblems(course)).toEqual([
      expect.stringContaining(mixed),
      expect.stringContaining('question 1'),
    ]);
  });

  it('names unreadable slides, activities and questions and continues checking', async () => {
    const slides = [
      undefined,
      { odd: true },
      ':::quiz\n```json\n{"questions":[\n```\n:::',
      block('quiz', { questions: [null, 'odd', { typeAttributes: 5 }] }),
      block('quiz', ['odd']),
      // This class id cannot be turned into text.
      block('scenario', { promptClass: true, defaultClassId: { toString: 1 } }),
      block('quiz', { questions: [question('selectAll', options(false))] }),
    ];
    expect(await findCourseProblems(courseOf(slides))).toEqual([
      'Lesson "Basics", slide "Slide 1": The slide file is missing.',
      'Lesson "Basics", slide "Slide 2": Could not read this slide.',
      'Lesson "Basics", slide "Slide 3": Could not read the quiz.',
      'Lesson "Basics", slide "Slide 4": Could not read question 1.',
      'Lesson "Basics", slide "Slide 4": Could not read question 2.',
      'Lesson "Basics", slide "Slide 4": Could not read question 3.',
      'Lesson "Basics", slide "Slide 5": Could not read the quiz.',
      'Lesson "Basics", slide "Slide 6": Could not read the lab.',
      'Lesson "Basics", slide "Slide 7", question 1: Mark at least one option as correct.',
    ]);
  });

  it('checks CTF answers even on a slide with no other activities', async () => {
    const ctf = block('ctf', {
      questions: [question('multipleChoice', options(false, false))],
    });
    expect(await findCourseProblems(courseOf([ctf]))).toEqual([
      'Lesson "Basics", slide "Slide 1", CTF question 1: Mark at least one option as correct.',
    ]);
  });

  it('counts both quiz and CTF questions', async () => {
    const item = question('multipleChoice', options(true, false));
    const course = courseOf([
      block('ctf', { questions: [item, item] }),
      block('quiz', { questions: [item] }),
    ]);
    expect(await inspectCourse(course)).toMatchObject({
      questions: 3,
      problems: [],
    });
  });

  it('names the slides with a picture that has no text, apart from the problems', async () => {
    const course = courseOf([
      '![](a.png)\n\n![A lake](b.png) and ![ ](c.png)',
      '<img alt="" src="a.png" width="20" />\n\n<img alt="A lake" src="b.png" />',
      ':::quotes\n<img src="a.png" />\n:::',
      '```md\n![](a.png)\n<img src="a.png" />\n```',
    ]);
    course.blocks[0].aus[0].slides[1].filepath = 'course/two.md';
    const report = await inspectCourse(course);
    expect(report?.problems).toEqual([]);
    expect(report?.pictures).toEqual([
      expect.objectContaining({ message: '2 pictures.' }),
      {
        lesson: 'Basics',
        slide: { title: 'Slide 2', filepath: 'course/two.md' },
        message: '1 picture.',
      },
      expect.objectContaining({ message: '1 picture.' }),
    ]);
  });

  describe('in a course that takes long to read', () => {
    const quiz = block('quiz', {
      questions: [question('selectAll', options(false))],
    });
    const course = courseOf([quiz, quiz, quiz]);

    beforeEach(() => {
      let now = 0;
      jest.spyOn(performance, 'now').mockImplementation(() => (now += 1000));
    });
    afterEach(() => jest.restoreAllMocks());

    it('lets the page answer in between', async () => {
      const answer = jest.fn();
      setTimeout(answer);
      expect(await findCourseProblems(course)).toHaveLength(3);
      expect(answer).toHaveBeenCalled();
    });

    it('stops when the list is no longer needed', async () => {
      const controller = new AbortController();
      setTimeout(() => controller.abort());
      expect(await findCourseProblems(course, controller.signal)).toEqual([]);
    });
  });
});

describe('the setup of a saved team exercise', () => {
  const team = block('consoles', lab);
  const blocked = ' Learners cannot complete this lesson until you do.';
  const individual =
    'Lesson "Basics": This lesson is set up for an individual lab. Move the team exercise to a separate lesson or remove the individual lab settings.';
  const signOn =
    'Lesson "Basics": The team exercise needs team sign-on. Select the exercise again and save the lesson before exporting.';

  it.each([
    { rangeosScenarioName: 'Previous lab' },
    { rangeosScenarioUUID: 'previous' },
  ])('reports individual settings left in the lesson %j', async (settings) => {
    const course = courseOf([team], { ...settings, teamSSOEnabled: true });
    expect(await findCourseProblems(course)).toEqual([individual + blocked]);
  });

  it('reports missing sign-on only when a team exercise needs it', async () => {
    const incomplete = block('consoles', { name: 'Lab' });
    const setup = { teamSSOEnabled: false };
    expect(await findCourseProblems(courseOf([incomplete], setup))).toEqual([
      signOn + blocked,
    ]);
    expect(
      await findCourseProblems(
        courseOf([incomplete], {
          ...setup,
          moveOn: 'NotApplicable',
        }),
      ),
    ).toEqual([signOn]);
    expect(await findCourseProblems(courseOf(['Text'], setup))).toEqual([]);
    expect(
      await findCourseProblems(courseOf([team], { teamSSOEnabled: true })),
    ).toEqual([]);
  });
});

it('finds empty questions, prompts and choices in a saved course before export', async () => {
  const report = await findCourseProblems(
    courseOf([
      block('quiz', { questions: [] }),
      block('ctf', { questions: [] }),
      block('quiz', {
        questions: [
          question('multipleChoice', options()),
          question('selectAll', { options: [{ text: '', correct: true }] }),
        ],
      }),
      block('ctf', {
        questions: [
          {
            ...question('freeResponse', { correctAnswer: 'yes' }),
            question: '',
          },
        ],
      }),
    ]),
  );
  expect(report).toEqual([
    'Lesson "Basics", slide "Slide 1", quiz: Add a question.',
    'Lesson "Basics", slide "Slide 2", CTF: Add a question.',
    'Lesson "Basics", slide "Slide 3", question 1: Add an option.',
    'Lesson "Basics", slide "Slide 3", question 2: Enter text for option 1.',
    'Lesson "Basics", slide "Slide 4", CTF question 1: Enter the question.',
  ]);
});

it('reports a missing scenario UUID alongside a missing class ID', async () => {
  const report = await findCourseProblems(
    courseOf([block('scenario', { name: '', uuid: '', promptClass: true })]),
  );
  expect(report).toEqual([
    'Lesson "Basics", slide "Slide 1", lab: Enter a lab UUID.',
    'Lesson "Basics", slide "Slide 1", lab: Enter a class ID.',
  ]);
});

it('leaves an optional lab without a service alone', async () => {
  expect(
    await findCourseProblems(
      courseOf([
        block('scenario', {
          name: '',
          uuid: '',
          moveOnCriteria: 'not-applicable',
        }),
      ]),
    ),
  ).toEqual([]);
});

it('checks stored lab and class ID formats and both passing score limits', async () => {
  const report = await findCourseProblems(
    courseOf([
      block('scenario', {
        uuid: 'not-a-uuid',
        promptClass: true,
        defaultClassId: 'my class!',
      }),
      block('quiz', {
        passingScore: 101,
        questions: [question('freeResponse', {})],
      }),
      block('ctf', {
        passingScore: -1,
        questions: [question('freeResponse', { correctAnswer: 'ok' })],
      }),
    ]),
  );
  expect(report).toEqual([
    'Lesson "Basics", slide "Slide 1", lab: Must be a valid UUID.',
    expect.stringContaining(
      'lab: Class ID must start and end with a letter or number',
    ),
    'Lesson "Basics", slide "Slide 2", quiz: Passing %: There is a maximum value of 100.',
    'Lesson "Basics", slide "Slide 2", question 1: Enter the correct answer.',
    'Lesson "Basics", slide "Slide 3", CTF: Passing %: There is a minimum value of 0.',
  ]);
});

it('reports a blank accepted flag and keeps a zero answer', async () => {
  const report = await findCourseProblems(
    courseOf([
      block('ctf', {
        questions: [undefined, '   ', 0].map((correctAnswer) =>
          question('freeResponse', { correctAnswer }),
        ),
      }),
    ]),
  );
  expect(report).toEqual([
    'Lesson "Basics", slide "Slide 1", CTF question 1: Enter an accepted flag.',
    'Lesson "Basics", slide "Slide 1", CTF question 2: Enter an accepted flag.',
  ]);
});

it('keeps checking questions when a saved score is not a scalar value', async () => {
  const report = await findCourseProblems(
    courseOf([block('quiz', { passingScore: { toString: 1 }, questions: [] })]),
  );
  expect(report).toEqual([
    'Lesson "Basics", slide "Slide 1": Could not read the quiz.',
    'Lesson "Basics", slide "Slide 1", quiz: Add a question.',
  ]);
});

describe('a slide in the short form of an assistant', () => {
  const newId = () => 'one';

  it('has no problem when it uses every block of the guide', async () => {
    const { markdown, problems } = storeBlocks(blockGuide, { lab, newId });
    expect(problems).toEqual([]);
    const result = await inspectCourse(courseOf([markdown]));
    expect(result).toEqual({
      problems: [],
      pictures: [],
      questions: 7,
      labLessons: 1,
    });
  });

  it('has no problem while its lab is still to be picked', async () => {
    const { markdown } = storeBlocks(':::lab\n:::', { newId });
    expect(await findCourseProblems(courseOf([markdown]))).toEqual([]);
  });

  it('gets the settings of a quiz that the author inserts', () => {
    const quiz = ':::quiz\n### Is it?\nTrue or false: true\n:::';
    const { markdown } = storeBlocks(quiz, { newId });
    const stored = JSON.parse(/{[^]*}/.exec(markdown)?.[0] ?? '');
    const settings = JSON.parse(getDefaultData(RC5ActivityTypeEnum.quiz) ?? '');
    delete settings.cmi5QuizId;
    delete settings.questions;
    expect(stored).toMatchObject(settings);
  });
});

it('reports only missing graded answers and incomplete pairs', async () => {
  const questions = [
    ...[undefined, '  ', 0, '0'].map((correctAnswer) =>
      question('freeResponse', { correctAnswer }),
    ),
    question('freeResponse', { grading: 'none' }),
    question('matching', { matching: [] }),
    question('matching', {
      matching: [
        { option: 'One', response: '1' },
        { option: 'Two', response: ' ' },
      ],
    }),
  ];
  const report = await findCourseProblems(
    courseOf([
      block('quiz', { questions }),
      block('ctf', {
        questions: [question('freeResponse', { grading: 'none' })],
      }),
    ]),
  );
  const slide = 'Lesson "Basics", slide "Slide 1", question';
  expect(report).toEqual([
    `${slide} 1: Enter the correct answer.`,
    `${slide} 2: Enter the correct answer.`,
    `${slide} 6: Add a pair.`,
    `${slide} 7: Complete pair 2.`,
  ]);
});

it.each(['quiz', 'ctf'])(
  'numbers %s answers as the card does after an empty row',
  async (name) => {
    const good = question('multipleChoice', options(true));
    const bad = question('multipleChoice', options(false));
    const result = await inspectCourse(
      courseOf([block(name, { questions: [good, null, bad, good] })]),
    );
    expect(result?.problems).toContainEqual(
      expect.objectContaining({
        part: name === 'quiz' ? 'question 2' : 'CTF question 2',
        cursor: { card: 0, question: 1 },
      }),
    );
    expect(result?.questions).toBe(3);
  },
);
