import { firstEditor } from './first-editor';
import { expect, type ElectronApplication } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {
  openFolderButton,
  projectId,
  recentProject,
  recentProjects,
  save,
  test,
  type Profile,
} from './app-profile';

const saved = ({ projects }: Profile) =>
  fs.readFileSync(path.join(projects, projectId, 'a.md'), 'utf8');

/** Loads the page of the window again and waits until it is there. */
const reload = (app: ElectronApplication) =>
  app.evaluate(async ({ BrowserWindow }) => {
    const { webContents } = BrowserWindow.getAllWindows()[0];
    const loaded = new Promise<void>((resolve) =>
      webContents.once('did-finish-load', () => resolve()),
    );
    webContents.reload();
    await loaded;
  });

/** Starts a server that answers a request with a page, or never. */
async function startServer(page?: string) {
  let onRequest: () => void;
  const asked = new Promise<void>((resolve) => (onRequest = resolve));
  const server = http.createServer((_request, response) => {
    onRequest();
    if (page) response.setHeader('content-type', 'text/html').end(page);
  });
  await new Promise<void>((resolve) =>
    server.listen(0, '127.0.0.1', () => resolve()),
  );
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('The server has no port.');
  return {
    port: address.port,
    asked,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

test('the page saves after it is loaded again', async ({ profile }) => {
  const app = await profile.launch();
  await reload(app);

  expect(await save(app, 'reloaded')).toBeNull();
  expect(saved(profile)).toBe('reloaded');
});

test('the page saves after renderer loss and a reload', async ({ profile }) => {
  const app = await profile.launch();
  await app.evaluate(async ({ BrowserWindow }) => {
    const { webContents } = BrowserWindow.getAllWindows()[0];
    const gone = new Promise<void>((resolve) =>
      webContents.once('render-process-gone', () => resolve()),
    );
    // The page's process is killed from outside, so that it does not have to do
    // anything itself to end.
    const pid = webContents.getOSProcessId();
    // A signal to 0 would reach the whole process group, the app included.
    if (!(pid > 0)) throw new Error('The page has no process to kill.');
    process.kill(pid, 'SIGKILL');
    await gone;
  });
  await reload(app);

  expect(await save(app, 'after a crash')).toBeNull();
  expect(saved(profile)).toBe('after a crash');
});

test('the page saves after a navigation that is stopped', async ({
  profile,
}) => {
  const app = await profile.launch();
  const server = await startServer();
  try {
    await app.evaluate(({ BrowserWindow }, port) => {
      const { webContents } = BrowserWindow.getAllWindows()[0];
      webContents
        .loadURL(`http://127.0.0.1:${port}/`)
        .catch((error) => console.log(`Stopped as intended: ${error}`));
    }, server.port);
    await server.asked;
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].webContents.stop(),
    );

    expect(await save(app, 'after a stop')).toBeNull();
    expect(saved(profile)).toBe('after a stop');
  } finally {
    server.close();
  }
});

test('another window cannot save, and the page in use still can', async ({
  profile,
}) => {
  const app = await profile.launch();
  expect(await save(app, 'first')).toBeNull();
  await app.evaluate(async ({ app, BrowserWindow }) => {
    const [own] = BrowserWindow.getAllWindows();
    const other = new BrowserWindow({
      show: false,
      webPreferences: { preload: `${app.getAppPath()}/main.preload.js` },
    });
    await other.loadURL(own.webContents.getURL());
  });

  expect(await save(app, 'from the other window', 1)).toContain(
    'no longer in use',
  );
  expect(saved(profile)).toBe('first');
  expect(await save(app, 'second')).toBeNull();
  expect(saved(profile)).toBe('second');
});

