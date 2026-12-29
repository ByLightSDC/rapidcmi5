import { logger } from '../debug';
import { store } from '../redux/store';
import {
  ActivityCompletionPayload,
  SlideActivityStatus,
} from '@rapid-cmi5/cmi5-build-common';
import { getActivityStatusKey } from './ActivityStatusKey';
import { acceptsAnyAttempt } from './CourseAUProgressHelpers';
import { readPassedScore } from './PassedScore';

export async function updateActivityStatus(
  payload: ActivityCompletionPayload,
  passed = false,
): Promise<void> {
  logger.debug(
    'Activity.updateActivityStatus',
    { type: payload.type, passed },
    'lms',
  );

  // Update Redux state directly
  const currentState = store.getState();
  const { courseAUProgress } = currentState.au;

  if (courseAUProgress?.progress?.activityStatus) {
    const { activityId, slideGuid } = payload;
    const activityStatusKey = getActivityStatusKey(slideGuid, activityId);
    const activityStatus: SlideActivityStatus = {
      type: payload.type,
      slideIndex: payload.slideIndex,
      slideGuid: payload.slideGuid,
      completed: true,
      passed,
      score: payload.score,
      metadata: payload.metadata,
      completedAt: new Date().toISOString(),
      meetsCriteria: payload?.meetsCriteria || false,
      ...(passed && { passedAt: new Date().toISOString() }), // Add passedAt if passed is true
    };

    // The first pass stays, so a lower retake only changes the latest attempt.
    // An activity that needs no pass counts with its latest attempt alone.
    const before = courseAUProgress.progress.activityStatus[activityStatusKey];
    const needs = courseAUProgress.slideActivitiesMeta[slideGuid]?.[activityId];
    const needsPass = !needs || !acceptsAnyAttempt(needs);
    if (before?.passed && !passed && needsPass) {
      activityStatus.passed = true;
      activityStatus.meetsCriteria = true;
      activityStatus.passedAt = before.passedAt;
      activityStatus.passedScore = readPassedScore(before) ?? before.score;
    }

    // Update the Redux state
    store.dispatch({
      type: 'au/updateActivityStatus',
      payload: { activityId, activityStatusKey, activityStatus },
    });
  }
}
