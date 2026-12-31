import { cmi5Instance } from '../session/cmi5';
import { type UnitVerb, unitStatementId } from '../session/unitStatementId';
import type {
  AcceptedFacts,
  CourseAUProgress,
  CourseStructure,
} from '@rapid-cmi5/cmi5-build-common';
import { trackProgressLoad } from './CourseAUProgressHelpers';
import { readScaledScore } from './PassedScore';

const UNIT_VERBS: UnitVerb[] = ['completed', 'passed'];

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
let known: KnownResult & {
  isCurrentLoad: () => boolean;
  /**
   * The results that were to be sent, by this visit or by an earlier one. The
   * accepted ones outrank them, and a withdrawn one waits for the next pass.
   */
  owed: Partial<Record<UnitVerb, 'now' | 'before' | 'withdrawn'>>;
};

export function acceptedResult(): Readonly<KnownResult> {
  if (!known?.isCurrentLoad()) {
    known = { isCurrentLoad: trackProgressLoad(), owed: {} };
  }
  return known;
}

/** Notes a result that is about to be sent. The next save stores the note. */
export function noteOwed(verb: UnitVerb): void {
  if (!acceptedResult()[verb]) known.owed[verb] = 'now';
}

/** Leaves an owed result to the next pass, because a lower attempt came. */
export function withdrawOwed(verb: UnitVerb): void {
  if (isOwed(verb)) known.owed[verb] = 'withdrawn';
}

/** Makes a withdrawn result owed again, because a new pass replaces the lower attempt. */
export function restoreOwed(verb: UnitVerb): void {
  if (known?.owed[verb] === 'withdrawn') noteOwed(verb);
}

/** Tells if a result is to be sent and the LMS is not known to have it. */
export function isOwed(verb: UnitVerb): boolean {
  return hasNote(verb) && known.owed[verb] !== 'withdrawn';
}

function hasNote(verb: UnitVerb): boolean {
  return !acceptedResult()[verb] && !!known.owed[verb];
}

/**
 * Tells if the LMS still needs a pass that was noted, taken back or held back.
 * The next passing attempt reports it.
 */
export function isPassMissing(): boolean {
  const { passed, heldBack } = acceptedResult();
  return hasNote('passed') || (!passed && !!heldBack);
}

/** Tells if an earlier visit was to send this result and this one was not yet. */
export function isOwedFromBefore(verb: UnitVerb): boolean {
  return isOwed(verb) && known.owed[verb] === 'before';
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

const ownStatementId = (verb: UnitVerb) =>
  unitStatementId(cmi5Instance.getLaunchParameters(), verb);

const owedName = (verb: UnitVerb) =>
  `owed/${cmi5Instance.getLaunchParameters().registration}/${verb}` as const;

/** The mark of a pass that a lower attempt took back. */
const withdrawnNote = (verb: UnitVerb) => `withdrawn/${ownStatementId(verb)}`;

/**
 * Any other value than true, such as a text, says nothing. Only a normal launch
 * reports the unit, so any other one leaves the notes as they are.
 */
export function restoreAcceptedResult(record: CourseAUProgress): void {
  const score = record[storedName('score')];
  rememberResult({
    passed: record[storedName('passed')] === true,
    score: readScaledScore(score),
    completed: record[storedName('completed')] === true,
    heldBack: record[storedName('heldBack')] === true,
  });
  for (const verb of UNIT_VERBS) {
    const note = record[owedName(verb)];
    if (!note || cmi5Instance.getLaunchData()?.launchMode !== 'Normal') {
      continue;
    }
    // The id shows that the note is about this learner and this unit.
    if (note === ownStatementId(verb)) known.owed[verb] ??= 'before';
    if (note === withdrawnNote(verb)) known.owed[verb] ??= 'withdrawn';
  }
}

/** The part of the stored record for the result. It names only what is known. */
export function acceptedToStore(): AcceptedFacts {
  const { passed, score, completed, heldBack } = acceptedResult();
  return {
    ...(passed && { [storedName('passed')]: true }),
    ...(score !== undefined && { [storedName('score')]: score }),
    ...(completed && { [storedName('completed')]: true }),
    ...(heldBack && { [storedName('heldBack')]: true }),
    ...Object.fromEntries(
      UNIT_VERBS.filter(hasNote).map((verb) => [
        owedName(verb),
        known.owed[verb] === 'withdrawn'
          ? withdrawnNote(verb)
          : ownStatementId(verb),
      ]),
    ),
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
