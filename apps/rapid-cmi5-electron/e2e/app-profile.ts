import {
  test as base,
  type ElectronApplication,
  type Page,
} from '@playwright/test';
import { workspaceRoot } from '@nx/devkit';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const mainScript = path.join(
  workspaceRoot,
  'dist/apps/rapid-cmi5-electron/main.js',
);
export const projectId = 'course-project';

/** The app on a profile of its own, so that a case never touches the author's settings and projects. */
export interface Profile {
  folder: string;
  projects: string;
  /** Starts the app and waits until its page can call the main process, which can load a script of the case first. */
  launch: (
    env?: Record<string, string>,
    script?: string,
  ) => Promise<ElectronApplication>;
}

export const test = base.extend<{ profile: Profile }>({
  profile: async ({ playwright }, use) => {
    const folder = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), 'rc5-app-')),
    );
    const projects = path.join(folder, 'RapidCMI5', 'localFileSystem');
    fs.mkdirSync(path.join(projects, projectId), { recursive: true });
    const started: ElectronApplication[] = [];
    await use({
      folder,
      projects,
      launch: async (env, script) => {
        const app = await playwright._electron.launch({
          args: [
            ...(script ? ['-r', script] : []),
            mainScript,
            `--user-data-dir=${folder}`,
          ],
          cwd: workspaceRoot,
          env: Object.fromEntries(
            Object.entries({ ...process.env, ...env }).flatMap(
              ([key, value]) => (value === undefined ? [] : [[key, value]]),
            ),
          ),
        });
        started.push(app);
        await (await app.firstWindow()).waitForLoadState('domcontentloaded');
        return app;
      },
    });
    for (const app of started) await app.close();
    fs.rmSync(folder, { recursive: true, force: true });
  },
});

/** Has the page of the app's window save a file, and returns why that failed, or null. */
export function save(app: ElectronApplication, text: string, window = 0) {
  return app.evaluate(
    ({ BrowserWindow }, { file, text, window }) =>
      BrowserWindow.getAllWindows()
        .sort((a, b) => a.id - b.id)
        [window].webContents.executeJavaScript(
          `window.fsApi.writeFile(${JSON.stringify(file)}, ${JSON.stringify(text)})
            .then(() => null, (error) => error.message)`,
        ),
    { file: `/localFileSystem/${projectId}/a.md`, text, window },
  );
}

/** Fills in and sends the form for a new project, as an author does. */
export async function makeProject(window: Page, name: string) {
  await window.getByTestId('create-repo-button').click();
  await window.getByText('Git Credentials').click();
  for (const [field, text] of [
    ['repoDirName', name],
    ['repoBranch', 'main'],
    ['authorName', 'Author'],
    ['authorEmail', 'author@example.com'],
  ])
    await window.getByTestId(`field-${field}`).fill(text);
  await window.getByTestId('submit-button').click();
}
