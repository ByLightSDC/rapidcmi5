import YAML, { ScalarTag, Tags } from 'yaml';
import { z } from 'zod/v4';
import {
  checkLessonIds,
  CourseAU,
  CourseData,
  findCmi5IdCollisions,
  formatZodError,
  generateBlockId,
  getLessonId,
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

  const hasKeptId = nextBlocks.some(({ aus }) =>
    aus.some(({ keptId }) => keptId !== undefined),
  );
  if (typeof o.courseName === 'string' && hasKeptId) {
    // The new block name would hide that two lessons share a kept id.
    checkLessonIds(course);
    nextCourse = moveKeptIds(nextCourse);
  }

  if (o.completionExam) {
    nextCourse = ensureCompletionExam(nextCourse);
  }

  return nextCourse;
}

/**
 * Stops the build when lessons share an id only because the override gives all
 * blocks one name. The output shows no other block name, so the author learns
 * here which blocks hold the lessons.
 */
export function checkOverriddenNames(
  course: CourseData,
  overridden: CourseData,
  { courseName }: CourseMeta,
) {
  if (typeof courseName !== 'string') return;

  type Unit = { auName: string; blockName: string; ownId: string };
  const unitsById = new Map<string, Unit[]>();
  overridden.blocks.forEach(({ blockName, aus }, blockIndex) => {
    const blockId = generateBlockId({
      courseId: overridden.courseId,
      blockName,
    });
    const original = course.blocks[blockIndex];
    // A file can have a number as the name or none, and builds with the override.
    const originalName = String(original.blockName ?? course.courseTitle);
    const originalBlockId = generateBlockId({
      courseId: course.courseId,
      blockName: originalName,
    });
    aus.forEach((au, auIndex) => {
      const id = getLessonId({ blockId, au });
      const unit = {
        auName: au.auName,
        blockName: originalName,
        ownId: getLessonId({
          blockId: originalBlockId,
          au: original.aus[auIndex],
        }),
      };
      unitsById.set(id, [...(unitsById.get(id) ?? []), unit]);
    });
  });

  for (const [id, units] of unitsById) {
    // Lessons that share an id without the override too get another message.
    const ownIds = new Set(units.map(({ ownId }) => ownId));
    if (units.length < 2 || ownIds.size < units.length) continue;
    const lessons = units
      .map(({ auName, blockName }) => `"${auName}" in block "${blockName}"`)
      .join(' and ');
    throw new Error(
      `The course cannot be built with the courseName "${courseName}". It replaces the name of every block, so the lessons ${lessons} would have the same cmi5 id, "${id}". ` +
        'Give one of them another name, best one that learners have not taken yet, or build the course without a courseName. ' +
        'Without it, the ids have the names of the blocks, so learners do not keep the credit of a package with this courseName.',
    );
  }
}

/**
 * Puts the kept ids under the block name of the override, so that a renamed lesson
 * has the id of the package that was built with this name before. If another lesson
 * has the same id there, the renamed one gets the id from its name.
 */
function moveKeptIds(course: CourseData): CourseData {
  const updateLessons = (
    { blocks, ...rest }: CourseData,
    update: (au: CourseAU, blockName: string) => CourseAU,
  ): CourseData => ({
    ...rest,
    blocks: blocks.map((block) => ({
      ...block,
      aus: block.aus.map((au) => update(au, block.blockName)),
    })),
  });

  let next = updateLessons(course, (au, blockName) => {
    if (au.keptId === undefined) return au;
    const blockPart = generateBlockId({ courseId: '', blockName }).slice(1);
    return { ...au, keptId: `${blockPart}/${au.keptId.split('/')[1]}` };
  });

  // The id from a name can be the kept id of a third lesson, so this repeats.
  for (;;) {
    const shared = new Set(
      findCmi5IdCollisions(next)
        .filter(({ kind }) => kind === 'unit')
        .map(({ id }) => id),
    );
    let hasChanged = false;
    next = updateLessons(next, (au, blockName) => {
      const blockId = generateBlockId({ courseId: next.courseId, blockName });
      if (
        au.keptId === undefined ||
        !shared.has(getLessonId({ blockId, au }))
      ) {
        return au;
      }
      hasChanged = true;
      console.warn(
        `The lesson "${au.auName}" cannot use its keptId line with the courseName "${blockName}", because another lesson has the same id there. ` +
          'It gets the id from its name, so learners start it without their credit. ' +
          'The other lesson can show the credit that they earned in it.',
      );
      const { keptId: _keptId, ...rest } = au;
      return rest;
    });
    if (!hasChanged) return next;
  }
}

