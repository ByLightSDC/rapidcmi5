import { controlSizes, learnerLayout, readingLayout } from '@rapid-cmi5/ui';
import { Circle, CircleCheck } from 'lucide-react';
import {
  Alert,
  Box,
  Collapse,
  Chip,
  LinearProgress,
  List,
  ListItem,
  Stack,
  Typography,
} from '@mui/material';
import { alpha, keyframes } from '@mui/material/styles';
import { AuAutoGrader } from '@rapid-cmi5/cmi5-build-common';
import { useEffect, useRef, useState } from 'react';

// The tick grows in from nothing, overshoots slightly and settles.
const tickPop = keyframes`
  0% { transform: scale(0); opacity: 0; }
  60% { transform: scale(1.25); opacity: 1; }
  100% { transform: scale(1); opacity: 1; }
`;

export default function ScenarioProgress({
  labProgress,
  autoGraders,
  finishedTasks,
}: {
  labProgress: number;
  autoGraders: Pick<AuAutoGrader, 'name' | 'question' | 'uuid'>[];
  finishedTasks: Set<string>;
}) {
  const completed = autoGraders.filter((task) =>
    finishedTasks.has(task.uuid),
  ).length;
  const allComplete =
    autoGraders.length > 0 && completed === autoGraders.length;

  // Tasks that became finished while this list was on screen. Only these rows
  // play the "just passed" animation; tasks that were already finished when the
  // list first appeared are drawn as done with no motion.
  const seenFinishedRef = useRef<Set<string> | null>(null);
  const [justFinished, setJustFinished] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (seenFinishedRef.current === null) {
      seenFinishedRef.current = new Set(finishedTasks);
      return;
    }
    const seen = seenFinishedRef.current;
    const fresh: string[] = [];
    finishedTasks.forEach((uuid) => {
      if (!seen.has(uuid)) {
        fresh.push(uuid);
      }
    });
    seenFinishedRef.current = new Set(finishedTasks);
    if (fresh.length > 0) {
      setJustFinished((previous) => new Set([...previous, ...fresh]));
    }
  }, [finishedTasks]);

  return (
    <Box>
      <Stack
        direction="row"
        alignItems="baseline"
        justifyContent="space-between"
        spacing={1}
      >
        <Typography
          variant="body2"
          color="text.primary"
          fontSize={controlSizes.text}
          lineHeight={readingLayout.leading}
          fontWeight={600}
        >
          Task progress
        </Typography>
        <Typography
          variant="body2"
          fontSize={controlSizes.text}
          lineHeight={readingLayout.leading}
          color="text.secondary"
          role="status"
        >
          {completed} of {autoGraders.length} complete
        </Typography>
      </Stack>
      <LinearProgress
        aria-label="Task completion"
        variant="determinate"
        value={labProgress}
        color={completed === autoGraders.length ? 'success' : 'primary'}
        sx={{
          mt: 1.25,
          mb: 1,
          height: learnerLayout.lab.taskTrack,
          borderRadius: 'var(--rc-panel-radius)',
          bgcolor: 'divider',
        }}
      />
      <Collapse in={allComplete}>
        <Alert severity="success" sx={{ mb: 2 }}>
          All tasks complete
        </Alert>
      </Collapse>
      <List disablePadding aria-label="Autograder tasks">
        {autoGraders.map((task, index) => {
          const done = finishedTasks.has(task.uuid);
          const animate = done && justFinished.has(task.uuid);
          return (
            <ListItem
              divider={index < autoGraders.length - 1}
              key={task.uuid}
              disableGutters
              sx={(theme) => ({
                alignItems: 'flex-start',
                gap: 1.25,
                pt: 2,
                pb: index === autoGraders.length - 1 ? 0.75 : 2,
                px: 0,
                // A finished row keeps a faint green tint; the change from no tint
                // is eased so the row is seen turning green.
                backgroundColor: done
                  ? alpha(theme.palette.success.main, 0.08)
                  : 'transparent',
                transition: 'background-color 600ms ease',
                '@media (prefers-reduced-motion: reduce)': {
                  transition: 'none',
                },
              })}
            >
              <Box
                component="span"
                color={done ? 'success.main' : 'text.secondary'}
                sx={{
                  display: 'inline-flex',
                  '& svg': {
                    width: `var(--rc-task-icon, ${controlSizes.smallIcon}px)`,
                    height: `var(--rc-task-icon, ${controlSizes.smallIcon}px)`,
                  },
                  mt: 0.25,
                  animation: animate
                    ? `${tickPop} 450ms cubic-bezier(0.2, 0.8, 0.2, 1)`
                    : 'none',
                  '@media (prefers-reduced-motion: reduce)': {
                    animation: 'none',
                  },
                }}
              >
                {done ? (
                  <CircleCheck
                    aria-hidden
                    size={controlSizes.smallIcon}
                    strokeWidth={controlSizes.stroke}
                  />
                ) : (
                  <Circle
                    aria-hidden
                    size={controlSizes.smallIcon}
                    strokeWidth={controlSizes.stroke}
                  />
                )}
              </Box>
              <Box sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
                <Typography
                  variant="body2"
                  color="text.primary"
                  lineHeight={learnerLayout.lab.detailLeading}
                  fontWeight={600}
                >
                  {task.name || `Task ${index + 1}`}
                </Typography>
                {task.question && (
                  <Typography
                    color="text.secondary"
                    variant="body2"
                    fontSize={learnerLayout.detailText}
                    lineHeight={learnerLayout.lab.detailLeading}
                    mt={0.375}
                  >
                    {task.question}
                  </Typography>
                )}
              </Box>
              <Chip
                size="small"
                sx={{
                  fontSize: readingLayout.caption,
                  fontWeight: 500,
                  borderRadius: `${learnerLayout.lab.badgeRadius}px`,
                  ...(!done && {
                    bgcolor: 'var(--rc-subtle)',
                    color: 'text.secondary',
                  }),
                }}
                color={done ? 'success' : 'default'}
                label={done ? 'Completed' : 'Pending'}
              />
            </ListItem>
          );
        })}
      </List>
    </Box>
  );
}
