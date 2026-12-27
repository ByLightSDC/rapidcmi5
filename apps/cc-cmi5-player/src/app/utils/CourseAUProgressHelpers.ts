import { directiveFromMarkdown } from 'mdast-util-directive';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { directive } from 'micromark-extension-directive';
import { EXIT, SKIP, visit } from 'unist-util-visit';
import { httpStatus } from './httpStatus';
import {
  ActivityScore,
  CourseAU,
  getValidDirectiveMap,
  isSupportedDirectiveName,
  SlideActivityStatus,
  SlideActivityType,
} from '@rapid-cmi5/cmi5-build-common';
import { logger } from '../debug';
import { saveLine } from '../delivery/SaveLine';
import { cmi5Instance } from '../session/cmi5';
import {
  AddedContent,
  CourseAUProgress,
  CourseAUProgressInit,
  CourseStructure,
  ProgressTracking,
  SlideActivityMetadata,
  SlideIdentifier,
  SlideStatus,
} from '../types/CourseAUProgress';
import { SlideChangedStatus } from '../types/SlideState';
import { getActivityStatus, getActivityStatusKey } from './ActivityStatusKey';
import { calculateAverageScores } from './UnitScore';

type ActivityMetadataMap = Record<string, SlideActivityMetadata>;
type ActivityDirectiveData = {
  completionRequired?: string;
  moveOnCriteria?: string;
  passingScore?: number;
  questions?: unknown[];
  ksats?: unknown[];
};

const COURSE_PROGRESS_STATE = '/states/courseAUProgress';
const DEFAULT_MOVE_ON: CourseStructure['moveOn'] = 'CompletedOrPassed';

const moveOnCriteriaMap: Record<string, CourseStructure['moveOn']> = {
  completed: 'Completed',
  passed: 'Passed',
  'completed-and-passed': 'CompletedAndPassed',
  'completed-or-passed': 'CompletedOrPassed',
  'not-applicable': 'NotApplicable',
};

function createSlideIdentifiers(auJson: CourseAU): SlideIdentifier[] {
  const slides = auJson.slides ?? [];
  const paths = slides.map((slide, i) => slide.filepath || `slide-${i}`);
  const reserved = new Set(paths);
  const occurrences = new Map<string, number>();
  return slides.map((slide, slideIndex) => {
    // Keep the saved key for the first occurrence and avoid collisions with authored paths.
    const path = paths[slideIndex];
    let occurrence = (occurrences.get(path) ?? 0) + 1;
    while (occurrence > 1 && reserved.has(`${path}#${occurrence}`)) {
      occurrence++;
    }
    occurrences.set(path, occurrence);
    return {
      slideIndex,
      slideGuid: occurrence === 1 ? path : `${path}#${occurrence}`,
      slideTitle: slide.slideTitle || `Slide ${slideIndex + 1}`,
    };
  });
}

function createMetadata(
  type: SlideActivityType,
  data: ActivityDirectiveData,
  defaultRequirement: string,
  passingScore = data.passingScore,
): SlideActivityMetadata {
  return {
    type,
    completionRequired:
      data.completionRequired || data.moveOnCriteria || defaultRequirement,
    passingScore,
    questions: data.questions || [],
    ksats: (data.ksats || []) as SlideActivityMetadata['ksats'],
  };
}

export function isActivityDataMissing(name: string, data: unknown): boolean {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  if (!isSupportedDirectiveName(name) || name === SlideActivityType.DOWNLOAD)
    return false;
  if (!Object.keys(data).length) return true;
  if (name !== SlideActivityType.QUIZ && name !== SlideActivityType.CTF)
    return false;
  return (
    !('questions' in data) ||
    (Array.isArray(data.questions) && !data.questions.length)
  );
}

