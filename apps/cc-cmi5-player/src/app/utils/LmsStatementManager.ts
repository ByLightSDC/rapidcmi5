import { httpStatus } from './httpStatus';
import { Dispatch } from '@reduxjs/toolkit';
import {
  ActivityScore,
  ActivityType,
  defaultPassingScore,
  getActivityTypeFromDisplayName,
  SlideActivityScore,
  SlideActivityType,
} from '@rapid-cmi5/cmi5-build-common';
import { config } from '@rapid-cmi5/ui';
import { ResultScore, Statement } from '@xapi/xapi';
import sha256 from 'crypto-js/sha256';
import { v4 as uuidv4 } from 'uuid';
import { logger } from '../debug';
import { notSavedYetNoticeMs } from '../delivery/policy';
import { setAuProgress, setCourseAUProgress } from '../redux/auReducer';
import {
  queueProgressToast,
  setUnitResult,
} from '../redux/progressNotificationReducer';
import { RootState } from '../redux/store';
import { cmi5Instance } from '../session/cmi5';
import type { UnitVerb } from '../session/unitStatementId';
import { CourseAUProgress, SlideStatus } from '../types/CourseAUProgress';
import { SlideChangedStatus } from '../types/SlideState';
import {
  acceptedResult,
  isAccepted,
  isPassMissing,
  restoreOwed,
} from './AcceptedResult';
import { getActivityStatusKey } from './ActivityStatusKey';
import { shouldReportAuProgress } from './AuProgressTransition';
import {
  calculateQuizScore,
  sendDetailedInteractionStatements,
} from './Cmi5Helpers';
import {
  beginGrading,
  calculateProgressPercentage,
  getSlideChangedStatus,
  isAUCompletedCheck,
  isAUPassed,
  isProgressUnreported,
  isSlideBeingGraded,
  isStoredProgressKnown,
  markProgressReported,
  persistSlideProgress,
  rememberFinishedSlide,
  saveCourseAUProgressToLRS,
  type SessionAU,
  takeFinishedSlides,
  trackProgressLoad,
  updateSlideStatus,
} from './CourseAUProgressHelpers';
import { checkForDevMode } from './DevMode';
import { createSlideActivityScore, gradeActivity } from './gradeActivity';
import {
  countedActivities,
  isLowerRetake,
  readPassedScore,
  waitsForPass,
} from './PassedScore';
import {
  buildActivityToast,
  buildUnitResult,
  getActivityTitle,
} from './ProgressNotifications';
import {
  askForOwedResults,
  isHighEnough,
  isResultOwed,
  type MayRepeat,
  noteOwedResults,
  sendUnitCompleted,
  sendUnitPassed,
  trackReport,
  UnitGrade,
  waitForReports,
  withdrawOwedPass,
} from './UnitStatements';

export type SlideEventType =
  | 'navigation'
  | 'scroll_complete'
  | 'dwell_complete'
  | 'audio_play'
  | 'audio_pause'
  | 'audio_complete'
  | 'audio_progress_25'
  | 'audio_progress_50'
  | 'audio_progress_75'
  | 'video_play'
  | 'video_pause'
  | 'video_complete'
  | 'video_progress_25'
  | 'video_progress_50'
  | 'video_progress_75'
  | 'video_fullscreen_enter'
  | 'video_fullscreen_exit';

export interface SlideViewedParams {
  slideGuid: string;
  slideName: string;
  slideNumber: number;
  makeProgress?: boolean;
  eventType: SlideEventType;
}

/** Ways a learner can earn credit for a slide that has no activities. */
export type SlideEngagementType = 'scroll_complete' | 'dwell_complete';

export interface SlideEngagedParams
  extends Omit<SlideViewedParams, 'eventType'> {
  eventType: SlideEngagementType;
}

export interface ActivityScoringParams {
  activityData: ActivityScore;
  slideGuid: string | null;
  slideIndex: number;
}

export const CMI5_VERBS = {
  LAUNCHED: 'http://adlnet.gov/expapi/verbs/launched',
  INITIALIZED: 'http://adlnet.gov/expapi/verbs/initialized',
  PASSED: 'http://adlnet.gov/expapi/verbs/passed',
  COMPLETED: 'http://adlnet.gov/expapi/verbs/completed',
  TERMINATED: 'http://adlnet.gov/expapi/verbs/terminated',
} as const;

export const XAPI_VERBS = {
  PROGRESS: 'http://adlnet.gov/expapi/verbs/progressed',
  ANSWERED: 'http://adlnet.gov/expapi/verbs/answered',
} as const;

export const RANGEOS_VERBS = {
  CLASS_EVENT: 'https://rangeos/verbs/classEvent',
  SLIDE_EVENT: 'https://rangeos/verbs/slideEvent',
  AU_PASSED: 'https://rangeos/verbs/auPassed',
  AU_COMPLETED: 'https://rangeos/verbs/auCompleted',
  SLIDE_COMPLETED: 'https://rangeos/verbs/slideCompleted',
  SLIDE_PASSING: 'https://rangeos/verbs/slidePassing',
  ACTIVITY_COMPLETED: 'https://rangeos/verbs/activityCompleted',
  ACTIVITY_PASSED: 'https://rangeos/verbs/activityPassed',
  ACTIVITY_FAILED: 'https://rangeos/verbs/activityFailed',
  SCENARIO_EVENT: 'https://rangeos/verbs/scenarioEvent',
  SLIDE_VIEWED: 'https://rangeos/verbs/SlideViewed',
  RANGEOS_OK: 'rangeos-ok',
} as const;

type StatementResult = Statement['result'];
type ActivityIdentifiers = {
  cmi5QuizId?: string;
  uuid?: string;
  scenarioUUID?: string;
  name?: string;
  scenarioName?: string;
};

