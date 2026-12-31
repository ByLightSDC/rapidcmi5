import { directiveFromMarkdown } from 'mdast-util-directive';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { directive } from 'micromark-extension-directive';
import { EXIT, SKIP, visit } from 'unist-util-visit';
import { httpStatus } from './httpStatus';
import { isMissingDocument } from './isMissingDocument';
import {
  AdmonitionTypes,
  CourseAU,
  defaultCodeDescription,
  defaultPassingScore,
  getDirectiveJson,
  getValidDirectiveMap,
  validateDirectiveContent,
  isSupportedDirectiveName,
  SlideActivityStatus,
  SlideActivityType,
} from '@rapid-cmi5/cmi5-build-common';
import { logger } from '../debug';
import { keepNewest, type PendingWrite } from '../delivery/keepNewest';
import { saveLine } from '../delivery/SaveLine';
import { cmi5Instance } from '../session/cmi5';
import {
  CourseAUProgress,
  CourseAUProgressInit,
  CourseStructure,
  SlideActivityMetadata,
  SlideIdentifier,
  SlideStatus,
} from '../types/CourseAUProgress';
import { SlideChangedStatus } from '../types/SlideState';
import {
  acceptedResult,
  acceptedToStore,
  isAccepted,
  isNeededPassHeldBack,
  restoreAcceptedResult,
} from './AcceptedResult';
import {
  getActivityStatus,
  getActivityStatusKey,
  readActivityId,
} from './ActivityStatusKey';
import { calculateQuizScore } from './Cmi5Helpers';
import { doesScorePass } from './ScoreUtils';
import {
  omittedActivities,
  readStoredScore,
  restorePassedScore,
  waitsForPass,
} from './PassedScore';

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

// Only blocks with an editor for their children can show an activity.
// Image overlays also depend on a separate image and may never open.
const contentBlocks = new Set([
  'layout',
  'gridContainer',
  'grid',
  'anim',
  'fx',
  'steps',
  'tabs',
  'accordion',
  'statements',
  'quotes',
]);
const sections = new Map([
  ['stepContent', 'steps'],
  ['tabContent', 'tabs'],
  ['accordionContent', 'accordion'],
  ['statement', 'statements'],
  ['quoteContent', 'quotes'],
]);

function canEncode(value: string) {
  if (!value.trim()) return false;
  try {
    encodeURIComponent(value);
    return true;
  } catch {
    return false;
  }
}

// The flag field supplies nonblank strings and normalises line endings to LF.
function canTypeFlag(answer: string | number) {
  return (
    typeof answer === 'string' && canEncode(answer) && !answer.includes('\r')
  );
}

// Inspect rejected activities only when the validated map may have omitted one.
function checkOtherActivities(
  content: string,
  activities: ActivityMetadataMap,
) {
  const candidates = content.match(
    /:::(?:quiz|ctf|scenario|consoles|codeRunner)\b/g,
  );
  if (!candidates || candidates.length <= Object.keys(activities).length)
    return;

  const root = fromMarkdown(content, {
    extensions: [directive()],
    mdastExtensions: [directiveFromMarkdown()],
  });
  visit(root, 'containerDirective', (node, _, parent) => {
    if (contentBlocks.has(node.name) || AdmonitionTypes.includes(node.name))
      return;
    const container = sections.get(node.name);
    if (
      container &&
      parent?.type === 'containerDirective' &&
      parent.name === container
    )
      return;
    if (
      node.name === SlideActivityType.CTF ||
      node.name === SlideActivityType.CODE_RUNNER
    ) {
      const json = getDirectiveJson(node);
      if (json.ok) addPlayableActivity(activities, node.name, json.value);
    }
    return SKIP;
  });

  // Keep the existing missing-question rule separate from playable defaults.
  let missing = false;
  visit(root, 'containerDirective', (node) => {
    // Without their parent blocks, these two were blank on the release.
    if (node.name === 'statement' || node.name === 'quoteContent') return;
    if (
      node.name !== SlideActivityType.QUIZ &&
      node.name !== SlideActivityType.CTF
    )
      return SKIP;
    const json = getDirectiveJson(node);
    if (!json.ok) return;
    const data = json.value;
    if (!data || typeof data !== 'object' || Array.isArray(data)) return;
    // The validated map decides credit for supplied question lists.
    if ('questions' in data) return SKIP;
    missing = true;
    return EXIT;
  });
  if (missing) unresolved.set(activities, 'missing');
}

