import { httpStatus, retryable } from './httpStatus';
import { isMissingDocument } from './isMissingDocument';
import { logger } from '../debug';
import { keepNewest, type PendingWrite } from '../delivery/keepNewest';
import { saveLine } from '../delivery/SaveLine';
import { cmi5Instance } from '../session/cmi5';
import { SlideChangedStatus } from '../types/SlideState';
import {
  acceptedResult,
  acceptedToStore,
  isAccepted,
  isNeededPassHeldBack,
  restoreAcceptedResult,
} from './AcceptedResult';
import {
  type CourseAUProgress,
  type SlideStatus,
  type CourseAUProgressInit,
  type SlideActivityStatus,
  createLessonProgress,
  getValidDirectiveMap,
  lessonProgressPercentage,
  isAUCompletedByMoveOn,
  isAUPassedByMoveOn,
  acceptsAnyAttempt,
  countProgressSteps,
  hasUnresolvedActivities,
  omittedActivityIds,
  slideOutcome,
  summarizeSlideActivities,
  getActivityStatusKey,
  readActivityId,
} from '@rapid-cmi5/cmi5-build-common';
import {
  readStoredScore,
  restorePassedScore,
  waitsForPass,
} from './PassedScore';

export {
  isActivityDataMissing,
  withoutUnshownDefaults,
  isAUCompletedByMoveOn,
  getFirstIncompleteSlideIndex,
  acceptsAnyAttempt,
  activityCheckFailed,
  blocksCompletion,
  hasSlideActivities,
} from '@rapid-cmi5/cmi5-build-common';

const COURSE_PROGRESS_STATE = '/states/courseAUProgress';

export function initializeCourseAUProgress(init: CourseAUProgressInit) {
  return createLessonProgress(
    init,
    new Date().toISOString(),
    getValidDirectiveMap,
    (message, slide) => logger.error(message, { slide }, 'lms'),
  );
}

export function calculateProgressPercentage(
  unit: CourseAUProgress,
  sessionProgress = 0,
) {
  return lessonProgressPercentage(
    unit,
    sessionProgress,
    () => acceptedResult().passed,
  );
}

export function getSlideChangedStatus(
  unit: CourseAUProgress,
  slideGuid: string,
): SlideChangedStatus {
  const slide = unit.progress.slideStatus[slideGuid];
  const next = slideOutcome(unit, slideGuid);
  if (!next) {
    logger.warn('Slide status not found for slideGuid', { slideGuid }, 'lms');
    return {
      wasCompleted: false,
      wasPassed: false,
      isNowCompleted: false,
      isNowPassed: false,
    };
  }
  const { completed: wasCompleted, passed: wasPassed } = slide;
  Object.assign(slide, next);
  return {
    wasCompleted,
    wasPassed,
    isNowCompleted: next.completed,
    isNowPassed: next.passed,
  };
}

export function isAUCompletedCheck(
  courseAUProgress: CourseAUProgress,
): boolean {
  return (
    isAccepted('auCompleted', courseAUProgress.courseStructure.moveOn) ||
    isAUCompletedByMoveOn(courseAUProgress)
  );
}

export function isAUPassed(courseAUProgress: CourseAUProgress): boolean {
  return (
    isAccepted('auPassed', courseAUProgress.courseStructure.moveOn) ||
    isAUPassedByMoveOn(courseAUProgress)
  );
}

function getCourseProgressStateId(activityId: string): string {
  return activityId + COURSE_PROGRESS_STATE;
}

/**
 * Credit from this session is kept, because a stored record also holds an entry
 * for every slide the learner has not finished yet.
 */
function mergeSlideStatus(
  session: SlideStatus,
  stored?: SlideStatus,
): SlideStatus {
  const earned = Object.fromEntries(
    Object.entries(session).filter(([, value]) => value),
  );
  return { ...session, ...stored, ...earned };
}

/**
 * A result from this session is newer than the stored one and replaces it,
 * unless that would take away credit the learner already had.
 */
function mergeActivityStatus(
  session: SlideActivityStatus,
  stored?: SlideActivityStatus,
): SlideActivityStatus {
  const losesCredit =
    (stored?.passed && !session.passed) ||
    (stored?.meetsCriteria && !session.meetsCriteria);
  return session.completed && !losesCredit
    ? session
    : { ...session, ...stored, slideIndex: session.slideIndex };
}

