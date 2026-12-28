import { defineConfig } from '@playwright/test';
import { workspaceRoot } from '@nx/devkit';
import themeModes from './theme-modes.config';

// Checks what only a real layout shows in the stories of the lab window.
// Build Storybook first, then run the check from the workspace root:
//
//   npx nx build-storybook rapid-cmi5-electron-frontend --skip-nx-cache
//   npx playwright test -c apps/rapid-cmi5-electron-frontend/.storybook/lab-frame.config.ts
//
// Nx does not see a change in the player's stories, so the build skips its cache.
export default defineConfig(themeModes, {
  testMatch: 'lab-frame.check.ts',
  outputDir: `${workspaceRoot}/dist/.playwright/lab-frame`,
  reporter: 'list',
  fullyParallel: true,
  workers: 8,
});
