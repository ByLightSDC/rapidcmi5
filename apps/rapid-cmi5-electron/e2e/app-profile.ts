import { test as base, type ElectronApplication } from '@playwright/test';
import { workspaceRoot } from '@nx/devkit';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const mainScript = path.join(
  workspaceRoot,
  'dist/apps/rapid-cmi5-electron/main.js',
);
export const projectId = 'course-project';

/** Where the editor is served, when that is not the port the app loads itself. */
const rendererURL = process.env.RENDERER_URL;

/** Loads the editor from another address, once the app's own load has ended. */
const openEditor = (app: ElectronApplication, address: string) =>
  app.evaluate(async ({ BrowserWindow }, url) => {
    const { webContents } = BrowserWindow.getAllWindows()[0];
    if (webContents.isLoading())
      await new Promise<void>((resolve) =>
        webContents.once('did-stop-loading', () => resolve()),
      );
    await webContents.loadURL(url);
  }, address);

/** The app on a profile of its own, so that a case never touches the author's settings and projects. */
export interface Profile {
  folder: string;
  projects: string;
  /** Starts the app and waits until its page can call the main process. */
  launch: () => Promise<ElectronApplication>;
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
      launch: async () => {
        const app = await playwright._electron.launch({
          args: [mainScript, `--user-data-dir=${folder}`],
          cwd: workspaceRoot,
        });
        started.push(app);
        await (await app.firstWindow()).waitForLoadState('domcontentloaded');
        if (rendererURL) await openEditor(app, rendererURL);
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