test('another window cannot use settings or requests, export or start programs', async ({
  profile,
}) => {
  const server = await startServer('answered');
  try {
    const app = await profile.launch();
    const service = `http://127.0.0.1:${server.port}`;
    const signIn = JSON.stringify({
      ssoEnabled: false,
      keycloakUrl: '',
      redirectUrl: '',
      rangeRestApiUrl: service,
      quizBankApiUrl: '',
      keycloakRealm: '',
      keycloakClientId: '',
      keycloakScope: '',
    });
    const calls = [
      'userSettingsApi.getSSOConfig()',
      `userSettingsApi.setSSOConfig(${signIn})`,
      'userSettingsApi.getGitAccounts()',
      'userSettingsApi.listCerts()',
      'assistantApi.list()',
      `assistantApi.start('claude')`,
      `electronAPI.fetch({ url: '${service}/' })`,
      `ipc.testInPlayer('${projectId}', 'course', 'course/unit', 'http://localhost:4201/index.html')`,
      `ipc.cmi5Build('/localFileSystem/${projectId}', 'course', 'name')`,
      ...['claudeApi', 'codexApi', 'terminalApi'].flatMap((api) => [
        `${api}.start()`,
        `${api}.input('any', 'text')`,
        `${api}.resize('any', 80, 30)`,
        `${api}.stop('any')`,
      ]),
    ];
    const answers = await app.evaluate(
      async ({ app, BrowserWindow }, calls) => {
        const [own] = BrowserWindow.getAllWindows();
        const other = new BrowserWindow({
          show: false,
          webPreferences: { preload: `${app.getAppPath()}/main.preload.js` },
        });
        await other.loadURL(own.webContents.getURL());
        const ask = (call: string) =>
          other.webContents.executeJavaScript(
            `window.${call}.then(() => 'done', (error) => error.message)`,
          );
        return Promise.all(calls.map(ask));
      },
      calls,
    );

    for (const answer of answers) expect(answer).toContain('no longer in use');
    const own = await firstEditor(app);
    const ownAnswers = await own.evaluate(
      async ({ url, signIn }) => {
        // The preload script of the app adds these members to the page.
        const { electronAPI, userSettingsApi } = window as unknown as {
          electronAPI: { fetch(o: object): Promise<{ status: number }> };
          userSettingsApi: {
            getSSOConfig(): Promise<unknown>;
            setSSOConfig(config: unknown): Promise<unknown>;
          };
        };
        const before = await userSettingsApi.getSSOConfig();
        const saved = await userSettingsApi.setSSOConfig(JSON.parse(signIn));
        const { status } = await electronAPI.fetch({ url });
        return { before, saved, status };
      },
      { url: `${service}/`, signIn },
    );
    expect(ownAnswers).toEqual({
      before: null,
      saved: { saved: true },
      status: 200,
    });
  } finally {
    server.close();
  }
});

test('a page of another server on this computer cannot save', async ({
  profile,
}) => {
  const app = await profile.launch();
  expect(await save(app, 'from the editor')).toBeNull();
  const server = await startServer('<title>Another page</title>');
  try {
    await app.evaluate(
      ({ BrowserWindow }, port) =>
        BrowserWindow.getAllWindows()[0].webContents.loadURL(
          `http://127.0.0.1:${port}/`,
        ),
      server.port,
    );

    expect(await save(app, 'from the other server')).toContain(
      'no longer in use',
    );
    expect(saved(profile)).toBe('from the editor');
  } finally {
    server.close();
  }
});

/** Every file and link under a folder with what it holds, or null when the folder is gone. */
function contents(folder: string) {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(folder, { recursive: true, withFileTypes: true });
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT')
      return null;
    throw error;
  }
  return entries
    .filter((entry) => !entry.isDirectory())
    .map((entry) => {
      const file = path.join(entry.parentPath, entry.name);
      return entry.isSymbolicLink()
        ? `${file} leads to ${fs.readlinkSync(file)}`
        : `${file} ${fs.readFileSync(file, 'base64')}`;
    })
    .sort();
}

const git = (cwd: string, ...args: string[]) =>
  execFileSync(
    'git',
    ['-c', 'user.name=Author', '-c', 'user.email=author@example.com', ...args],
    { cwd, stdio: 'ignore' },
  );

/** Makes a repository with one commit. */
function makeRepository(folder: string) {
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'kept.md'), 'kept');
  git(folder, 'init', '-b', 'main');
  git(folder, 'add', '.');
  git(folder, 'commit', '-m', 'First');
}

const name = 'other-project';
const isLink = `The project folder "${name}" is a link to another place. Nothing was changed.`;
const hasOtherGitData = `The project folder "${name}" keeps its Git data in another place, as a linked worktree or a submodule does. Nothing was changed. Open a normal clone of the repository instead.`;

