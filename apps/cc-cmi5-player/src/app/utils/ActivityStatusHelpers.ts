import { logger } from '../debug';
import { store } from '../redux/store';
import {
  ActivityCompletionPayload,
  SlideActivityStatus,
  getActivityStatusKey,
  keepEarnedPass,
} from '@rapid-cmi5/cmi5-build-common';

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

    const credit = keepEarnedPass(courseAUProgress, activityId, activityStatus);

    // Update the Redux state
    store.dispatch({
      type: 'au/updateActivityStatus',
      payload: { activityId, activityStatusKey, activityStatus: credit },
    });
  }
}