/**
 * Finds the stored result of an activity whose slide has another path now. Its id has
 * to stand for one activity in the lesson and for one result in the record.
 */
function findMovedResult(
  key: string,
  { type, slideGuid, completed }: SlideActivityStatus,
  { progress, slideActivitiesMeta }: CourseAUProgress,
  saved: CourseAUProgress['progress'],
): SlideActivityStatus | undefined {
  const id = key.slice(key.indexOf('::'));
  const hasId = (name: string) => name.endsWith(id);
  const { length } = Object.keys(progress.activityStatus).filter(hasId);
  const results = Object.entries(saved.activityStatus ?? {}).flatMap(
    ([name, status]) => (hasId(name) ? [status] : []),
  );
  const areUsable = results.every(
    (result) =>
      (!result.type || result.type === type) &&
      typeof result.slideGuid === 'string' &&
      !hasUnresolvedActivities(slideActivitiesMeta[result.slideGuid]) &&
      typeof (result.completedAt ?? '') === 'string' &&
      typeof (result.passedAt ?? '') === 'string',
  );
  if (completed || length !== 1 || !results.length || !areUsable) return;
  const latest = results.reduce((a, b) =>
    (b.completedAt ?? '') > (a.completedAt ?? '') ? b : a,
  );
  // After a rename, a store can hold copies of one attempt or of one pass. An entry
  // without a time can stand for a reset, so nothing is taken beside it.
  const isOneResult = results.every(
    (result) =>
      result === latest ||
      (result.passed === latest.passed &&
        ((result.completedAt && result.completedAt === latest.completedAt) ||
          (result.passedAt && result.passedAt === latest.passedAt))),
  );
  // A slide that the learner never opened gets no credit.
  const isOpened =
    saved.slideStatus?.[slideGuid]?.viewed ??
    !results.some((result) => progress.slideStatus[result.slideGuid]);
  // Older editors and the converter share these ids, so the questions must match.
  const { questions } = slideActivitiesMeta[slideGuid]?.[id.slice(2)] ?? {};
  const fields = ['originalData', 'activityContent', 'questions', 'question'];
  const read = (value: unknown) => JSON.stringify(value, fields);
  const content = { originalData: { activityContent: { questions } } };
  const isSameActivity =
    !['::quiz', '::code-runner-activity-1', '::COL'].includes(id) ||
    (!!questions?.length && read(content) === read(latest.metadata));
  return isOneResult && isOpened && isSameActivity
    ? { ...latest, slideGuid }
    : undefined;
}

/** The session maximum is kept outside the saved progress. */
export type SessionAU = CourseAUProgress & { sessionProgress?: number };

