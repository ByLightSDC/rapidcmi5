import { randomUUID } from 'node:crypto';
import { defineConfig, devices } from '@playwright/test';
import { workspaceRoot } from '@nx/devkit';

// The smoke suite runs the web editor in Sandbox mode, which keeps every
// project in the browser's own storage, so it needs no server, folder or
// credentials beyond the editor's dev server.
const port = 4310;
const baseURL = process.env.BASE_URL || `http://localhost:${port}`;

// CI sets SMOKE_SUITE to run the known-bug specs in their own job. The
// storage contract takes far longer and runs only on a machine where it is
// asked for, with SMOKE_SUITE set to storage, so leaving it unset or setting
// it to editor leaves the contract out.
const bugSpecs = '**/bug-*.spec.ts';
const storageSpec = '**/storage-contract.spec.ts';
const suites: Record<
  string,
  { output: string; match?: string; ignore?: string | string[] }
> = {
  editor: { output: 'smoke', ignore: [bugSpecs, storageSpec] },
  bugs: { output: 'known-bugs', match: bugSpecs },
  storage: { output: 'storage-contract', match: storageSpec },
};
const suite = process.env.SMOKE_SUITE
  ? suites[process.env.SMOKE_SUITE]
  : { output: 'smoke', ignore: storageSpec };
if (!suite) {
  throw new Error('SMOKE_SUITE must be unset, "editor", "bugs" or "storage".');
}
const outputRoot = `../../dist/.playwright/${suite.output}`;

export default defineConfig({
  testDir: './e2e/smoke',
  testIgnore: suite.ignore,
  testMatch: suite.match,
  outputDir: `${outputRoot}/results`,
  // The storage contract keeps its runs for a worker that Playwright starts
  // after a failed case, and only for the execution named here. The reporter
  // names each execution anew when the runner stays open for several.
  metadata: { execution: randomUUID() },
  reporter: [
    ['./e2e/smoke/storage-contract.execution.ts'],
    ['list'],
    ['html', { outputFolder: `${outputRoot}/report`, open: 'never' }],
  ],
  timeout: 120_000,
  expect: { timeout: 15_000 },
  // The specs of these two suites differ much in length, so CI shares out their tests one by one.
  fullyParallel: ['editor', 'bugs'].includes(process.env.SMOKE_SUITE ?? ''),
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
