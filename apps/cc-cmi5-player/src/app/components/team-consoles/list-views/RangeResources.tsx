import { Alert } from '@mui/material';
import type { DeployedAutoGrader } from '@rapid-cmi5/range-data-access';
import { LoadingUi } from '@rapid-cmi5/ui';
import ScenarioProgress from '../../scenario/ScenarioProgress';
import { teamTasks } from '../teamTasks';

/** The exercise and its drawer use the same task order and progress display. */
export default function RangeResources({
  graders,
  isLoaded,
  progress,
}: {
  graders: DeployedAutoGrader[];
  isLoaded: boolean;
  progress: number;
}) {
  if (!isLoaded) return <LoadingUi message="Loading Autograders" />;
  if (!graders.length)
    return <Alert severity="info">No Autograders found</Alert>;

  const { tasks, completed } = teamTasks(graders);
  return (
    <ScenarioProgress
      autoGraders={tasks}
      finishedTasks={completed}
      labProgress={progress}
    />
  );
}