/** Merging the same stored record again leaves the progress unchanged. */
export function mergeRestoredProgress(
  currentProgress: CourseAUProgress,
  restoredProgress: CourseAUProgress,
): CourseAUProgress {
  const current = currentProgress.progress;
  const saved = restoredProgress.progress;
  // Keep saved grades that the current activity check could not recover.
  const retained = Object.entries(saved.activityStatus ?? {}).filter(
    ([key, status]) =>
      typeof status.slideGuid === 'string' &&
      (hasUnresolvedActivities(
        currentProgress.slideActivitiesMeta[status.slideGuid],
      ) ||
        omittedActivityIds(
          currentProgress.slideActivitiesMeta[status.slideGuid],
        )?.has(readActivityId(key, status.slideGuid) ?? '')) &&
      !current.activityStatus[key] &&
      key.startsWith(getActivityStatusKey(status.slideGuid, '')),
  );
  const restoreScore = ([key, status]: [string, SlideActivityStatus]) => {
    const id = readActivityId(key, status.slideGuid) ?? '';
    const metadata =
      currentProgress.slideActivitiesMeta[status.slideGuid]?.[id];
    const needsPass = !metadata || !acceptsAnyAttempt(metadata);
    return [key, restorePassedScore(status, needsPass)];
  };
  const merged: SessionAU = {
    ...currentProgress,
    progress: {
      ...current,
      slideStatus: Object.fromEntries(
        Object.entries(current.slideStatus).map(([key, status]) => [
          key,
          mergeSlideStatus(status, saved.slideStatus?.[key]),
        ]),
      ),
      activityStatus: Object.fromEntries([
        ...retained,
        ...Object.entries(current.activityStatus).map(([key, status]) =>
          restoreScore([
            key,
            mergeActivityStatus(
              status,
              saved.activityStatus?.[key] ??
                findMovedResult(key, status, currentProgress, saved),
            ),
          ]),
        ),
      ]),
    },
    lastUpdated: restoredProgress.lastUpdated || new Date().toISOString(),
    version: restoredProgress.version || currentProgress.version,
  };
  for (const { slideGuid } of merged.courseStructure.slides) {
    const slideStatus = merged.progress.slideStatus[slideGuid];
    const before = { ...slideStatus };
    getSlideChangedStatus(merged, slideGuid);
    // The activity result is already in the record, but scoring still has to
    // see this slide and the unit change, or it would not report them.
    if (slideStatus && isSlideBeingGraded(slideGuid)) {
      slideStatus.completed &&= before.completed;
      slideStatus.passed &&= before.passed;
    }
  }
  if (retained.length) {
    merged.progress.totalProgressSteps = countProgressSteps(
      merged.courseStructure.slides,
      merged.slideActivitiesMeta,
      merged.progress,
    ).total;
  }
  // A finished unit stays at 100% when content is added, unless the learner still
  // needs a pass that was held back. Only a result that the LMS accepted shows that
  // the unit was finished, because older players could store 100% before that.
  const { passed, completed } = acceptedResult();
  const staysFinished =
    saved.auProgress === 100 &&
    !!(passed || completed) &&
    !isNeededPassHeldBack(merged.courseStructure.moveOn);
  if (staysFinished) merged.sessionProgress = 100;
  merged.progress.auProgress = calculateProgressPercentage(
    merged,
    staysFinished ? 100 : 0,
  );
  merged.progress.auCompleted = isAUCompletedCheck(merged);
  merged.progress.auPassed = isAUPassed(merged);
  return merged;
}

/** Tells if the merged record holds work that the stored record does not have. */
export function hasUnsavedWork(
  merged: CourseAUProgress,
  stored: CourseAUProgress,
): boolean {
  const { slideStatus, activityStatus } = stored.progress;
  return (
    Object.entries(merged.progress.slideStatus).some(([key, status]) =>
      SLIDE_FLAGS.some((flag) => status[flag] && !slideStatus[key]?.[flag]),
    ) ||
    // Every graded result has its own time.
    Object.entries(merged.progress.activityStatus).some(
      ([key, { completedAt }]) =>
        completedAt !== activityStatus[key]?.completedAt,
    )
  );
}

/**
 * One load of the unit, from the blank record that the content loader puts in
 * the store until the next one. Mounting the player again loads the unit again
 * in the same module, so whatever was learned or started for an earlier record
 * must not count for the new one.
 */
interface ProgressLoad {
  /** The slides of the unit, as they are named in the stored record. */
  slideGuids: string[];
  /** The folder of the lesson, which most slide names start with. */
  lessonFolder: string;
  /** The record in the store is based on what the LRS holds. */
  isStoredProgressKnown: boolean;
  readFailed?: boolean;
  lastWrite?: Promise<unknown>;
  retrySave?: boolean;
  schedule?: () => void;
  readInFlight: Promise<CourseAUProgress | null> | null;
  /** The one save that all callers share while the stored record is unknown. */
  heldSave: Promise<void> | null;
  activityWrites: Map<string, PendingWrite>;
  /** Loaded with the first read, so that a later save can start at once. */
  store?: (typeof import('../redux/store'))['store'];
  /** The percentage before a recovery changed it, until one is reported. */
  progressBeforeRecovery?: number;
  /** One entry for each activity that is being graded. */
  gradings: Set<{ slideGuid: string }>;
  /** Slides whose passing statement is being sent. */
  slidePassingInFlight: Set<string>;
  /** Slides finished while the stored record was unknown, without their view. */
  finishedSlides: Set<string>;
}

const createProgressLoad = (
  slideGuids: string[] = [],
  lessonFolder = '',
): ProgressLoad => ({
  slideGuids,
  lessonFolder,
  isStoredProgressKnown: false,
  readInFlight: null,
  heldSave: null,
  activityWrites: new Map(),
  gradings: new Set(),
  slidePassingInFlight: new Set(),
  finishedSlides: new Set(),
});

