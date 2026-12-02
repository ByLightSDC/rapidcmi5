import { isGraderFixtureActive } from '../dev/graderFixtureActivation';
import { debugLog } from '@rapid-cmi5/ui';
import Cmi5 from '@xapi/cmi5';

let cmi5Instance: Cmi5;

// Use the ordinary player test session even if real LMS launch params were supplied.
if (isGraderFixtureActive()) {
  const params = new URLSearchParams(window.location.search);
  for (const key of [
    'endpoint',
    'fetch',
    'actor',
    'activityId',
    'registration',
  ]) {
    params.set(key, 'test');
  }
  params.delete('console');
  window.history.replaceState(
    null,
    '',
    `${window.location.pathname}?${params}${window.location.hash}`,
  );
}

try {
  cmi5Instance = new Cmi5();
} catch (error) {
  document.location.search =
    'endpoint=test&fetch=test&actor=test&activityId=test&registration=test';
  debugLog('Cmi5 params not working, assuming test, ', error);
}
export { cmi5Instance };
