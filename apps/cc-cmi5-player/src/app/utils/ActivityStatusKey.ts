import { SlideActivityStatus } from '@rapid-cmi5/cmi5-build-common';

/**
 * Activity IDs only have to be unique within a slide. Prefix them with the
 * encoded slide GUID before using them in the AU-wide activity-status map.
 */
export function getActivityStatusKey(
  slideGuid: string,
  activityId: string,
): string {
  return `${encodeURIComponent(slideGuid)}::${encodeURIComponent(activityId)}`;
}

export function getActivityStatus(
  activityStatus: Record<string, SlideActivityStatus>,
  slideGuid: string,
  activityId: string,
): SlideActivityStatus | undefined {
  return activityStatus[getActivityStatusKey(slideGuid, activityId)];
}

/**
 * Returns the id of an activity from its name in the stored record. The result
 * is undefined when the player does not write this name for the slide.
 */
export function readActivityId(
  key: string,
  slideGuid: string,
): string | undefined {
  const start = getActivityStatusKey(slideGuid, '');
  try {
    const id = decodeURIComponent(key.slice(start.length));
    return getActivityStatusKey(slideGuid, id) === key ? id : undefined;
  } catch {
    // The end of the name holds a percent sign that encodes nothing.
    return undefined;
  }
}