// Only inspect rejected activities when the validated map may have omitted one.
// Use the same Markdown grammar so examples in code fences stay examples.
function hasMissingActivityData(content: string, validCount: number) {
  const candidates = content.match(
    /:::(?:quiz|ctf|scenario|consoles|codeRunner)\b/g,
  );
  if (!candidates || candidates.length <= validCount) return false;

  const root = fromMarkdown(content, {
    extensions: [directive()],
    mdastExtensions: [directiveFromMarkdown()],
  });
  let missing = false;
  visit(root, 'containerDirective', (node) => {
    // Without their parent blocks, these two were blank on the release.
    if (node.name === 'statement' || node.name === 'quoteContent') return;
    if (
      node.name !== SlideActivityType.QUIZ &&
      node.name !== SlideActivityType.CTF
    )
      return SKIP;
    const body = node.children[0];
    const first = body?.type === 'paragraph' ? body.children[0] : body;
    if (first?.type !== 'text' && first?.type !== 'code') return;
    let data: unknown;
    try {
      data = JSON.parse(first.value);
    } catch {
      // Unreadable JSON has no activity requirement.
      return;
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) return;
    // The validated map decides credit for supplied question lists.
    if ('questions' in data) return SKIP;
    missing = true;
    return EXIT;
  });
  return missing;
}

function parseActivityMetadata(slideContent: string): ActivityMetadataMap {
  const activities: ActivityMetadataMap = {};
  const directives = getValidDirectiveMap(slideContent);

  for (const data of directives.quiz) {
    activities[data.cmi5QuizId] = createMetadata(
      SlideActivityType.QUIZ,
      data,
      'passed',
    );
  }

  for (const data of directives.ctf) {
    activities[data.cmi5QuizId] = createMetadata(
      SlideActivityType.CTF,
      data,
      'attempted',
    );
  }

  for (const data of directives.codeRunner) {
    activities[data.cmi5QuizId] = createMetadata(
      SlideActivityType.CODE_RUNNER,
      data,
      'passed',
      100,
    );
  }

  for (const data of directives.scenario) {
    activities[data.uuid || data.name] = createMetadata(
      SlideActivityType.SCENARIO,
      data,
      'passed',
      100,
    );
  }

  for (const data of directives.consoles) {
    activities[data.uuid || data.name] = createMetadata(
      SlideActivityType.CONSOLES,
      data,
      'passed',
      100,
    );
  }

  if (hasMissingActivityData(slideContent, Object.keys(activities).length))
    unresolved.set(activities, 'missing');
  return activities;
}

// The metadata for this load survives navigation and resume. Keep the mark
// outside the record so a later launch checks the course again.
const unresolved = new WeakMap<ActivityMetadataMap, 'unchecked' | 'missing'>();

function createSlideActivities(
  { auJson, unreadableSlides }: CourseAUProgressInit,
  slides: SlideIdentifier[],
): CourseAUProgress['slideActivitiesMeta'] {
  return Object.fromEntries(
    slides.map(({ slideGuid, slideIndex }) => {
      const { content } = auJson.slides[slideIndex];
      const activities: ActivityMetadataMap = {};
      if (unreadableSlides?.has(slideIndex)) {
        unresolved.set(activities, 'unchecked');
        logger.error(
          'Slide content is not text',
          { slide: slideIndex + 1 },
          'lms',
        );
      } else if (typeof content === 'string') {
        try {
          return [slideGuid, parseActivityMetadata(content)];
        } catch {
          unresolved.set(activities, 'unchecked');
          logger.error(
            'Could not check slide activities',
            { slide: slideIndex + 1 },
            'lms',
          );
        }
      }
      return [slideGuid, activities];
    }),
  );
}

function createSlideStatuses(
  slides: SlideIdentifier[],
): CourseAUProgress['progress']['slideStatus'] {
  return Object.fromEntries(
    slides.map((slide) => [
      slide.slideGuid,
      {
        viewed: false,
        audioCompleted: false,
        scrolledToBottom: false,
        dwellCompleted: false,
        completed: false,
        passed: false,
        failed: false,
      } satisfies SlideStatus,
    ]),
  );
}