let currentLoad = createProgressLoad();

// A missing record and a failed read need not change anything in Redux.
const recordListeners = new Set<() => void>();

export function subscribeToStoredProgress(listener: () => void) {
  recordListeners.add(listener);
  return () => recordListeners.delete(listener);
}

export function storedProgressState() {
  if (currentLoad.isStoredProgressKnown) return 'known';
  return currentLoad.readFailed ? 'failed' : 'pending';
}

function settleRecord(load: ProgressLoad, known: boolean) {
  if (load !== currentLoad) return;
  load.isStoredProgressKnown = known;
  load.readFailed = !known;
  recordListeners.forEach((listener) => listener());
}

/**
 * Starts a new load and returns its blank record. Nothing is saved from it
 * until the stored progress has been read for this load.
 */
export function beginCourseAUProgress(
  init: CourseAUProgressInit,
): CourseAUProgress {
  const progress = initializeCourseAUProgress(init);
  currentLoad = createProgressLoad(
    progress.courseStructure.slides.map(({ slideGuid }) => slideGuid),
    init.auJson.dirPath,
  );
  saveLine.startLoad();
  return progress;
}

/** Returns a check that turns false as soon as the unit is loaded again. */
export function trackProgressLoad(): () => boolean {
  const load = currentLoad;
  return () => load === currentLoad;
}

/**
 * Makes scoring the owner of the slide's credit until the returned function is
 * called. Until then nothing else may complete or pass the slide.
 */
export function beginGrading(slideGuid: string): () => void {
  const { gradings } = currentLoad;
  const grading = { slideGuid };
  gradings.add(grading);
  const endTracking = saveLine.trackGrading();
  return () => {
    gradings.delete(grading);
    endTracking();
  };
}

export function isSlideBeingGraded(slideGuid: string): boolean {
  return [...currentLoad.gradings].some(
    (grading) => grading.slideGuid === slideGuid,
  );
}

/**
 * Call this only after a stored record has been merged into the record in the
 * store. A missing document is the other way to know, see readStoredProgress.
 */
export function markStoredProgressApplied(): void {
  settleRecord(currentLoad, true);
  saveLine.confirmRead();
}

/** A recovery changes the percentage in the record without reporting it. */
export function isProgressUnreported(percentage: number): boolean {
  const { progressBeforeRecovery } = currentLoad;
  return (
    progressBeforeRecovery !== undefined &&
    progressBeforeRecovery !== percentage
  );
}

export function markProgressReported(): void {
  currentLoad.progressBeforeRecovery = undefined;
}

export function isStoredProgressKnown(): boolean {
  return currentLoad.isStoredProgressKnown;
}

/** Keeps a slide until the stored record tells if its view is still missing. */
export function rememberFinishedSlide(slideGuid: string): void {
  currentLoad.finishedSlides.add(slideGuid);
}

/** Returns the remembered slides once and forgets them. */
export function takeFinishedSlides(): string[] {
  const slideGuids = [...currentLoad.finishedSlides];
  currentLoad.finishedSlides.clear();
  return slideGuids;
}

/**
 * Reads the stored progress again and merges it into the record in the store.
 * Resolves to false, and changes nothing, when the read fails or the unit has
 * been loaded again in the meantime.
 */
async function recoverStoredProgress(
  load: ProgressLoad,
  activityId: string,
  unsavedProgress: CourseAUProgress,
  mayContinue = () => true,
): Promise<boolean> {
  // These modules import this one, so they can only be loaded on demand.
  const [
    { store },
    { courseAUProgressSel, setCourseAUProgress },
    { recordFinishedSlides, reportResumedCompletion },
  ] = await Promise.all([
    import('../redux/store'),
    import('../redux/auReducer'),
    import('./LmsStatementManager'),
  ]);
  // A read that starts now would belong to the later load.
  if (load !== currentLoad || !mayContinue()) return false;

  let restored: CourseAUProgress | null;
  try {
    const read = getCourseAUProgressFromLRS(activityId);
    // The learner reads that the record is not loaded only when that is true.
    if (!load.isStoredProgressKnown) saveLine.trackRead(read);
    restored = await read;
  } catch (error) {
    load.retrySave = retryable(httpStatus(error));
    load.schedule?.();
    logger.warn(
      'Course progress was not saved because the stored progress is unknown',
      { status: httpStatus(error) },
      'lms',
    );
    return false;
  }
  if (load !== currentLoad || !mayContinue()) return false;

  const session = courseAUProgressSel(store.getState()) ?? unsavedProgress;
  if (restored) {
    const merged = mergeRestoredProgress(session, restored);
    merged.lastUpdated = new Date().toISOString();
    store.dispatch(setCourseAUProgress(merged));
    markStoredProgressApplied();
    load.progressBeforeRecovery = session.progress.auProgress;

    recordFinishedSlides(store.dispatch, store.getState);
    reportResumedCompletion(restored, merged, session);
  } else if (load.isStoredProgressKnown) {
    recordFinishedSlides(store.dispatch, store.getState);
  }
  return load.isStoredProgressKnown;
}

