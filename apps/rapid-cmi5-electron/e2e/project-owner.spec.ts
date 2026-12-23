import { expect, type ElectronApplication } from '@playwright/test';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { projectId, save, test, type Profile } from './app-profile';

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

/** Starts a server that takes a request and never answers it. */
async function startSilentServer() {
  let onRequest: () => void;
  const asked = new Promise<void>((resolve) => (onRequest = resolve));
  const server = http.createServer(() => onRequest());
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

test('the page saves after a crash and a reload', async ({ profile }) => {
  const app = await profile.launch();
  await app.evaluate(async ({ BrowserWindow }) => {
    const { webContents } = BrowserWindow.getAllWindows()[0];
    const gone = new Promise<void>((resolve) =>
      webContents.once('render-process-gone', () => resolve()),
    );
    webContents.forcefullyCrashRenderer();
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
  const server = await startSilentServer();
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

test('a recent project whose folder is a link does not open and stays listed', async ({
  profile,
}) => {
  const outside = path.join(profile.folder, 'elsewhere');
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, 'kept.md'), 'kept');
  fs.symlinkSync(outside, path.join(profile.projects, 'linked-project'));
  const settings = path.join(profile.folder, 'config.json');
  const recentProjects = [
    { id: 'linked-project', lastAccessed: '2026-01-01T00:00:00.000Z' },
  ];
  fs.writeFileSync(settings, JSON.stringify({ recentProjects }));
  const window = await (await profile.launch()).firstWindow();
  const entry = window
    .getByTestId('recent-projects-card')
    .getByText('linked-project', { exact: true });

  await entry.click();

  await expect(
    window.getByText(
      'Open repository failed: The project folder "linked-project" is a link to another place. Nothing was changed.',
    ),
  ).toBeVisible();
  await expect(entry).toBeVisible();
  expect(fs.readdirSync(outside)).toEqual(['kept.md']);
  expect(fs.readFileSync(path.join(outside, 'kept.md'), 'utf8')).toBe('kept');
  expect(JSON.parse(fs.readFileSync(settings, 'utf8')).recentProjects).toEqual(
    recentProjects,
  );
});
