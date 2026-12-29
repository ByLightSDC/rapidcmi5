import { Box, CircularProgress, Fade, Stack, Typography } from '@mui/material';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import ReplayIcon from '@mui/icons-material/Replay';
import { PieChart } from '@mui/x-charts/PieChart';
import CircleIcon from '@mui/icons-material/Circle';
import { QuizContent, QuizCompletionEnum } from '@rapid-cmi5/cmi5-build-common';

export function QuizScore({
  quiz,
  score,
}: {
  quiz: QuizContent;
  score: number;
}) {
  const theScore = score;
  const pieSize = 150;
  const pieSizePx = `${pieSize}`;

  // The quiz has a pass mark when it must be passed to count, whichever of the
  // two "passed" completion settings the course uses.
  const mustPass =
    quiz.completionRequired === QuizCompletionEnum.Passed ||
    quiz.completionRequired === QuizCompletionEnum.CompletedAndPassed;

  // A pass mark only exists when the quiz must be passed to complete. It can be
  // 0, and a course that was written by hand can leave it out.
  const passMark = mustPass ? (quiz.passingScore ?? undefined) : undefined;
  const hasPassMark = passMark !== undefined;
  const isPassed = hasPassMark && theScore >= passMark;
  const maybePassingColor = isPassed ? 'success' : 'warning';

  return (
    // The score screen replaces the questions in one step; fade it in so the
    // change does not read as a jump.
    <Fade in timeout={400}>
      <Box sx={{ width: '100%' }}>
        {/* The result in words and with an icon, so pass or fail does not depend on
          reading the ring's colour. */}
        {hasPassMark && (
          <Stack
            direction="row"
            spacing={1}
            role="status"
            sx={{
              justifyContent: 'center',
              alignItems: 'center',
              paddingBottom: '12px',
            }}
          >
            {isPassed ? (
              <CheckCircleIcon color="success" />
            ) : (
              <ReplayIcon color="warning" />
            )}
            <Typography
              variant="h5"
              color={isPassed ? 'success.main' : 'warning.main'}
            >
              {isPassed ? 'Passed' : 'Not passed yet'}
            </Typography>
          </Stack>
        )}
        {/* The ring repeats the numbers below it. */}
        <div
          aria-hidden="true"
          style={{
            width: '100%',
            height: '150px',
            display: 'flex',
            justifyContent: 'center',
          }}
        >
          <div
            style={{
              width: pieSizePx,
              height: pieSizePx,
              position: 'relative',
              margin: '6px',
            }}
          >
            {/* pie background color */}
            <Box
              sx={{
                color: 'background.paper',
              }}
            >
              <CircularProgress
                variant="determinate"
                color="inherit"
                thickness={10}
                size={pieSize}
                value={100}
                className="z-1"
              />
            </Box>
            {/* show passing score in pie fill */}
            {hasPassMark && (
              <Box
                sx={{
                  color: 'primary.main',
                  width: '100%',
                }}
              >
                <CircularProgress
                  variant="determinate"
                  color="inherit"
                  thickness={10}
                  size={pieSize}
                  value={passMark}
                  className="z-2 absolute top-0 left-0"
                />
              </Box>
            )}
            {theScore > 0 && (
              <CircularProgress
                variant="determinate"
                color={
                  !quiz.passingScore || theScore >= quiz.passingScore
                    ? 'success'
                    : 'warning'
                }
                thickness={10}
                size={pieSize}
                value={theScore}
                className="z-3 absolute top-0 left-0"
              />
            )}
          </div>
        </div>

        <Stack
          direction="column"
          sx={{ display: 'flex', alignItems: 'center', paddingTop: '8px' }}
        >
          {mustPass && (
            <Stack
              direction="row"
              sx={{
                padding: '4px',
                display: 'flex',
                alignItems: 'center',
              }}
            >
              <CircleIcon
                fontSize="small"
                color="primary"
                sx={{ paddingRight: '4px' }}
              />
              <Typography color="text.primary" variant="body1">
                Required score: {quiz.passingScore}%
              </Typography>
            </Stack>
          )}
          <Stack
            direction="row"
            sx={{
              display: 'flex',
              alignItems: 'center',
              padding: '4px',
            }}
          >
            <CircleIcon
              fontSize="small"
              color={maybePassingColor}
              sx={{ paddingRight: '4px' }}
            />
            <Typography color="text.primary" variant="body1" fontWeight={600}>
              Your score: {theScore}%
            </Typography>
          </Stack>
          {hasPassMark && !isPassed && (
            <Typography
              variant="body2"
              color="text.secondary"
              sx={{ paddingTop: '4px' }}
            >
              Review your answers, then try again.
            </Typography>
          )}
        </Stack>
      </Box>
    </Fade>
  );
}

export default QuizScore;