export function watchFailedSaves(
  getUnit: () => CourseAUProgress | null | undefined,
  mayContinue: () => boolean,
  hasLostResult: () => boolean,
  report: (saving: Promise<boolean>) => Promise<unknown>,
) {
  const load = currentLoad;
  const delays = [5, 10, 20, 40, 60];
  let timer: ReturnType<typeof setTimeout>;
  let busy = false;
  const active = () =>
    load === currentLoad &&
    load.schedule === schedule &&
    mayContinue() &&
    saveLine.getState() !== 'sessionEnded';
  const save = async () => {
    if (!load.retrySave) return true;
    const unit = getUnit();
    const { activityId } = cmi5Instance.getLaunchParameters();
    if (
      !unit ||
      !(await recoverStoredProgress(load, activityId, unit, active)) ||
      !active()
    )
      return false;
    const merged = getUnit();
    if (!merged) return false;
    await persistSlideProgress(merged);
    return active() && !load.retrySave;
  };
  const schedule = (i = 0) => {
    if (busy || !active() || !load.retrySave) return;
    clearTimeout(timer);
    if (i < delays.length)
      timer = setTimeout(() => recover(i + 1), delays[i] * 1000);
  };
  const recover = (i: number) => {
    if (busy || !active()) return;
    if (!load.retrySave && (i > 0 || !hasLostResult())) return;
    clearTimeout(timer);
    busy = true;
    report(save())
      .finally(() => {
        busy = false;
        schedule(i);
      })
      .catch((error) =>
        logger.error(
          'Error recovering progress',
          { status: httpStatus(error) },
          'lms',
        ),
      );
  };
  const online = () => recover(0);
  load.schedule = schedule;
  schedule();
  window.addEventListener('online', online);
  return () => {
    load.schedule = undefined;
    clearTimeout(timer);
    window.removeEventListener('online', online);
  };
}

/**
 * The only way to write the progress document. Nothing is written until
 * the stored document is known, because the session starts from a blank record
 * that would replace the progress the learner already had. From then on every
 * save is requested in the same call, because the page can close before an
 * earlier save is answered. Two saves can therefore arrive in another order.
 */
export async function saveCourseAUProgressToLRS(
  courseAUProgress: CourseAUProgress,
): Promise<void> {
  const xapi = cmi5Instance?.xapi ?? null;
  if (!xapi) {
    saveLine.failToSend();
    throw new Error('An error occurred, XAPI null after authentication');
  }

  const load = currentLoad;
  if (load.isStoredProgressKnown) {
    return writeProgressDocument(load, xapi, courseAUProgress);
  }

  load.heldSave ??= saveOnceKnown(load, xapi, courseAUProgress).finally(() => {
    load.heldSave = null;
  });
  return load.heldSave;
}

async function saveOnceKnown(
  load: ProgressLoad,
  xapi: NonNullable<typeof cmi5Instance.xapi>,
  courseAUProgress: CourseAUProgress,
): Promise<void> {
  const { activityId } = cmi5Instance.getLaunchParameters();
  const isKnown = await recoverStoredProgress(
    load,
    activityId,
    courseAUProgress,
  );
  // The store now holds the record of a later load, which has its own saves.
  if (!isKnown || load !== currentLoad) return;

  await writeProgressDocument(load, xapi, courseAUProgress);
}

/**
 * Writes the record in the store, because the caller can hold a copy from
 * before the stored progress was merged. The given record is only used while
 * the store has none.
 */
