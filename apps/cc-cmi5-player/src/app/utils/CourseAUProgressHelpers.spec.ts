import {
  calculateProgressPercentage,
  getCourseAUProgressFromLRS,
  getFirstIncompleteSlideIndex,
  getSlideChangedStatus,
  initializeCourseAUProgress,
  isAUCompletedByMoveOn,
  isAUPassed,
  markStoredProgressApplied,
  saveCourseAUProgressToLRS,
  updateSlideStatus,
} from './CourseAUProgressHelpers';
import {
  lessonProgressPercentage,
  isAUPassedByMoveOn,
  slideOutcome,
  getActivityStatusKey,
} from '@rapid-cmi5/cmi5-build-common';
import { logger } from '../debug';
import { cmi5Instance } from '../session/cmi5';
import {
  sendSlideCompletedVerb,
  sendSlidePassingVerb,
} from './LmsStatementManager';

jest.mock('@rapid-cmi5/cmi5-build-common', () => ({
  ...jest.requireActual('@rapid-cmi5/cmi5-build-common'),
  getValidDirectiveMap: (content: string) => {
    const directives = {
      quiz: [] as any[],
      ctf: [] as any[],
      codeRunner: [] as any[],
      scenario: [] as any[],
      consoles: [] as any[],
      download: [] as any[],
    };
    const pattern =
      /:::(quiz|ctf|codeRunner|scenario|consoles)(?:\{[^}]*\})?\s*```json\s*({[\s\S]*?})\s*```\s*:::/g;
    let match: RegExpExecArray | null;

    while ((match = pattern.exec(content)) !== null) {
      directives[match[1] as keyof typeof directives].push(
        JSON.parse(match[2]),
      );
    }
    return directives;
  },
}));

jest.mock('../session/cmi5', () => ({
  cmi5Instance: {
    xapi: null,
    getLaunchParameters: jest.fn(() => ({
      actor: { objectType: 'Agent', mbox: 'mailto:test@example.com' },
      activityId: 'https://example.com/course',
    })),
  },
}));

