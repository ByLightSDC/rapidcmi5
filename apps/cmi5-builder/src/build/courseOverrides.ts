import YAML from 'yaml';
import {
  CourseData,
  formatZodError,
  QuestionGrading,
  QuestionResponse,
  QuizCompletionEnum,
  QuizContent,
  Rc5Theme,
  SlideType,
  ThemeSchema,
} from '@rapid-cmi5/cmi5-build-common';

export interface CourseMeta {
  courseName?: string;
  courseDescription?: string;
  courseBaseId?: string;
  courseTheme?: Rc5Theme;
  // Mostly for opendash, puts a quiz in the last AU that the user must type in "Complete"
  // This prevents a student from finishing a cmi5 course before they are ready.
  completionExam?: boolean;
  scenarioOverride?: {
    uuid?: string;
    name?: string;
    introTitle?: string;
    introContent?: string;
    promptClassId?: boolean;
  };
}

export function applyOverrides(course: CourseData, o: CourseMeta): CourseData {
  const courseTitle = o.courseName ?? course.courseTitle;
  const courseId = o.courseBaseId ?? course.courseId;
  const courseDescription = o.courseDescription ?? course.courseDescription;

  const nextBlocks = (course.blocks ?? []).map((block) => {
    const blockName = o.courseName ?? block.blockName ?? courseTitle;
    const blockDescription =
      o.courseDescription ?? block.blockDescription ?? courseDescription;

    const nextAus = (block.aus ?? []).map((au) => {
      const rangeosScenarioName =
        o.scenarioOverride?.name ?? au.rangeosScenarioName;
      const rangeosScenarioUUID =
        o.scenarioOverride?.uuid ?? au.rangeosScenarioUUID;
      const promptClassId =
        o.scenarioOverride?.promptClassId ?? au.promptClassId;

      const slides = o.scenarioOverride
        ? ensureScenarioFirst(
            au.slides ?? [],
            makeScenarioSlide({
              uuid: rangeosScenarioUUID,
              name: rangeosScenarioName,
              promptClassId,
            }),
          )
        : (au.slides ?? []);

      return {
        ...au,
        rangeosScenarioName,
        rangeosScenarioUUID,
        promptClassId,
        slides,
      };
    });

    return {
      ...block,
      blockName,
      blockDescription,
      aus: nextAus,
    };
  });

  let nextCourse: CourseData = {
    ...course,
    courseTitle,
    courseId,
    courseDescription,
    courseTheme: o.courseTheme ?? course.courseTheme,
    blocks: nextBlocks,
  };

  if (o.completionExam) {
    nextCourse = ensureCompletionExam(nextCourse);
  }

  return nextCourse;
}

/**
 * Puts the course level overrides into the text of an RC5.yaml file. Every other
 * value, unknown key and comment is kept, but the YAML can be laid out anew.
 */
export function overrideCourseFile(courseFile: string, o: CourseMeta): string {
  const theme = ThemeSchema.optional().safeParse(o.courseTheme ?? undefined);
  if (!theme.success) {
    throw new Error(
      `The courseTheme of the course metadata is not valid:\n${formatZodError(theme.error).summary}`,
    );
  }

  const overrides = Object.entries({
    courseTitle: o.courseName,
    courseId: o.courseBaseId,
    courseDescription: o.courseDescription,
    courseTheme: o.courseTheme,
  }).filter(([, value]) => value !== undefined && value !== null);
  if (overrides.length === 0) return courseFile;

  // The player reads this file with another YAML library, which takes a plain
  // 2026_12 for a number. This option puts such text in quotes.
  const document = YAML.parseDocument(courseFile, { compat: 'yaml-1.1' });

  // An alias elsewhere in the file keeps the value it had before the override.
  YAML.visit(document, {
    Alias: (_key, alias) => {
      const copy = alias.resolve(document)?.clone();
      if (!YAML.isNode(copy)) return undefined;
      copy.comment = alias.comment;
      copy.commentBefore = alias.commentBefore;
      return copy;
    },
  });

  for (const [key, value] of overrides) {
    // The player accepts only text here, and YAML reads an unquoted id such as
    // 1234 as a number.
    document.set(key, typeof value === 'object' ? value : String(value));
  }
  return document.toString({ lineWidth: 0 });
}

function makeScenarioSlide(args: {
  uuid?: string;
  name?: string;
  promptClassId?: boolean;
}): SlideType {
  const promptClass =
    typeof args.promptClassId === 'number' ? args.promptClassId : false;

  const payload = {
    uuid: args.uuid ?? '',
    name: args.name ?? '',
    promptClass,
  };

  return {
    slideTitle: 'Lab',
    content: [
      ':::scenario',
      '```json',
      JSON.stringify(payload, null, 2),
      '```',
      ':::',
    ].join('\n'),
    filepath: '',
  };
}

function isScenarioSlide(slide?: SlideType): boolean {
  if (slide?.content) {
    return slide?.content.includes(':::scenario');
  }
  return false;
}

function ensureScenarioFirst(
  slides: SlideType[],
  scenario: SlideType,
): SlideType[] {
  if (slides.length === 0) return [scenario];
  if (isScenarioSlide(slides[0])) return slides; // already first → idempotent
  // remove any existing scenario slide elsewhere to avoid duplicates
  const filtered = slides.filter((s) => !isScenarioSlide(s));
  return [scenario, ...filtered];
}

function ensureCompletionExam(course: CourseData): CourseData {
  const blocks = course.blocks ?? [];
  if (blocks.length === 0) return course;

  const lastBlockIndex = blocks.length - 1;
  const lastBlock = blocks[lastBlockIndex];
  const aus = lastBlock.aus ?? [];
  if (aus.length === 0) return course;

  const lastAuIndex = aus.length - 1;
  const lastAu = aus[lastAuIndex];
  const slides = lastAu.slides ?? [];

  // prevent duplicate completion slides
  const hasCompletion = slides.some(
    (s) =>
      typeof s.content === 'string' &&
      s.content.includes(':::quiz') &&
      s.content.includes('"cmi5QuizId": "course-completion"'),
  );
  if (hasCompletion) return course;

  const completionQuestion: QuizContent = {
    cmi5QuizId: 'course-completion',
    completionRequired: QuizCompletionEnum.Passed,
    passingScore: 100,
    questions: [
      {
        question: 'Type in : "Complete" in order to finish the exam.',
        type: QuestionResponse.FreeResponse,
        typeAttributes: {
          correctAnswer: 'Complete',
          grading: QuestionGrading.Exact,
        },
        cmi5QuestionId: 'course-complete',
      },
    ],
  };

  const completionSlide: SlideType = {
    slideTitle: 'Course Completion Acknowledgement',
    content: [
      ':::quiz',
      '```json',
      JSON.stringify(completionQuestion, null, 2),
      '```',
      ':::',
    ].join('\n'),
    filepath: '',
  };

  const nextAu = { ...lastAu, slides: [...slides, completionSlide] };
  const nextAus = [
    ...aus.slice(0, lastAuIndex),
    nextAu,
    ...aus.slice(lastAuIndex + 1),
  ];
  const nextBlock = { ...lastBlock, aus: nextAus };
  const nextBlocks = [
    ...blocks.slice(0, lastBlockIndex),
    nextBlock,
    ...blocks.slice(lastBlockIndex + 1),
  ];

  return { ...course, blocks: nextBlocks };
}