// These are the formats that the color helpers of the player can read. Any other
// text makes them throw, and the learner sees an empty page.
const NUMBER = String.raw`\s*[-+]?\d*\.?\d+\s*`;
const HUE = String.raw`\s*[-+]?\d*\.?\d+(?:deg)?\s*`;
const PERCENT = String.raw`\s*\d*\.?\d+%\s*`;
const COLOR_PATTERN = new RegExp(
  [
    '^#(?:[\\da-fA-F]{3,4}|[\\da-fA-F]{6}|[\\da-fA-F]{8})$',
    `^rgba?\\(${NUMBER},${NUMBER},${NUMBER}(?:,${NUMBER})?\\)$`,
    `^hsla?\\(${HUE},${PERCENT},${PERCENT}(?:,${NUMBER})?\\)$`,
    '^color\\((?:srgb|display-p3|a98-rgb|prophoto-rgb|rec-2020)(?: [-+]?\\d*\\.?\\d+){3}(?: /\\d*\\.?\\d+)?\\)$',
  ].join('|'),
);

const ColorSchema = z
  .string()
  .regex(
    COLOR_PATTERN,
    'Invalid color: use #rgb, #rrggbb, rgb(), rgba(), hsl(), hsla() or color()',
  );
const ColorGroupSchema = z.record(z.string(), ColorSchema).optional();
const OpacitySchema = z.number().optional();

// Only the palette entries that the player's own themes have are checked.
const ThemeModeSchema = z
  .looseObject({
    palette: z
      .looseObject({
        primary: ColorGroupSchema,
        secondary: ColorGroupSchema,
        info: ColorGroupSchema,
        success: ColorGroupSchema,
        warning: ColorGroupSchema,
        error: ColorGroupSchema,
        text: ColorGroupSchema,
        background: ColorGroupSchema,
        common: ColorGroupSchema,
        grey: ColorGroupSchema,
        action: z
          .object({
            hoverOpacity: OpacitySchema,
            selectedOpacity: OpacitySchema,
            disabledOpacity: OpacitySchema,
            focusOpacity: OpacitySchema,
            activatedOpacity: OpacitySchema,
          })
          .catchall(ColorSchema)
          .optional(),
        divider: ColorSchema.optional(),
      })
      .optional(),
  })
  .nullish();

// YAML reads an unquoted id such as 1234 as a number, so any single value is
// accepted as text.
const TextSchema = z
  .union([z.string(), z.number(), z.boolean()], {
    error: ({ input }) =>
      `Invalid input: expected text, received ${Array.isArray(input) ? 'array' : typeof input}`,
  })
  .nullish();

const CourseMetaSchema = z.object({
  courseName: TextSchema,
  courseBaseId: TextSchema,
  courseDescription: TextSchema,
  courseTheme: ThemeSchema.extend({
    light: ThemeModeSchema,
    dark: ThemeModeSchema,
  }).nullish(),
});

const NUMBER_TAGS = ['tag:yaml.org,2002:int', 'tag:yaml.org,2002:float'];

// A number that was read from a file is written with the text it had there. The
// library would write 0012 as 12 and drop the last digits of a long number.
function keepNumberText(tags: Tags): Tags {
  return tags.map((tag) => {
    if (typeof tag === 'string' || tag.collection) return tag;
    const { stringify } = tag;
    if (!stringify || !NUMBER_TAGS.includes(tag.tag)) return tag;
    const numberTag: ScalarTag = {
      ...tag,
      stringify: (item, ...rest) => item.source ?? stringify(item, ...rest),
    };
    return numberTag;
  });
}

/**
 * Puts the course level overrides into the text of an RC5.yaml file. Every other
 * value, unknown key and comment is kept, but the YAML can be laid out anew.
 */
export function overrideCourseFile(courseFile: string, o: CourseMeta): string {
  const metadata = CourseMetaSchema.safeParse(o);
  if (!metadata.success) {
    throw new Error(
      `The course metadata is not valid:\n${formatZodError(metadata.error).summary}`,
    );
  }

  const overrides = Object.entries({
    courseTitle: o.courseName,
    courseId: o.courseBaseId,
    courseDescription: o.courseDescription,
    courseTheme: o.courseTheme,
  }).filter(([, value]) => value !== undefined && value !== null);
  if (overrides.length === 0) return courseFile;

  const document = YAML.parseDocument(courseFile, {
    customTags: keepNumberText,
  });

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
    // The player accepts only text for the values that are not a theme.
    const node = document.createNode(
      typeof value === 'object' ? value : String(value),
      { aliasDuplicateObjects: false },
    );
    // The player reads this file with another YAML library, which takes a plain
    // 2026_12 or 0o1_0 for a number, so all text is put in quotes.
    YAML.visit(node, {
      Scalar: (position, scalar) => {
        if (position !== 'key' && typeof scalar.value === 'string') {
          scalar.type = 'QUOTE_DOUBLE';
        }
      },
    });

    const previous = document.get(key, true);
    if (YAML.isNode(previous)) {
      node.comment = previous.comment;
      node.commentBefore = previous.commentBefore;
    }
    document.set(key, node);
  }
  return document.toString({ lineWidth: 0 });
}

function makeScenarioSlide(args: {
  uuid?: string;
  name?: string;
  promptClassId?: boolean;
}): SlideType {
  const payload = {
    uuid: args.uuid ?? '',
    name: args.name ?? '',
    // The value comes from a file, and a slide with any other type is not valid.
    promptClass: args.promptClassId === true,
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
