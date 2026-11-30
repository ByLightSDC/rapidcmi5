import { Alert, AlertTitle } from '@mui/material';
import { ScenarioAccessIssue } from '../../utils/accessErrors';

/**
 * Title and body for each kind of access problem. Written for the learner:
 * what happened, and that the instructor is the one who can fix it.
 */
export function getScenarioAccessMessage(issue: ScenarioAccessIssue): {
  title: string;
  body: string;
  severity: 'warning' | 'error';
} {
  const named = issue.scenarioName ? ` "${issue.scenarioName}"` : '';
  switch (issue.kind) {
    case 'forbidden':
      return {
        title: `You don't have access to this scenario${named}`,
        body: 'Your account is not allowed to use this scenario. Contact your instructor to request access.',
        severity: 'warning',
      };
    case 'notAssigned':
      return {
        title: `You haven't been added to this scenario${named}`,
        body: 'The scenario is deployed, but your account is not assigned to any of its teams. Contact your instructor.',
        severity: 'warning',
      };
    case 'notAvailable':
      return {
        title: `Scenario${named} isn't available to you`,
        body: 'No deployed scenario with this name is visible to your account. It may not be deployed yet, or you may not have access to it. Contact your instructor.',
        severity: 'warning',
      };
    case 'unauthenticated':
      return {
        title: 'RangeOS could not verify your session',
        body: 'Reload the lesson from your course. If this keeps happening, contact your instructor.',
        severity: 'error',
      };
  }
}

/**
 * Shown in place of the scenario when RangeOS denies the learner access.
 * Yellow (warning) for authorization problems; red only when the session itself failed.
 */
export default function ScenarioAccessAlert({
  issue,
  testId = 'scenario-access-alert',
}: {
  issue: ScenarioAccessIssue;
  testId?: string;
}) {
  const { title, body, severity } = getScenarioAccessMessage(issue);
  return (
    <Alert
      data-testid={testId}
      data-access-issue={issue.kind}
      severity={severity}
      variant="outlined"
      sx={{ marginTop: 1 }}
    >
      <AlertTitle>{title}</AlertTitle>
      {body}
    </Alert>
  );
}
