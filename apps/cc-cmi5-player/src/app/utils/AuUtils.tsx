import { httpStatus } from './httpStatus';
import type { Dispatch } from '@reduxjs/toolkit';
import type { CourseAU } from '@rapid-cmi5/cmi5-build-common';
import type { MutableRefObject } from 'react';

import { logger } from '../debug';
import { courseAUProgressSel, setCourseAUProgress } from '../redux/auReducer';
import { setActiveTab } from '../redux/navigationReducer';
import type { RootState } from '../redux/store';
import { store } from '../redux/store';
import { cmi5Instance } from '../session/cmi5';
import type { CourseAUProgress } from '../types/CourseAUProgress';
import type { State } from '../types/SlideState';
import { getSlideState } from './Cmi5Helpers';
import {
  getCourseAUProgressFromLRS,
  getFirstIncompleteSlideIndex,
  hasSlideActivities,
  hasUnsavedWork,
  initializeCourseAUProgress,
  isStoredProgressKnown,
  markStoredProgressApplied,
  mergeRestoredProgress,
  saveCourseAUProgressToLRS,
  trackProgressLoad,
} from './CourseAUProgressHelpers';
import { checkForDevMode } from './DevMode';
import {
  handleSlideEngaged,
  handleSlideViewed,
  recordFinishedSlides,
  reportOwedResults,
  reportResumedCompletion,
  SlideEngagementType,
} from './LmsStatementManager';

function shouldForceFreshLaunch(): boolean {
  const browserOverride =
    typeof window !== 'undefined' &&
    window._env_?.NX_PUBLIC_E2E_FORCE_FRESH_LAUNCH === true;
  return (
    browserOverride ||
    process.env['NX_PUBLIC_E2E_FORCE_FRESH_LAUNCH'] === 'true'
  );
}

function getResumeSlideIndex(progress: CourseAUProgress): number {
  const firstIncompleteSlide = getFirstIncompleteSlideIndex(progress);

  if (shouldForceFreshLaunch() && firstIncompleteSlide !== 0) {
    logger.info(
      '[E2E] NX_PUBLIC_E2E_FORCE_FRESH_LAUNCH set — overriding resume slide',
      { originalResumeSlide: firstIncompleteSlide, overriddenTo: 0 },
      'auManager',
    );
    return 0;
  }

  return firstIncompleteSlide;
}

/** Notices whether the open slide changes from now on, also when it returns. */
function watchNavigation() {
  const startTab = store.getState().navigation.activeTab;
  let hasNavigated = false;
  const stop = store.subscribe(() => {
    hasNavigated ||= store.getState().navigation.activeTab !== startTab;
  });
  return { hasNavigated: () => hasNavigated, stop };
}

/**
 * Opens the bookmarked slide, unless the answer comes too late to move the
 * learner.
 */
async function restoreLegacyBookmark(
  dispatch: Dispatch,
  mayMove: () => boolean,
): Promise<void> {
  try {
    const slideState = (await getSlideState()) as State;
    if (!mayMove()) return;
    dispatch(setActiveTab(slideState.currentSlide ?? 0));
  } catch (error) {
    if (!mayMove()) return;
    logger.error(
      'Error in fallback resume - defaulting to first slide',
      { status: httpStatus(error) },
      'auManager',
    );
    dispatch(setActiveTab(0));
  }
}

/** The trailing Exit tab has no slide, so there is no view to record for it. */
function isActiveSlideViewed({
  courseStructure,
  progress,
}: CourseAUProgress): boolean {
  const { activeTab } = store.getState().navigation;
  const slide = courseStructure.slides[activeTab];
  return !slide || progress.slideStatus[slide.slideGuid]?.viewed === true;
}

/** Records the slide that is already open, as no navigation will do it. */
function recordActiveSlide(auJson: CourseAU, dispatch: Dispatch): void {
  const { au, navigation } = store.getState();
  const slides = au.courseAUProgress?.courseStructure.slides;
  // The trailing Exit tab has an index but no slide.
  if (!slides?.[navigation.activeTab]) return;

  void progressAU(navigation.activeTab, true, auJson, dispatch, store.getState);
}

function saveRestoredProgress(progress: CourseAUProgress): void {
  saveCourseAUProgressToLRS(progress).catch((error) => {
    logger.error(
      'Error saving the restored course progress',
      { status: httpStatus(error) },
      'auManager',
    );
  });
}

/**
 * Starts without a stored record. The learner can work while the read is still
 * pending, so the record in the store and the open slide are kept.
 */
function startFreshProgress(auJson: CourseAU, dispatch: Dispatch): void {
  if (!courseAUProgressSel(store.getState())) {
    dispatch(setCourseAUProgress(initializeCourseAUProgress({ auJson })));
  }
  recordFinishedSlides(
    dispatch,
    store.getState,
    store.getState().navigation.activeTab,
  );
  recordActiveSlide(auJson, dispatch);
}

/**
 * Restores course progress from the LRS, falling back to the legacy slide
 * bookmark when restoration fails. The bookmark is ignored once the learner has
 * navigated or the stored progress is known after all. Does nothing when the
 * unit is loaded again before the answer arrives, because that load resumes by
 * itself.
 *
 * @param isCurrent - Tells if the caller still owns the restore. Team sign-on replaces the
 *   manager while the read is open, some time before the new one loads the unit again.
 */
