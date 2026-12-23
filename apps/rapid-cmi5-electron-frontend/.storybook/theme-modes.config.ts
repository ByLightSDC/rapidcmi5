import { defineConfig, devices } from '@playwright/test';
import { workspaceRoot } from '@nx/devkit';

// Checks the built Storybook in each colour mode of the product theme.
// Build it first, then run the check from the workspace root:
//
//   npx nx build-storybook rapid-cmi5-electron-frontend
//   npx playwright test -c apps/rapid-cmi5-electron-frontend/.storybook/theme-modes.config.ts
//
// The check serves the build output itself, so it needs no running Storybook.
const outputRoot = `${workspaceRoot}/dist/.playwright/storybook-theme`;

export default defineConfig({
  testDir: '.',
  testMatch: 'theme-modes.check.ts',
  outputDir: `${outputRoot}/results`,
  reporter: [
    ['list'],
    ['html', { outputFolder: `${outputRoot}/report`, open: 'never' }],
  ],
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env.CI,
  use: {
    ...devices['Desktop Chrome'],
    viewport: { width: 1440, height: 1000 },
    trace: 'retain-on-failure',
  },
});