type AuSnapshot = {
  progress: number;
  completed: boolean;
  passed: boolean;
};

const emptySlideStatus = (): SlideStatus => ({
  viewed: false,
  audioCompleted: false,
  scrolledToBottom: false,
  dwellCompleted: false,
  completed: false,
  passed: false,
  failed: false,
});

function getActivityId(activityContent: unknown): string {
  const content = activityContent as ActivityIdentifiers;
  return (
    content.cmi5QuizId ||
    content.uuid ||
    content.scenarioUUID ||
    content.name ||
    content.scenarioName ||
    SlideActivityType.UNKNOWN
  );
}

function getLaunchActivityId(): string {
  return cmi5Instance.getLaunchParameters().activityId;
}

function createBaseStatement(): Partial<Statement> {
  const launchParameters = cmi5Instance.getLaunchParameters();
  const contextTemplate = cmi5Instance.getLaunchData().contextTemplate;

  return {
    id: uuidv4(),
    actor: launchParameters.actor,
    context: {
      registration: launchParameters.registration,
      extensions: contextTemplate.extensions,
      contextActivities: contextTemplate.contextActivities,
    },
    timestamp: new Date().toISOString(),
  };
}

async function sendStatement(statement: Statement): Promise<void> {
  if (checkForDevMode()) return;

  const xapi = cmi5Instance.xapi;
  if (!xapi) throw new Error('XAPI is null - cannot send statement');

  try {
    await xapi.sendStatement({ statement: statement as any });
  } catch (error) {
    logger.error(
      'Error sending LRS statement',
      { status: httpStatus(error) },
      'lms',
    );
    throw error;
  }
}

function sendVerb(
  verbId: string,
  display: string,
  objectId?: string | (() => string),
  result?: StatementResult,
): Promise<void> {
  if (checkForDevMode()) return Promise.resolve();
  const resolvedObjectId =
    typeof objectId === 'function'
      ? objectId()
      : objectId || getLaunchActivityId();

  return sendStatement({
    ...createBaseStatement(),
    verb: { id: verbId, display: { 'en-US': display } },
    object: { objectType: 'Activity', id: resolvedObjectId },
    ...(result && { result }),
  } as Statement);
}

function slideActivityId(slideNumber: number): string {
  return `${getLaunchActivityId()}/slide-${slideNumber}`;
}

function activityObjectId(activityId: string): string {
  return `${getLaunchActivityId()}/activity/${encodeURIComponent(activityId)}`;
}

function scoreResult(score?: number): Partial<StatementResult> {
  // 0 is a meaningful score (a failed codeRunner or an ungraded scenario), so
  // check for absence rather than falsiness.
  return score === undefined
    ? {}
    : { score: { scaled: score / 100, raw: score, min: 0, max: 100 } };
}

export function sendInitializedVerb(): Promise<void> {
  return sendVerb(CMI5_VERBS.INITIALIZED, 'initialized');
}

/** Tells if the end of this visit was sent or is on its way. */
let isEnding: (() => boolean) | undefined;

export async function sendTerminatedVerb(): Promise<void> {
  isEnding = trackProgressLoad();
  try {
    await sendVerb(CMI5_VERBS.TERMINATED, 'terminated');
  } catch (error) {
    isEnding = undefined;
    throw error;
  }
}

export function sendRangeosAuthVerb(): Promise<void> {
  if (checkForDevMode()) return Promise.resolve();
  const hashedToken = sha256(cmi5Instance.getAuthToken()).toString();
  return sendVerb(
    `${config.AUTH_URL}/${hashedToken}`,
    RANGEOS_VERBS.RANGEOS_OK,
  );
}

export function sendClassEventVerb(classId: string): Promise<void> {
  return sendVerb(RANGEOS_VERBS.CLASS_EVENT, 'classEvent', undefined, {
    extensions: { 'https://rangeos/extensions/classId': classId },
  });
}

export function sendLegacySlideViewed(
  slideNumber: number,
  slideName: string,
): Promise<void> {
  return sendVerb(
    RANGEOS_VERBS.SLIDE_VIEWED,
    'SlideViewed',
    () => slideActivityId(slideNumber),
    {
      extensions: {
        'https://rangeos/verbs/SlideViewed/slide': slideName,
      },
    },
  );
}

export function sendSlideEventVerb(
  slideNumber: number,
  eventType: SlideEventType,
  slideName?: string,
): Promise<void> {
  return sendVerb(
    RANGEOS_VERBS.SLIDE_EVENT,
    'slideEvent',
    () => slideActivityId(slideNumber),
    {
      extensions: {
        'https://rangeos/extensions/slideEvent/type': eventType,
        'https://rangeos/extensions/slideEvent/slideNumber': slideNumber,
        ...(slideName && {
          'https://rangeos/extensions/slideEvent/slideName': slideName,
        }),
      },
    },
  );
}

export function sendSlideCompletedVerb(
  slideNumber: number,
  slideName?: string,
): Promise<void> {
  return sendVerb(
    RANGEOS_VERBS.SLIDE_COMPLETED,
    'slideCompleted',
    () => slideActivityId(slideNumber),
    {
      extensions: {
        'https://rangeos/extensions/slideCompleted/slideNumber': slideNumber,
        ...(slideName && {
          'https://rangeos/extensions/slideCompleted/slideName': slideName,
        }),
      },
    },
  );
}

export function sendSlidePassingVerb(
  slideNumber: number,
  slideName?: string,
): Promise<void> {
  return sendVerb(
    RANGEOS_VERBS.SLIDE_PASSING,
    'slidePassing',
    () => slideActivityId(slideNumber),
    {
      extensions: {
        'https://rangeos/extensions/slidePassing/slideNumber': slideNumber,
        ...(slideName && {
          'https://rangeos/extensions/slidePassing/slideName': slideName,
        }),
      },
    },
  );
}