export async function resumeAU(
  dispatch: Dispatch,
  isInitializedProgressDataRef: MutableRefObject<boolean>,
  auJson: CourseAU,
  isCurrent: () => boolean = () => true,
): Promise<void> {
  if (checkForDevMode()) {
    logger.debug(
      'Dev mode detected, skipping resumeAU',
      undefined,
      'auManager',
    );
    return;
  }

  logger.info('Starting AU resume process', undefined, 'auManager');

  if (cmi5Instance.xapi === null) {
    logger.error(
      'Error getting XAPI when attempting to resume AU, fatal error',
      undefined,
      'auManager',
    );
    throw new Error('An error occurred, XAPI null after authentication');
  }

  const isCurrentLoad = trackProgressLoad();
  // The manager can be replaced before a new load, and one manager can load again.
  const ownsRestore = () => isCurrent() && isCurrentLoad();
  const navigation = watchNavigation();
  try {
    const activityId = cmi5Instance.getLaunchParameters().activityId;
    const restoredProgress = await getCourseAUProgressFromLRS(activityId);
    if (!ownsRestore()) return;
    isInitializedProgressDataRef.current = true;

    if (!restoredProgress) {
      logger.debug(
        'No LRS progress; using default progress data built from AU JSON',
        undefined,
        'auManager',
      );
      startFreshProgress(auJson, dispatch);
      return;
    }

    const currentProgress = courseAUProgressSel(store.getState());
    if (!currentProgress) {
      throw new Error('CourseAUProgress not initialized in store');
    }

    const mergedProgress = mergeRestoredProgress(
      currentProgress,
      restoredProgress,
    );
    const hasNewWork = hasUnsavedWork(mergedProgress, restoredProgress);
    if (hasNewWork) mergedProgress.lastUpdated = new Date().toISOString();

    dispatch(setCourseAUProgress(mergedProgress));
    markStoredProgressApplied();
    const hasNewViews = recordFinishedSlides(
      dispatch,
      store.getState,
      store.getState().navigation.activeTab,
    );
    // The slides that the learner left are credited before this choice, and the
    // open one after it, so that a learner who is still reading stays there.
    const resumeSlideIndex = getResumeSlideIndex(
      (hasNewViews && courseAUProgressSel(store.getState())) || mergedProgress,
    );
    // A save before the restore can leave a record without this view, and the
    // slide does not open again when the learner is already on it.
    const isViewMissing = !isActiveSlideViewed(mergedProgress);
    if (isViewMissing) recordActiveSlide(auJson, dispatch);
    dispatch(setActiveTab(resumeSlideIndex));
    const isReported = reportResumedCompletion(
      restoredProgress,
      mergedProgress,
      currentProgress,
    );
    // An earlier save can have failed, and no later one has to follow. The views
    // and the report above have already saved the whole record.
    if (hasNewWork && !hasNewViews && !isViewMissing && !isReported) {
      saveRestoredProgress(mergedProgress);
    }
    if (!isReported) reportOwedResults(store.getState);
  } catch (error) {
    if (!ownsRestore()) return;
    logger.error(
      'Error during AU resume, falling back to legacy bookmark',
      { status: httpStatus(error) },
      'auManager',
    );
    // The learner goes on and earns credit in this session. Saves stay blocked
    // until a later read tells what is stored.
    isInitializedProgressDataRef.current = true;
    recordActiveSlide(auJson, dispatch);
    await restoreLegacyBookmark(
      dispatch,
      () =>
        ownsRestore() && !isStoredProgressKnown() && !navigation.hasNavigated(),
    );
  } finally {
    navigation.stop();
  }
}

/**
 * Records navigation to a slide. Progress persistence is delegated to
 * handleSlideViewed.
 */
export async function progressAU(
  slideIdx: number,
  makeProgress: boolean,
  auJson: CourseAU,
  dispatch: Dispatch,
  getState: () => RootState,
): Promise<void> {
  if (checkForDevMode()) {
    logger.debug('Dev mode detected, returning early', undefined, 'auManager');
    return;
  }

  const slide = auJson.slides[slideIdx];
  if (!slide) {
    logger.warn(
      'Cannot progress AU because the slide index is out of range',
      { slideIdx, totalSlides: auJson.slides.length },
      'auManager',
    );
    return;
  }

  const slideGuid =
    getState().au.courseAUProgress?.courseStructure.slides[slideIdx]
      ?.slideGuid ||
    slide.filepath ||
    `slide-${slideIdx}`;
  const slideName = slide.slideTitle;

  void handleSlideViewed(
    {
      slideGuid,
      slideName,
      slideNumber: slideIdx,
      makeProgress,
      eventType: 'navigation',
    },
    dispatch,
    getState,
  ).catch((error) => {
    logger.error(
      'Error in handleSlideViewed',
      { status: httpStatus(error) },
      'auManager',
    );
  });
}

/**
 * Records that the learner scrolled to the bottom of a slide or stayed on it
 * for the dwell time. Only slides without activities need this — slides with
 * activities are credited by their activities instead.
 */
export function recordSlideEngagement(
  slideIdx: number,
  eventType: SlideEngagementType,
  auJson: CourseAU,
  dispatch: Dispatch,
  getState: () => RootState,
): void {
  if (checkForDevMode()) return;

  // The trailing Exit tab has an index but no slide.
  const slide = auJson.slides[slideIdx];
  if (!slide) return;

  const progress = getState().au.courseAUProgress;
  const slideGuid = progress?.courseStructure.slides[slideIdx]?.slideGuid;
  if (!progress || !slideGuid || hasSlideActivities(progress, slideGuid))
    return;
  if (progress.progress.slideStatus[slideGuid]?.passed) return;

  void handleSlideEngaged(
    {
      slideGuid,
      slideName: slide.slideTitle,
      slideNumber: slideIdx,
      eventType,
    },
    dispatch,
    getState,
  ).catch((error) => {
    logger.error(
      'Error in handleSlideEngaged',
      { status: httpStatus(error) },
      'auManager',
    );
  });
}
