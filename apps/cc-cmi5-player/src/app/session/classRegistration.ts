import { cmi5Instance } from './cmi5';

/** Names the place of the class for the unit and registration of this page. */
function classKey() {
  const launch = cmi5Instance?.getLaunchParameters?.();
  return launch
    ? `cmi5-classId ${launch.registration} ${launch.activityId}`
    : null;
}

/** The class that was chosen for this unit, or null when none is stored. */
export function readStoredClassId() {
  try {
    const key = classKey();
    return key ? window.localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

export function storeClassId(classId: string) {
  try {
    const key = classKey();
    if (!key) return;
    // Remove the earlier class first, so a failed write cannot bring it back.
    window.localStorage.removeItem(key);
    window.localStorage.setItem(key, classId);
  } catch {
    // The assigned class remains usable in the current session without a cache.
    return;
  }
}