export function sendActivityCompletedVerb(
  activityId: string,
  activityType: ActivityType,
  metadata?: Record<string, unknown>,
): Promise<void> {
  return sendVerb(
    RANGEOS_VERBS.ACTIVITY_COMPLETED,
    'activityCompleted',
    () => activityObjectId(activityId),
    {
      extensions: {
        'https://rangeos/extensions/activityCompleted/type': activityType,
        ...(metadata && {
          'https://rangeos/extensions/activityCompleted/metadata': metadata,
        }),
      },
    },
  );
}

export function sendActivityPassedVerb(
  activityId: string,
  activityType: ActivityType,
  score?: number,
  metadata?: Record<string, unknown>,
): Promise<void> {
  return sendVerb(
    RANGEOS_VERBS.ACTIVITY_PASSED,
    'activityPassed',
    () => activityObjectId(activityId),
    {
      ...scoreResult(score),
      extensions: {
        'https://rangeos/extensions/activityPassed/type': activityType,
        ...(metadata && {
          'https://rangeos/extensions/activityPassed/metadata': metadata,
        }),
      },
    },
  );
}

export function sendActivityFailedVerb(
  activityId: string,
  activityType: ActivityType,
  score?: number,
  metadata?: Record<string, unknown>,
): Promise<void> {
  return sendVerb(
    RANGEOS_VERBS.ACTIVITY_FAILED,
    'activityFailed',
    () => activityObjectId(activityId),
    {
      ...scoreResult(score),
      extensions: {
        'https://rangeos/extensions/activityFailed/type': activityType,
        ...(metadata && {
          'https://rangeos/extensions/activityFailed/metadata': metadata,
        }),
      },
    },
  );
}

export function sendScenarioEventVerb(
  scenarioId: string,
  eventType: string,
  eventData?: Record<string, unknown>,
  activityId?: string,
): Promise<void> {
  return sendVerb(RANGEOS_VERBS.SCENARIO_EVENT, 'scenarioEvent', undefined, {
    extensions: {
      ...(activityId && {
        'https://rangeos/extensions/activityId': activityId,
      }),
      'https://rangeos/extensions/scenarioEvent/scenarioId': scenarioId,
      'https://rangeos/extensions/scenarioEvent/eventType': eventType,
      ...(eventData && {
        'https://rangeos/extensions/scenarioEvent/eventData': eventData,
      }),
    },
  });
}

export function sendAuCompleteVerb(): Promise<void> {
  return sendVerb(RANGEOS_VERBS.AU_COMPLETED, 'auComplete');
}

export function sendAuPassedVerb(
  averageScores?: SlideActivityScore,
): Promise<void> {
  return sendVerb(
    RANGEOS_VERBS.AU_PASSED,
    'auPassed',
    undefined,
    averageScores
      ? {
          completion: true,
          success: true,
          score: averageScores as ResultScore,
        }
      : undefined,
  );
}

function calculateAverageScores(
  courseAUProgress: CourseAUProgress,
): SlideActivityScore | null {
  const scores = countedActivities(courseAUProgress)
    .map(([, status]) => readPassedScore(status) ?? status.score)
    .filter((score) => score !== undefined);

  if (!scores.length) return null;

  const total = scores.reduce<{ raw: number; min: number; max: number }>(
    (sum, score) => ({
      raw: sum.raw + score.raw,
      min: sum.min + score.min,
      max: sum.max + score.max,
    }),
    { raw: 0, min: 0, max: 0 },
  );

  const raw = Math.round(total.raw / scores.length);
  const min = Math.round(total.min / scores.length);
  const max = Math.round(total.max / scores.length);

  // scaled is derived rather than averaged separately, so the emitted
  // ResultScore cannot contradict itself.
  return { raw, min, max, scaled: max > 0 ? raw / max : 0 };
}

function getAuSnapshot(courseAUProgress: CourseAUProgress): AuSnapshot {
  return {
    progress: courseAUProgress.progress.auProgress,
    completed: courseAUProgress.progress.auCompleted,
    passed: courseAUProgress.progress.auPassed,
  };
}

function updateAuStatus(courseAUProgress: SessionAU): void {
  courseAUProgress.sessionProgress = calculateProgressPercentage(
    courseAUProgress,
    courseAUProgress.sessionProgress,
  );
  courseAUProgress.progress.auProgress = courseAUProgress.sessionProgress;
  courseAUProgress.progress.auCompleted = isAUCompletedCheck(courseAUProgress);
  courseAUProgress.progress.auPassed = isAUPassed(courseAUProgress);
  courseAUProgress.lastUpdated = new Date().toISOString();
}

function logAsyncError(promise: Promise<unknown>, message: string): void {
  void promise.catch((error) =>
    logger.error(message, { status: httpStatus(error) }, 'lms'),
  );
}

function announceAuPassed(
  averageScores: SlideActivityScore | null,
): Promise<void> {
  return sendAuPassedVerb(averageScores || undefined).catch((error) => {
    logger.error(
      'Error sending AU passed verb',
      { status: httpStatus(error) },
      'lms',
    );
  });
}

function announceAuCompleted(): Promise<void> {
  return sendAuCompleteVerb().catch((error) => {
    logger.error(
      'Error sending AU completed verb',
      { status: httpStatus(error) },
      'lms',
    );
  });
}

/**
 * Notes what the rule of the unit lets a report send, for the save before it. A
 * completion that stands in for a pass is noted only when the score is too low
 * for that pass. Otherwise it is sent again together with the pass.
 */
