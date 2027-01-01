import {
  SlideActivityType,
  averageScore,
  type CourseAUProgress,
} from '@rapid-cmi5/cmi5-build-common';

import {
  buildActivityToast,
  buildUnitResult,
  getActivityTitle,
} from './notifications';

const score = (raw: number) => ({ raw, min: 0, max: 100, scaled: raw / 100 });

const gradedMeta = {
  type: SlideActivityType.QUIZ,
  completionRequired: 'passed',
  passingScore: 80,
};

const attemptedMeta = {
  type: SlideActivityType.CTF,
  completionRequired: 'attempted',
};

describe('getActivityTitle', () => {
  it('prefers the activity title', () => {
    expect(getActivityTitle({ title: 'Filter Syntax' }, 'Quiz')).toBe(
      'Filter Syntax',
    );
  });

  it('falls back to the display name when the content is untitled', () => {
    expect(getActivityTitle({}, 'Capture The Flag')).toBe('Capture The Flag');
  });

  it('tolerates missing content', () => {
    expect(getActivityTitle(undefined, 'Quiz')).toBe('Quiz');
  });
});

describe('buildActivityToast', () => {
  it.each([80, 92])(
    'states the score and threshold separately at %i percent',
    (raw) => {
      const toast = buildActivityToast({
        activityTypeLabel: 'Quiz',
        activityTitle: 'Practice',
        result: { passed: true, score: score(raw) },
        metadata: gradedMeta,
      });

      expect(toast.message).toBe(
        `Quiz passed\nPractice - you scored ${raw}%. You needed 80%.`,
      );
    },
  );

  it('names no pass mark when every answer is accepted', () => {
    const toast = buildActivityToast({
      activityTypeLabel: 'Quiz',
      activityTitle: 'Practice',
      result: { passed: true, score: score(100) },
      metadata: {
        ...gradedMeta,
        questions: [{ typeAttributes: { grading: 'none' } }],
      },
    });

    expect(toast.message).not.toContain('80%');
  });

  it('reports a pass with both scores when passing is required', () => {
    const toast = buildActivityToast({
      activityTypeLabel: 'Quiz',
      activityTitle: 'Protocol Fundamentals',
      result: { passed: true, score: score(92) },
      metadata: gradedMeta,
    });

    expect(toast.severity).toBe('success');
    expect(toast.message).toContain('Quiz passed');
    expect(toast.message).toContain('92%');
    expect(toast.message).toContain('80%');
  });

  it('puts the headline on its own line for pre-line rendering', () => {
    const toast = buildActivityToast({
      activityTypeLabel: 'Quiz',
      activityTitle: 'Protocol Fundamentals',
      result: { passed: true, score: score(92) },
      metadata: gradedMeta,
    });

    const [headline, ...rest] = toast.message.split('\n');
    expect(headline).toBe('Quiz passed');
    expect(rest).toHaveLength(1);
  });

  it('says that an earlier pass still counts after a lower retake', () => {
    const toast = buildActivityToast({
      activityTypeLabel: 'Quiz',
      activityTitle: 'Filter Syntax',
      result: { passed: false, score: score(60) },
      isPassKept: true,
      metadata: gradedMeta,
    });

    expect(toast.severity).toBe('info');
    expect(toast.message).toBe(
      'Your earlier pass still counts\nFilter Syntax - you scored 60% this time.',
    );
  });

  it('reports a failure as retryable rather than final', () => {
    const toast = buildActivityToast({
      activityTypeLabel: 'Quiz',
      activityTitle: 'Filter Syntax',
      result: { passed: false, score: score(60) },
      metadata: gradedMeta,
    });

    expect(toast.severity).toBe('warning');
    expect(toast.message).toContain('Not passed yet');
    expect(toast.message).toContain('60%');
    expect(toast.message).toContain('try again');
  });

  it('does not claim a pass for an activity that only had to be attempted', () => {
    const toast = buildActivityToast({
      activityTypeLabel: 'Capture The Flag',
      activityTitle: 'Capture the Handshake',
      result: { passed: false, score: score(100) },
      metadata: attemptedMeta,
    });

    expect(toast.severity).toBe('info');
    expect(toast.message).toContain('Capture The Flag complete');
    expect(toast.message).not.toContain('passed');
  });

  it('omits score wording when the activity produced no score', () => {
    const toast = buildActivityToast({
      activityTypeLabel: 'Scenario',
      activityTitle: 'Isolate the beacon',
      result: { passed: true },
      metadata: {
        type: SlideActivityType.SCENARIO,
        completionRequired: 'passed',
      },
    });

    expect(toast.severity).toBe('success');
    expect(toast.message).not.toContain('%');
  });
});

