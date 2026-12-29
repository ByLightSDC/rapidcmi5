import {
  expect,
  type FrameLocator,
  type Locator,
  type Page,
} from '@playwright/test';

export const SCENARIO_READY_TIMEOUT = Number(
  process.env['SCENARIO_READY_TIMEOUT_MS'] ?? 10 * 60_000,
);

export function watchLabs(page: Page) {
  const deployments: string[] = [];
  page.on('response', async (response) => {
    if (
      response.request().method() !== 'POST' ||
      !new URL(response.url()).pathname.endsWith('/v1/cmi5/scenarios') ||
      !response.ok()
    )
      return;
    try {
      const { rangeId, deployedScenarios, scheduledScenarios } =
        await response.json();
      if (typeof rangeId !== 'string') {
        console.warn(
          'No range id was returned. Check the bot assignment before retrying.',
        );
        return;
      }
      for (const [state, ids] of [
        ['scheduled', scheduledScenarios],
        ['deployed', deployedScenarios],
      ]) {
        if (!Array.isArray(ids)) continue;
        for (const id of ids) {
          if (typeof id !== 'string') continue;
          const label = `range=${rangeId} scenario=${id}`;
          console.log(
            `Lab ${state}: ${label}. Check this assignment after the run.`,
          );
          if (state === 'deployed') deployments.push(label);
        }
      }
    } catch {
      console.warn(
        'Could not read the lab assignment. Check the bot registration before retrying.',
      );
    }
  });
  return deployments;
}

export async function waitForScenarioReady(player: FrameLocator) {
  const header = player.getByTestId('scenario-header');
  const status = header.getByRole('status');
  const problem = player
    .getByTestId('scenario-access-alert')
    .or(player.getByRole('button', { name: 'Try Again', exact: true }));
  await expect(
    status
      .filter({ hasText: /^(Ready|Ended|Could not start|Not working)$/ })
      .or(problem)
      .first(),
  ).toBeVisible({ timeout: SCENARIO_READY_TIMEOUT });
  await expect(status).toHaveText('Ready');
  await expect(header).toHaveAttribute('data-scenario-status', 'Ready');
  await expect(player.getByTestId('scenario-loading')).toHaveCount(0);
  await expect(player.getByTestId('scenario-status-icon')).toHaveCount(0);
}

export async function connected(window: Locator) {
  const view = window
    .getByTestId('scenario-console-popup')
    .filter({ visible: true });
  await expect(view).toBeVisible({ timeout: 60000 });
  await expect(view).toHaveAttribute('data-connected', 'true', {
    timeout: 90000,
  });
  await expect(view.locator('canvas').first()).toBeVisible({ timeout: 10000 });
}

export async function openConsole(player: FrameLocator) {
  const machines = player.getByRole('list', { name: 'Machines' });
  const button = machines
    .getByRole('button', { name: /^Open console/ })
    .first();
  await expect(button).toBeEnabled({ timeout: SCENARIO_READY_TIMEOUT });
  await button.click();
  const window = player.getByRole('region', { name: / console$/ });
  await connected(window);
  return window;
}