function noteReport(
  unit: CourseAUProgress,
  { completed, passed }: { completed: boolean; passed: boolean },
): void {
  const { moveOn = 'CompletedOrPassed' } = unit.courseStructure;
  const notesPass =
    passed && moveOn !== 'Completed' && moveOn !== 'NotApplicable';
  const isPassEnough =
    moveOn === 'Passed' ||
    (moveOn === 'CompletedOrPassed' &&
      notesPass &&
      isHighEnough(calculateAverageScores(unit)));
  noteOwedResults([
    ...(completed && !isPassEnough ? (['completed'] as const) : []),
    ...(notesPass ? (['passed'] as const) : []),
  ]);
}

/** Reads the grade that the activities of this moment give the unit. */
async function readUnitGrade(): Promise<UnitGrade | null> {
  // The store imports modules that import this one, so it is loaded on demand.
  const { store } = await import('../redux/store');
  const { courseAUProgress } = store.getState().au;
  if (!courseAUProgress) return null;

  const unit = cloneForSlideUpdate(courseAUProgress);
  // The credit of a slide is recorded only after its grading, so that the record
  // can still hold the credit of an earlier attempt.
  for (const { slideGuid } of unit.courseStructure.slides) {
    getSlideChangedStatus(unit, slideGuid);
  }
  return { isPassed: isAUPassed(unit), score: calculateAverageScores(unit) };
}

async function handleAuLMSProgress(
  makeProgress: boolean,
  progressPercentage: number,
  auCompleted: boolean,
  auPassed: boolean,
  courseAUProgress?: CourseAUProgress,
  mayRepeat?: MayRepeat,
): Promise<void> {
  if (checkForDevMode() || !makeProgress) return;
  await trackReport(
    sendAuProgress(
      progressPercentage,
      auCompleted,
      auPassed,
      courseAUProgress,
      mayRepeat,
    ),
  );
}

async function sendAuProgress(
  progressPercentage: number,
  auCompleted: boolean,
  auPassed: boolean,
  courseAUProgress?: CourseAUProgress,
  mayRepeat?: MayRepeat,
): Promise<void> {
  markProgressReported();
  try {
    await cmi5Instance.progress(progressPercentage);
  } catch (error) {
    logger.error(
      'Failed to send progress to LMS',
      { status: httpStatus(error) },
      'lms',
    );
  }

  if (!courseAUProgress || (!auPassed && !auCompleted)) return;
  await sendUnitResult(courseAUProgress, auCompleted, auPassed, mayRepeat);
}

async function sendUnitResult(
  courseAUProgress: CourseAUProgress,
  auCompleted: boolean,
  auPassed: boolean,
  mayRepeat?: MayRepeat,
): Promise<void> {
  // Which verbs we may send is decided by moveOn; whether we actually send them
  // is decided by auPassed/auCompleted. The mastery score of the LMS can still
  // hold a pass back.
  const averageScores = calculateAverageScores(courseAUProgress);
  const reportCompleted = async () => {
    if (!mayRepeat) await announceAuCompleted();
    return { sent: sendUnitCompleted(mayRepeat) };
  };
  const reportPassed = async () => {
    if (!mayRepeat) await announceAuPassed(averageScores);
    return { sent: sendUnitPassed(averageScores, readUnitGrade, mayRepeat) };
  };

  switch (courseAUProgress.courseStructure.moveOn || 'CompletedOrPassed') {
    case 'Passed':
      if (auPassed) await (await reportPassed()).sent;
      break;
    case 'Completed':
    case 'NotApplicable':
      if (auCompleted) await (await reportCompleted()).sent;
      break;
    case 'CompletedAndPassed': {
      // A statement that is being sent again must not hold back the other one.
      const completed = auCompleted ? await reportCompleted() : undefined;
      const passed = auPassed ? await reportPassed() : undefined;
      await Promise.all([completed?.sent, passed?.sent]);
      break;
    }
    case 'CompletedOrPassed':
    default: {
      if (!auPassed) {
        if (auCompleted) await (await reportCompleted()).sent;
        break;
      }
      const isPassed = await (await reportPassed()).sent;
      // The unit moves on with either verb, so completed stands in for a pass
      // that the LMS does not have.
      if (!isPassed && auCompleted) await sendUnitCompleted(mayRepeat);
    }
  }
}

/**
 * Reports a unit that only the merged record finishes. Removing an unfinished
 * slide can do that, and so can the stored and the session progress together.
 * What either record finished by itself has already been reported, and so has
 * what the LMS accepted before an older player lowered the stored record.
 * A unit that waits for a pass after a lower retake is saved as unfinished. Opening
 * it again reports nothing, unless the lesson no longer has or needs that pass, or
 * the LMS has the pass while the rule of the unit now asks for its completion too.
 * Returns true when it reports the unit, which also saves the record.
 */
export function reportResumedCompletion(
  restored: CourseAUProgress,
  merged: CourseAUProgress,
  session: CourseAUProgress,
): boolean {
  const isStillWaiting =
    waitsForPass(merged) &&
    !acceptedResult().passed &&
    Object.values(restored.progress.slideStatus).every(({ passed }) => passed);
  const isNew = (flag: 'auCompleted' | 'auPassed') =>
    merged.progress[flag] &&
    !isAccepted(flag, merged.courseStructure.moveOn) &&
    !restored.progress[flag] &&
    !session.progress[flag] &&
    !isStillWaiting;
  const completed = isNew('auCompleted');
  const passed = isNew('auPassed');
  if (!completed && !passed) return false;

  noteReport(merged, { completed, passed });
  logAsyncError(
    saveCourseAUProgressToLRS(merged),
    'Error saving reconciled course progress',
  );
  logAsyncError(
    handleAuLMSProgress(
      true,
      merged.progress.auProgress,
      completed,
      passed,
      merged,
    ),
    'Error reporting completion on resume',
  );
  return true;
}