jest.mock('../debug', () => ({
  logger: {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}));

// An empty store makes a save write the record that it is given.
jest.mock('../redux/store', () => ({
  store: { getState: () => ({ au: {} }) },
}));

jest.mock('./LmsStatementManager', () => ({
  sendSlideCompletedVerb: jest.fn().mockResolvedValue(undefined),
  sendSlidePassingVerb: jest.fn().mockResolvedValue(undefined),
}));

const quizSlide = (
  filepath: string,
  activityId = 'quiz',
  completionRequired = 'passed',
) => ({
  filepath,
  slideTitle: filepath,
  content: `:::quiz
\`\`\`json
${JSON.stringify({
  cmi5QuizId: activityId,
  completionRequired,
  passingScore: 80,
  questions: [],
})}
\`\`\`
:::`,
});

const courseWithDuplicateQuizIds = () =>
  ({
    auName: 'quiz-au',
    title: 'Quiz AU',
    moveOn: 'CompletedAndPassed',
    slides: [quizSlide('slides/01.md'), quizSlide('slides/02.md')],
  }) as any;

function finishQuiz(
  au: ReturnType<typeof initializeCourseAUProgress>,
  slideGuid: string,
  passed = true,
) {
  const key = getActivityStatusKey(slideGuid, 'quiz');
  Object.assign(au.progress.activityStatus[key], {
    completed: true,
    passed,
    meetsCriteria: true,
  });
  getSlideChangedStatus(au, slideGuid);
}

describe('CourseAUProgressHelpers', () => {
  // Saves are held back until a read has shown what the LRS holds.
  beforeAll(async () => {
    (cmi5Instance as any).xapi = {
      getState: jest.fn().mockRejectedValue({ response: { status: 404 } }),
    };
    await getCourseAUProgressFromLRS('https://example.com/course');
  });

  afterEach(() => {
    (cmi5Instance as any).xapi = null;
    jest.clearAllMocks();
  });

  it('uses the packaged lesson name when the title is missing', () => {
    const unit = initializeCourseAUProgress({
      auJson: { ...courseWithDuplicateQuizIds(), title: undefined },
    });
    expect(unit.courseStructure.auTitle).toBe('quiz-au');
  });

  it('creates independent statuses when different slides reuse an activity ID', () => {
    const progress = initializeCourseAUProgress({
      auJson: courseWithDuplicateQuizIds(),
    });
    const firstKey = getActivityStatusKey('slides/01.md', 'quiz');
    const secondKey = getActivityStatusKey('slides/02.md', 'quiz');

    expect(Object.keys(progress.progress.activityStatus)).toEqual([
      firstKey,
      secondKey,
    ]);
    expect(progress.progress.activityStatus[firstKey].slideIndex).toBe(0);
    expect(progress.progress.activityStatus[secondKey].slideIndex).toBe(1);
  });

  it('does not let a passed quiz satisfy another slide with the same ID', () => {
    const progress = initializeCourseAUProgress({
      auJson: courseWithDuplicateQuizIds(),
    });
    const firstKey = getActivityStatusKey('slides/01.md', 'quiz');

    progress.progress.activityStatus[firstKey] = {
      ...progress.progress.activityStatus[firstKey],
      completed: true,
      passed: true,
      meetsCriteria: true,
    };

    const firstChange = getSlideChangedStatus(progress, 'slides/01.md');
    const secondChange = getSlideChangedStatus(progress, 'slides/02.md');

    expect(firstChange).toMatchObject({
      isNowCompleted: true,
      isNowPassed: true,
    });
    expect(secondChange).toMatchObject({
      isNowCompleted: false,
      isNowPassed: false,
    });
  });

  it('keeps quiz credit separate even when the same file occurs twice', () => {
    const au = initializeCourseAUProgress({
      auJson: {
        ...courseWithDuplicateQuizIds(),
        slides: [quizSlide('same.md'), quizSlide('same.md')],
      },
    });
    const [first, second] = au.courseStructure.slides;
    expect(au.progress.totalProgressSteps).toBe(4);
    finishQuiz(au, first.slideGuid);
    expect(calculateProgressPercentage(au)).toBe(50);
    expect(isAUCompletedByMoveOn(au)).toBe(false);
    finishQuiz(au, second.slideGuid);
    expect(calculateProgressPercentage(au)).toBe(100);
    expect(isAUCompletedByMoveOn(au)).toBe(true);
  });

  it('credits a completed Code Runner even with a saved failed grade', () => {
    const au = initializeCourseAUProgress({
      auJson: {
        ...courseWithDuplicateQuizIds(),
        slides: [
          {
            filepath: 'runner.md',
            content:
              ':::codeRunner\n```json\n{"cmi5QuizId":"run","moveOnCriteria":"completed"}\n```\n:::',
          },
        ],
      },
    });
    const key = getActivityStatusKey('runner.md', 'run');
    Object.assign(au.progress.activityStatus[key], {
      completed: true,
      passed: false,
      meetsCriteria: false,
    });
    getSlideChangedStatus(au, 'runner.md');
    expect(isAUCompletedByMoveOn(au)).toBe(true);
    expect(isAUPassed(au)).toBe(true);
    expect(calculateProgressPercentage(au)).toBe(100);
  });

  it('counts slide and activity progress independently', () => {
    const progress = initializeCourseAUProgress({
      auJson: courseWithDuplicateQuizIds(),
    });
    const firstKey = getActivityStatusKey('slides/01.md', 'quiz');

    expect(progress.progress.totalProgressSteps).toBe(4);
    progress.progress.activityStatus[firstKey].meetsCriteria = true;
    expect(calculateProgressPercentage(progress)).toBe(25);
    progress.progress.slideStatus['slides/01.md'].passed = true;
    expect(calculateProgressPercentage(progress)).toBe(50);
    progress.progress.slideStatus['slides/02.md'].passed = true;
    expect(calculateProgressPercentage(progress)).toBe(75);
  });

  it.each(['completed', 'completed-and-passed', 'not-applicable'])(
    'reports half progress after the first of two %s quizzes',
    (requirement) => {
      const au = initializeCourseAUProgress({
        auJson: {
          ...courseWithDuplicateQuizIds(),
          slides: ['one', 'two'].map((id) =>
            quizSlide(id, 'quiz', requirement),
          ),
        },
      });

      finishQuiz(au, 'one');
      expect(calculateProgressPercentage(au)).toBe(50);
      expect(au.progress.totalProgressSteps).toBe(
        requirement === 'not-applicable' ? 2 : 4,
      );
      finishQuiz(au, 'two');
      expect(calculateProgressPercentage(au)).toBe(100);
    },
  );

  it('reserves credit for the unopened slide after a reading and a quiz', () => {
    const au = initializeCourseAUProgress({
      auJson: {
        ...courseWithDuplicateQuizIds(),
        slides: [
          { filepath: 'reading', content: '# Read' },
          quizSlide('test', 'quiz', 'completed'),
          { filepath: 'last', content: '# End' },
        ],
      },
    });
    const read = (id: string) => {
      Object.assign(au.progress.slideStatus[id], {
        viewed: true,
        dwellCompleted: true,
      });
      getSlideChangedStatus(au, id);
    };

    read('reading');
    finishQuiz(au, 'test', false);
    expect(calculateProgressPercentage(au)).toBe(75);
    expect(isAUCompletedByMoveOn(au)).toBe(false);
    read('last');
    expect(calculateProgressPercentage(au)).toBe(100);
    expect(isAUCompletedByMoveOn(au)).toBe(true);
  });

  it('counts each required item once despite retries and stale saved entries', () => {
    const au = initializeCourseAUProgress({
      auJson: courseWithDuplicateQuizIds(),
    });
    const { activityStatus, slideStatus } = au.progress;
    au.progress.totalProgressSteps = 2;
    au.progress.auProgress = 100;
    finishQuiz(au, 'slides/01.md');
    finishQuiz(au, 'slides/01.md');
    activityStatus.old =
      activityStatus[getActivityStatusKey('slides/01.md', 'quiz')];
    slideStatus.old = slideStatus['slides/01.md'];
    expect(calculateProgressPercentage(au)).toBe(50);

    finishQuiz(au, 'slides/02.md');
    expect(calculateProgressPercentage(au)).toBe(100);
  });

  it.each([50, 100])(
    'keeps %i percent earned in the session after a failed retry',
    (expected) => {
      const au = initializeCourseAUProgress({
        auJson: courseWithDuplicateQuizIds(),
      });
      finishQuiz(au, 'slides/01.md');
      if (expected === 100) finishQuiz(au, 'slides/02.md');
      const previous = calculateProgressPercentage(au);
      const key = getActivityStatusKey('slides/01.md', 'quiz');
      Object.assign(au.progress.activityStatus[key], {
        passed: false,
        meetsCriteria: false,
      });
      getSlideChangedStatus(au, 'slides/01.md');
      expect(calculateProgressPercentage(au, previous)).toBe(expected);
    },
  );

  it('never rounds an unfinished unit up to 100 or exceeds 100', () => {
    const slides = Array.from({ length: 201 }, (_, i) => ({
      filepath: String(i),
    }));
    const au = initializeCourseAUProgress({
      auJson: { ...courseWithDuplicateQuizIds(), slides },
    });
    for (const slide of slides.slice(1)) {
      au.progress.slideStatus[slide.filepath].passed = true;
    }
    expect(calculateProgressPercentage(au)).toBe(99);
    expect(calculateProgressPercentage(au, 101)).toBe(99);
    au.progress.slideStatus['0'].passed = true;
    expect(calculateProgressPercentage(au)).toBe(100);
  });

  it.each([
    ['Completed', true, false, true, false],
    ['Passed', false, true, true, true],
    ['CompletedAndPassed', true, false, false, false],
    ['CompletedAndPassed', true, true, true, true],
    ['CompletedOrPassed', false, true, true, true],
    ['NotApplicable', false, false, true, true],
  ])(
    'applies %s moveOn semantics',
    (moveOn, completed, passed, expectedCompleted, expectedPassed) => {
      const progress = initializeCourseAUProgress({
        auJson: courseWithDuplicateQuizIds(),
      });
      progress.courseStructure.moveOn = moveOn as any;
      Object.values(progress.progress.slideStatus).forEach((status) => {
        status.completed = completed as boolean;
        status.passed = passed as boolean;
      });

      expect(isAUCompletedByMoveOn(progress)).toBe(expectedCompleted);
      expect(isAUPassed(progress)).toBe(expectedPassed);
    },
  );

  it('returns the first incomplete slide and handles an empty AU', () => {
    const progress = initializeCourseAUProgress({
      auJson: courseWithDuplicateQuizIds(),
    });
    progress.progress.slideStatus['slides/01.md'].completed = true;

    expect(getFirstIncompleteSlideIndex(progress)).toBe(1);

    const empty = initializeCourseAUProgress({
      auJson: { auName: 'empty', slides: [] } as any,
    });
    expect(getFirstIncompleteSlideIndex(empty)).toBe(0);
    expect(calculateProgressPercentage(empty)).toBe(0);
    expect(isAUCompletedByMoveOn(empty)).toBe(true);
  });

  it('stores only mutable progress in the course State API document', async () => {
    const createState = jest.fn().mockResolvedValue(undefined);
    (cmi5Instance as any).xapi = { createState };
    const progress = initializeCourseAUProgress({
      auJson: courseWithDuplicateQuizIds(),
    });

    await saveCourseAUProgressToLRS(progress);

    expect(createState).toHaveBeenCalledWith({
      agent: { objectType: 'Agent', mbox: 'mailto:test@example.com' },
      activityId: 'https://example.com/course',
      stateId: 'https://example.com/course/states/courseAUProgress',
      state: {
        progress: progress.progress,
        lastUpdated: progress.lastUpdated,
        version: progress.version,
      },
    });
  });

  it('logs only the status when a course progress save fails', async () => {
    const failure = {
      response: { status: 403 },
      config: { headers: { Authorization: 'dummy' } },
    };
    (cmi5Instance as any).xapi = {
      createState: jest.fn().mockRejectedValue(failure),
    };
    const progress = initializeCourseAUProgress({
      auJson: courseWithDuplicateQuizIds(),
    });

    await expect(saveCourseAUProgressToLRS(progress)).rejects.toBe(failure);
    expect(logger.error).toHaveBeenCalledWith(
      'Error saving CourseAUProgress to LRS',
      { status: 403 },
      'lms',
    );
  });

  it.each([
    [
      'is forbidden',
      {
        response: { status: 403 },
        config: { headers: { Authorization: 'dummy' } },
      },
      403,
    ],
    ['is unavailable', { response: { status: 503 } }, 503],
    [
      'times out',
      Object.assign(new Error('timeout exceeded'), { code: 'ECONNABORTED' }),
      undefined,
    ],
  ])(
    'rejects and logs only the status when the progress read %s',
    async (_reason, failure, status) => {
      (cmi5Instance as any).xapi = {
        getState: jest.fn().mockRejectedValue(failure),
      };

      await expect(getCourseAUProgressFromLRS('course')).rejects.toBe(failure);
      expect(logger.warn).toHaveBeenCalledWith(
        'Could not read CourseAUProgress from LRS',
        { status },
        'lms',
      );
    },
  );

  it('treats a missing progress document as no saved progress', async () => {
    (cmi5Instance as any).xapi = {
      getState: jest.fn().mockRejectedValue({ response: { status: 404 } }),
    };

    await expect(getCourseAUProgressFromLRS('course')).resolves.toBeNull();
  });

  it('retrieves the course progress State API document', async () => {
    const savedProgress = initializeCourseAUProgress({
      auJson: courseWithDuplicateQuizIds(),
    });
    const getState = jest.fn().mockResolvedValue({ data: savedProgress });
    (cmi5Instance as any).xapi = { getState };

    await expect(
      getCourseAUProgressFromLRS('https://example.com/course'),
    ).resolves.toBe(savedProgress);
    expect(getState).toHaveBeenCalledWith({
      agent: { objectType: 'Agent', mbox: 'mailto:test@example.com' },
      activityId: 'https://example.com/course',
      stateId: 'https://example.com/course/states/courseAUProgress',
    });
  });

  it('does not report a slide complete when a pass-required activity failed', async () => {
    // Regression: updateSlideStatus used to test `status.completed === true`
    // directly, ignoring completionRequired, so a graded-but-failed quiz on a
    // `passed`-required slide still emitted slideCompleted.
    const createState = jest.fn().mockResolvedValue(undefined);
    (cmi5Instance as any).xapi = { createState };
    const progress = initializeCourseAUProgress({
      auJson: courseWithDuplicateQuizIds(),
    });
    const activityKey = getActivityStatusKey('slides/01.md', 'quiz');
    progress.progress.activityStatus[activityKey].completed = true;
    progress.progress.activityStatus[activityKey].passed = false;

    await updateSlideStatus(progress, 'slides/01.md', 0);

    expect(sendSlideCompletedVerb).not.toHaveBeenCalled();
    expect(sendSlidePassingVerb).not.toHaveBeenCalled();
    expect(progress.progress.slideStatus['slides/01.md'].completed).toBe(false);
  });

  it('reports a slide complete once a pass-required activity passes', async () => {
    const createState = jest.fn().mockResolvedValue(undefined);
    (cmi5Instance as any).xapi = { createState };
    const progress = initializeCourseAUProgress({
      auJson: courseWithDuplicateQuizIds(),
    });
    const activityKey = getActivityStatusKey('slides/01.md', 'quiz');
    progress.progress.activityStatus[activityKey].completed = true;
    progress.progress.activityStatus[activityKey].passed = true;

    await updateSlideStatus(progress, 'slides/01.md', 0);

    expect(sendSlideCompletedVerb).toHaveBeenCalledWith(0);
  });

  it('sends slide verbs when recalculation has already updated the slide', async () => {
    const createState = jest.fn().mockResolvedValue(undefined);
    (cmi5Instance as any).xapi = { createState };
    const progress = initializeCourseAUProgress({
      auJson: courseWithDuplicateQuizIds(),
    });
    const activityKey = getActivityStatusKey('slides/01.md', 'quiz');
    progress.progress.activityStatus[activityKey].completed = true;
    progress.progress.activityStatus[activityKey].passed = true;

    const change = getSlideChangedStatus(progress, 'slides/01.md');
    await updateSlideStatus(progress, 'slides/01.md', 0, change);
    // The save is started without being awaited.
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(sendSlideCompletedVerb).toHaveBeenCalledWith(0);
    expect(sendSlidePassingVerb).toHaveBeenCalledWith(0);
    expect(createState).toHaveBeenCalledTimes(1);
  });

  it('sends the pass of a completed slide before it waits for the save', async () => {
    let answerSave: () => void = () => undefined;
    const createState = jest.fn(
      () => new Promise<void>((resolve) => (answerSave = resolve)),
    );
    Object.assign(cmi5Instance, { xapi: { createState } });
    const progress = initializeCourseAUProgress({
      auJson: courseWithDuplicateQuizIds(),
    });
    markStoredProgressApplied();
    const activityKey = getActivityStatusKey('slides/01.md', 'quiz');
    progress.progress.activityStatus[activityKey].completed = true;
    progress.progress.activityStatus[activityKey].passed = true;
    const onReturn = jest.fn();

    const updated = updateSlideStatus(progress, 'slides/01.md', 0, {
      wasCompleted: true,
      wasPassed: false,
    }).then(onReturn);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(createState).toHaveBeenCalledTimes(1);
    expect(sendSlideCompletedVerb).not.toHaveBeenCalled();
    expect(sendSlidePassingVerb).toHaveBeenCalledWith(0);
    expect(onReturn).not.toHaveBeenCalled();

    answerSave();
    await updated;
    expect(onReturn).toHaveBeenCalled();
  });

  describe('slides without activities', () => {
    const contentCourse = () =>
      ({
        auName: 'content-au',
        title: 'Content AU',
        moveOn: 'CompletedAndPassed',
        slides: [
          { filepath: 'slides/01.md', slideTitle: 'One', content: '# Hi' },
        ],
      }) as any;

    const withStatus = (status: Record<string, boolean>) => {
      const progress = initializeCourseAUProgress({ auJson: contentCourse() });
      Object.assign(progress.progress.slideStatus['slides/01.md'], status);
      return progress;
    };

    it('does not credit a slide that was only navigated to', () => {
      const change = getSlideChangedStatus(
        withStatus({ viewed: true }),
        'slides/01.md',
      );

      expect(change).toMatchObject({
        isNowCompleted: false,
        isNowPassed: false,
      });
    });

    it.each(['scrolledToBottom', 'dwellCompleted'])(
      'credits a viewed slide once %s is set',
      (flag) => {
        const change = getSlideChangedStatus(
          withStatus({ viewed: true, [flag]: true }),
          'slides/01.md',
        );

        expect(change).toMatchObject({
          isNowCompleted: true,
          isNowPassed: true,
        });
      },
    );

    it('keeps credit saved before scroll/dwell gating existed', () => {
      const change = getSlideChangedStatus(
        withStatus({ viewed: true, completed: true, passed: true }),
        'slides/01.md',
      );

      expect(change).toMatchObject({
        wasPassed: true,
        isNowCompleted: true,
        isNowPassed: true,
      });
    });
  });
});

describe('reading and lesson completion', () => {
  it.each([
    { moveOn: 'Completed', completion: 'read', passing: 'never' },
    { moveOn: 'CompletedAndPassed', completion: 'read', passing: 'read' },
    { moveOn: 'CompletedOrPassed', completion: 'read', passing: 'read' },
    { moveOn: 'Passed', completion: 'read', passing: 'read' },
    { moveOn: 'NotApplicable', completion: 'always', passing: 'always' },
  ] as const)(
    'keeps the player results for $moveOn',
    ({ moveOn, completion, passing }) => {
      const flags = [false, true];
      const engagement = flags.flatMap((viewed) =>
        flags.flatMap((scrolledToBottom) =>
          flags.flatMap((dwellCompleted) =>
            flags.map((earned) => ({
              viewed,
              scrolledToBottom,
              dwellCompleted,
              earned,
            })),
          ),
        ),
      );
      for (const {
        viewed,
        scrolledToBottom,
        dwellCompleted,
        earned,
      } of engagement) {
        const unit = initializeCourseAUProgress({
          auJson: {
            auName: 'Reading',
            dirPath: 'reading',
            moveOn,
            slides: [
              {
                filepath: 'first.md',
                slideTitle: 'Water',
                content: '# Water',
              },
            ],
          },
        });
        Object.assign(unit.progress.slideStatus['first.md'], {
          viewed,
          scrolledToBottom,
          dwellCompleted,
          completed: earned,
          passed: earned,
        });
        const read = earned || (viewed && (scrolledToBottom || dwellCompleted));
        const before = { ...unit.progress.slideStatus['first.md'] };
        expect(slideOutcome(unit, 'first.md')).toEqual({
          completed: read,
          passed: read,
          failed: false,
        });
        expect(unit.progress.slideStatus['first.md']).toEqual(before);
        expect(getSlideChangedStatus(unit, 'first.md')).toEqual({
          wasCompleted: earned,
          wasPassed: earned,
          isNowCompleted: read,
          isNowPassed: read,
        });
        expect(isAUCompletedByMoveOn(unit)).toBe(
          completion === 'always' || read,
        );
        expect(isAUPassed(unit)).toBe(
          passing === 'always' || (passing === 'read' && read),
        );
        expect(isAUPassedByMoveOn(unit)).toBe(isAUPassed(unit));
        for (const floor of [0, 36, 99, 100]) {
          expect(lessonProgressPercentage(unit, floor)).toBe(
            calculateProgressPercentage(unit, floor),
          );
          expect(calculateProgressPercentage(unit, floor)).toBe(
            read ? 100 : floor,
          );
        }
      }
    },
  );
});