// Older players credited these slides by viewing. A saved pass still covers
// the extra step even when the old record has no entry for the activity.
const usesPlaybackDefault = new WeakSet<SlideActivityMetadata>();

function omit(activities: ActivityMetadataMap, id: string) {
  if (!omittedActivities.has(activities))
    omittedActivities.set(activities, new Set());
  omittedActivities.get(activities)?.add(id);
}

function addPlayableActivity(
  activities: ActivityMetadataMap,
  name: string,
  data: unknown,
) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return;
  if (
    'cmi5QuizId' in data &&
    typeof data.cmi5QuizId === 'string' &&
    Object.prototype.hasOwnProperty.call(activities, data.cmi5QuizId)
  )
    return;
  if (name === SlideActivityType.CTF && !('passingScore' in data)) {
    const flag = validateDirectiveContent(name, {
      ...data,
      passingScore: defaultPassingScore,
    });
    if (
      !flag.valid ||
      !canEncode(flag.data.cmi5QuizId) ||
      !flag.data.questions.length ||
      !flag.data.questions.every(
        ({ typeAttributes, cmi5QuestionId }) =>
          canEncode(cmi5QuestionId) &&
          canTypeFlag(typeAttributes.correctAnswer),
      )
    )
      return;
    const metadata = createMetadata(
      SlideActivityType.CTF,
      flag.data,
      'attempted',
    );
    usesPlaybackDefault.add(metadata);
    activities[flag.data.cmi5QuizId] = metadata;
  }
  if (name === SlideActivityType.CODE_RUNNER && !('description' in data)) {
    const code = validateDirectiveContent(name, {
      ...data,
      description: defaultCodeDescription,
    });
    if (
      !code.valid ||
      !canEncode(code.data.cmi5QuizId) ||
      !code.data.evaluator.trim() ||
      !code.data.programmingLanguage.trim() ||
      !code.data.languageVersion.trim()
    )
      return;
    const metadata = createMetadata(
      SlideActivityType.CODE_RUNNER,
      code.data,
      'passed',
      100,
    );
    usesPlaybackDefault.add(metadata);
    activities[code.data.cmi5QuizId] = metadata;
  }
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
    const metadata = createMetadata(SlideActivityType.CTF, data, 'attempted');
    // Older players accepted blank answers. Only waive the activity when losing
    // those answers makes a required pass unreachable under the normal grader.
    if (
      requiresPassing(metadata) &&
      data.questions.some(
        ({ typeAttributes: { correctAnswer } }) =>
          typeof correctAnswer === 'string' && !correctAnswer.trim(),
      )
    ) {
      const allAnswers = data.questions.map(
        ({ typeAttributes: { correctAnswer } }) =>
          canTypeFlag(correctAnswer) ? correctAnswer : null,
      );
      const best = calculateQuizScore(
        data,
        { allAnswers },
        SlideActivityType.CTF,
      );
      if (!doesScorePass(best, data.passingScore)) {
        omit(activities, data.cmi5QuizId);
        continue;
      }
    }
    activities[data.cmi5QuizId] = metadata;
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

  checkOtherActivities(slideContent, activities);
  return activities;
}

// The metadata for this load survives navigation and resume. Keep the mark
// outside the record so a later launch checks the course again.
const unresolved = new WeakMap<ActivityMetadataMap, 'unchecked' | 'missing'>();

