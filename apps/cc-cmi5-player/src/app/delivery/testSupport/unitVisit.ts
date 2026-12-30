import {
  type CourseAU,
  RC5ActivityTypeEnum,
  SlideActivityType,
} from '@rapid-cmi5/cmi5-build-common';

import { refreshLoggingConfig } from '../../debug';
import { setCourseAUProgress } from '../../redux/auReducer';
import { setActiveTab, startNavigation } from '../../redux/navigationReducer';
import { store } from '../../redux/store';
import { cmi5Instance } from '../../session/cmi5';
import { getActivityStatusKey } from '../../utils/ActivityStatusKey';
import { resumeAU } from '../../utils/AuUtils';
import {
  beginCourseAUProgress,
  beginGrading,
  calculateProgressPercentage,
  isAUCompletedCheck,
  isAUPassed,
} from '../../utils/CourseAUProgressHelpers';
import {
  handleActivityScoring,
  handleSlideEngaged,
  handleSlideViewed,
} from '../../utils/LmsStatementManager';
import { savedAgainNoticeMs } from '../policy';
import { saveLine } from '../SaveLine';
import { installFakeClock } from './fakeClock';
import { createFakeStore, createStoreClient } from './fakeStore';

const activityId = 'https://example.com/course';

// The unit has more slides than most tests finish, so they send no result of the unit.
// The slides have no text, because the test setup replaces the Markdown parser.
const unit: CourseAU = {
  auName: 'Test unit',
  dirPath: 'test-unit',
  slides: Array.from({ length: 8 }, (_, index) => ({
    slideTitle: `Slide ${index + 1}`,
    filepath: `slide-${index + 1}.md`,
  })),
};

const slideGuid = (index: number) => `slide-${index + 1}.md`;
const currentRecord = () => store.getState().au.courseAUProgress;
const exerciseId = 'exercise';
const finished = {
  viewed: true,
  dwellCompleted: true,
  completed: true,
  passed: true,
};

type Progress = NonNullable<ReturnType<typeof currentRecord>>['progress'];

/** What the learner has finished. A slide that is only open is not part of it. */
const finishedWork = (progress?: Progress) =>
  JSON.stringify([
    progress?.auCompleted ?? false,
    progress?.auPassed ?? false,
    progress?.auProgress ?? 0,
    Object.entries(progress?.slideStatus ?? {}).flatMap(([key, status]) =>
      status.completed ? [[key, status.passed]] : [],
    ),
    progress?.activityStatus ?? {},
  ]);

/** Gives the record the percentage and the result that its slides add up to. */
function updateUnit(record: NonNullable<ReturnType<typeof currentRecord>>) {
  const { progress, version, lastUpdated } = record;
  progress.auProgress = calculateProgressPercentage(record);
  progress.auCompleted = isAUCompletedCheck(record);
  progress.auPassed = isAUPassed(record);
  return { progress, version, lastUpdated };
}

/** Gives a slide an exercise, as its text would. */
function addExercise(index: number) {
  const record = currentRecord();
  if (!record) return;
  const guid = slideGuid(index);
  const type = SlideActivityType.CODE_RUNNER;
  // An exercise is one more step of the unit.
  const isNewStep = !record.slideActivitiesMeta[guid]?.[exerciseId];
  store.dispatch(
    setCourseAUProgress({
      ...record,
      slideActivitiesMeta: {
        ...record.slideActivitiesMeta,
        [guid]: { [exerciseId]: { type, completionRequired: 'passed' } },
      },
      progress: {
        ...record.progress,
        totalProgressSteps:
          record.progress.totalProgressSteps + Number(isNewStep),
        activityStatus: {
          [getActivityStatusKey(guid, exerciseId)]: {
            type,
            slideIndex: index,
            slideGuid: guid,
            completed: false,
            passed: false,
          },
          ...record.progress.activityStatus,
        },
      },
    }),
  );
}

/**
 * One visit of a learner. The code that loads the unit, credits a slide and saves
 * the record is the real one. Only the network and the timers are replaced.
 */
