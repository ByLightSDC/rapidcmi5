import type { SlideActivityScore } from '@rapid-cmi5/cmi5-build-common';
import type { ResultScore } from '@xapi/xapi';

import { logger } from '../debug';
import { provesAcceptance } from '../delivery/acceptedStatement';
import { cmi5Instance } from '../session/cmi5';
import {
  acceptedResult,
  type KnownResult,
  rememberResult,
} from './AcceptedResult';
import {
  saveCourseAUProgressToLRS,
  trackProgressLoad,
} from './CourseAUProgressHelpers';
import { httpStatus } from './httpStatus';

type UnitVerb = 'completed' | 'passed';
type UnitScore = SlideActivityScore | null;

/** The result of the unit in the record that the player holds. */
export interface UnitGrade {
  isPassed: boolean;
  score: UnitScore;
}

/** Reads the grade of this moment, or null while there is no record. */
type ReadGrade = () => Promise<UnitGrade | null>;

/** The request of one attempt, or null when nothing may be sent any more. */
type PrepareAttempt = (
  attempt: number,
) => Promise<(() => PromiseLike<unknown>) | null>;

/**
 * What the LMS was told about the unit since it was loaded. This is the one
 * owner of the unit result, however many events finish the unit. Each entry
 * tells whether the LMS accepted the statement, and is missing while none is on
 * its way.
 */
interface UnitReport {
  isCurrentLoad: () => boolean;
  completed?: Promise<boolean>;
  passed?: Promise<boolean>;
}

/**
 * What became of a statement. One that is only `sent` got an answer that looks
 * like a success but does not show that the LMS has the statement. It is not
 * repeated in this visit, and nothing is stored about it.
 */
type Delivery = 'failed' | 'sent' | 'proven';

/** The waits before the second and the third attempt. */
const RETRY_DELAYS_MS = [1000, 3000];

let unitReport: UnitReport | undefined;

function getUnitReport(): UnitReport {
  if (!unitReport?.isCurrentLoad()) {
    unitReport = { isCurrentLoad: trackProgressLoad() };
  }
  return unitReport;
}

/** Reads what the LMS allows this session to say about the unit. */
function getLaunchRules(): { isNormal: boolean; masteryScore?: number } {
  const { launchMode, masteryScore } = cmi5Instance.getLaunchData();
  // The cmi5 client also accepts a mastery score that is written as text.
  const mastery = masteryScore === undefined ? NaN : Number(masteryScore);
  return {
    isNormal: launchMode === 'Normal',
    ...(!Number.isNaN(mastery) && { masteryScore: mastery }),
  };
}

function isNormalLaunch(): boolean {
  const { isNormal } = getLaunchRules();
  if (!isNormal) {
    logger.info(
      'The unit result is not sent because this is not a normal launch',
      undefined,
      'lms',
    );
  }
  return isNormal;
}

async function sendWithRetry(
  verb: UnitVerb,
  prepare: PrepareAttempt,
): Promise<Delivery> {
  for (let attempt = 0; ; attempt++) {
    const send = await prepare(attempt);
    if (!send) return 'failed';

    let response: PromiseLike<unknown>;
    try {
      response = send();
    } catch (error) {
      // The client throws for a statement that cmi5 forbids, and it would do so
      // again.
      logger.error(
        `The cmi5 client refused the ${verb} statement`,
        { reason: error instanceof Error ? error.message : String(error) },
        'lms',
      );
      return 'failed';
    }

    // The player can move to another address before the answer comes.
    const { baseURI } = document;
    try {
      const answer = await response;
      if (provesAcceptance(answer, baseURI)) return 'proven';
      logger.warn(
        `The answer does not show that the LMS has the ${verb} statement`,
        { status: httpStatus(answer) },
        'lms',
      );
      return 'sent';
    } catch (error) {
      const details = { status: httpStatus(error), attempt: attempt + 1 };
      if (attempt >= RETRY_DELAYS_MS.length) {
        logger.error(`Failed to send the ${verb} statement`, details, 'lms');
        return 'failed';
      }
      logger.warn(`Retrying the ${verb} statement`, details, 'lms');
    }
    await new Promise((resolve) =>
      setTimeout(resolve, RETRY_DELAYS_MS[attempt]),
    );
  }
}

