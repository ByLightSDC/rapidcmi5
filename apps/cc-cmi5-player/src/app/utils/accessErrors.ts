/**
 * Recognises RangeOS responses that mean "this learner may not have this",
 * as opposed to "something broke". RangeOS (OPA) makes every authorization
 * decision; the player only needs to tell the two apart so it can stop
 * retrying and show a warning instead of an error.
 *
 * Denials arrive in several shapes:
 * - REST: HTTP 401 / 403 / 404 (axios errors, or tDisplayError from the hooks lib)
 * - GraphQL: HTTP 200 with `errors[].extensions` `{ code, status }`
 *   (code is the Ts.ED error name, e.g. FORBIDDEN, NOT_FOUND, UNAUTHORIZED)
 */

/**
 * Why the learner can't use a scenario.
 * - forbidden: RangeOS refused the request (403).
 * - unauthenticated: RangeOS could not verify the course session or sign-in (401).
 * - notAssigned: the deployed scenario kept answering 404, which RangeOS also
 *   returns when the learner is not in any of the scenario's teams.
 * - notAvailable: team mode found no deployed scenario by that name that this
 *   user can see (missing and hidden look the same from here).
 * - noTeamSignOn: the lesson has a team exercise but is not set up for team sign-on.
 * - teamWithIndividual: the lesson is set up for an individual lab, so the team
 *   exercise does not open. The lesson can keep that setup after the block of the
 *   lab was removed.
 * - noIndividualLab: the lesson has an individual lab but is not set up for one.
 * - individualWithTeam: the lesson is set up for team sign-on and not for an
 *   individual lab, so the lab does not start.
 */
export type ScenarioAccessIssueKind =
  | 'forbidden'
  | 'unauthenticated'
  | 'notAssigned'
  | 'notAvailable'
  | 'noTeamSignOn'
  | 'teamWithIndividual'
  | 'noIndividualLab'
  | 'individualWithTeam';

/** Serializable (kept in Redux), so messages are built at display time. */
export interface ScenarioAccessIssue {
  kind: ScenarioAccessIssueKind;
  scenarioName?: string;
}

const graphqlCodeStatus: Record<string, number> = {
  UNAUTHENTICATED: 401,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
};

function graphqlErrors(error: any): any[] | undefined {
  const errors =
    error?.errors ?? error?.response?.errors ?? error?.response?.data?.errors;
  return Array.isArray(errors) ? errors : undefined;
}

/**
 * The HTTP-equivalent status of an error, or undefined when there is none.
 * GraphQL errors are checked first because their HTTP status is usually 200.
 */
export function getErrorStatus(error: any): number | undefined {
  if (!error || typeof error !== 'object') {
    return undefined;
  }

  const errors = graphqlErrors(error);
  if (errors) {
    for (const e of errors) {
      const status = e?.extensions?.status;
      if (typeof status === 'number') {
        return status;
      }
      const code = e?.extensions?.code;
      if (typeof code === 'string' && graphqlCodeStatus[code] !== undefined) {
        return graphqlCodeStatus[code];
      }
    }
  }

  const responseStatus = error.response?.status;
  if (typeof responseStatus === 'number' && responseStatus > 0) {
    return responseStatus;
  }
  // tDisplayError uses -1 for "no status"
  if (typeof error.status === 'number' && error.status > 0) {
    return error.status;
  }
  return undefined;
}

/**
 * 'forbidden' or 'unauthenticated' when the error is a denial that retrying
 * will not fix; undefined otherwise.
 */
export function classifyAccessError(
  error: unknown,
): 'forbidden' | 'unauthenticated' | undefined {
  const status = getErrorStatus(error);
  if (status === 403) {
    return 'forbidden';
  }
  if (status === 401) {
    return 'unauthenticated';
  }
  return undefined;
}

export function isNotFoundError(error: unknown): boolean {
  return getErrorStatus(error) === 404;
}

export function isScenarioAccessIssue(
  value: unknown,
): value is ScenarioAccessIssue {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as ScenarioAccessIssue).kind === 'string' &&
    [
      'forbidden',
      'unauthenticated',
      'notAssigned',
      'notAvailable',
      'noTeamSignOn',
      'teamWithIndividual',
      'noIndividualLab',
      'individualWithTeam',
    ].includes((value as ScenarioAccessIssue).kind)
  );
}
