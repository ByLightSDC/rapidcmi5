import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutline';
import RadioButtonUncheckedIcon from '@mui/icons-material/RadioButtonUnchecked';
import {
  Box,
  LinearProgress,
  List,
  ListItem,
  Stack,
  Typography,
} from '@mui/material';
import { AuAutoGrader } from '@rapid-cmi5/cmi5-build-common';

export default function ScenarioProgress({
  labProgress,
  autoGraders,
  finishedTasks,
  failedTasks,
}: {
  labProgress: number;
  autoGraders: Pick<AuAutoGrader, 'name' | 'question' | 'uuid'>[];
  finishedTasks: Set<string>;
  failedTasks: Set<string>;
}) {
  const completed = autoGraders.filter((task) =>
    finishedTasks.has(task.uuid),
  ).length;
  return (
    <Box>
      <Stack
        direction="row"
        alignItems="baseline"
        justifyContent="space-between"
        spacing={2}
      >
        <Typography variant="subtitle1" fontWeight={600}>
          Task progress
        </Typography>
        <Typography variant="body2" color="text.secondary" role="status">
          {completed} of {autoGraders.length} complete
        </Typography>
      </Stack>
      <LinearProgress
        aria-label="Task completion"
        variant="determinate"
        value={labProgress}
        color={completed === autoGraders.length ? 'success' : 'primary'}
        sx={{ mt: 1, mb: 2, height: 6, borderRadius: 3 }}
      />
      <List disablePadding aria-label="Autograder tasks">
        {autoGraders.map((task, index) => {
          const done = finishedTasks.has(task.uuid);
          const failed = failedTasks.has(task.uuid);
          return (
            <ListItem
              divider
              key={task.uuid}
              disableGutters
              sx={{ alignItems: 'flex-start', gap: 1.5, py: 1.75 }}
            >
              {done ? (
                <CheckCircleOutlineIcon color="success" />
              ) : failed ? (
                <ErrorOutlineIcon color="error" />
              ) : (
                <RadioButtonUncheckedIcon color="disabled" />
              )}
              <Box sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                <Typography fontWeight={600}>
                  {task.name || `Task ${index + 1}`}
                </Typography>
                {task.question && (
                  <Typography color="text.secondary" variant="body2">
                    {task.question}
                  </Typography>
                )}
                <Typography
                  variant="caption"
                  color={
                    done
                      ? 'success.main'
                      : failed
                        ? 'error.main'
                        : 'text.secondary'
                  }
                >
                  {done ? 'Completed' : failed ? 'Failed' : 'Pending'}
                </Typography>
              </Box>
            </ListItem>
          );
        })}
      </List>
    </Box>
  );
}
