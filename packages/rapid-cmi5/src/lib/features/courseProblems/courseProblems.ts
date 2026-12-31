import { CourseData, getStoredActivities } from '@rapid-cmi5/cmi5-build-common';
import {
  classId,
  labUuid,
  passingScore,
  storedFieldError,
} from '../activityValidation';
import {
  getAnswerProblems,
  NO_QUESTIONS,
} from '../quiz/components/quizQuestionProblems';
import { isRecord, StoredQuestion } from '../quiz/components/quizQuestionRules';
import {
  addLabs,
  countLabNames,
  getLabProblem,
  isLessonRuleOn,
  LabCount,
  LESSON_BLOCKED_ERROR,
} from '../scenarios/labProblems';

/** The page answers the author again after this many milliseconds. */
const MAX_BUSY_TIME = 12;

const activityNames = {
  quiz: 'quiz',
  ctf: 'CTF',
  scenario: 'lab',
  consoles: 'team lab',
  codeRunner: 'Code Runner',
  download: 'file download',
};

const isStoredQuestion = (value: unknown): value is StoredQuestion =>
  isRecord(value) &&
  typeof value.type === 'string' &&
  isRecord(value.typeAttributes);

const checkSlide = (content: string, place: string) => {
  let questions = 0;
  const problems: string[] = [];
  const unreadable = (name: keyof typeof activityNames) => {
    problems.push(`${place}: Could not read the ${activityNames[name]}.`);
  };
  const activities = getStoredActivities(content, unreadable);
  for (const { name, data } of activities) {
    if (!isRecord(data)) {
      unreadable(name);
      continue;
    }
    const checkField = (
      schema: typeof labUuid | typeof passingScore,
      value: unknown,
      label = '',
    ) => {
      if (typeof value === 'object' && value !== null) {
        unreadable(name);
        return;
      }
      const message = storedFieldError(schema, value);
      if (message)
        problems.push(`${place}, ${activityNames[name]}: ${label}${message}.`);
    };
    if (name === 'scenario' || name === 'consoles') {
      if (
        data.uuid !== undefined &&
        (data.uuid ||
          name === 'consoles' ||
          data.promptClass ||
          data.name ||
          data.moveOnCriteria !== 'not-applicable')
      ) {
        checkField(labUuid, data.uuid);
      }
      if (name === 'scenario' && data.promptClass === true)
        checkField(classId, data.defaultClassId);
    }
    if (name !== 'quiz' && name !== 'ctf') continue;
    if (data.passingScore !== undefined)
      checkField(passingScore, data.passingScore, 'Passing %: ');
    if (!Array.isArray(data.questions)) {
      unreadable(name);
      continue;
    }
    if (!data.questions.length)
      problems.push(`${place}, ${activityNames[name]}: ${NO_QUESTIONS}.`);
    questions += data.questions.length;
    data.questions.forEach((question: unknown, index: number) => {
      const label = `${name === 'ctf' ? 'CTF ' : ''}question ${index + 1}`;
      if (!isStoredQuestion(question)) {
        problems.push(`${place}: Could not read ${label}.`);
        return;
      }
      for (const message of getAnswerProblems(question, name === 'ctf')) {
        problems.push(`${place}, ${label}: ${message}.`);
      }
    });
  }
  return {
    problems,
    questions,
    labs: countLabNames(activities.map(({ name }) => name)),
  };
};

/**
 * Reports missing files, unreadable slides and activities, and problems with
 * answers or labs before export. A long course is read in parts so that the
 * page stays usable.
 */
export async function inspectCourse(
  { blocks }: CourseData,
  signal?: AbortSignal,
  missingFiles: readonly string[] = [],
) {
  let questions = 0;
  let labLessons = 0;
  // A lesson that cannot be completed must not be lost at the end of the list.
  const lessonProblems: string[] = [];
  const problems: string[] = [...missingFiles];
  let pause = performance.now() + MAX_BUSY_TIME;
  for (const lesson of blocks.flatMap(({ aus }) => aus)) {
    const labs: LabCount[] = [];
    for (const { slideTitle, content } of lesson.slides) {
      const place = `Lesson "${lesson.auName}", slide "${slideTitle}"`;
      if (content === undefined) {
        // The reader already names every missing file, including slides with fallback text.
        if (!missingFiles.length)
          problems.push(`${place}: The slide file is missing.`);
        continue;
      }
      if (typeof content !== 'string') {
        problems.push(`${place}: Could not read this slide.`);
        continue;
      }
      if (!content.includes(':::')) continue;
      if (performance.now() > pause) {
        await new Promise((resolve) => setTimeout(resolve));
        if (signal?.aborted) return;
        pause = performance.now() + MAX_BUSY_TIME;
      }
      try {
        const slide = checkSlide(content, place);
        questions += slide.questions;
        labs.push(slide.labs);
        problems.push(...slide.problems);
      } catch {
        problems.push(`${place}: Could not read this slide.`);
      }
    }
    const counts = addLabs(labs);
    if (counts.individual || counts.team) labLessons++;
    const blocking = isLessonRuleOn(lesson);
    let labProblem = getLabProblem(counts, blocking);
    // The player uses the individual settings first, even after the lab was removed.
    if (counts.team && !counts.individual) {
      let setupProblem: string | undefined;
      if (lesson.rangeosScenarioName || lesson.rangeosScenarioUUID) {
        setupProblem =
          'This lesson is set up for an individual lab. Move the team exercise to a separate lesson or remove the individual lab settings.';
      } else if (lesson.teamSSOEnabled === false) {
        setupProblem =
          'The team exercise needs team sign-on. Select the exercise again and save the lesson before exporting.';
      }
      if (setupProblem) {
        labProblem = blocking
          ? `${setupProblem} ${LESSON_BLOCKED_ERROR}`
          : setupProblem;
      }
    }
    if (labProblem)
      lessonProblems.push(`Lesson "${lesson.auName}": ${labProblem}`);
  }
  return { problems: [...lessonProblems, ...problems], questions, labLessons };
}
