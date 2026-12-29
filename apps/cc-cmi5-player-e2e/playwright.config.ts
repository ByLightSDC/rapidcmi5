import { defineConfig, devices } from '@playwright/test';
import { workspaceRoot } from '@nx/devkit';

// The specs open the player as an LMS would. Every server that the player talks
// to is made up inside the browser, so the suite needs only the dev server.
// Nx serves a project once per workspace, so set BASE_URL to the address of the
// player when it is already being served, or the suite waits for that server.
const port = 4320;
const served = process.env.BASE_URL;
const baseURL = served || `http://localhost:${port}/course/blocks/name/au/`;
if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(baseURL).hostname)) {
  throw new Error('BASE_URL must be an address of this machine.');
}

// The suite runs in Chromium. Set PLAYER_BROWSER to "firefox" or "webkit" to run
// it there instead, after "npx playwright install" with the same name.
const browsers = {
  chromium: devices['Desktop Chrome'],
  firefox: devices['Desktop Firefox'],
  webkit: devices['Desktop Safari'],
};
const asked = process.env.PLAYER_BROWSER || 'chromium';
const browser = (['chromium', 'firefox', 'webkit'] as const).find(
  (name) => name === asked,
);
if (!browser) {
  throw new Error(
    `PLAYER_BROWSER must be one of ${Object.keys(browsers).join(', ')}.`,
  );
}
// Each browser keeps its own results, so runs can go side by side.
const outputRoot =
  browser === 'chromium'
    ? '../../dist/.playwright/player'
    : `../../dist/.playwright/player-${browser}`;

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
  webServer: served
    ? undefined
    : {
        command: `npx nx serve cc-cmi5-player --port ${port}`,
        // The port opens before the player is built, so wait for the build.
        wait: { stdout: /compiled/ },
        timeout: 300_000,
        cwd: workspaceRoot,
      },
  projects: [
    {
      name: browser,
      use: {
        ...browsers[browser],
        viewport: { width: 1440, height: 1000 },
      },
    },
  ],
});
