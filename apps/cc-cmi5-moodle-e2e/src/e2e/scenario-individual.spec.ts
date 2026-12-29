import { test, expect } from '../fixtures/moodle-course-fixture';
import {
  connected,
  openConsole,
  waitForScenarioReady,
  SCENARIO_READY_TIMEOUT,
} from '../lms/scenarioReady';
import { selectSlide } from '../support/slides';
import type { FrameLocator, Response } from '@playwright/test';

async function storedTasks(response: Response) {
  expect([200, 404]).toContain(response.status());
  if (response.status() === 404) return [];
  const { autoGraders } = await response.json();
  expect(autoGraders).toEqual(expect.any(Array));
  return autoGraders;
}

async function taskCount(player: FrameLocator) {
  const tab = player.getByRole('tab', { name: /AutoGraders/ });
  await expect(tab).toHaveText(/AutoGraders \d+\/\d+/, { timeout: 30000 });
  const [done, total] =
    (await tab.innerText()).match(/\d+/g)?.map(Number) ?? [];
  expect(done).toBeLessThanOrEqual(total);
  await tab.click();
  await expect(player.getByTestId('directive-activity')).toContainText(
    `${done} of ${total} complete`,
  );
  await player.getByRole('tab', { name: 'Consoles' }).click();
  await player
    .getByRole('button', { name: 'Autograders', exact: true })
    .click();
  const panel = player.getByRole('dialog', { name: 'Autograders' });
  await expect(panel).toContainText(`${done} of ${total} complete`);
  await panel.getByRole('button', { name: 'Close autograders' }).click();
  return { done, total };
}

test.describe('individual scenario @scenario @slow', () => {
  test.use({ auName: 'Scenario:Individual' });
  test.describe.configure({ timeout: 4 * SCENARIO_READY_TIMEOUT + 300000 });
  test('auto-deploys, keeps a console on the next slide and resumes the same lab', async ({
    player,
    page,
    relaunch,
    deployments,
  }) => {
    await selectSlide(player);
    const activity = player.getByRole('main').getByTestId('directive-activity');
    await expect(activity).toBeVisible({ timeout: 15000 });
    await expect(activity).toHaveAttribute('data-activity-type', 'scenario');
    await waitForScenarioReady(player);
    const window = await openConsole(player);
    for (const name of [
      'Float console',
      'Expand console',
      'Restore console',
      'Dock console',
    ]) {
      await window.getByRole('button', { name, exact: true }).click();
      await connected(window);
    }
    await selectSlide(player, 1);
    await connected(window);
    await window
      .getByRole('button', { name: 'Close console', exact: true })
      .click();
    await selectSlide(player);
    const before = await taskCount(player);
    expect(deployments).toHaveLength(1);
    const [response, resumed] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.request().method() === 'GET' &&
          new URL(r.url()).searchParams.get('stateId') ===
            'rangeos.autograder.completed',
        { timeout: 30000 },
      ),
      relaunch(),
    ]);
    const saved = await storedTasks(response);
    expect(new Set(saved).size).toBe(saved.length);
    expect(saved.length).toBeGreaterThanOrEqual(before.done);
    await selectSlide(resumed);
    await waitForScenarioReady(resumed);
    await expect.poll(() => deployments.length).toBe(2);
    expect(deployments[1]).toEqual(deployments[0]);
    await expect(resumed.getByRole('tab', { name: /AutoGraders/ })).toHaveText(
      `AutoGraders ${saved.length}/${before.total}`,
    );
    const after = await taskCount(resumed);
    expect(after.total).toEqual(before.total);
    expect(after.done).toBeGreaterThanOrEqual(before.done);
    await openConsole(resumed);
  });
});
