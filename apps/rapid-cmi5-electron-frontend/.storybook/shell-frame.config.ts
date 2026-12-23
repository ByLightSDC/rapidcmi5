import { defineConfig } from '@playwright/test';
import { workspaceRoot } from '@nx/devkit';
import themeModes from './theme-modes.config';

// Checks what only a real layout shows in the stories of the workspace frame.
// Build Storybook first, then run the check from the workspace root:
//
//   npx nx build-storybook rapid-cmi5-electron-frontend
//   npx playwright test -c apps/rapid-cmi5-electron-frontend/.storybook/shell-frame.config.ts
export default defineConfig(themeModes, {
  testMatch: 'shell-frame.check.ts',
  outputDir: `${workspaceRoot}/dist/.playwright/shell-frame`,
  reporter: 'list',
});
