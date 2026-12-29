import type { MessageBoxOptions } from 'electron';
import { EventEmitter, once } from 'events';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { createServer, request } from 'http';
import { tmpdir } from 'os';
import { join } from 'path';

jest.mock('../../environments/environment', () => ({
  environment: { production: true },
}));

const releases = 'https://github.com/ByLightSDC/rapidcmi5/releases/latest';
const platform = process.platform;
const resources = Object.getOwnPropertyDescriptor(process, 'resourcesPath');
const folder = mkdtempSync(join(tmpdir(), 'updates-'));

afterAll(() => {
  Object.defineProperty(process, 'platform', { value: platform });
  if (resources) Object.defineProperty(process, 'resourcesPath', resources);
  else Reflect.deleteProperty(process, 'resourcesPath');
  rmSync(folder, { recursive: true, force: true });
});

async function start(deb: boolean, answer = 1, browserFails = false) {
  jest.resetModules();
  Object.defineProperty(process, 'platform', { value: 'linux' });
  const path = mkdtempSync(join(folder, 'resources-'));
  Object.defineProperty(process, 'resourcesPath', {
    value: path,
    configurable: true,
  });
  if (deb) writeFileSync(join(path, 'package-type'), 'deb');

  const questions: MessageBoxOptions[] = [];
  const opened: string[] = [];
  const errors: string[] = [];
  const app = Object.assign(new EventEmitter(), {
    isPackaged: true,
    getPath: () => path,
    getVersion: () => '1.0.0',
    isReady: () => true,
    whenReady: async () => undefined,
  });
  jest.doMock('electron', () => ({
    app,
    ipcMain: new EventEmitter(),
    session: { fromPartition: () => undefined },
    net: { request },
    dialog: {
      async showMessageBox(options: MessageBoxOptions) {
        questions.push(options);
        return { response: answer };
      },
      showErrorBox: (_title: string, message: string) => errors.push(message),
    },
    shell: {
      async openExternal(url: string) {
        if (browserFails) throw new Error('No browser');
        opened.push(url);
      },
    },
  }));

  const { autoUpdater } = await import('electron-updater');
  const { default: UpdateEvents } = await import('./update.events');
  const requests: string[] = [];
  const server = createServer((req, res) => {
    requests.push(req.url ?? '');
    res.end(
      'version: 1.1.0\npath: other.deb\nreleaseName: https://example.com/\nsha512: example',
    );
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('No port');
    autoUpdater.setFeedURL(`http://127.0.0.1:${address.port}/`);
    // The test runs outside an AppImage mount.
    autoUpdater.forceDevUpdateConfig = !deb;
    UpdateEvents.initAutoUpdateService();
    const { autoDownload, autoInstallOnAppQuit } = autoUpdater;
    // Let the AppImage receive the announcement without fetching a binary.
    if (!deb) autoUpdater.autoDownload = false;
    const result = await autoUpdater.checkForUpdates();
    await result?.downloadPromise;
    expect(result?.downloadPromise).toBeNull();
    await autoUpdater.checkForUpdates();
    app.emit('quit', {}, 0);
    return {
      autoDownload,
      autoInstallOnAppQuit,
      questions,
      opened,
      errors,
      requests,
    };
  } finally {
    server.close();
  }
}

it('offers the deb once and opens only the project release page', async () => {
  const { autoInstallOnAppQuit, requests, questions, opened } = await start(
    true,
    0,
  );
  expect(autoInstallOnAppQuit).toBe(false);
  expect(requests).toHaveLength(2);
  expect(questions).toHaveLength(1);
  expect(questions[0]).toMatchObject({
    title: 'Application Update',
    message: 'RapidCMI5 1.1.0 is available.',
    detail:
      'Download the new installer from the releases page, close RapidCMI5, then install it over this version. Your projects stay as they are.',
    buttons: ['Open releases page', 'Later'],
    cancelId: 1,
  });
  expect(opened).toEqual([releases]);
});

it('leaves the deb alone after Later and on quit', async () => {
  const { questions, opened, errors } = await start(true);
  expect(questions).toHaveLength(1);
  expect(opened).toEqual([]);
  expect(errors).toEqual([]);
});

it('shows the release address when the browser cannot open it', async () => {
  const { errors } = await start(true, 0, true);
  expect(errors).toEqual([expect.stringContaining(releases)]);
});

it('keeps automatic downloads and installation for the AppImage', async () => {
  const { autoDownload, autoInstallOnAppQuit, questions } = await start(false);
  expect(autoDownload).toBe(true);
  expect(autoInstallOnAppQuit).toBe(true);
  expect(questions).toEqual([]);
});