function createActivityStatuses(
  slides: SlideIdentifier[],
  slideActivities: CourseAUProgress['slideActivitiesMeta'],
): CourseAUProgress['progress']['activityStatus'] {
  const statuses: Record<string, SlideActivityStatus> = {};
  const slideIndexes = new Map(
    slides.map(({ slideGuid, slideIndex }) => [slideGuid, slideIndex]),
  );

  for (const [slideGuid, activities] of Object.entries(slideActivities)) {
    for (const [activityId, metadata] of Object.entries(activities)) {
      statuses[getActivityStatusKey(slideGuid, activityId)] = {
        type: metadata.type,
        slideIndex: slideIndexes.get(slideGuid) ?? -1,
        slideGuid,
        completed: false,
        passed: false,
      };
    }
  }

  return statuses;
}

function countProgressSteps(
  slides: SlideIdentifier[],
  slideActivitiesMeta: CourseAUProgress['slideActivitiesMeta'],
  progress?: CourseAUProgress['progress'],
) {
  let total = slides.length;
  let done = 0;
  for (const { slideGuid } of slides) {
    if (progress?.slideStatus[slideGuid]?.passed) done++;

    const activities = slideActivitiesMeta[slideGuid] || {};
    for (const [activityId, metadata] of Object.entries(activities)) {
      if (metadata.completionRequired === 'not-applicable') continue;
      total++;
      if (!progress) continue;
      const status = getActivityStatus(
        progress.activityStatus,
        slideGuid,
        activityId,
      );
      // Older grades can record a failed submission as missing completion credit.
      const credited =
        metadata.completionRequired === 'completed'
          ? status?.completed
          : status?.meetsCriteria;
      if (credited) done++;
    }
  }
  // A saved result still counts when this load cannot read its requirement.
  if (progress) {
    for (const [key, status] of Object.entries(progress.activityStatus)) {
      const activities = slideActivitiesMeta[status.slideGuid];
      if (!unresolved.has(activities)) continue;
      if (
        Object.keys(activities).some(
          (id) => getActivityStatusKey(status.slideGuid, id) === key,
        )
      )
        continue;
      total++;
      if (
        status.meetsCriteria ||
        progress.slideStatus[status.slideGuid]?.passed
      )
        done++;
    }
  }
  return { total, done };
}

function getMoveOn(auJson: CourseAU): CourseStructure['moveOn'] {
  return auJson.moveOnCriteria
    ? moveOnCriteriaMap[auJson.moveOnCriteria] || auJson.moveOn
    : auJson.moveOn;
}

export function initializeCourseAUProgress(
  init: CourseAUProgressInit,
): CourseAUProgress {
  const slides = createSlideIdentifiers(init.auJson);
  const slideActivitiesMeta = createSlideActivities(init, slides);

  return {
    courseStructure: {
      auId: init.auJson.auName || '',
      auTitle: init.auJson.title || '',
      totalSlides: slides.length,
      moveOn: getMoveOn(init.auJson),
      slides,
    },
    slideActivitiesMeta,
    progress: {
      auProgress: init.auProgress || 0,
      auCompleted: false,
      auPassed: false,
      totalProgressSteps: countProgressSteps(slides, slideActivitiesMeta).total,
      slideStatus: createSlideStatuses(slides),
      activityStatus: createActivityStatuses(slides, slideActivitiesMeta),
    },
    lastUpdated: new Date().toISOString(),
    version: '1.0.0',
  };
}

export function calculateProgressPercentage(
  courseAUProgress: CourseAUProgress,
  sessionProgress = 0,
): number {
  if (!courseAUProgress.courseStructure.slides.length) return 0;
  const { courseStructure, slideActivitiesMeta, progress } =
    withoutAddedContent(courseAUProgress);
  // Saved totals can omit required activities from the current unit.
  const { total, done } = countProgressSteps(
    courseStructure.slides,
    slideActivitiesMeta,
    progress,
  );
  if (done === total || sessionProgress === 100) return 100;
  // An older grade can lack its credit in a unit that was passed. The unit then
  // still counts as finished, or its next record would no longer show the pass.
  if (
    courseAUProgress.addedContent?.auPassed &&
    getAllSlidesStatus(courseAUProgress, 'auPassed').allPassed
  )
    return 100;

  return Math.min(
    99,
    Math.max(Math.round((done / total) * 100), sessionProgress),
  );
}

