import { defineConfig, devices } from '@playwright/test';
import { workspaceRoot } from '@nx/devkit';

// Checks what only a real layout shows in the stories of the player frame.
// Build Storybook first, then run the check from the workspace root. The build borrows
// the target of the desktop frontend, because the Nx addon needs one:
//
//   npx nx build-storybook rapid-cmi5-electron-frontend --configDir=apps/cc-cmi5-player/.storybook --outputDir=dist/storybook/cc-cmi5-player
//   npx playwright test -c apps/cc-cmi5-player/.storybook/player-frame.config.ts
export default defineConfig({
  testDir: '.',
  testMatch: 'player-frame.check.ts',
  outputDir: `${workspaceRoot}/dist/.playwright/player-frame`,
  reporter: 'list',
  fullyParallel: true,
  workers: 4,
  forbidOnly: !!process.env.CI,
  use: { ...devices['Desktop Chrome'], trace: 'retain-on-failure' },
});