/** Finds the results of a finished unit that were to be sent and are missing. */
function findOwed(unit: CourseAUProgress): {
  completed: boolean;
  passed: boolean;
} {
  const { moveOn } = unit.courseStructure;
  const { auCompleted, auPassed } = unit.progress;
  const isDue = !waitsForPass(unit);
  return {
    completed:
      isDue &&
      auCompleted &&
      !isAccepted('auCompleted', moveOn) &&
      isResultOwed('completed', null),
    passed:
      isDue && auPassed && isResultOwed('passed', calculateAverageScores(unit)),
  };
}

/** With this rule completed stands in for a pass that the LMS refuses. */
const hasStandIn = ({ courseStructure, progress }: CourseAUProgress) =>
  progress.auCompleted &&
  (courseStructure.moveOn ?? 'CompletedOrPassed') === 'CompletedOrPassed';

/**
 * Sends what an earlier visit could not deliver. The LMS is asked first, because
 * only the answer can have been lost. Nothing waits for this.
 */
export function reportOwedResults(getState: () => RootState): void {
  const { moveOn } = getState().au.courseAUProgress?.courseStructure ?? {};
  // With this rule the unit needs both, so neither waits for the other answer.
  const questions: UnitVerb[][] =
    moveOn === 'CompletedAndPassed'
      ? [['completed'], ['passed']]
      : [['completed', 'passed']];
  for (const verbs of questions) {
    logAsyncError(
      sendOwedResults(getState, verbs),
      'Error reporting the missing unit result',
    );
  }
}

async function sendOwedResults(
  getState: () => RootState,
  verbs: UnitVerb[],
): Promise<void> {
  const isCurrentLoad = trackProgressLoad();
  const isAnswered = await askForOwedResults(verbs);
  const unit = getState().au.courseAUProgress;
  // The next visit sends what is missing when the learner left meanwhile.
  const mayRepeat = () => isCurrentLoad() && !isEnding?.();
  if (!isAnswered || !unit || !mayRepeat()) return;
  const owed = findOwed(unit);
  const completed = owed.completed && verbs.includes('completed');
  const passed = owed.passed && verbs.includes('passed');
  if (!completed && !passed) return;
  await trackReport(
    sendUnitResult(unit, completed || hasStandIn(unit), passed, mayRepeat),
  );
}

/**
 * Reports a result that is missing after another attempt. An open report comes
 * first, because it can still deliver the result.
 */
async function reportOwedAfterAttempt(
  getState: () => RootState,
): Promise<void> {
  const isCurrentLoad = trackProgressLoad();
  const mayRepeat = () => isCurrentLoad() && !isEnding?.();
  await waitForReports();
  const unit = getState().au.courseAUProgress;
  if (!unit || !mayRepeat()) return;
  const { completed, passed } = findOwed(unit);
  if (!completed && !passed) return;
  await handleAuLMSProgress(
    true,
    unit.progress.auProgress,
    completed || hasStandIn(unit),
    passed,
    unit,
    mayRepeat,
  );
}

/**
 * Finds what the LMS does not have yet of a unit that a retake left as it was.
 * An earlier send can have failed, or the mastery score held the pass back. A
 * pass after a lower attempt reports that again, once no other activity waits for
 * such a pass. A unit without a move-on rule is reported by the lower attempt as
 * well, for an enrolment that has nothing.
 */
function findUnreported(
  unit: CourseAUProgress,
  isPassedAgain: boolean,
  isLower: boolean,
): { completed: boolean; passed: boolean } {
  const { moveOn } = unit.courseStructure;
  const hasRule = moveOn !== 'NotApplicable';
  const { auCompleted, auPassed } = unit.progress;
  const isDue = isPassedAgain ? !waitsForPass(unit) : isLower && !hasRule;
  return {
    completed: isDue && auCompleted && !isAccepted('auCompleted', moveOn),
    passed: isDue && hasRule && auPassed && !isAccepted('auPassed', moveOn),
  };
}

/**
 * Notifies the learner when the AU has just completed or passed. Both callers
 * already gate on shouldReportAuProgress, which is what keeps a resumed AU -
 * whose restored progress already says passed - from showing this again.
 */
function reportUnitResult(
  previousAu: AuSnapshot,
  currentAu: AuSnapshot,
  courseAUProgress: CourseAUProgress,
  dispatch: Dispatch,
): void {
  try {
    const unitResult = buildUnitResult({
      previous: previousAu,
      current: currentAu,
      courseAUProgress,
      averageScores: calculateAverageScores(courseAUProgress),
    });

    if (unitResult) dispatch(setUnitResult(unitResult));
  } catch (error) {
    // Learner-facing feedback must never prevent the AU verbs from going out.
    logger.error('Error building the unit result notification', error, 'lms');
  }
}

function cloneForSlideUpdate(
  courseAUProgress: CourseAUProgress,
): CourseAUProgress {
  return {
    ...courseAUProgress,
    progress: {
      ...courseAUProgress.progress,
      slideStatus: Object.fromEntries(
        Object.entries(courseAUProgress.progress.slideStatus).map(
          ([guid, status]) => [guid, { ...status }],
        ),
      ),
    },
  };
}

function sendSlideViewedStatements(params: SlideViewedParams): void {
  logAsyncError(
    sendLegacySlideViewed(params.slideNumber, params.slideName),
    'Error sending legacy SlideViewed to LRS',
  );
  logAsyncError(
    sendSlideEventVerb(params.slideNumber, params.eventType, params.slideName),
    'Error sending slideEvent to LRS',
  );
}

function sendSlideTransitionStatements(
  changes: SlideChangedStatus,
  slideNumber: number,
  slideName?: string,
): void {
  if (!changes.wasCompleted && changes.isNowCompleted) {
    logAsyncError(
      sendSlideCompletedVerb(slideNumber, slideName),
      'Error sending slideCompleted verb',
    );
  }
  if (!changes.wasPassed && changes.isNowPassed) {
    logAsyncError(
      sendSlidePassingVerb(slideNumber, slideName),
      'Error sending slidePassing verb',
    );
  }
}