/** Reads what a stored grade says about the quiz as it was at that time. */
function getGradedRequirement({
  metadata,
}: SlideActivityStatus): string | undefined {
  const graded = metadata?.originalData as Partial<ActivityScore> | undefined;
  const content = graded?.activityContent as ActivityDirectiveData | undefined;
  return content?.completionRequired || content?.moveOnCriteria;
}

/**
 * Tells if the stored record holds a result that is not one of its steps. A
 * learner can answer a quiz that the page shows but the lesson did not ask for.
 * An optional quiz has an entry too and tells nothing. Whether a quiz was
 * optional is read from the record, because the author can have changed it.
 */
function hasUncountedResult(
  { slideActivitiesMeta }: CourseAUProgress,
  { slideStatus, activityStatus, totalProgressSteps }: ProgressTracking,
): boolean {
  const now = new Map(
    Object.entries(slideActivitiesMeta).flatMap(([slideGuid, activities]) =>
      Object.entries(activities).map(([activityId, metadata]) => [
        getActivityStatusKey(slideGuid, activityId),
        metadata.completionRequired,
      ]),
    ),
  );
  const steps = Object.entries(activityStatus).filter(([key, status]) => {
    // A slide is only finished without this answer if the quiz was optional.
    if (!status.completed && slideStatus[status.slideGuid]?.passed)
      return false;
    return (getGradedRequirement(status) ?? now.get(key)) !== 'not-applicable';
  });
  return Object.keys(slideStatus).length + steps.length > totalProgressSteps;
}

/**
 * Finds the content that a finished lesson got later. The stored record has an
 * entry for all that the lesson asked for when it was saved. A record that was
 * saved after the change has entries for the new content too, but then it says
 * that the unit is finished while this content is not.
 */
function findAddedContent(
  unit: CourseAUProgress,
  saved: CourseAUProgress['progress'],
): AddedContent | undefined {
  const { courseStructure, slideActivitiesMeta } = unit;
  const { auCompleted, auPassed } = saved;
  if (!auCompleted && !auPassed) return undefined;

  const slideStatus = saved.slideStatus ?? {};
  const activityStatus = saved.activityStatus ?? {};
  // A unit without a move-on rule is stored as passed from the start, so a pass
  // counts only when the record also shows that the learner finished its slides.
  const savedSlides = Object.values(slideStatus);
  const isEarned =
    savedSlides.length > 0 &&
    (!auPassed ||
      saved.auProgress === 100 ||
      savedSlides.every(({ passed }) => passed));
  if (!isEarned) return undefined;

  const isUncounted = hasUncountedResult(unit, {
    ...saved,
    slideStatus,
    activityStatus,
  });
  const added: AddedContent = {
    slides: [],
    activities: [],
    auCompleted,
    auPassed,
    unscored: [],
    score: null,
  };
  for (const { slideGuid } of courseStructure.slides) {
    const slide = slideStatus[slideGuid];
    const isFinished = auPassed ? slide?.passed : slide?.completed;
    const activities = Object.entries(slideActivitiesMeta[slideGuid] ?? {})
      .filter(([activityId, metadata]) => {
        const status = getActivityStatus(activityStatus, slideGuid, activityId);
        if (!slide || !status) return true;
        const isMet = auPassed
          ? activityIsPassed(status, metadata)
          : activityIsCompleted(status, metadata);
        if (isMet) return false;
        // On a finished slide the learner had done what this quiz asked for, or
        // it asked for nothing. A failed grade can also be a later attempt.
        const wasDone =
          !status.completed ||
          status.meetsCriteria ||
          getGradedRequirement(status) === 'not-applicable';
        return !isFinished || wasDone || isUncounted;
      })
      .map(([activityId]) => getActivityStatusKey(slideGuid, activityId));
    added.activities.push(...activities);
    if (auPassed) {
      // A stored grade on a finished slide is older than the new lesson, so it
      // already had a part in the pass.
      added.unscored.push(
        ...activities.filter(
          (key) => !isFinished || !activityStatus[key]?.completed,
        ),
      );
    }
    if (!slide || (!isFinished && !activities.length)) {
      added.slides.push(slideGuid);
    }
  }
  if (!added.slides.length && !added.activities.length) return undefined;
  added.score = calculateAverageScores({
    addedContent: added,
    progress: { ...saved, activityStatus },
  });
  return added;
}

