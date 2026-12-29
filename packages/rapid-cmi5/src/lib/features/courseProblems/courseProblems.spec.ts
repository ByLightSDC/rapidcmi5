import { CourseAU, CourseData } from '@rapid-cmi5/cmi5-build-common';
import { loadEditor } from '../../bugCases/editorBundle.spec.helper';

// The editor test setup replaces the Markdown parser that reads activities, so
// the modules are bundled with the real one.
const { findCourseProblems } = loadEditor<typeof import('./courseProblems')>(`
  export { findCourseProblems } from '../features/courseProblems/courseProblems';
`);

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
const lab = { uuid: 'lab', name: 'Lab' };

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

describe('findCourseProblems', () => {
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

  it('says nothing about a slide that it cannot read', async () => {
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
      'Lesson "Basics", slide "Slide 7", question 1: Mark at least one option as correct.',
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
