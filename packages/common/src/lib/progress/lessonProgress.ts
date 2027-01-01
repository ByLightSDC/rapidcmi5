import { directiveFromMarkdown } from 'mdast-util-directive';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { directive } from 'micromark-extension-directive';
import { EXIT, SKIP, visit } from 'unist-util-visit';
import {
  AdmonitionTypes,
  CourseAU,
  defaultCodeDescription,
  defaultPassingScore,
  SlideActivityStatus,
  SlideActivityType,
} from '../types';
import {
  CourseAUProgress,
  CourseAUProgressInit,
  CourseStructure,
  SlideActivityMetadata,
  SlideIdentifier,
  SlideStatus,
} from './CourseAUProgress';
import {
  getDirectiveJson,
  getValidDirectiveMap,
  validateDirectiveContent,
  isSupportedDirectiveName,
} from '../codeValidators';
import { getActivityStatus, getActivityStatusKey } from './ActivityStatusKey';
import { scoreAnswers } from './quizScore';
import { doesScorePass } from './ScoreUtils';
import { omittedActivities } from './PassedScore';

export function hasUnresolvedActivities(activities: ActivityMetadataMap) {
  return unresolved.has(activities);
}

export function omittedActivityIds(
  activities: ActivityMetadataMap,
): ReadonlySet<string> | undefined {
  return omittedActivities.get(activities);
}

type ActivityMetadataMap = Record<string, SlideActivityMetadata>;
type ActivityDirectiveData = {
  title?: string;
  completionRequired?: string;
  moveOnCriteria?: string;
  passingScore?: number;
  questions?: unknown[];
  ksats?: unknown[];
};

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
    ...(data.title && { title: data.title }),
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

function parseActivityMetadata(
  slideContent: string,
  read = getValidDirectiveMap,
): ActivityMetadataMap {
  const activities: ActivityMetadataMap = {};
  const directives = read(slideContent);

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
      const best = scoreAnswers(data, { allAnswers }, SlideActivityType.CTF);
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
  read: typeof getValidDirectiveMap,
  report?: (message: string, slide: number) => void,
): CourseAUProgress['slideActivitiesMeta'] {
  return Object.fromEntries(
    slides.map(({ slideGuid, slideIndex }) => {
      const { content } = auJson.slides[slideIndex];
      const activities: ActivityMetadataMap = {};
      if (unreadableSlides?.has(slideIndex)) {
        unresolved.set(activities, 'unchecked');
        report?.('Slide content is not text', slideIndex + 1);
      } else if (typeof content === 'string') {
        try {
          return [slideGuid, parseActivityMetadata(content, read)];
        } catch {
          unresolved.set(activities, 'unchecked');
          report?.('Could not check slide activities', slideIndex + 1);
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

export function countProgressSteps(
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

export function createLessonProgress(
  init: CourseAUProgressInit,
  lastUpdated: string,
  read = getValidDirectiveMap,
  report?: (message: string, slide: number) => void,
): CourseAUProgress {
  const slides = createSlideIdentifiers(init.auJson);
  const slideActivitiesMeta = createSlideActivities(init, slides, read, report);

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
    lastUpdated,
    version: '1.0.0',
  };
}

export function lessonProgressPercentage(
  courseAUProgress: CourseAUProgress,
  sessionProgress = 0,
  acceptedPass?: () => boolean | undefined,
): number {
  const { courseStructure, slideActivitiesMeta, progress } = courseAUProgress;
  // Saved totals can omit required activities from the current unit.
  const { total, done } = countProgressSteps(
    courseStructure.slides,
    slideActivitiesMeta,
    progress,
  );
  if (!total) return 0;
  if (done === total || sessionProgress === 100 || acceptedPass?.()) {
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
    case 'NotApplicable':
    case 'Completed':
      return allCompleted;
    case 'Passed':
      return allPassed;
    case 'CompletedAndPassed':
      return allCompleted && allPassed;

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

export function isAUPassedByMoveOn(
  courseAUProgress: CourseAUProgress,
): boolean {
  const moveOn = courseAUProgress.courseStructure.moveOn || DEFAULT_MOVE_ON;
  const { allCompleted, allPassed } = getAllSlidesStatus(courseAUProgress);

  switch (moveOn) {
    case 'NotApplicable':
      return allCompleted;
    case 'Completed':
      return false;
    case 'CompletedAndPassed':
      return allCompleted && allPassed;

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

export function summarizeSlideActivities(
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

export function slideOutcome(unit: CourseAUProgress, slideGuid: string) {
  const slide = unit.progress.slideStatus[slideGuid];
  if (!slide) return;
  return hasSlideActivities(unit, slideGuid)
    ? summarizeSlideActivities(
        unit,
        slideGuid,
        unit.slideActivitiesMeta[slideGuid] || {},
      )
    : getContentSlideStatus(slide);
}
