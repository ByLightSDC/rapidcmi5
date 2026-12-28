import { defineConfig, devices } from '@playwright/test';
import { workspaceRoot } from '@nx/devkit';

// The specs open the player as an LMS would. Every server that the player talks
// to is made up inside the browser, so the suite needs only the dev server.
// Nx serves a project once per workspace, so set BASE_URL to the address of the
// player when it is already being served, or the suite waits for that server.
const port = 4320;
const baseURL =
  process.env.BASE_URL || `http://localhost:${port}/course/blocks/name/au/`;
const outputRoot = '../../dist/.playwright/player';

export default defineConfig({
  testDir: './src',
  outputDir: `${outputRoot}/results`,
  reporter: [
    ['list'],
    ['html', { outputFolder: `${outputRoot}/report`, open: 'never' }],
  ],
  timeout: 60_000,
  expect: { timeout: 10_000 },
  // Each case has its own browser context and servers, so cases can share a machine.
  fullyParallel: true,
  workers: 2,
  retries: 0,
  forbidOnly: !!process.env.CI,
  use: {
    baseURL,
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: `npx nx serve cc-cmi5-player --port ${port}`,
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 300_000,
    cwd: workspaceRoot,
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 1000 },
      },
    },
  ],
});
