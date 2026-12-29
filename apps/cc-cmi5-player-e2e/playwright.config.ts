import { workspaceRoot } from '@nx/devkit';
import { nxE2EPreset } from '@nx/playwright/preset';
import { defineConfig } from '@playwright/test';

const mode = process.env.NX_TASK_TARGET_CONFIGURATION;
const target =
  mode === 'ci'
    ? 'serve-static'
    : mode === 'production'
      ? 'serve:production'
      : 'serve:development';
const port = 4273;
const path = mode === 'ci' ? '/' : '/course/blocks/name/au/';
const baseURL = `http://localhost:${port}${path}`;

export default defineConfig({
  ...nxE2EPreset(__filename, { testDir: './src/e2e' }),
  reporter: 'list',
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { channel: 'chromium' } }],
  webServer: {
    command: `npx nx run cc-cmi5-player:${target} --port=${port}`,
    cwd: workspaceRoot,
    url: baseURL,
    reuseExistingServer: !process.env.CI && target === 'serve:development',
    timeout: 180_000,
  },
});
