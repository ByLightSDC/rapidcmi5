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
    case 'noTeamSignOn':
      return {
        title: `Team exercise${named} can't open in this lesson`,
        body: 'The exercise needs team sign-on, and this lesson is not set up for it. You can still use the rest of the lesson. Contact your instructor to have the lesson corrected.',
        severity: 'warning',
      };
    case 'teamWithIndividual':
      return {
        title: `Team exercise${named} can't open in this lesson`,
        body: 'This lesson is set up for an individual lab, and individual labs and team exercises cannot run in the same lesson yet. You can still use the rest of the lesson. Contact your instructor to have the setup of the lesson checked.',
        severity: 'warning',
      };
    case 'noIndividualLab':
      return {
        title: `Lab${named} can't run in this lesson`,
        body: 'This lesson is not set up for an individual lab, so the lab will not start here. You can still use the rest of the lesson. Contact your instructor to have the lesson corrected.',
        severity: 'warning',
      };
    case 'individualWithTeam':
      return {
        title: `Lab${named} can't run in this lesson`,
        body: 'This lesson is set up for team sign-on and not for an individual lab, and individual labs and team exercises cannot run in the same lesson yet. You can still use the rest of the lesson. Contact your instructor to have the setup of the lesson checked.',
        severity: 'warning',
      };
  }
}

/**
 * Shown in place of the scenario when RangeOS denies the learner access or the
 * setup of the lesson does not allow it.
 * Yellow (warning) unless the session itself failed, which is red.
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
