import { CourseData, getStoredActivities } from '@rapid-cmi5/cmi5-build-common';
import { getAnswerProblems } from '../quiz/components/quizQuestionProblems';
import { isRecord, StoredQuestion } from '../quiz/components/quizQuestionRules';
import {
  addLabs,
  countLabNames,
  getLabProblem,
  isLessonRuleOn,
  isMissingClassId,
  LabCount,
  LESSON_BLOCKED_ERROR,
  NO_CLASS_ID_ERROR,
} from '../scenarios/labProblems';

/** The page answers the author again after this many milliseconds. */
const MAX_BUSY_TIME = 12;

const isStoredQuestion = (value: unknown): value is StoredQuestion =>
  isRecord(value);

const checkSlide = (
  content: string,
): { problems: string[]; labs: LabCount } => {
  const activities = getStoredActivities(content);
  const problems = activities.flatMap(({ name, data }) => {
    if (!isRecord(data)) return [];
    if (name === 'scenario') {
      return isMissingClassId(data) ? [`lab: ${NO_CLASS_ID_ERROR}.`] : [];
    }
    if (name !== 'quiz' || !Array.isArray(data.questions)) return [];
    return data.questions.flatMap((question: unknown, index) =>
      isStoredQuestion(question)
        ? getAnswerProblems(question).map(
            (message) => `question ${index + 1}: ${message}.`,
          )
        : [],
    );
  });
  return { problems, labs: countLabNames(activities.map(({ name }) => name)) };
};

/**
 * Lists what an author should check in a course before an export. It only
 * reads, and says nothing about a slide that it cannot read. A long course is
 * read in parts, so that the page stays usable.
 */
export async function findCourseProblems(
  { blocks }: CourseData,
  signal?: AbortSignal,
): Promise<string[]> {
  // A lesson that cannot be completed must not be lost at the end of the list.
  const lessonProblems: string[] = [];
  const problems: string[] = [];
  let pause = performance.now() + MAX_BUSY_TIME;
  for (const lesson of blocks.flatMap(({ aus }) => aus)) {
    const labs: LabCount[] = [];
    for (const { slideTitle, content } of lesson.slides) {
      // Most slides have no such activity, so their text is not parsed.
      if (
        typeof content !== 'string' ||
        !/:::(?:quiz|scenario|consoles)/.test(content)
      ) {
        continue;
      }
      if (performance.now() > pause) {
        await new Promise((resolve) => setTimeout(resolve));
        if (signal?.aborted) return [];
        pause = performance.now() + MAX_BUSY_TIME;
      }
      try {
        const slide = checkSlide(content);
        labs.push(slide.labs);
        problems.push(
          ...slide.problems.map(
            (problem) =>
              `Lesson "${lesson.auName}", slide "${slideTitle}", ${problem}`,
          ),
        );
      } catch {
        // The export and the editor report a slide that cannot be read.
      }
    }
    const counts = addLabs(labs);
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
  return [...lessonProblems, ...problems];
}
