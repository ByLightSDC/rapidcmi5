import {
  createLessonProgress,
  isAUCompletedByMoveOn,
  isAUPassedByMoveOn,
  lessonProgressPercentage,
  slideOutcome,
  hasSlideActivities,
  getActivityStatusKey,
  calculateActivityScore,
  evaluateAttempt,
  keepEarnedPass,
  withoutUnshownDefaults,
  averageScore,
  SlideActivityType,
  getActivityTypeFromDisplayName,
  type ActivityScore,
  type CourseAU,
  type CourseAUProgress,
  type CourseData,
  type SlideStatus,
  type QuizState,
  type CTFState,
  type CTFStateKey,
} from '@rapid-cmi5/cmi5-build-common';
import type { ReaderSession } from '@rapid-cmi5/ui';
import {
  buildActivityToast,
  buildUnitResult,
  getActivityTitle,
  queueProgressToast,
  setUnitResult,
} from '@rapid-cmi5/ui/results';
import type { Dispatch } from '@reduxjs/toolkit';

export type Place = { block: number; lesson: number; slide: number };
export function previewLessons(
  course: CourseData,
  place: Place,
  text?: string,
) {
  return course.blocks.flatMap(({ aus }, block) =>
    aus.map((au, lesson) => {
      const current = block === place.block && lesson === place.lesson;
      const slides = au.slides.map((slide, index) =>
        current && index === place.slide && text !== undefined
          ? { ...slide, content: text }
          : slide,
      );
      return {
        block,
        lesson,
        au: { ...au, slides },
        start: current ? place.slide : 0,
        current,
      };
    }),
  );
}

const answerKey = (state: QuizState | CTFStateKey) =>
  JSON.stringify([
    state.slideNumber,
    'quizId' in state ? 'quiz' : 'ctf',
    'quizId' in state ? state.quizId : state.ctfId,
  ]);

const outcome = ({ progress }: CourseAUProgress) => ({
  completed: progress.auCompleted,
  passed: progress.auPassed,
});

/**
 * A visit owns the answers and credit of one lesson until the author closes Preview.
 * The results go to the store of Preview, which shows them as the player does.
 */
export function visitLesson(lesson: CourseAU, show: Dispatch) {
  const answers = new Map<string, QuizState | CTFState>();
  const listeners = new Set<() => void>();
  let unit = createLessonProgress({ auJson: lesson }, new Date().toISOString());
  let open: number | undefined;
  const publish = (next: CourseAUProgress) => {
    unit = next;
    for (const listener of listeners) listener();
  };
  const mark = (
    index: number,
    change: Partial<SlideStatus>,
    attempt?: ActivityScore,
  ) => {
    const slide = unit.courseStructure.slides[index];
    if (!slide) return;
    const { slideGuid } = slide;
    const { progress } = unit;
    const status = { ...progress.slideStatus[slideGuid], ...change };
    const next = {
      ...unit,
      progress: {
        ...progress,
        slideStatus: { ...progress.slideStatus, [slideGuid]: status },
      },
    };
    if (attempt && 'cmi5QuizId' in attempt.activityContent) {
      const id = attempt.activityContent.cmi5QuizId;
      const type = getActivityTypeFromDisplayName(attempt.activityType);
      if (
        !id ||
        (type !== SlideActivityType.QUIZ &&
          type !== SlideActivityType.CTF &&
          type !== SlideActivityType.CODE_RUNNER)
      )
        return;
      const { score, passingScore } = calculateActivityScore(attempt, type);
      const metadata = unit.slideActivitiesMeta[slideGuid]?.[id];
      const required = metadata?.completionRequired;
      const { passed, meetsCriteria } = evaluateAttempt(
        type,
        required,
        score,
        passingScore,
        metadata?.questions,
      );
      const now = new Date().toISOString();
      const credit = keepEarnedPass(unit, id, {
        type,
        slideIndex: index,
        slideGuid,
        completed: true,
        metadata: { originalData: attempt },
        score,
        completedAt: now,
        passed,
        meetsCriteria,
        ...(passed && { passedAt: now }),
      });
      const activityKey = getActivityStatusKey(slideGuid, id);
      next.progress.activityStatus = {
        ...progress.activityStatus,
        [activityKey]: credit,
      };
      // A result can arrive after the author has moved on. The player says nothing
      // about an activity whose requirements it could not read.
      if (metadata && index === open)
        show(
          queueProgressToast({
            activityKey,
            ...buildActivityToast({
              activityTypeLabel: attempt.activityType,
              activityTitle: getActivityTitle(
                attempt.activityContent,
                attempt.activityType,
              ),
              result: { passed, score },
              isPassKept: credit.passed,
              metadata,
            }),
          }),
        );
    }
    Object.assign(status, slideOutcome(next, slideGuid));
    next.progress.auProgress = lessonProgressPercentage(
      next,
      progress.auProgress,
    );
    next.progress.auCompleted = isAUCompletedByMoveOn(next);
    next.progress.auPassed = isAUPassedByMoveOn(next);
    const result = buildUnitResult({
      previous: outcome(unit),
      current: outcome(next),
      courseAUProgress: next,
      averageScores: averageScore(next),
    });
    publish(next);
    if (result) show(setUnitResult(result));
  };
  const engage: ReaderSession['engage'] = (index, event) => {
    const slide = unit.courseStructure.slides[index];
    if (!slide || hasSlideActivities(unit, slide.slideGuid)) return;
    mark(
      index,
      event === 'scroll_complete'
        ? { scrolledToBottom: true }
        : { dwellCompleted: true },
    );
  };
  const omitUnavailable: ReaderSession['omitUnavailable'] = (slide, part) => {
    if (unit.courseStructure.slides[slide.slideIndex] !== slide) return;
    const next = withoutUnshownDefaults(unit, slide.slideGuid, part);
    if (next !== unit) publish(next);
  };
  const getActivityCache: ReaderSession['getActivityCache'] = async (
    _,
    state,
  ) => (state ? (answers.get(answerKey(state)) ?? null) : null);
  const setActivityCache: ReaderSession['setActivityCache'] = (_, state) => {
    if (!state || typeof state === 'string') return;
    const key = answerKey(state);
    const previous = answers.get(key);
    answers.set(
      key,
      previous && 'quizId' in previous && 'quizId' in state
        ? { ...previous, ...state }
        : state,
    );
  };
  return {
    get: () => unit,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    view: (index: number) => {
      open = index;
      mark(index, { viewed: true });
    },
    submit: (index: number, attempt: ActivityScore) =>
      mark(index, { viewed: true }, attempt),
    engage,
    omitUnavailable,
    getActivityCache,
    setActivityCache,
  };
}
