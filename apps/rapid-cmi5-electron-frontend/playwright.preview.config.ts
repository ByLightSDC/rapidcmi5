import { defineConfig } from '@playwright/test';
import { workspaceRoot } from '@nx/devkit';
import smoke from './playwright.smoke.config';

const outputRoot = '../../dist/.playwright/preview';
const player = process.env.PLAYER_URL || 'http://localhost:4320';
if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(player).hostname)) {
  throw new Error('PLAYER_URL must be an address of this machine.');
}

// Both applications serve their own styles, fonts and scripts.
export default defineConfig(smoke, {
  testDir: './e2e/preview',
  outputDir: outputRoot + '/results',
  reporter: 'list',
  metadata: { player },
  webServer: [
    ...[smoke.webServer ?? []].flat(),
    ...(process.env.PLAYER_URL
      ? []
      : [
          {
            command: 'npx nx serve cc-cmi5-player --port 4320',
            wait: { stdout: /compiled/ },
            timeout: 300_000,
            cwd: workspaceRoot,
          },
        ]),
  ],
});