export async function handleSlideViewed(
  params: SlideViewedParams,
  dispatch: Dispatch,
  getState: () => RootState,
): Promise<void> {
  await updateSlideProgress(params, dispatch, getState, (slideStatus) => {
    const wasViewed = slideStatus.viewed;
    slideStatus.viewed = true;
    if (!wasViewed) sendSlideViewedStatements(params);
    return true;
  });
}

/**
 * Records that the learner reached the bottom of a slide or stayed on it for
 * the dwell time — either one credits a slide that has no activities.
 * Opening a slide records no view until the stored progress has been restored,
 * and the learner can leave the slide before that. So the view that is missing
 * for the slide on display is recorded here too, or is remembered while nobody
 * knows if the stored record already has it.
 */
export async function handleSlideEngaged(
  params: SlideEngagedParams,
  dispatch: Dispatch,
  getState: () => RootState,
): Promise<void> {
  const flag =
    params.eventType === 'scroll_complete'
      ? 'scrolledToBottom'
      : 'dwellCompleted';

  await updateSlideProgress(params, dispatch, getState, (slideStatus) => {
    const isViewMissing =
      !slideStatus.viewed &&
      getState().navigation.activeTab === params.slideNumber;
    const canRecordView = isViewMissing && isStoredProgressKnown();
    if (isViewMissing && !canRecordView) {
      rememberFinishedSlide(params.slideGuid);
    }
    if (slideStatus[flag] && !canRecordView) return false;

    if (canRecordView) {
      slideStatus.viewed = true;
      sendSlideViewedStatements({ ...params, eventType: 'navigation' });
    }
    if (!slideStatus[flag]) {
      slideStatus[flag] = true;
      logAsyncError(
        sendSlideEventVerb(
          params.slideNumber,
          params.eventType,
          params.slideName,
        ),
        'Error sending slideEvent to LRS',
      );
    }
    return true;
  });
}

/**
 * Records the views of the slides that the learner finished before the stored
 * record was known. Call this when the record in the store is based on it, so
 * that only what is new earns credit and is reported. Returns true when it
 * recorded a view, which also saves the record.
 *
 * @param skippedSlide - The index of a slide that the caller records itself.
 */
export function recordFinishedSlides(
  dispatch: Dispatch,
  getState: () => RootState,
  skippedSlide?: number,
): boolean {
  const { courseStructure, progress } = getState().au.courseAUProgress ?? {};
  const finishedSlides = takeFinishedSlides();
  // A finished slide that already has its view counts as passed.
  const slides = (courseStructure?.slides ?? []).filter(
    ({ slideGuid, slideIndex }) =>
      slideIndex !== skippedSlide &&
      finishedSlides.includes(slideGuid) &&
      !progress?.slideStatus[slideGuid]?.passed,
  );
  for (const { slideGuid, slideIndex, slideTitle } of slides) {
    logAsyncError(
      handleSlideViewed(
        {
          slideGuid,
          slideName: slideTitle,
          slideNumber: slideIndex,
          eventType: 'navigation',
        },
        dispatch,
        getState,
      ),
      'Error recording the view of a finished slide',
    );
  }
  return slides.length > 0;
}

/**
 * Shared tail for every slide-level event: apply the change, recompute the
 * slide and AU status, persist, and report any transitions.
 * `applyChange` returns false when it changed nothing, which skips the rest.
 */
async function updateSlideProgress(
  params: Omit<SlideViewedParams, 'eventType'>,
  dispatch: Dispatch,
  getState: () => RootState,
  applyChange: (slideStatus: SlideStatus) => boolean,
): Promise<void> {
  const { slideGuid, makeProgress = true } = params;

  try {
    const currentProgress = getState().au.courseAUProgress;
    if (!currentProgress) {
      logger.error('No courseAUProgress available', undefined, 'lms');
      return;
    }

    const updatedProgress = cloneForSlideUpdate(currentProgress);
    const slideStatus = updatedProgress.progress.slideStatus[slideGuid];
    if (!slideStatus) {
      logger.warn('Slide status not found', { slideGuid }, 'lms');
      return;
    }

    const previousAu = getAuSnapshot(currentProgress);
    const wasCompleted = slideStatus.completed;
    if (!applyChange(slideStatus)) return;

    // Scoring reports what the activity changes, so only keep the event here.
    if (isSlideBeingGraded(slideGuid)) {
      updatedProgress.lastUpdated = new Date().toISOString();
      dispatch(setCourseAUProgress(updatedProgress));
      logAsyncError(
        saveCourseAUProgressToLRS(updatedProgress),
        'Error saving CourseAUProgress to LRS',
      );
      return;
    }

    const changes = getSlideChangedStatus(updatedProgress, slideGuid);
    if (makeProgress || !wasCompleted) updateAuStatus(updatedProgress);
    else updatedProgress.lastUpdated = new Date().toISOString();
    const currentAu = getAuSnapshot(updatedProgress);
    const isChanged = shouldReportAuProgress(previousAu, currentAu);
    if (makeProgress && isChanged) noteReport(updatedProgress, currentAu);

    dispatch(setCourseAUProgress(updatedProgress));
    dispatch(setAuProgress(updatedProgress.progress.auProgress));

    sendSlideTransitionStatements(
      changes,
      params.slideNumber,
      params.slideName,
    );

    if (changes.isNowCompleted || changes.isNowPassed || makeProgress) {
      logAsyncError(
        saveCourseAUProgressToLRS(updatedProgress),
        'Error saving CourseAUProgress to LRS',
      );
    }

    if (isChanged) {
      reportUnitResult(previousAu, currentAu, updatedProgress, dispatch);
      logAsyncError(
        handleAuLMSProgress(
          makeProgress,
          currentAu.progress,
          currentAu.completed,
          currentAu.passed,
          updatedProgress,
        ),
        'Error reporting AU progress',
      );
    } else if (isProgressUnreported(currentAu.progress)) {
      logAsyncError(
        handleAuLMSProgress(makeProgress, currentAu.progress, false, false),
        'Error reporting AU progress',
      );
    }
  } catch (error) {
    logger.error(
      'Error updating slide progress',
      { status: httpStatus(error) },
      'lms',
    );
  }
}

