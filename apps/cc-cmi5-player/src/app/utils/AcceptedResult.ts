import { cmi5Instance } from '../session/cmi5';
import type {
  AcceptedResult,
  CourseAUProgress,
  CourseStructure,
} from '../types/CourseAUProgress';
import { trackProgressLoad } from './CourseAUProgressHelpers';

export interface KnownResult {
  passed?: boolean;
  score?: number;
  completed?: boolean;
}

/** What is known since the unit was loaded, from the stored record or from this session. */
let known: KnownResult & {
  isCurrentLoad: () => boolean;
  /** The stored record holds the result of another enrolment. */
  replacesOther?: boolean;
};

export function acceptedResult(): Readonly<KnownResult> {
  if (!known?.isCurrentLoad()) known = { isCurrentLoad: trackProgressLoad() };
  return known;
}

/** Returns false when this was known already. A pass that the LMS has is final. */
export function rememberResult({
  passed,
  score,
  completed,
}: KnownResult): boolean {
  const before = acceptedResult();
  const isNewPass =
    passed !== undefined && !before.passed && before.passed !== passed;
  const isNewCompletion = completed === true && !before.completed;
  if (isNewPass) Object.assign(known, { passed, score });
  if (isNewCompletion) known.completed = true;
  return isNewPass || isNewCompletion;
}

/** Text such as "false" would count as true. */
const readFlag = (value: unknown) =>
  typeof value === 'boolean' ? value : undefined;

/** The result of another enrolment says nothing about this one. */
export function restoreAcceptedResult({ accepted }: CourseAUProgress): void {
  if (typeof accepted !== 'object' || accepted === null) return;
  acceptedResult();
  const { registration, passed, score, completed } = accepted;
  if (registration !== cmi5Instance.getLaunchParameters().registration) {
    known.replacesOther = true;
    return;
  }
  rememberResult({
    passed: readFlag(passed),
    score: typeof score === 'number' ? score : undefined,
    completed: readFlag(completed),
  });
}

/**
 * The part of the stored record for the result. It is left out while nothing is
 * known, so that a save cannot erase what another window has stored. An LMS can
 * merge a save into the stored record, so the first result of another enrolment
 * also names what is not known.
 */
export function acceptedToStore(): { accepted?: AcceptedResult } {
  const { passed, score, completed } = acceptedResult();
  if (passed === undefined && !completed) return {};
  const { registration } = cmi5Instance.getLaunchParameters();
  const blank = known.replacesOther
    ? { passed: null, score: null, completed: null }
    : {};
  return {
    accepted: {
      registration,
      ...blank,
      ...(passed !== undefined && { passed }),
      ...(score !== undefined && { score }),
      ...(completed && { completed }),
    },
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

/** Tells if this player held back the pass that the rule of the unit needs. */
export function isNeededPassHeldBack(
  moveOn: CourseStructure['moveOn'],
): boolean {
  return (
    acceptedResult().passed === false &&
    (moveOn === 'Passed' || moveOn === 'CompletedAndPassed')
  );
}
