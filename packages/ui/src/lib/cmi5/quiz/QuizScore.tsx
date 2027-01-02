import { Box, CircularProgress, Fade, Stack, Typography } from '@mui/material';
import { CircleCheck, RotateCcw } from 'lucide-react';
import { controlSizes } from '../../styles/theme';
import { activityLayout } from '../../styles/theme/activities';
import {
  QuizContent,
  QuizCompletionEnum,
  acceptsEveryAnswer,
} from '@rapid-cmi5/cmi5-build-common';

export function quizPassMark(quiz: QuizContent) {
  // The quiz has a pass mark when it must be passed to count, whichever of the
  // two "passed" completion settings the course uses.
  const mustPass =
    quiz.completionRequired === QuizCompletionEnum.Passed ||
    quiz.completionRequired === QuizCompletionEnum.CompletedAndPassed;

  // A pass mark only exists when the quiz must be passed to complete. It can be
  // 0, and a course that was written by hand can leave it out.
  return mustPass && !acceptsEveryAnswer(quiz.questions)
    ? (quiz.passingScore ?? undefined)
    : undefined;
}

export function QuizScore({
  quiz,
  score,
  earlierPass,
}: {
  quiz: QuizContent;
  score: number;
  earlierPass?: 'kept' | 'unconfirmed';
}) {
  if (acceptsEveryAnswer(quiz.questions))
    return <Typography role="status">Answers submitted</Typography>;
  const passMark = quizPassMark(quiz);
  const hasPassMark = passMark !== undefined;
  const isPassed = hasPassMark && score >= passMark;
  const kept = earlierPass === 'kept';
  const colour = !hasPassMark ? 'primary' : isPassed ? 'success' : 'warning';
  const Icon = isPassed || kept ? CircleCheck : RotateCcw;

  return (
    <Fade in>
      <Stack alignItems="center" gap={1.5} mb={1}>
        {hasPassMark && (
          <Stack
            role="status"
            direction="row"
            gap={1}
            alignItems="center"
            color={isPassed || kept ? 'success.main' : 'warning.main'}
          >
            <Icon size={controlSizes.icon} aria-hidden />
            <Typography variant="subtitle1">
              {isPassed
                ? 'Passed'
                : earlierPass
                  ? 'Last attempt'
                  : 'Not passed yet'}
            </Typography>
          </Stack>
        )}

        <Box
          aria-hidden
          data-score={`${score}%`}
          sx={{
            display: 'grid',
            placeItems: 'center',
            '&::after': {
              content: 'attr(data-score)',
              gridArea: '1 / 1',
              fontSize: activityLayout.scoreText,
              fontFamily: 'var(--rc-heading-font)',
              fontWeight: 'var(--rc-heading-weight)',
              color: 'var(--rc-heading)',
            },
            '& > *': { gridArea: '1 / 1' },
          }}
        >
          <CircularProgress
            variant="determinate"
            size={activityLayout.scoreDiameter}
            value={100}
            sx={{ color: 'var(--rc-subtle)' }}
          />
          {score > 0 && (
            <CircularProgress
              variant="determinate"
              size={activityLayout.scoreDiameter}
              value={score}
              color={colour}
            />
          )}
        </Box>
        {hasPassMark && (
          <Typography variant="body2" color="primary">
            Required score: {quiz.passingScore}%
          </Typography>
        )}
        <Typography
          variant="body2"
          color={hasPassMark ? colour + '.main' : 'text.primary'}
        >
          Your score: {score}%
        </Typography>
        {hasPassMark && !isPassed && (
          <Typography variant="body2" color="text.secondary">
            {kept
              ? 'Your earlier pass still counts.'
              : 'Review your answers, then try again.'}
          </Typography>
        )}
      </Stack>
    </Fade>
  );
}

export default QuizScore;