/** The part of the unit that decides about the credit the learner has earned. */
function withoutAddedContent(unit: CourseAUProgress): CourseAUProgress {
  const { addedContent, courseStructure, progress } = unit;
  if (!addedContent) return unit;

  const slides = courseStructure.slides.filter(
    ({ slideGuid }) => !addedContent.slides.includes(slideGuid),
  );
  const slideActivitiesMeta: CourseAUProgress['slideActivitiesMeta'] = {};
  const slideStatus = { ...progress.slideStatus };
  for (const { slideGuid } of slides) {
    const activities = unit.slideActivitiesMeta[slideGuid] ?? {};
    const earlier = Object.entries(activities).filter(
      ([activityId]) =>
        !addedContent.activities.includes(
          getActivityStatusKey(slideGuid, activityId),
        ),
    );
    slideActivitiesMeta[slideGuid] = activities;
    if (earlier.length === Object.keys(activities).length) continue;
    slideActivitiesMeta[slideGuid] = Object.fromEntries(earlier);
    slideStatus[slideGuid] = {
      ...slideStatus[slideGuid],
      ...summarizeSlideActivities(
        unit,
        slideGuid,
        slideActivitiesMeta[slideGuid],
      ),
    };
  }
  return {
    ...unit,
    courseStructure: { ...courseStructure, slides },
    slideActivitiesMeta,
    progress: { ...progress, slideStatus },
  };
}

function getAllSlidesStatus(
  courseAUProgress: CourseAUProgress,
  credit: 'auCompleted' | 'auPassed',
): {
  allCompleted: boolean;
  allPassed: boolean;
} {
  const unit = courseAUProgress.addedContent?.[credit]
    ? withoutAddedContent(courseAUProgress)
    : courseAUProgress;
  const { slides } = unit.courseStructure;
  const { slideStatus } = unit.progress;
  return {
    allCompleted: slides.every(
      ({ slideGuid }) => slideStatus[slideGuid]?.completed,
    ),
    allPassed: slides.every(({ slideGuid }) => slideStatus[slideGuid]?.passed),
  };
}

export function isAUCompletedByMoveOn(
  courseAUProgress: CourseAUProgress,
): boolean {
  if (courseAUProgress.courseStructure.totalSlides === 0) return true;

  const moveOn = courseAUProgress.courseStructure.moveOn || DEFAULT_MOVE_ON;
  const { allCompleted, allPassed } = getAllSlidesStatus(
    courseAUProgress,
    'auCompleted',
  );

  return meetsMoveOn(moveOn, allCompleted, allPassed);
}

function meetsMoveOn(
  moveOn: CourseStructure['moveOn'],
  allCompleted: boolean,
  allPassed: boolean,
) {
  switch (moveOn) {
    case 'Completed':
      return allCompleted;
    case 'Passed':
      return allPassed;
    case 'CompletedAndPassed':
      return allCompleted && allPassed;
    case 'NotApplicable':
      return true;
    case 'CompletedOrPassed':
    default:
      return allCompleted || allPassed;
  }
}

export function getFirstIncompleteSlideIndex(
  courseAUProgress: CourseAUProgress,
): number {
  const { slides } = courseAUProgress.courseStructure;
  const firstIncomplete = slides.findIndex(
    ({ slideGuid }) =>
      !courseAUProgress.progress.slideStatus[slideGuid]?.completed,
  );

  if (firstIncomplete >= 0) return firstIncomplete;
  return Math.max(slides.length - 1, 0);
}

export function isAUCompletedCheck(
  courseAUProgress: CourseAUProgress,
): boolean {
  return isAUCompletedByMoveOn(courseAUProgress);
}

export function isAUPassed(courseAUProgress: CourseAUProgress): boolean {
  const moveOn = courseAUProgress.courseStructure.moveOn || DEFAULT_MOVE_ON;
  const { allCompleted, allPassed } = getAllSlidesStatus(
    courseAUProgress,
    'auPassed',
  );

  switch (moveOn) {
    case 'Completed':
      return false;
    case 'CompletedAndPassed':
      return allCompleted && allPassed;
    case 'NotApplicable':
      return true;
    case 'Passed':
    case 'CompletedOrPassed':
    default:
      return allPassed;
  }
}