// A block may still fail while rendering. Remove only requirements that
// older players credited by viewing, keeping any grade that was earned.
export function withoutUnshownDefaults(
  unit: CourseAUProgress,
  slideGuid: string,
  block?: string,
) {
  const activities = unit.slideActivitiesMeta[slideGuid];
  const defaults = Object.entries(activities).filter(([, metadata]) =>
    usesPlaybackDefault.has(metadata),
  );
  if (!defaults.length) return unit;
  const part = block === undefined ? activities : parseActivityMetadata(block);
  const hidden = defaults.filter(([id]) =>
    Object.prototype.hasOwnProperty.call(part, id),
  );
  if (!hidden.length) return unit;
  const visible = { ...activities };
  const missing = unresolved.get(activities);
  if (missing) unresolved.set(visible, missing);
  const activityStatus = { ...unit.progress.activityStatus };
  omittedActivities.set(visible, new Set(omittedActivities.get(activities)));
  for (const [id] of hidden) {
    delete visible[id];
    omit(visible, id);
    const key = getActivityStatusKey(slideGuid, id);
    const status = activityStatus[key];
    if (!status?.completed && !status?.passed && !status?.score)
      delete activityStatus[key];
  }
  const slideActivitiesMeta = {
    ...unit.slideActivitiesMeta,
    [slideGuid]: visible,
  };
  const progress = { ...unit.progress, activityStatus };
  progress.totalProgressSteps = countProgressSteps(
    unit.courseStructure.slides,
    slideActivitiesMeta,
    progress,
  ).total;
  return { ...unit, slideActivitiesMeta, progress };
}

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
      if (
        credited ||
        (usesPlaybackDefault.has(metadata) &&
          progress.slideStatus[slideGuid]?.passed)
      )
        done++;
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
      auTitle: init.auJson.title || init.auJson.auName || '',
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
  const { courseStructure, slideActivitiesMeta, progress } = courseAUProgress;
  // Saved totals can omit required activities from the current unit.
  const { total, done } = countProgressSteps(
    courseStructure.slides,
    slideActivitiesMeta,
    progress,
  );
  if (!total) return 0;
  if (done === total || sessionProgress === 100 || acceptedResult().passed) {
    return 100;
  }

  return Math.min(
    99,
    Math.max(Math.round((done / total) * 100), sessionProgress),
  );
}

function getAllSlidesStatus(courseAUProgress: CourseAUProgress): {
  allCompleted: boolean;
  allPassed: boolean;
} {
  const { slides } = courseAUProgress.courseStructure;
  const { slideStatus } = courseAUProgress.progress;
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
  const { allCompleted, allPassed } = getAllSlidesStatus(courseAUProgress);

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

function isAUPassedByMoveOn(courseAUProgress: CourseAUProgress): boolean {
  const moveOn = courseAUProgress.courseStructure.moveOn || DEFAULT_MOVE_ON;
  const { allCompleted, allPassed } = getAllSlidesStatus(courseAUProgress);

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
  return acceptsAnyAttempt(metadata) ? status.completed : status.passed;
}

/** Tells if the activity counts after any attempt, so that it needs no pass. */
export function acceptsAnyAttempt({
  completionRequired,
}: SlideActivityMetadata): boolean {
  return ['attempted', 'completed', 'not-applicable'].includes(
    completionRequired,
  );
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

    const prior = usesPlaybackDefault.has(metadata)
      ? courseAUProgress.progress.slideStatus[slideGuid]
      : undefined;
    return {
      completed:
        prior?.completed || (!!status && activityIsCompleted(status, metadata)),
      passed: prior?.passed || (!!status && activityIsPassed(status, metadata)),
      failed:
        !prior?.passed &&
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
      !unresolved.has(slideActivitiesMeta[result.slideGuid]) &&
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
      (unresolved.has(currentProgress.slideActivitiesMeta[status.slideGuid]) ||
        omittedActivities
          .get(currentProgress.slideActivitiesMeta[status.slideGuid])
          ?.has(readActivityId(key, status.slideGuid) ?? '')) &&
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
      await write;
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
