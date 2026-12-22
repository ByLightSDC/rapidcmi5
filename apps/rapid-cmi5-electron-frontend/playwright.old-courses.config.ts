import { defineConfig } from '@playwright/test';
import smoke from './playwright.smoke.config';

// The courses of old releases run in the same browser and editor as the smoke
// suite, but in a CI job of their own, because they take minutes.
const outputRoot = '../../dist/.playwright/old-courses';

export default defineConfig(smoke, {
  testDir: './e2e/old-courses',
  outputDir: `${outputRoot}/results`,
  // The largest course has 51 slides, and each of them is opened.
  timeout: 300_000,
  // Each test has a browser context, and with it a browser storage, of its own.
  fullyParallel: true,
  workers: 2,
  reporter: [
    ['list'],
    ['html', { outputFolder: `${outputRoot}/report`, open: 'never' }],
  ],
});
