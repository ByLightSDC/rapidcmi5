import {
  type ActivityScore,
  type ActivityType,
  type SlideActivityScore,
  type SlideActivityStatus,
  SlideActivityType,
  defaultPassingScore,
} from '../types/activities';
import type { CourseAUProgress } from './CourseAUProgress';
import { doesScorePass } from './ScoreUtils';
import { getActivityStatusKey } from './ActivityStatusKey';
import { readPassedScore } from './PassedScore';
import { acceptsAnyAttempt } from './lessonProgress';
import { acceptsEveryAnswer, scoreAnswers } from './quizScore';

type CompletionPolicy = {
  meetsCriteria: boolean;
  sendCompletedVerb: boolean;
  sendGradingVerb: boolean;
};

/**
 * Creates the normalized score shape used by activity status and statements.
 */
export function createSlideActivityScore(
  raw: number,
  min = 0,
  max = 100,
): SlideActivityScore {
  return {
    raw,
    min,
    max,
    scaled: raw / max,
  };
}

function determinePassed(
  score?: SlideActivityScore,
  passingScore?: number,
): boolean {
  if (!score) return false;
  if (passingScore === undefined) return score.raw === score.max;
  return doesScorePass(score, passingScore);
}

function getCompletionPolicy(
  activityType: ActivityType,
  completionRequired: string | undefined,
  passed: boolean,
): CompletionPolicy {
  if (
    activityType !== SlideActivityType.QUIZ &&
    activityType !== SlideActivityType.CTF
  ) {
    return {
      meetsCriteria: completionRequired === 'completed' || passed,
      sendCompletedVerb: true,
      sendGradingVerb: true,
    };
  }

  switch (completionRequired) {
    case 'attempted':
    case 'completed':
    case 'not-applicable':
      return {
        meetsCriteria: true,
        sendCompletedVerb: true,
        sendGradingVerb: false,
      };
    case 'passed':
      return {
        meetsCriteria: passed,
        sendCompletedVerb: false,
        sendGradingVerb: true,
      };
    case 'completed-and-passed':
      return {
        meetsCriteria: passed,
        sendCompletedVerb: true,
        sendGradingVerb: true,
      };
    default:
      return {
        meetsCriteria: passed,
        sendCompletedVerb: true,
        sendGradingVerb: true,
      };
  }
}

export function evaluateAttempt(
  type: ActivityType,
  requirement: string | undefined,
  score?: SlideActivityScore,
  passingScore?: number,
  questions?: unknown[],
) {
  if (type === SlideActivityType.QUIZ && acceptsEveryAnswer(questions ?? [])) {
    return {
      passed: true,
      meetsCriteria: true,
      sendCompletedVerb: true,
      sendGradingVerb: false,
    };
  }
  const passed = determinePassed(score, passingScore);
  return { passed, ...getCompletionPolicy(type, requirement, passed) };
}

export function keepEarnedPass(
  unit: CourseAUProgress,
  activityId: string,
  latest: SlideActivityStatus,
): SlideActivityStatus {
  const { slideGuid, passed } = latest;
  const key = getActivityStatusKey(slideGuid, activityId);
  const before = unit.progress.activityStatus[key];
  const needs = unit.slideActivitiesMeta[slideGuid]?.[activityId];
  const needsPass = !needs || !acceptsAnyAttempt(needs);
  if (!before?.passed || passed || !needsPass) return latest;
  // A lower retake changes the latest score while the first pass still counts.
  return {
    ...latest,
    passed: true,
    meetsCriteria: true,
    passedAt: before.passedAt,
    passedScore: readPassedScore(before) ?? before.score,
  };
}

type ScenarioScore = {
  completedTasks?: number;
  totalTasks?: number;
  allCompleted?: boolean;
  autoGraderResults?: unknown[];
};

export function calculateActivityScore(
  activityData: ActivityScore,
  activityType: ActivityType,
  calculateQuizScore = scoreAnswers,
): { score?: SlideActivityScore; passingScore?: number } {
  if (
    activityType === SlideActivityType.QUIZ &&
    'questions' in activityData.activityContent &&
    acceptsEveryAnswer(activityData.activityContent.questions)
  )
    return {};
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