interface Refused {
  title: string;
  message: string;
  /** Makes the project from a folder beside the projects. */
  arrange: (project: string, elsewhere: string) => void;
  /** What happens once the project is listed. */
  change?: (elsewhere: string) => void;
}

const refused: Refused[] = [
  {
    title: 'a link to a browser project',
    message: isLink,
    arrange: (project, elsewhere) => {
      fs.mkdirSync(path.join(elsewhere, '.rapid-git'), { recursive: true });
      fs.writeFileSync(path.join(elsewhere, '.rapid-git', 'HEAD'), 'ref: x');
      fs.symlinkSync(elsewhere, project);
    },
  },
  {
    title: 'a link whose target is gone by then',
    message: isLink,
    arrange: (project, elsewhere) => {
      makeRepository(elsewhere);
      fs.symlinkSync(elsewhere, project);
    },
    change: (elsewhere) => fs.rmSync(elsewhere, { recursive: true }),
  },
  {
    title: 'a linked worktree',
    message: hasOtherGitData,
    arrange: (project, elsewhere) => {
      makeRepository(elsewhere);
      git(elsewhere, 'worktree', 'add', project);
    },
  },
  {
    title: 'a folder with a linked .git',
    message: hasOtherGitData,
    arrange: (project, elsewhere) => {
      makeRepository(elsewhere);
      fs.mkdirSync(project);
      fs.symlinkSync(path.join(elsewhere, '.git'), path.join(project, '.git'));
    },
  },
];

/** Starts the app with the project in Recent projects, and returns how to open it. */
async function launchWithRecent(profile: Profile) {
  const settings = path.join(profile.folder, 'config.json');
  const listed = [{ id: name, lastAccessed: '2026-01-01T00:00:00.000Z' }];
  fs.writeFileSync(settings, JSON.stringify({ recentProjects: listed }));
  const app = await profile.launch();
  const window = await firstEditor(app);
  const entry = recentProject(window, name);
  await expect(entry).toBeVisible();
  return {
    window,
    entry,
    listed,
    readListed: () =>
      JSON.parse(fs.readFileSync(settings, 'utf8')).recentProjects,
    openFrom: {
      'Recent projects': () => entry.click(),
      'the folder picker': async () => {
        // The dialog belongs to the computer, so its answer is given here.
        await app.evaluate(
          ({ dialog }, chosen) => {
            dialog.showOpenDialog = async () => ({
              canceled: false,
              filePaths: [chosen],
            });
          },
          path.join(profile.projects, name),
        );
        await openFolderButton(window).click();
      },
    },
  };
}

const places = ['Recent projects', 'the folder picker'] as const;
/** How the message starts, on the row and under the button. */
const failures = {
  'Recent projects': `Can't open ${name}: `,
  'the folder picker': "Couldn't open the folder: ",
};

for (const place of places) {
  for (const { title, message, arrange, change } of refused)
    test(`${title} does not open from ${place} and stays listed`, async ({
      profile,
    }) => {
      const project = path.join(profile.projects, name);
      const elsewhere = path.join(profile.folder, 'elsewhere');
      arrange(project, elsewhere);
      const app = await launchWithRecent(profile);
      change?.(elsewhere);
      const before = [contents(project), contents(elsewhere)];

      await app.openFrom[place]();

      await expect(
        recentProjects(app.window)
          .getByText(failures[place] + message)
          .and(app.window.locator(':not([role="status"])')),
      ).toBeVisible();
      await expect(
        app.window.getByTestId('repository-compatibility-dialog'),
      ).toHaveCount(0);
      await expect(
        recentProjects(app.window).getByText(name, { exact: true }),
      ).toBeVisible();
      expect([contents(project), contents(elsewhere)]).toEqual(before);
      expect(app.readListed()).toEqual(app.listed);
    });

  test(`an ordinary repository opens from ${place}`, async ({ profile }) => {
    makeRepository(path.join(profile.projects, name));
    const app = await launchWithRecent(profile);

    await app.openFrom[place]();

    await expect(app.window).toHaveTitle(`${name} · RapidCMI5`);
    expect(app.readListed()).toMatchObject([{ id: name }]);
    expect(app.readListed()).not.toEqual(app.listed);
  });
}