async function writeProgressDocument(
  load: ProgressLoad,
  xapi: NonNullable<typeof cmi5Instance.xapi>,
  givenProgress: CourseAUProgress,
): Promise<void> {
  const latestProgress =
    load.store?.getState().au.courseAUProgress ?? givenProgress;
  const { actor, activityId } = cmi5Instance.getLaunchParameters();
  const accepted = acceptedToStore();
  // The stored flags say what the slides show. What the LMS accepted is stored
  // beside them, because it does not count for another enrolment or for every
  // rule, and the unit can then still need the result. It also needs one while it
  // waits for a pass after a lower retake.
  const { auCompleted, auPassed } = latestProgress.progress;
  const isWaiting = waitsForPass(latestProgress);
  const progress = {
    ...latestProgress.progress,
    auCompleted:
      auCompleted && !isWaiting && isAUCompletedByMoveOn(latestProgress),
    auPassed: auPassed && !isWaiting && isAUPassedByMoveOn(latestProgress),
  };
  try {
    const stateId = getCourseProgressStateId(activityId);
    // The learner reads about completion and scores, so the accepted results do
    // not make this save differ from an older one with the same progress.
    const content = JSON.stringify(progress);
    await keepNewest(load.activityWrites, stateId, content, async () => {
      if (load !== currentLoad) return;
      const write = xapi.createState({
        agent: actor,
        activityId,
        stateId,
        state: {
          progress,
          lastUpdated: latestProgress.lastUpdated,
          version: latestProgress.version,
          ...accepted,
        },
      });
      saveLine.trackSave(write, content);
      load.lastWrite = write;
      load.retrySave = false;
      try {
        await write;
      } catch (error) {
        if (write === load.lastWrite && retryable(httpStatus(error))) {
          load.retrySave = true;
          load.schedule?.();
        }
        throw error;
      }
    });
  } catch (error) {
    logger.error(
      'Error saving CourseAUProgress to LRS',
      { status: httpStatus(error) },
      'lms',
    );
    throw error;
  }
}

const SLIDE_FLAGS: Array<keyof SlideStatus> = [
  'viewed',
  'audioCompleted',
  'scrolledToBottom',
  'dwellCompleted',
  'completed',
  'passed',
  'failed',
];
/** Every version of the player has written these for each slide. */
const REQUIRED_SLIDE_FLAGS: Array<keyof SlideStatus> = [
  'viewed',
  'completed',
  'passed',
  'failed',
];
const ACTIVITY_FLAGS: Array<keyof SlideActivityStatus> = [
  'completed',
  'passed',
  'meetsCriteria',
];

/** A flag can be missing, but text such as "false" would count as true. */
function hasFlags(value: unknown, flags: string[]): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const fields = value as Record<string, unknown>;
  return flags.every((flag) =>
    ['boolean', 'undefined'].includes(typeof fields[flag]),
  );
}

function isStatusMap(value: unknown, flags: string[]): boolean {
  // The Moodle plugin returns an empty map as an empty list, which is what it
  // sends for the activities of a unit that has none.
  if (Array.isArray(value)) return value.length === 0;
  return (
    typeof value === 'object' &&
    value !== null &&
    Object.values(value).every((status) => hasFlags(status, flags))
  );
}

/**
 * The Moodle plugin returns a map with the keys "0" to "n-1" as a list. When the
 * slides of the unit have exactly these names, entry i belongs to slide "i", and
 * looking up the name in the list finds it. A list says less about its content
 * than a map does, so each entry has to show that it is the status of a slide.
 */
function isSlideList(value: unknown, slideGuids: string[]): boolean {
  return (
    Array.isArray(value) &&
    slideGuids.length > 0 &&
    slideGuids.every((_guid, index) => slideGuids.includes(String(index))) &&
    value.every(
      (status) =>
        hasFlags(status, SLIDE_FLAGS) &&
        REQUIRED_SLIDE_FLAGS.every((flag) => typeof status[flag] === 'boolean'),
    )
  );
}