export function startVisit({ isTest = false } = {}) {
  localStorage.setItem(
    'cmi5-player-logging-config',
    JSON.stringify({ enabled: false }),
  );
  refreshLoggingConfig();

  const clock = installFakeClock();
  const lms = createFakeStore();
  const realFetch = globalThis.fetch;
  globalThis.fetch = lms.fetch;
  Object.assign(cmi5Instance, {
    // A test launch never signs in, so it has no client.
    xapi: isTest ? null : createStoreClient(),
    progress: async () => undefined,
    getLaunchData: () => ({
      launchMode: 'Normal',
      contextTemplate: { extensions: {}, contextActivities: {} },
    }),
    getLaunchParameters: () => ({
      fetch: isTest ? 'test' : 'https://lms.example.com/launch',
      actor: { objectType: 'Agent', mbox: 'mailto:learner@example.com' },
      activityId,
      registration: 'registration-id',
    }),
  });

  // Inside act, React shows only the last of several changes. Without it, every
  // change reaches the page, as it does for a learner.
  const setActEnvironment = (isOn: boolean) =>
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: isOn });
  setActEnvironment(false);

  /** Does one thing and lets everything that follows at once arrive. */
  const step = async (action: () => unknown) => {
    action();
    await clock.settle();
  };

  return {
    lms,
    step,
    /** Passes the time on the page. */
    wait: clock.advance,
    /** Loads the unit and opens its first slide. */
    openUnit: () =>
      step(() => {
        store.dispatch(setActiveTab(0));
        store.dispatch(startNavigation());
        store.dispatch(
          setCourseAUProgress(
            beginCourseAUProgress({
              auJson: unit,
              auProgress: 0,
              auViewedSlides: [],
            }),
          ),
        );
        return resumeAU(store.dispatch, { current: false }, unit);
      }),
    /** Opens a slide and stays on it until it counts as finished. */
    finishSlide: (index: number) =>
      step(() => {
        store.dispatch(setActiveTab(index));
        return handleSlideEngaged(
          {
            slideGuid: slideGuid(index),
            slideName: `Slide ${index + 1}`,
            slideNumber: index,
            eventType: 'dwell_complete',
          },
          store.dispatch,
          store.getState,
        );
      }),
    /** Opens a slide with an exercise and does nothing there. */
    openExercise: (index: number) =>
      step(() => {
        addExercise(index);
        store.dispatch(setActiveTab(index));
        return handleSlideViewed(
          {
            slideGuid: slideGuid(index),
            slideName: `Slide ${index + 1}`,
            slideNumber: index,
            eventType: 'navigation',
            makeProgress: false,
          },
          store.dispatch,
          store.getState,
        );
      }),
    /** Opens the exit page, which has no slide. */
    openExitTab: () =>
      step(() => store.dispatch(setActiveTab(unit.slides.length))),
    /** Hands in the exercise of a slide. Its scoring is the real one. */
    passExercise: (index: number) =>
      step(() => {
        addExercise(index);
        return handleActivityScoring(
          {
            activityData: {
              activityType: RC5ActivityTypeEnum.codeRunner,
              activityContent: { uuid: exerciseId, name: 'Exercise' },
              scoreData: { isSuccess: true, message: '' },
            },
            slideGuid: slideGuid(index),
            slideIndex: index,
          },
          store.dispatch,
          store.getState,
        );
      }),
    /** Starts the grading of an answer. Returns its end. */
    startGrading: (index: number) => beginGrading(slideGuid(index)),
    /** Puts the record of an earlier visit, which finished one slide, in the LMS. */
    seedEarlierVisit: (index: number) => {
      const record = beginCourseAUProgress({
        auJson: unit,
        auProgress: 0,
        auViewedSlides: [],
      });
      Object.assign(record.progress.slideStatus[slideGuid(index)], finished);
      lms.seedProgress(activityId, updateUnit(record));
    },
    /** The slides that the LMS holds as finished. */
    storedSlides: (): number[] => {
      const stored = lms.storedProgress() as
        | Pick<NonNullable<ReturnType<typeof currentRecord>>, 'progress'>
        | undefined;
      return unit.slides.flatMap((_, index) =>
        stored?.progress.slideStatus[slideGuid(index)].completed ? [index] : [],
      );
    },
    /** The LMS holds the newest record, and no open save can replace it. */
    isRecordStored: () =>
      !lms.hasOpenSave() &&
      JSON.stringify(lms.storedProgress()?.progress) ===
        JSON.stringify(currentRecord()?.progress),
    /** The LMS holds all finished work, and no open save can replace it. */
    isFinishedWorkStored: () =>
      !lms.hasOpenSave() &&
      finishedWork(lms.storedProgress()?.progress as Progress | undefined) ===
        finishedWork(currentRecord()?.progress),
    /** The page has no client, as after a sign-in that never ended. */
    loseClient: () => Object.assign(cmi5Instance, { xapi: null }),
    /** Ends the visit and leaves nothing behind for the next test. */
    end: async () => {
      await step(lms.disconnectAll);
      // The page keeps one line, so an accepted save brings it back to its start.
      saveLine.startLoad();
      await step(() =>
        saveLine.trackSave(Promise.resolve({ status: 204 }), ''),
      );
      await clock.advance(savedAgainNoticeMs);
      Object.assign(saveLine, { state: 'nothingYet' });
      globalThis.fetch = realFetch;
      clock.restore();
      setActEnvironment(true);
    },
  };
}

export type UnitVisit = ReturnType<typeof startVisit>;
