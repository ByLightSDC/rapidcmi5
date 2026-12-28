import { cmi5Instance } from '../session/cmi5';
import type {
  AcceptedFacts,
  CourseAUProgress,
  CourseStructure,
} from '../types/CourseAUProgress';
import { trackProgressLoad } from './CourseAUProgressHelpers';

/**
 * What is known about the result of the unit. A fact is never taken back, so the
 * order in which saves reach the LMS does not matter. One that is missing says
 * that nothing is known, which is all that older players leave behind.
 */
export interface KnownResult {
  /** The LMS accepted the pass. */
  passed?: boolean;
  /** The scaled score of the accepted pass. */
  score?: number;
  completed?: boolean;
  /**
   * The player held the pass back because of the mastery score. It does not
   * count once there is a pass, and it is never set because sending failed.
   */
  heldBack?: boolean;
}

/** What is known since the unit was loaded, from the stored record or from this session. */
let known: KnownResult & { isCurrentLoad: () => boolean };

export function acceptedResult(): Readonly<KnownResult> {
  if (!known?.isCurrentLoad()) known = { isCurrentLoad: trackProgressLoad() };
  return known;
}

/** Returns false when this was known already. A pass that the LMS has is final. */
export function rememberResult({
  passed,
  score,
  completed,
  heldBack,
}: KnownResult): boolean {
  const before = acceptedResult();
  const isNewPass = !!passed && !before.passed;
  const isNewCompletion = !!completed && !before.completed;
  const isNewlyHeldBack = !!heldBack && !before.heldBack && !before.passed;
  if (isNewPass) Object.assign(known, { passed, score });
  if (isNewCompletion) known.completed = true;
  if (isNewlyHeldBack) known.heldBack = true;
  return isNewPass || isNewCompletion || isNewlyHeldBack;
}

/** The name of a fact in the stored record, which only this enrolment reads. */
const storedName = (fact: keyof KnownResult) =>
  `accepted/${cmi5Instance.getLaunchParameters().registration}/${fact}` as const;

/** Any other value than true, such as a text, says nothing. */
export function restoreAcceptedResult(record: CourseAUProgress): void {
  const score = record[storedName('score')];
  rememberResult({
    passed: record[storedName('passed')] === true,
    score: typeof score === 'number' ? score : undefined,
    completed: record[storedName('completed')] === true,
    heldBack: record[storedName('heldBack')] === true,
  });
}

/** The part of the stored record for the result. It names only what is known. */
export function acceptedToStore(): AcceptedFacts {
  const { passed, score, completed, heldBack } = acceptedResult();
  return {
    ...(passed && { [storedName('passed')]: true }),
    ...(score !== undefined && { [storedName('score')]: score }),
    ...(completed && { [storedName('completed')]: true }),
    ...(heldBack && { [storedName('heldBack')]: true }),
  };
}

/**
 * Tells if the LMS has the result that a flag of the unit stands for. Content
 * that was added or tried again later cannot take it back.
 */
export function isAccepted(
  flag: 'auCompleted' | 'auPassed',
  moveOn: CourseStructure['moveOn'] = 'CompletedOrPassed',
): boolean {
  const { passed, completed } = acceptedResult();
  if (flag === 'auPassed') return !!passed && moveOn !== 'Completed';
  const isPassEnough = moveOn === 'Passed' || moveOn === 'CompletedOrPassed';
  return !!completed || (!!passed && isPassEnough);
}

/**
 * Tells if this player held back the pass that the rule of the unit needs. A pass
 * that the LMS accepted before or after that shows 100% in any case.
 */
export function isNeededPassHeldBack(
  moveOn: CourseStructure['moveOn'],
): boolean {
  const needsPass = moveOn === 'Passed' || moveOn === 'CompletedAndPassed';
  return needsPass && !!acceptedResult().heldBack;
}