function isProgressRecord(
  data: unknown,
  slideGuids: string[],
): data is CourseAUProgress {
  const progress = (data as Partial<CourseAUProgress> | undefined)?.progress;
  return (
    hasFlags(progress, ['auCompleted', 'auPassed']) &&
    (isStatusMap(progress?.slideStatus, SLIDE_FLAGS) ||
      isSlideList(progress?.slideStatus, slideGuids)) &&
    isStatusMap(progress?.activityStatus, ACTIVITY_FLAGS)
  );
}

/**
 * A renamed lesson has its slides in another folder than the stored record says.
 * Returns the record with the slide names of the opened lesson when all stored
 * paths lie in one other folder that is as deep as the lesson folder. The rest of
 * each path has to stay the same, so that a new slide gets no credit from an old
 * one with the same file name. Every other record is returned as it is.
 */
function moveToLessonFolder(
  record: CourseAUProgress,
  { lessonFolder, slideGuids }: ProgressLoad,
): CourseAUProgress {
  const { slideStatus, activityStatus } = record.progress;
  const stored = Object.keys(slideStatus);
  // A slide without a path is named by its position, which a rename keeps.
  const paths = stored.filter((guid) => guid.includes('/'));
  const depth = lessonFolder.split('/').length;
  const oldFolder = paths[0]?.split('/').slice(0, depth).join('/');
  if (
    !lessonFolder ||
    !oldFolder ||
    oldFolder === lessonFolder ||
    !paths.every((path) => path.startsWith(`${oldFolder}/`)) ||
    slideGuids.some((guid) => paths.includes(guid)) ||
    // Half of a surrogate pair cannot be encoded for the name of an activity.
    [lessonFolder, ...stored].some((path) => /\p{Surrogate}/u.test(path))
  ) {
    return record;
  }

  const move = (guid: string) =>
    guid.includes('/') ? lessonFolder + guid.slice(oldFolder.length) : guid;
  const activities: Array<[string, SlideActivityStatus]> = [];
  for (const [key, status] of Object.entries(activityStatus)) {
    if (!key.includes('::')) {
      // Older players named an activity without its slide. No slide reads it.
      activities.push([key, status]);
      continue;
    }
    // An activity counts only with the stored slide that its name was made from.
    if (!stored.includes(status.slideGuid)) return record;
    const id = readActivityId(key, status.slideGuid);
    if (id === undefined) return record;
    const slideGuid = move(status.slideGuid);
    activities.push([
      getActivityStatusKey(slideGuid, id),
      { ...status, slideGuid },
    ]);
  }
  return {
    ...record,
    progress: {
      ...record.progress,
      slideStatus: Object.fromEntries(
        Object.entries(slideStatus).map(([guid, status]) => [
          move(guid),
          status,
        ]),
      ),
      activityStatus: Object.fromEntries(activities),
    },
  };
}

/**
 * Decides what the LRS holds for the learner. Only two answers settle it:
 * - A missing document means that there is no record yet. This resolves to null,
 *   and saving is allowed from here on because there is nothing to lose.
 * - A document with the slide and activity maps is a record, if their flags are
 *   booleans. Saving is allowed once the caller has merged it into the store.
 *   It has the slide names of the opened lesson, also when the lesson was renamed.
 * Every other answer rejects and leaves the stored progress unknown. That
 * includes a successful response that is empty or holds something else.
 */
async function readStoredProgress(
  load: ProgressLoad,
  xapi: NonNullable<typeof cmi5Instance.xapi>,
  activityId: string,
): Promise<CourseAUProgress | null> {
  // This module is imported by the store, so it can only be loaded on demand.
  const storeModule = import('../redux/store');
  let data: unknown;
  try {
    const { actor } = cmi5Instance.getLaunchParameters();
    const state = await xapi.getState({
      agent: actor,
      activityId,
      stateId: getCourseProgressStateId(activityId),
    });
    data = state?.data;
    load.store = (await storeModule).store;
  } catch (error) {
    if (isMissingDocument(error)) {
      load.store = (await storeModule).store;
      settleRecord(load, true);
      return null;
    }

    logger.warn(
      'Could not read CourseAUProgress from LRS',
      { status: httpStatus(error) },
      'lms',
    );
    throw error;
  }

  if (!isProgressRecord(data, load.slideGuids)) {
    throw new Error('The LRS response is not a course progress record');
  }
  if (load === currentLoad) restoreAcceptedResult(data);
  // Read each score separately so the rest of the record keeps its credit.
  const { progress } = data;
  let activityStatus = progress.activityStatus;
  for (const [key, status] of Object.entries(progress.activityStatus)) {
    const score = readStoredScore(status.score);
    if (score === status.score) continue;
    if (activityStatus === progress.activityStatus) {
      activityStatus = { ...progress.activityStatus };
    }
    activityStatus[key] = { ...status, score };
  }
  if (activityStatus === progress.activityStatus)
    return moveToLessonFolder(data, load);
  return moveToLessonFolder(
    { ...data, progress: { ...progress, activityStatus } },
    load,
  );
}

