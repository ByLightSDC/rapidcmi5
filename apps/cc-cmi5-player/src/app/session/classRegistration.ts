import { cmi5Instance } from './cmi5';

function classRegistration() {
  const launch = cmi5Instance?.getLaunchParameters?.();
  return launch
    ? `${launch.registration}-${launch.activityId?.split('/').pop()}`
    : '';
}

export function readStoredClassId() {
  try {
    const registration = window.localStorage.getItem('cmi5-reg');
    if (!registration) return null;
    return registration === classRegistration()
      ? window.localStorage.getItem('cmi5-classId')
      : '';
  } catch {
    return null;
  }
}

export function storeClassId(classId: string) {
  try {
    const storage = window.localStorage;
    // Invalidate the pair first so a failed write cannot associate two different units.
    storage.removeItem('cmi5-reg');
    storage.setItem('cmi5-classId', classId);
    storage.setItem('cmi5-reg', classRegistration());
  } catch {
    // The assigned class remains usable in the current session without a cache.
    return;
  }
}