function progressFixture(): CourseAUProgress {
  return {
    courseStructure: {
      auId: 'au-1',
      auTitle: 'Network Traffic Analysis',
      totalSlides: 2,
      moveOn: 'Passed',
      slides: [
        {
          slideIndex: 0,
          slideGuid: 'a.md',
          slideTitle: 'Protocol Fundamentals',
        },
        { slideIndex: 1, slideGuid: 'b.md', slideTitle: 'Filter Syntax' },
      ],
    },
    slideActivitiesMeta: {},
    progress: {
      auProgress: 100,
      auCompleted: true,
      auPassed: true,
      totalProgressSteps: 4,
      slideStatus: {},
      activityStatus: {
        'b::two': {
          type: SlideActivityType.QUIZ,
          slideIndex: 1,
          slideGuid: 'b.md',
          completed: true,
          passed: true,
          score: score(84),
        },
        'a::one': {
          type: SlideActivityType.QUIZ,
          slideIndex: 0,
          slideGuid: 'a.md',
          completed: true,
          passed: true,
          score: score(92),
        },
        'c::three': {
          type: SlideActivityType.SCENARIO,
          slideIndex: 1,
          slideGuid: 'b.md',
          completed: false,
          passed: false,
        },
      },
    },
    lastUpdated: '2026-09-27T00:00:00.000Z',
    version: '1.0.0',
  };
}

describe('buildUnitResult', () => {
  it('ignores stored full marks for a survey without changing the record', () => {
    const unit = progressFixture();
    unit.slideActivitiesMeta['a.md'] = {
      one: {
        ...gradedMeta,
        questions: [{ typeAttributes: { grading: 'none' } }],
      },
    };
    const statuses = unit.progress.activityStatus;
    statuses['a.md::one'] = { ...statuses['a::one'], score: score(100) };
    delete statuses['a::one'];
    expect(averageScore(unit)?.raw).toBe(84);
    expect(statuses['a.md::one'].score?.raw).toBe(100);
  });
  it('builds a passed result on the transition into passed', () => {
    const result = buildUnitResult({
      previous: { completed: false, passed: false },
      current: { completed: true, passed: true },
      courseAUProgress: progressFixture(),
      averageScores: score(88),
    });

    expect(result).not.toBeNull();
    expect(result?.outcome).toBe('passed');
    expect(result?.auTitle).toBe('Network Traffic Analysis');
    expect(result?.gradePercent).toBe(88);
    expect(result?.scoredActivityCount).toBe(2);
  });

  it('lists only completed activities, ordered by slide', () => {
    const result = buildUnitResult({
      previous: { completed: false, passed: false },
      current: { completed: true, passed: true },
      courseAUProgress: progressFixture(),
      averageScores: score(88),
    });

    expect(result?.activities).toEqual([
      {
        id: 'a::one',
        title: 'Protocol Fundamentals',
        slideLabel: 'Slide 1',
        scoreLabel: '92%',
      },
      {
        id: 'b::two',
        title: 'Filter Syntax',
        slideLabel: 'Slide 2',
        scoreLabel: '84%',
      },
    ]);
  });

  it('marks a completed-but-not-passed AU as complete rather than passed', () => {
    const result = buildUnitResult({
      previous: { completed: false, passed: false },
      current: { completed: true, passed: false },
      courseAUProgress: progressFixture(),
      averageScores: null,
    });

    expect(result?.outcome).toBe('completed');
    expect(result?.gradePercent).toBeUndefined();
  });

  it('describes a NotApplicable result as completed', () => {
    const progress = progressFixture();
    progress.courseStructure.moveOn = 'NotApplicable';

    const result = buildUnitResult({
      previous: { completed: false, passed: false },
      current: { completed: true, passed: true },
      courseAUProgress: progress,
      averageScores: score(88),
    });

    expect(result?.outcome).toBe('completed');
  });

  it('counts only scored activities in the grade summary', () => {
    const progress = progressFixture();
    progress.progress.activityStatus['b::unscored'] = {
      type: SlideActivityType.SCENARIO,
      slideIndex: 1,
      slideGuid: 'b.md',
      completed: true,
      passed: true,
    };

    const result = buildUnitResult({
      previous: { completed: false, passed: false },
      current: { completed: true, passed: true },
      courseAUProgress: progress,
      averageScores: score(88),
    });

    expect(result?.activities).toHaveLength(3);
    expect(result?.scoredActivityCount).toBe(2);
    expect(result?.activities.map(({ id }) => id)).toContain('b::unscored');
  });

  it('returns null when a resumed AU was already passed', () => {
    expect(
      buildUnitResult({
        previous: { completed: true, passed: true },
        current: { completed: true, passed: true },
        courseAUProgress: progressFixture(),
        averageScores: score(88),
      }),
    ).toBeNull();
  });

  it('returns null when only numeric progress moved', () => {
    expect(
      buildUnitResult({
        previous: { completed: false, passed: false },
        current: { completed: false, passed: false },
        courseAUProgress: progressFixture(),
        averageScores: null,
      }),
    ).toBeNull();
  });
});