function resolveSlideGuid(
  courseAUProgress: CourseAUProgress,
  activityId: string,
  slideIndex: number,
  suppliedSlideGuid: string | null,
): string {
  if (suppliedSlideGuid) return suppliedSlideGuid;

  const matchingSlides = Object.entries(courseAUProgress.slideActivitiesMeta)
    .filter(([, activities]) => activities[activityId])
    .map(([slideGuid]) => slideGuid);

  if (matchingSlides.length === 1) return matchingSlides[0];

  const indexedSlideGuid =
    courseAUProgress.courseStructure.slides[slideIndex]?.slideGuid;
  if (indexedSlideGuid && matchingSlides.includes(indexedSlideGuid)) {
    return indexedSlideGuid;
  }

  return matchingSlides[0] || indexedSlideGuid || `slide-${slideIndex}`;
}

type ScenarioScore = {
  completedTasks?: number;
  totalTasks?: number;
  allCompleted?: boolean;
  autoGraderResults?: unknown[];
};

function calculateActivityScore(
  activityData: ActivityScore,
  activityType: ActivityType,
): { score: SlideActivityScore; passingScore: number } {
  if (activityType === SlideActivityType.CODE_RUNNER) {
    const response = activityData.scoreData as { isSuccess?: boolean };
    return {
      score: createSlideActivityScore(response?.isSuccess ? 100 : 0, 0, 100),
      passingScore: 100,
    };
  }

  if (
    activityType === SlideActivityType.SCENARIO ||
    activityType === SlideActivityType.CONSOLES
  ) {
    const response = activityData.scoreData as ScenarioScore;
    let completedTasks = response?.completedTasks || 0;
    // No `|| 1` here: a scenario with no tasks scores 0, which is what the
    // `totalTasks > 0` guard below was always meant to express.
    let totalTasks = response?.totalTasks || 0;

    if (response?.autoGraderResults?.length === 0 && response.allCompleted) {
      completedTasks = 1;
      totalTasks = 1;
    }

    const percentage =
      totalTasks > 0 ? Math.min(100, (completedTasks / totalTasks) * 100) : 0;
    return {
      score: createSlideActivityScore(percentage, 0, 100),
      passingScore: 100,
    };
  }

  const quizScore = calculateQuizScore(
    activityData.activityContent,
    activityData.scoreData,
    activityType,
  );
  return {
    score: createSlideActivityScore(
      quizScore.raw,
      quizScore.min,
      quizScore.max,
    ),
    passingScore:
      (activityData.activityContent as { passingScore?: number })
        .passingScore ?? defaultPassingScore,
  };
}

async function sendActivityInteractions(
  activityData: ActivityScore,
  activityType: ActivityType,
  attempt?: number,
): Promise<void> {
  if (
    checkForDevMode() ||
    activityType === SlideActivityType.CODE_RUNNER ||
    activityType === SlideActivityType.SCENARIO
  ) {
    return;
  }

  try {
    await sendDetailedInteractionStatements(
      activityData.activityContent,
      activityData.scoreData,
      attempt,
      activityType,
    );
  } catch (error) {
    logger.error(
      'Failed to send detailed interaction statements',
      { status: httpStatus(error) },
      'lms',
    );
  }
}

function cloneCurrentProgress(
  getState: () => RootState,
): CourseAUProgress | null {
  const progress = getState().au.courseAUProgress;
  return progress ? cloneForSlideUpdate(progress) : null;
}

function ensureSlideStatus(
  courseAUProgress: CourseAUProgress,
  slideGuid: string,
): void {
  courseAUProgress.progress.slideStatus[slideGuid] ||= emptySlideStatus();
}

function saveUpdatedProgress(
  courseAUProgress: CourseAUProgress,
  dispatch: Dispatch,
): void {
  dispatch(setCourseAUProgress(courseAUProgress));
  dispatch(setAuProgress(courseAUProgress.progress.auProgress));
  logAsyncError(
    saveCourseAUProgressToLRS(courseAUProgress),
    'Error saving CourseAUProgress to LRS after activity completion',
  );
}