function requiresPassing(metadata: SlideActivityMetadata): boolean {
  return (
    metadata.completionRequired === 'passed' ||
    metadata.completionRequired === 'completed-and-passed'
  );
}

function activityIsCompleted(
  status: SlideActivityStatus,
  metadata: SlideActivityMetadata,
): boolean {
  if (metadata.completionRequired === 'passed') return status.passed;
  if (metadata.completionRequired === 'completed-and-passed') {
    return status.completed && status.passed;
  }
  return status.completed;
}

function activityIsPassed(
  status: SlideActivityStatus,
  metadata: SlideActivityMetadata,
): boolean {
  switch (metadata.completionRequired) {
    case 'attempted':
    case 'completed':
    case 'not-applicable':
      return status.completed;
    case 'passed':
    case 'completed-and-passed':
    default:
      return status.passed;
  }
}

function summarizeSlideActivities(
  courseAUProgress: CourseAUProgress,
  slideGuid: string,
  activities: ActivityMetadataMap,
): Pick<SlideStatus, 'completed' | 'passed' | 'failed'> {
  // Preserve prior credit, but a view cannot satisfy an unknown requirement.
  if (unresolved.has(activities))
    return courseAUProgress.progress.slideStatus[slideGuid];

  const results = Object.entries(activities).map(([activityId, metadata]) => {
    const status = getActivityStatus(
      courseAUProgress.progress.activityStatus,
      slideGuid,
      activityId,
    );

    return {
      completed: !!status && activityIsCompleted(status, metadata),
      passed: !!status && activityIsPassed(status, metadata),
      failed:
        !!status &&
        status.completed &&
        !status.passed &&
        requiresPassing(metadata),
    };
  });

  return {
    completed: results.every((result) => result.completed),
    passed: results.every((result) => result.passed),
    failed: results.some((result) => result.failed),
  };
}

/**
 * A slide without activities is credited once the learner has viewed it AND
 * either reached the bottom of it or stayed on it for the dwell time.
 * Credit is sticky: progress saved before this rule existed has slides marked
 * passed without either flag, and those must not be taken away on resume.
 */
function getContentSlideStatus(slideStatus: SlideStatus): {
  completed: boolean;
  passed: boolean;
  failed: boolean;
} {
  const engaged =
    slideStatus.viewed &&
    Boolean(slideStatus.scrolledToBottom || slideStatus.dwellCompleted);
  return {
    completed: slideStatus.completed || engaged,
    passed: slideStatus.passed || engaged,
    failed: false,
  };
}

export function activityCheckFailed(unit: CourseAUProgress, slideGuid: string) {
  return unresolved.get(unit.slideActivitiesMeta[slideGuid]) === 'unchecked';
}

// Rendering never awards credit. A failed part blocks completion only when it
// contains work the learner still needs under this lesson's own rule.
export function blocksCompletion(
  unit: CourseAUProgress,
  slideGuid: string,
  block?: string,
): boolean {
  const { moveOn } = unit.courseStructure;
  const status = unit.progress.slideStatus[slideGuid];
  if (!status || meetsMoveOn(moveOn, status.completed, status.passed))
    return false;

  let activities = unit.slideActivitiesMeta[slideGuid];
  if (
    block !== undefined &&
    (unresolved.has(activities) || Object.keys(activities).length)
  ) {
    const part = parseActivityMetadata(block);
    // An isolated block can omit the container that allows viewing credit.
    if (unresolved.has(activities) && unresolved.has(part)) return true;
    const ids = new Set(Object.keys(part));
    activities = Object.fromEntries(
      Object.entries(activities).filter(([id]) => ids.has(id)),
    );
  }
  const { completed, passed } = summarizeSlideActivities(
    unit,
    slideGuid,
    activities,
  );
  return !meetsMoveOn(moveOn, completed, passed);
}

export function hasSlideActivities(
  courseAUProgress: CourseAUProgress,
  slideGuid: string,
): boolean {
  const activities = courseAUProgress.slideActivitiesMeta[slideGuid];
  return unresolved.has(activities) || Object.keys(activities || {}).length > 0;
}

