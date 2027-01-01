import { expect, it } from 'vitest';
import {
  acceptsAnyAttempt,
  activityCheckFailed,
  blocksCompletion,
  countProgressSteps,
  createLessonProgress,
  getFirstIncompleteSlideIndex,
  hasSlideActivities,
  hasUnresolvedActivities,
  isActivityDataMissing,
  isAUCompletedByMoveOn,
  isAUPassedByMoveOn,
  lessonProgressPercentage,
  omittedActivityIds,
  slideOutcome,
  summarizeSlideActivities,
  withoutUnshownDefaults,
} from './lessonProgress';

function lesson(content: string, unreadableSlides?: Set<number>) {
  return createLessonProgress(
    {
      auJson: {
        auName: 'Lakes',
        dirPath: 'lakes',
        moveOn: 'Passed',
        slides: [
          { filepath: 'lake.md', slideTitle: 'Lake', content },
          { filepath: 'end.md', slideTitle: 'End', content: 'End' },
        ],
      },
      unreadableSlides,
    },
    '2024-01-01T00:00:00Z',
  );
}

it('resumes at the next slide after a reader stays on the first one', () => {
  const unit = lesson('Welcome');
  const slide = unit.progress.slideStatus['lake.md'];
  slide.viewed = true;
  expect(slideOutcome(unit, 'lake.md')?.passed).toBe(false);
  slide.dwellCompleted = true;
  Object.assign(slide, slideOutcome(unit, 'lake.md'));
  expect(getFirstIncompleteSlideIndex(unit)).toBe(1);
  expect(lessonProgressPercentage(unit)).toBe(50);
  expect(lessonProgressPercentage(unit, 75)).toBe(75);
  expect(lessonProgressPercentage(unit, 0, () => true)).toBe(100);
  expect(isAUCompletedByMoveOn(unit)).toBe(false);
  Object.assign(unit.progress.slideStatus['end.md'], {
    passed: true,
    completed: true,
  });
  expect(isAUCompletedByMoveOn(unit)).toBe(true);
  expect(isAUPassedByMoveOn(unit)).toBe(true);
});

it('preserves an earlier pass when a slide cannot be checked, without awarding a new one', () => {
  const unit = lesson('', new Set([0]));
  const id = 'lake.md';
  const activities = unit.slideActivitiesMeta[id];
  expect(activityCheckFailed(unit, id)).toBe(true);
  expect(hasUnresolvedActivities(activities)).toBe(true);
  expect(blocksCompletion(unit, id)).toBe(true);
  const slide = unit.progress.slideStatus[id];
  Object.assign(slide, { viewed: true, scrolledToBottom: true });
  expect(slideOutcome(unit, id)?.passed).toBe(false);
  slide.passed = true;
  expect(summarizeSlideActivities(unit, id, activities).passed).toBe(true);
  expect(blocksCompletion(unit, id)).toBe(false);
});

it('counts a playable flag until the block that contains it cannot be shown', () => {
  const data = {
    cmi5QuizId: 'lake',
    title: 'Lake',
    completionRequired: 'attempted',
    questions: [
      {
        question: 'Name a lake',
        cmi5QuestionId: 'q1',
        type: 'freeResponse',
        typeAttributes: { correctAnswer: 'Como', grading: 'exact' },
      },
    ],
  };
  expect(isActivityDataMissing('ctf', { questions: [] })).toBe(true);
  expect(isActivityDataMissing('ctf', data)).toBe(false);
  const block = ':::ctf\n```json\n' + JSON.stringify(data) + '\n```\n:::';
  const unit = lesson(block);
  const id = 'lake.md';
  expect(hasSlideActivities(unit, id)).toBe(true);
  expect(acceptsAnyAttempt(unit.slideActivitiesMeta[id].lake)).toBe(true);
  expect(
    countProgressSteps(unit.courseStructure.slides, unit.slideActivitiesMeta),
  ).toEqual({ total: 3, done: 0 });
  expect(blocksCompletion(unit, id, block)).toBe(true);
  const visible = withoutUnshownDefaults(unit, id, block);
  expect(omittedActivityIds(visible.slideActivitiesMeta[id])).toEqual(
    new Set(['lake']),
  );
  expect(visible.progress.totalProgressSteps).toBe(2);
  expect(blocksCompletion(visible, id)).toBe(false);
  expect(hasSlideActivities(unit, id)).toBe(true);
});
