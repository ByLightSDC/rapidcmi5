import { test as base, _electron as electron, expect } from '@playwright/test';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const test = base.extend({
  page: async ({}, use) => {
    // The test app clears RapidCMI5Test on startup. Never share a user profile.
    const profile = await mkdtemp(join(tmpdir(), 'rapidcmi5-electron-'));
    try {
      await mkdir(join(profile, 'RapidCMI5Test'));
      const app = await electron.launch({
        args: [
          `--user-data-dir=${profile}`,
          './dist/apps/rapid-cmi5-electron/main.js',
        ],
        env: { ELECTRON_IS_TEST: 'true' },
      });
      try {
        const window = await app.firstWindow();
        await window.waitForLoadState('domcontentloaded');
        await expect(window).toHaveTitle(/.+/);
        await expect(window.locator('body')).toBeVisible();
        await use(window);
      } finally {
        await app.close();
      }
    } finally {
      await rm(profile, { recursive: true, force: true });
    }
  },
});

export { expect };