export async function handleActivityScoring(
  params: ActivityScoringParams,
  dispatch: Dispatch,
  getState: () => RootState,
): Promise<void> {
  const { activityData } = params;
  const courseAUProgress = getState().au.courseAUProgress;
  if (!courseAUProgress) {
    logger.error(
      'No courseAUProgress available for activity completion',
      undefined,
      'lms',
    );
    return;
  }

  let endGrading: (() => void) | undefined;
  try {
    const outcomeId = getActivityId(activityData.activityContent);
    const activityType = getActivityTypeFromDisplayName(
      activityData.activityType,
    ) as ActivityType;
    // Team progress is keyed by the scenario UUID even when statements use a quiz ID.
    const activityId =
      activityType === SlideActivityType.CONSOLES
        ? (activityData.activityContent as ActivityIdentifiers).uuid ||
          outcomeId
        : outcomeId;
    const slideGuid = resolveSlideGuid(
      courseAUProgress,
      activityId,
      params.slideIndex,
      params.slideGuid,
    );
    const slideIndex =
      courseAUProgress.courseStructure.slides.find(
        (slide) => slide.slideGuid === slideGuid,
      )?.slideIndex ?? params.slideIndex;

    const { score, passingScore } = calculateActivityScore(
      activityData,
      activityType,
    );
    const statusKey = getActivityStatusKey(slideGuid, activityId);
    const attempt = getState().progressNotification?.attempts[statusKey];
    const wasLower = isLowerRetake(
      courseAUProgress.progress.activityStatus[statusKey],
    );
    endGrading = beginGrading(slideGuid);

    const grading = gradeActivity(
      activityId,
      slideIndex,
      slideGuid,
      activityType,
      score,
      passingScore,
      {
        originalData: activityData,
        calculatedScore: score,
      },
      courseAUProgress,
      outcomeId,
    );
    // Grading records the result synchronously before requesting the attempt
    // number or sending statements. The page can close while either is pending.
    const graded = getState().au.courseAUProgress;
    // The early record has to hold the note as well, because the page can close now.
    if (
      graded?.progress.activityStatus[statusKey]?.passed &&
      !waitsForPass(graded)
    ) {
      restoreOwed('passed');
    }
    const gradeSave =
      isStoredProgressKnown() &&
      graded &&
      graded.progress.activityStatus[statusKey] !==
        courseAUProgress.progress.activityStatus[statusKey]
        ? persistSlideProgress(graded)
        : undefined;
    const gradeResult = await grading;
    await sendActivityInteractions(
      activityData,
      activityType,
      gradeResult.attempt,
    );

    const pendingProgress = cloneCurrentProgress(getState);
    if (!pendingProgress) {
      logger.error(
        'Course progress disappeared after grading',
        undefined,
        'lms',
      );
      return;
    }

    if (!pendingProgress.slideActivitiesMeta[slideGuid]?.[activityId]) {
      logger.error(
        'Activity metadata not found after grading',
        { activityId, activityType, slideGuid },
        'lms',
      );
      return;
    }

    ensureSlideStatus(pendingProgress, slideGuid);
    const slideChanges = getSlideChangedStatus(pendingProgress, slideGuid);

    // This owns activity-slide statements. Do not send slidePassing again here.
    await updateSlideStatus(
      pendingProgress,
      slideGuid,
      slideIndex,
      slideChanges,
      gradeSave,
    );

    // updateSlideStatus waits for the grade save only when the slide changes.
    if (gradeSave) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const limit = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, notSavedYetNoticeMs);
      });
      await Promise.race([gradeSave, limit]).finally(() => clearTimeout(timer));
    }

    // Grading already stored the activity result. Recompute its slide against the latest state.
    const current = getState().au.courseAUProgress;
    if (!current?.slideActivitiesMeta[slideGuid]?.[activityId]) return;
    const previousAu = getAuSnapshot(current);
    const updatedProgress = cloneForSlideUpdate(current);
    ensureSlideStatus(updatedProgress, slideGuid);
    getSlideChangedStatus(updatedProgress, slideGuid);
    updateAuStatus(updatedProgress);
    const status = updatedProgress.progress.activityStatus[statusKey];
    const currentAu = getAuSnapshot(updatedProgress);
    const isChanged = shouldReportAuProgress(previousAu, currentAu);
    const unreported = findUnreported(
      updatedProgress,
      wasLower && gradeResult.passed,
      isLowerRetake(status),
    );
    if (!isChanged && !gradeResult.passed) withdrawOwedPass();
    const isPassDue =
      gradeResult.passed &&
      currentAu.passed &&
      !waitsForPass(updatedProgress) &&
      isPassMissing();
    noteReport(
      updatedProgress,
      isChanged
        ? currentAu
        : { ...unreported, passed: unreported.passed || isPassDue },
    );
    saveUpdatedProgress(updatedProgress, dispatch);

    try {
      // A grade can finish saving after the learner has moved on.
      if (
        getState().navigation.activeTab === slideIndex &&
        getState().progressNotification?.attempts[statusKey] === attempt
      ) {
        dispatch(
          queueProgressToast({
            activityKey: statusKey,
            ...buildActivityToast({
              activityTypeLabel: activityData.activityType,
              activityTitle: getActivityTitle(
                activityData.activityContent,
                activityData.activityType,
              ),
              labTaskCount:
                activityData.scoreData && 'totalTasks' in activityData.scoreData
                  ? activityData.scoreData.totalTasks
                  : undefined,
              result: gradeResult,
              isPassKept: status?.passed,
              metadata:
                updatedProgress.slideActivitiesMeta[slideGuid][activityId],
            }),
          }),
        );
      }
    } catch (error) {
      // A missing toast is recoverable; a missing statement is not.
      logger.error('Error building the activity toast', error, 'lms');
    }

    if (isChanged) {
      reportUnitResult(previousAu, currentAu, updatedProgress, dispatch);
      await handleAuLMSProgress(
        true,
        currentAu.progress,
        currentAu.completed,
        currentAu.passed,
        updatedProgress,
      );
    } else if (unreported.completed || unreported.passed) {
      await handleAuLMSProgress(
        true,
        currentAu.progress,
        unreported.completed,
        unreported.passed,
        updatedProgress,
      );
    } else {
      // The unit did not change, so only the percentage is sent.
      if (isProgressUnreported(currentAu.progress)) {
        await handleAuLMSProgress(true, currentAu.progress, false, false);
      }
      // An open report can stall, and the grading does not wait for that.
      logAsyncError(
        reportOwedAfterAttempt(getState),
        'Error reporting the missing unit result',
      );
    }
  } catch (error) {
    logger.error(
      'Error in handleActivityScoring',
      { status: httpStatus(error) },
      'lms',
    );
  } finally {
    endGrading?.();
  }
}
