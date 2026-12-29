import { test, expect } from '../fixtures/moodle-course-fixture';
import {
  openConsole,
  waitForScenarioReady,
  SCENARIO_READY_TIMEOUT as timeoutMs,
} from '../lms/scenarioReady';
import {
  deployClassScenario,
  waitForClassDeploymentReady,
} from '../lms/deployClassScenario';
import { selectSlide } from '../support/slides';

test.describe('class scenario @scenario @slow', () => {
  test.use({ auName: 'Scenario:Class' });
  test.describe.configure({ timeout: 3 * timeoutMs + 180000 });
  test('deploy class, enter Class Id and connect to the VM', async ({
    player,
  }) => {
    const dialog = player.getByRole('dialog');
    const input = dialog.getByRole('textbox', { name: 'Class Id' });
    await expect(input).toBeVisible({ timeout: 30000 });
    const { classId, jobUuid } = await deployClassScenario();
    await waitForClassDeploymentReady(jobUuid, { timeoutMs });
    await input.fill(classId);
    await expect(input).toHaveValue(classId);
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(dialog).toBeHidden({ timeout: 30000 });
    await selectSlide(player);
    await waitForScenarioReady(player);
    await openConsole(player);
  });
});
