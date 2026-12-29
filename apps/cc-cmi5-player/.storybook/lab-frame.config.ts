import { defineConfig } from '@playwright/test';
import { workspaceRoot } from '@nx/devkit';
import playerFrame from './player-frame.config';

// Checks what only a real layout shows in the stories of the lab window. Build
// Storybook as player-frame.config.ts says, then run the check from the workspace root:
//
//   npx playwright test -c apps/cc-cmi5-player/.storybook/lab-frame.config.ts
export default defineConfig(playerFrame, {
  testMatch: 'lab-frame.check.ts',
  outputDir: `${workspaceRoot}/dist/.playwright/lab-frame`,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  workers: 8,
  use: { viewport: { width: 1440, height: 1000 } },
});