export function getSlideChangedStatus(
  courseAUProgress: CourseAUProgress,
  slideGuid: string,
): SlideChangedStatus {
  const slideStatus = courseAUProgress.progress.slideStatus[slideGuid];
  if (!slideStatus) {
    logger.warn('Slide status not found for slideGuid', { slideGuid }, 'lms');
    return {
      wasCompleted: false,
      wasPassed: false,
      isNowCompleted: false,
      isNowPassed: false,
    };
  }

  const wasCompleted = slideStatus.completed;
  const wasPassed = slideStatus.passed;
  const activities = courseAUProgress.slideActivitiesMeta[slideGuid] || {};
  const nextStatus = hasSlideActivities(courseAUProgress, slideGuid)
    ? summarizeSlideActivities(courseAUProgress, slideGuid, activities)
    : getContentSlideStatus(slideStatus);

  Object.assign(slideStatus, nextStatus);

  return {
    wasCompleted,
    wasPassed,
    isNowCompleted: slideStatus.completed,
    isNowPassed: slideStatus.passed,
  };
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
      unresolved.has(currentProgress.slideActivitiesMeta[status.slideGuid]) &&
      !current.activityStatus[key] &&
      key.startsWith(getActivityStatusKey(status.slideGuid, '')),
  );
  const merged: CourseAUProgress = {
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
        ...Object.entries(current.activityStatus).map(([key, status]) => [
          key,
          mergeActivityStatus(status, saved.activityStatus?.[key]),
        ]),
      ]),
    },
    addedContent: findAddedContent(currentProgress, saved),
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
  merged.progress.auProgress = calculateProgressPercentage(merged);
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
  /** The record in the store is based on what the LRS holds. */
  isStoredProgressKnown: boolean;
  readFailed?: boolean;
  readInFlight: Promise<CourseAUProgress | null> | null;
  /** The one save that all callers share while the stored record is unknown. */
  heldSave: Promise<void> | null;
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

const createProgressLoad = (slideGuids: string[] = []): ProgressLoad => ({
  slideGuids,
  isStoredProgressKnown: false,
  readInFlight: null,
  heldSave: null,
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
  if (load !== currentLoad) return false;

  let restored: CourseAUProgress | null;
  try {
    const read = getCourseAUProgressFromLRS(activityId);
    saveLine.trackRead(read);
    restored = await read;
  } catch (error) {
    logger.warn(
      'Course progress was not saved because the stored progress is unknown',
      { status: httpStatus(error) },
      'lms',
    );
    return false;
  }
  if (load !== currentLoad) return false;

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
  try {
    const write = xapi.createState({
      agent: actor,
      activityId,
      stateId: getCourseProgressStateId(activityId),
      state: {
        progress: latestProgress.progress,
        lastUpdated: latestProgress.lastUpdated,
        version: latestProgress.version,
      },
    });
    saveLine.trackSave(write, JSON.stringify(latestProgress.progress));
    await write;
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
 * Status 404 means that the document does not exist, unless the answer is about
 * the session. The Moodle plugin sends the same status for a session that it
 * cannot find, and that says nothing about the document.
 */
function isMissingDocument(error: unknown): boolean {
  if (httpStatus(error) !== 404) return false;
  const body = (error as { response?: { data?: unknown } }).response?.data;
  const text = typeof body === 'string' ? body : (JSON.stringify(body) ?? '');
  return !/session not found/i.test(text);
}

/**
 * Decides what the LRS holds for the learner. Only two answers settle it:
 * - A missing document means that there is no record yet. This resolves to null,
 *   and saving is allowed from here on because there is nothing to lose.
 * - A document with the slide and activity maps is a record, if their flags are
 *   booleans. Saving is allowed once the caller has merged it into the store.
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
  return data;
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

async function persistSlideProgress(
  courseAUProgress: CourseAUProgress,
): Promise<void> {
  try {
    courseAUProgress.lastUpdated = new Date().toISOString();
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
    const gradeSave = persistSlideProgress(courseAUProgress);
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
