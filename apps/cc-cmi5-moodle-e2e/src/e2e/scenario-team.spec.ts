import { test, expect } from '../fixtures/moodle-course-fixture';
import {
  openConsole,
  SCENARIO_READY_TIMEOUT as timeoutMs,
} from '../lms/scenarioReady';
import {
  deployTeamScenario,
  waitForClassDeploymentReady,
  waitForDeployedScenarioReady,
} from '../lms/deployClassScenario';
import { selectSlide } from '../support/slides';
import { moodleEnv } from '../moodle/env';

test.describe('team scenario @scenario @slow', () => {
  test.describe.configure({ timeout: 3 * timeoutMs + 180000 });
  test.use({
    auName: 'Scenario:Team',
    preLaunch: {
      run: async () => {
        const teamName = moodleEnv.teamName;
        const { jobUuid, classId } = await deployTeamScenario(teamName);
        await waitForClassDeploymentReady(jobUuid, { timeoutMs });
        await waitForDeployedScenarioReady(teamName, classId, { timeoutMs });
      },
    },
  });

  test('team console connects to the shared instance', async ({ player }) => {
    await selectSlide(player);
    await expect(player.getByTestId('team-scenario')).toBeVisible({
      timeout: 30000,
    });
    await expect(
      player
        .getByTestId('team-scenario-ready')
        .or(player.getByTestId('team-scenario-access-alert'))
        .or(player.getByTestId('team-scenario-error'))
        .first(),
    ).toBeVisible({ timeout: timeoutMs });
    await expect(player.getByTestId('team-scenario-error')).toHaveCount(0);
    await expect(player.getByTestId('team-scenario-access-alert')).toHaveCount(
      0,
    );
    await expect(player.getByTestId('team-scenario-ready')).toContainText(
      moodleEnv.teamName,
    );
    await openConsole(player);
  });
});