async function saveUnitRecord(isCurrentLoad: () => boolean): Promise<void> {
  // The store imports modules that import this one, so it is loaded on demand.
  const { store } = await import('../redux/store');
  const { courseAUProgress } = store.getState().au;
  if (!courseAUProgress || !isCurrentLoad()) return;
  await saveCourseAUProgressToLRS(courseAUProgress);
  // This save can reach the LMS after a later one and put older answers back.
  if (store.getState().au.courseAUProgress !== courseAUProgress) {
    await saveUnitRecord(isCurrentLoad);
  }
}

/** Saves a new result of the unit with the progress, for the next launch. */
function recordResult({ isCurrentLoad }: UnitReport, result: KnownResult) {
  // After another load the result belongs to a record that is no longer held.
  if (!isCurrentLoad() || !rememberResult(result)) return;
  saveUnitRecord(isCurrentLoad).catch((error) =>
    // The next save of the progress holds the result as well.
    logger.warn(
      'The unit result was not saved with the progress',
      { status: httpStatus(error) },
      'lms',
    ),
  );
}

/**
 * Sends the statement unless the LMS has it or it is on its way. One that the
 * LMS never accepted does not count, so a later event can send it again.
 */
function sendOnce(
  verb: UnitVerb,
  prepare: PrepareAttempt,
  readResult: () => KnownResult,
): Promise<boolean> {
  const report = getUnitReport();
  report[verb] ??= sendWithRetry(verb, prepare).then((delivery) => {
    if (delivery === 'failed') report[verb] = undefined;
    if (delivery === 'proven') recordResult(report, readResult());
    return delivery !== 'failed';
  });
  return report[verb];
}

/**
 * The mastery score of the LMS has the last word about a pass. A lower score is
 * not sent as failed, because that would be final for the session while the
 * learner can still try again.
 */
function meetsMasteryScore(score: UnitScore): boolean {
  const { masteryScore } = getLaunchRules();
  if (masteryScore === undefined) return true;
  if (score?.scaled !== undefined && score.scaled >= masteryScore) return true;

  logger.info(
    score?.scaled === undefined
      ? 'Passed is not sent because the unit has no score for the mastery score'
      : 'Passed is not sent because the score is below the mastery score',
    { scaled: score?.scaled, masteryScore },
    'lms',
  );
  return false;
}

/** Resolves to whether the LMS accepted the statement. */
export async function sendUnitCompleted(): Promise<boolean> {
  if (!isNormalLaunch()) return false;
  if (acceptedResult().completed) return true;
  return sendOnce(
    'completed',
    async () => () => cmi5Instance.complete(),
    () => ({ completed: true }),
  );
}

/**
 * Sends passed if the score allows it. Another attempt after a failure takes the
 * grade of that moment from `readGrade`, because the learner can have tried the
 * activities again. Resolves to whether the LMS accepted the statement.
 */
export async function sendUnitPassed(
  score: UnitScore,
  readGrade: ReadGrade,
): Promise<boolean> {
  if (!isNormalLaunch()) return false;
  if (acceptedResult().passed) return true;
  const report = getUnitReport();
  if (report.passed) return report.passed;
  if (!meetsMasteryScore(score)) {
    recordResult(report, { heldBack: true });
    return false;
  }

  let grade: UnitGrade = { isPassed: true, score };
  return sendOnce(
    'passed',
    async (attempt) => {
      if (attempt > 0) {
        // After another load the store holds the record of that load.
        if (report.isCurrentLoad()) grade = (await readGrade()) ?? grade;
        if (!grade.isPassed) {
          logger.info(
            'Passed is not sent again because the unit is no longer passed',
            undefined,
            'lms',
          );
          return null;
        }
        if (!meetsMasteryScore(grade.score)) {
          recordResult(report, { heldBack: true });
          return null;
        }
      }
      const result = grade.score as ResultScore | null;
      return () => (result ? cmi5Instance.pass(result) : cmi5Instance.pass());
    },
    () => ({ passed: true, score: grade.score?.scaled }),
  );
}
