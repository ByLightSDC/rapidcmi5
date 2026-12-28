import { defineConfig, devices } from '@playwright/test';
import { nxE2EPreset } from '@nx/playwright/preset';
import { workspaceRoot } from '@nx/devkit';

const baseURL = process.env['BASE_URL'] || 'http://localhost:4200';

export default defineConfig({
  ...nxE2EPreset(__filename, { testDir: './e2e' }),
  // A retry would hide a flaky case, so every case must pass on its first run,
  // as in the smoke config. The trace is kept for each failure instead.
  retries: 0,
  // Most cases start the app, which takes a while on a busy computer.
  timeout: 60_000,
  use: {
    baseURL,
    trace: 'retain-on-failure',
    headless: !!process.env.CI, // Headed in dev, headless in CI
  },
  globalSetup: './e2e/build-electron-main.ts',
  webServer: {
    command: 'npx nx serve rapid-cmi5-electron-frontend',
    url: 'http://localhost:4200',
    reuseExistingServer: !process.env.CI,
    // A first build of the frontend without a cache takes minutes on a CI runner.
    timeout: 300_000,
    cwd: workspaceRoot,
  },
  // Electron instances share one userData dir and every test clears storage
  // on launch, so spec files must not run in parallel
  workers: 1,
  projects: [
    {
      name: 'electron',
      testDir: './e2e/electron',
      use: {},
    },
    // {
    //   name: 'chromium',
    //   testDir: './e2e/web',
    //   use: { ...devices['Desktop Chrome'], headless: false, },
    // },
  ],
});
