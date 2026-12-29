import { test as base, type FrameLocator } from '@playwright/test';
import { moodleEnv } from '../moodle/env';
import { login, gotoActivity, launchAu } from '../moodle/moodleSession';
import { loginToKeycloak } from '../lms/keycloakLogin';
import { collectPageErrors, type ErrorCollector } from '../support/pageErrors';
import { reviewUnitResults } from '../support/unitResultDialog';
import { watchLabs } from '../lms/scenarioReady';

interface MoodleFixtures {
  auName: string;
  preLaunch: { run: () => Promise<void> } | undefined;
  player: FrameLocator;
  playerErrors: ErrorCollector;
  relaunch: () => Promise<FrameLocator>;
  deployments: string[];
}

export const test = base.extend<MoodleFixtures>({
  auName: ['Media:Basic', { option: true }],
  preLaunch: [undefined, { option: true }],
  playerErrors: [
    async ({ page }, use) => {
      await use(collectPageErrors(page));
    },
    { auto: true },
  ],
  deployments: [
    async ({ page }, use) => {
      await use(watchLabs(page));
    },
    { auto: true },
  ],
  relaunch: async ({ page, auName, playerErrors }, use) => {
    await use(async () => {
      await gotoActivity(page);
      if (auName === 'Scenario:Individual') {
        console.log(
          'Check the individual assignment for the test bot in Moodle activity ' +
            moodleEnv.activityId +
            ' if launch is interrupted. Closing a lesson does not delete a lab.',
        );
      }
      playerErrors.startLesson();
      return launchAu(page, auName);
    });
  },
  player: async ({ page, preLaunch, relaunch, trace }, use) => {
    // The browser trace records form fields, network bodies and session cookies.
    const tracing = page.context().tracing;
    const record = (typeof trace === 'string' ? trace : trace.mode) !== 'off';
    if (record) await tracing.stop();
    try {
      if (preLaunch) {
        await loginToKeycloak(page);
        await preLaunch.run();
      }
      await login(page);
    } catch (error) {
      // Keep sign-in responses out of the automatic error snapshot.
      if (!page.isClosed()) await page.goto('about:blank');
      throw error;
    } finally {
      // Keep action timings for the lesson without recording authenticated traffic.
      if (record) await tracing.start({ snapshots: false, screenshots: false });
    }
    const player = await relaunch();
    await reviewUnitResults(page, player);
    await use(player);
  },
});
export { expect } from '@playwright/test';
