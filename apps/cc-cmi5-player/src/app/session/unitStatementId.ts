import type { LaunchParameters } from '@xapi/cmi5';
import { v5 as uuidv5 } from 'uuid';

export type UnitVerb = 'completed' | 'passed';

/**
 * The id of the statement about this result of the unit. It is the same for every
 * attempt, visit and window of an enrolment, so an LMS that keeps ids unique
 * cannot hold the result twice.
 */
export function unitStatementId(
  { actor, activityId, registration }: LaunchParameters,
  verb: UnitVerb,
): string {
  const { account, mbox, openid, mbox_sha1sum } = actor;
  const learner = [
    account?.homePage,
    account?.name,
    mbox,
    ...(openid || mbox_sha1sum ? [{ openid, mbox_sha1sum }] : []),
  ];
  return uuidv5(
    JSON.stringify([learner, activityId, registration, verb]),
    uuidv5.URL,
  );
}
