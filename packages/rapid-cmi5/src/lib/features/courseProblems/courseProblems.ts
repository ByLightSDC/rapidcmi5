import {
  countPicturesWithoutText,
  CourseData,
  getStoredActivities,
} from '@rapid-cmi5/cmi5-build-common';
import type { QuestionPlace } from '../../state/dialogs/CourseBuilderTypes';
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

/** One point of the export list, with the place that it is about. */
export type CourseProblem = {
  message: string;
  /** The name of the lesson. Only a missing file has none, and names itself. */
  lesson?: string;
  /** The slide, with its file if the editor can open it. */
  slide?: { title: string; filepath?: string };
  /** What on the slide needs attention, such as one question. */
  part?: string;
  cursor?: QuestionPlace;
};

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

const checkSlide = (
  content: string,
  report: (message: string, part?: string, cursor?: QuestionPlace) => void,
) => {
  let questions = 0;
  let cards = 0;
  const unreadable = (name: keyof typeof activityNames) => {
    report(`Could not read the ${activityNames[name]}.`);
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
      if (message) report(`${label}${message}.`, activityNames[name]);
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
    const card = cards++;
    if (data.passingScore !== undefined)
      checkField(passingScore, data.passingScore, 'Passing %: ');
    if (!Array.isArray(data.questions)) {
      unreadable(name);
      continue;
    }
    if (!data.questions.length) report(`${NO_QUESTIONS}.`, activityNames[name]);
    const label = (index: number) =>
      `${name === 'ctf' ? 'CTF ' : ''}question ${index + 1}`;
    let cardQuestions = 0;
    data.questions.forEach((question: unknown, row: number) => {
      const index = cardQuestions;
      if (isRecord(question)) cardQuestions++;
      if (!isStoredQuestion(question)) {
        report(`Could not read ${label(row)}.`);
        return;
      }
      for (const message of getAnswerProblems(question, name === 'ctf')) {
        report(`${message}.`, label(index), { card, question: index });
      }
    });
    questions += cardQuestions;
  }
  return {
    questions,
    labs: countLabNames(activities.map(({ name }) => name)),
  };
};

/**
 * Reports missing files, unreadable slides and activities, and problems with
 * answers or labs before export. A long course is read in parts so that the
 * page stays usable. Pictures without text come apart, because only the author
 * knows whether that is right.
 */
export async function inspectCourse(
  { blocks }: CourseData,
  signal?: AbortSignal,
  missingFiles: readonly string[] = [],
) {
  let questions = 0;
  let labLessons = 0;
  // A lesson that cannot be completed must not be lost at the end of the list.
  const lessonProblems: CourseProblem[] = [];
  const problems = missingFiles.map((message): CourseProblem => ({ message }));
  const pictures: CourseProblem[] = [];
  let pause = performance.now() + MAX_BUSY_TIME;
  for (const lesson of blocks.flatMap(({ aus }) => aus)) {
    const labs: LabCount[] = [];
    for (const { slideTitle, content, filepath } of lesson.slides) {
      const place = {
        lesson: lesson.auName,
        slide: { title: slideTitle, filepath },
      };
      if (content === undefined) {
        // The reader already names every missing file, including slides with fallback text.
        if (!missingFiles.length)
          problems.push({
            lesson: lesson.auName,
            slide: { title: slideTitle },
            message: 'The slide file is missing.',
          });
        continue;
      }
      if (typeof content !== 'string') {
        problems.push({ ...place, message: 'Could not read this slide.' });
        continue;
      }
      if (performance.now() > pause) {
        await new Promise((resolve) => setTimeout(resolve));
        if (signal?.aborted) return;
        pause = performance.now() + MAX_BUSY_TIME;
      }
      const missingText = countPicturesWithoutText(content);
      if (missingText)
        pictures.push({
          ...place,
          message:
            missingText === 1 ? '1 picture.' : `${missingText} pictures.`,
        });
      if (!content.includes(':::')) continue;
      try {
        const slide = checkSlide(content, (message, part, cursor) =>
          problems.push({ ...place, part, message, cursor }),
        );
        questions += slide.questions;
        labs.push(slide.labs);
      } catch {
        problems.push({ ...place, message: 'Could not read this slide.' });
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
      lessonProblems.push({ lesson: lesson.auName, message: labProblem });
  }
  return {
    problems: [...lessonProblems, ...problems],
    pictures,
    questions,
    labLessons,
  };
}
