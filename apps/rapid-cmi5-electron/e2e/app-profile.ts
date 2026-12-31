import { firstEditor } from './first-editor';
import {
  expect,
  test as base,
  type ElectronApplication,
  type Page,
} from '@playwright/test';
import { workspaceRoot } from '@nx/devkit';
import git from 'isomorphic-git';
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
        await firstEditor(app);
        return app;
      },
    });
    for (const app of started) await app.close();
    fs.rmSync(folder, { recursive: true, force: true });
  },
});

/** The settings of the app, which hold its list of recent projects. */
export const settingsFile = ({ folder }: Profile) =>
  path.join(folder, 'config.json');

/** Makes a repository with one commit that the app lists from an earlier visit. */
export async function makeListedProject(profile: Profile) {
  const dir = path.join(profile.projects, projectId);
  await git.init({ fs, dir, defaultBranch: 'main' });
  fs.writeFileSync(path.join(dir, 'a.md'), 'first');
  await git.add({ fs, dir, filepath: 'a.md' });
  await git.commit({
    fs,
    dir,
    message: 'First',
    author: { name: 'Author', email: 'author@example.com' },
  });
  const recentProjects = [
    { id: projectId, lastAccessed: '2026-01-01T00:00:00.000Z' },
  ];
  fs.writeFileSync(settingsFile(profile), JSON.stringify({ recentProjects }));
}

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

/** The list of the start screen, with the buttons above it. */
export const courseButton = (window: Page) =>
  window.getByRole('button', { name: /^Course menu, / });

export const recentProjects = (window: Page) =>
  window.getByRole('region', { name: 'Recent projects', exact: true });

/** The button that opens a project of the list. */
export const recentProject = (window: Page, name: string) =>
  recentProjects(window).getByRole('button', {
    name: `Open ${name}`,
    exact: true,
  });

export const openFolderButton = (window: Page) =>
  recentProjects(window).getByRole('button', {
    name: 'Open folder',
    exact: true,
  });

/** Starts the shell of the Terminal from the page and types a command into it. */
export function runInTerminal(window: Page, commandLine: string[]) {
  const typed = commandLine
    .map((part) => `'${part.replaceAll("'", `'\\''`)}'`)
    .join(' ');
  return window.evaluate(async (typed) => {
    // The preload script of the app adds this member to the page.
    const { terminalApi } = window as unknown as {
      terminalApi: {
        start(): Promise<{ sessionId: string }>;
        input(sessionId: string, data: string): Promise<void>;
      };
    };
    const { sessionId } = await terminalApi.start();
    await terminalApi.input(sessionId, `${typed}\r`);
  }, typed);
}

/** Makes a project with the course Maps, as an author does, and waits until it is open. */
export async function makeProject(window: Page, name: string) {
  await recentProjects(window)
    .getByRole('button', { name: 'New project' })
    .click();
  const dialog = window.getByTestId('new-project-dialog');
  await dialog.getByRole('button', { name: 'Advanced' }).click();
  for (const [label, text] of [
    ['Project name', name],
    ['First course name', 'Maps'],
    ['First lesson name', 'Introduction'],
    ['Course ID', 'https://example.com/maps'],
    ['Branch', 'main'],
    ['Author name', 'Author'],
    ['Author email', 'author@example.com'],
  ])
    await dialog
      .getByRole('textbox', { name: new RegExp(`^${label}`) })
      .fill(text);
  await dialog
    .getByRole('button', { name: 'Create project', exact: true })
    .click();
  // The first course is written before the window closes.
  await expect(dialog).toBeHidden({ timeout: 20_000 });
  await expect(
    window.getByRole('textbox', { name: 'editable markdown' }),
  ).toBeVisible();
}

export async function enableDeveloperTools(window: Page) {
  await window.getByRole('button', { name: 'Settings', exact: true }).click();
  const settings = window.getByTestId('settings-dialog');
  await settings
    .getByRole('button', { name: 'Developer tools', exact: true })
    .click();
  const toggle = settings.getByRole('switch', { name: 'Developer tools' });
  await expect(toggle).not.toBeChecked();
  await expect(
    settings.getByText(/Turn on Developer tools to show Terminal/),
  ).toBeVisible();
  await toggle.check();
  await settings.getByRole('button', { name: 'Apply settings' }).click();
  await expect(settings).toBeHidden();
}

export async function openFileFolders(window: Page, ...names: string[]) {
  const tree = window.getByRole('tree');
  for (const name of names) {
    const folder = tree.getByText(name, { exact: true });
    const row = folder.locator('xpath=ancestor::*[@aria-expanded][1]');
    if ((await row.getAttribute('aria-expanded')) === 'false')
      await folder.click();
  }
  return tree;
}
