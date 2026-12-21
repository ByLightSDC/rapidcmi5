import { defineConfig, devices } from '@playwright/test';
import { workspaceRoot } from '@nx/devkit';

// The smoke suite runs the web editor in Sandbox mode, which keeps every
// project in the browser's own storage, so it needs no server, folder or
// credentials beyond the editor's dev server.
const port = 4310;
const baseURL = process.env.BASE_URL || `http://localhost:${port}`;
const suite = process.env.SMOKE_SUITE;
const bugSpecs = '**/bug-*.spec.ts';
const output = suite === 'bugs' ? 'known-bugs' : 'smoke';
const outputRoot = `../../dist/.playwright/${output}`;

export default defineConfig({
  testDir: './e2e/smoke',
  testIgnore: suite === 'editor' ? bugSpecs : undefined,
  testMatch: suite === 'bugs' ? bugSpecs : undefined,
  outputDir: `${outputRoot}/results`,
  reporter: [
    ['list'],
    ['html', { outputFolder: `${outputRoot}/report`, open: 'never' }],
  ],
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env.CI,
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: `npx nx serve rapid-cmi5-electron-frontend --port ${port}`,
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
