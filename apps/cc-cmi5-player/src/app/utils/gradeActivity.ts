import { httpStatus } from './httpStatus';
import {
  type ActivityCompletionPayload,
  type ActivityType,
  type SlideActivityScore,
  SlideActivityType,
  type CourseAUProgress,
  evaluateAttempt,
} from '@rapid-cmi5/cmi5-build-common';

import { logger } from '../debug';
import { updateActivityStatus } from './ActivityStatusHelpers';
import { nextQuizAttempt } from './Cmi5Helpers';
import {
  sendActivityCompletedVerb,
  sendActivityFailedVerb,
  sendActivityPassedVerb,
} from './LmsStatementManager';

type CourseProgressForGrading = Pick<CourseAUProgress, 'slideActivitiesMeta'>;

export type GradeActivityResult = {
  completed: boolean;
  passed: boolean;
  score?: SlideActivityScore;
  attempt?: number;
};

export { createSlideActivityScore } from '@rapid-cmi5/cmi5-build-common';

function sendCompletedStatement(
  activityId: string,
  activityType: ActivityType,
  metadata: Record<string, unknown>,
): void {
  void sendActivityCompletedVerb(activityId, activityType, metadata).catch(
    (error) =>
      logger.error(
        'Error sending activityCompleted verb',
        { status: httpStatus(error) },
        'lms',
      ),
  );
}

async function sendGradingStatement(
  activityId: string,
  activityType: ActivityType,
  passed: boolean,
  score: SlideActivityScore | undefined,
  metadata: Record<string, unknown>,
): Promise<void> {
  const sendStatement = passed
    ? sendActivityPassedVerb
    : sendActivityFailedVerb;

  await sendStatement(activityId, activityType, score?.raw, metadata);
}

/**
 * Grades an activity, persists its status, and emits the applicable xAPI
 * completion and pass/fail statements.
 */
export async function gradeActivity(
  activityId: string,
  slideIndex: number,
  slideGuid: string,
  activityType: ActivityType,
  score?: SlideActivityScore,
  passingScore?: number,
  metadata?: Record<string, unknown>,
  courseAUProgress?: CourseProgressForGrading,
  outcomeId = activityId,
): Promise<GradeActivityResult> {
  logger.info(
    'Grading activity - START',
    {
      activityId,
      activityType,
      slideIndex,
      slideGuid,
      score,
      passingScore,
      hasCourseAUProgress: !!courseAUProgress,
    },
    'lms',
  );

  if (!courseAUProgress?.slideActivitiesMeta) {
    logger.warn(
      'courseAUProgress or slideActivitiesMeta is undefined in gradeActivity',
      {
        hasCourseAUProgress: !!courseAUProgress,
        hasSlideActivitiesMeta: !!courseAUProgress?.slideActivitiesMeta,
        activityId,
      },
      'lms',
    );
  }

  try {
    const activityMetadata =
      courseAUProgress?.slideActivitiesMeta[slideGuid]?.[activityId];
    const policy = evaluateAttempt(
      activityType,
      activityMetadata?.completionRequired,
      score,
      passingScore,
      activityMetadata?.questions,
    );
    const { passed } = policy;

    const completionPayload: ActivityCompletionPayload = {
      activityId,
      slideIndex,
      slideGuid,
      type: activityType,
      score,
      metadata,
      meetsCriteria: policy.meetsCriteria,
    };

    await updateActivityStatus(completionPayload, passed);

    const attempt =
      activityType === SlideActivityType.QUIZ
        ? await nextQuizAttempt(activityId)
        : undefined;
    const ksats = activityMetadata?.ksats ?? [];
    const statementMetadata: Record<string, unknown> = {
      ...metadata,
      ...(attempt !== undefined && { attempt }),
      ...(ksats.length > 0 && { skills: ksats }),
    };

    if (policy.sendCompletedVerb) {
      sendCompletedStatement(outcomeId, activityType, statementMetadata);
    }

    if (policy.sendGradingVerb) {
      await sendGradingStatement(
        outcomeId,
        activityType,
        passed,
        score,
        statementMetadata,
      ).catch((error) =>
        logger.error(
          'Error sending activity grading statement',
          { status: httpStatus(error) },
          'lms',
        ),
      );
    }

    logger.info(
      'Activity grading completed - slide completion events handled by Redux action',
      { activityId, slideGuid, slideIndex },
      'lms',
    );

    return { completed: true, passed, score, attempt };
  } catch (error) {
    logger.error(
      'Error in gradeActivity',
      { status: httpStatus(error) },
      'lms',
    );
    throw error;
  }
}