/**
 * Callers that ask while a read is in flight share its result. Without a client
 * this resolves to null as well, but the stored progress stays unknown.
 */
export async function getCourseAUProgressFromLRS(
  activityId: string,
): Promise<CourseAUProgress | null> {
  const xapi = cmi5Instance.xapi;
  if (!xapi) {
    logger.warn(
      'XAPI unavailable when retrieving CourseAUProgress from LRS',
      undefined,
      'lms',
    );
    return null;
  }

  const load = currentLoad;
  load.readInFlight ??= readStoredProgress(load, xapi, activityId)
    .catch((error) => {
      if (!load.isStoredProgressKnown) settleRecord(load, false);
      throw error;
    })
    .finally(() => {
      load.readInFlight = null;
    });
  return load.readInFlight;
}

export async function persistSlideProgress(
  courseAUProgress: CourseAUProgress,
): Promise<void> {
  try {
    await saveCourseAUProgressToLRS(courseAUProgress);
  } catch (error) {
    logger.error(
      'Error saving CourseAUProgress to LRS after slide update',
      { status: httpStatus(error) },
      'lms',
    );
  }
}

export async function updateSlideStatus(
  courseAUProgress: CourseAUProgress,
  slideGuid: string,
  slideIndex: number,
  previousStatus?: Pick<SlideChangedStatus, 'wasCompleted' | 'wasPassed'>,
  activitySave?: Promise<void>,
): Promise<void> {
  const activities = courseAUProgress.slideActivitiesMeta[slideGuid];
  const slideStatus = courseAUProgress.progress.slideStatus[slideGuid];
  if (!activities || !slideStatus) return;
  const load = currentLoad;
  const { slidePassingInFlight } = load;

  // Share one definition of "done" with getSlideChangedStatus: both must honor
  // each activity's completionRequired, or a slide can be reported complete
  // here while the status recalculation disagrees.
  const { completed: allCompleted, passed: allPassed } =
    summarizeSlideActivities(courseAUProgress, slideGuid, activities);
  const wasCompleted = previousStatus?.wasCompleted ?? slideStatus.completed;
  const wasPassed = previousStatus?.wasPassed ?? slideStatus.passed;
  const shouldComplete = allCompleted && !wasCompleted;
  const shouldPass =
    allCompleted &&
    allPassed &&
    !wasPassed &&
    !slidePassingInFlight.has(slideGuid);

  if (!shouldComplete && !shouldPass) return;
  if (shouldPass) slidePassingInFlight.add(slideGuid);

  slideStatus.completed ||= allCompleted;
  slideStatus.passed ||= allPassed;

  try {
    const { sendSlideCompletedVerb, sendSlidePassingVerb } = await import(
      './LmsStatementManager'
    );

    if (shouldComplete) {
      sendSlideCompletedVerb(slideIndex).catch((error) => {
        logger.error(
          'Error sending slideCompleted verb',
          { status: httpStatus(error) },
          'lms',
        );
      });
    }

    // The unit result invites the learner to leave, so the save that carries the
    // grade is answered first. While the stored progress is unknown nothing is
    // being written, and the read that a save then waits for may never settle.
    const gradeSave = activitySave ?? persistSlideProgress(courseAUProgress);
    if (shouldComplete && load.isStoredProgressKnown) await gradeSave;

    if (shouldPass) {
      // The caller still has to evaluate the unit when this statement fails.
      await sendSlidePassingVerb(slideIndex).catch((error) => {
        logger.error(
          'Error sending slidePassing verb',
          { status: httpStatus(error) },
          'lms',
        );
      });
    }
    if (load.isStoredProgressKnown) await gradeSave;
  } finally {
    if (shouldPass) slidePassingInFlight.delete(slideGuid);
  }
}
