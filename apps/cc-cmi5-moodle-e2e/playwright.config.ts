import { defineConfig, devices } from '@playwright/test';
import { nxE2EPreset } from '@nx/playwright/preset';
import { target } from './scripts/target';

const { endpoint: baseURL } = target();

const HTML_REPORT_DIR =
  '../../dist/.playwright/apps/cc-cmi5-moodle-e2e/playwright-report';

export default defineConfig({
  ...nxE2EPreset(__filename, { testDir: './src/e2e' }),
  // Reset the bot's cmi5 registration ONCE before the suite so the run starts
  // from a clean "Not started" state (the upsert preserves cmid AND prior
  // progress — otherwise scenario AUs resume as Satisfied and skip the console).
  globalSetup: require.resolve('./src/global-setup.ts'),
  reporter: [
    [process.env.CI ? 'github' : 'list'],
    ['html', { open: 'never', outputFolder: HTML_REPORT_DIR }],
  ],
  // Tests share one remote Moodle course; serialize to avoid cross-test
  // interference on launch/completion state until we prove parallelism safe.
  workers: 1,
  timeout: 90000,
  // Another automatic attempt could start a second lab.
  retries: 0,
  use: {
    baseURL,
    // A recording starts before sign-in and can include a rejected form.
    video: 'off',
    screenshot: 'only-on-failure',
    headless: !!process.env.CI, // headed locally for debugging the launch flow
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
