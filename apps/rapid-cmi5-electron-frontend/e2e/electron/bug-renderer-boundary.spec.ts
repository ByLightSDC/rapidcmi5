import {
  expect,
  test as base,
  type ElectronApplication,
} from '@playwright/test';
import { electronTestArgs, electronTestEnv } from '../e2e-utils.';

const test = base.extend<{ app: ElectronApplication }>({
  app: async ({ playwright }, runTest, info) => {
    const app = await playwright._electron.launch({
      args: [
        ...electronTestArgs(),
        `--user-data-dir=${info.outputPath('profile')}`,
      ],
      env: electronTestEnv(),
    });
    await runTest(app);
    await app.close();
  },
});

/** Captures browser requests in the main process for the lifetime of this profile. */
async function captureLinks(app: ElectronApplication) {
  const opened = await app.evaluateHandle(({ shell }) => {
    const addresses: string[] = [];
    shell.openExternal = async (address) => {
      addresses.push(address);
    };
    return addresses;
  });
  await app
    .context()
    .route('https://example.com/**', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<title>Guide</title>' }),
    );
  const page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
  return { page, opened };
}

/** Waits for Electron's decision on the requested page before checking the window. */
function navigationCancelled(
  app: ElectronApplication,
  address: string,
  event: 'will-navigate' | 'will-redirect',
) {
  return app.evaluate(
    async ({ BrowserWindow }, { address, event }) => {
      const { webContents } = BrowserWindow.getAllWindows()[0];
      const decision = new Promise<boolean>((resolve) => {
        const observe = (details: Electron.Event) =>
          resolve(details.defaultPrevented);
        if (event === 'will-redirect')
          webContents.once('will-redirect', observe);
        else webContents.once('will-navigate', observe);
      });
      await webContents.executeJavaScript(
        `location.assign(${JSON.stringify(address)})`,
      );
      return decision;
    },
    { address, event },
  );
}

const guide = 'https://example.com/guide';

test('a link in the current window leaves the editor in place', async ({
  app,
}) => {
  const { page, opened } = await captureLinks(app);
  const editor = page.url();
  const cancelled = await navigationCancelled(app, guide, 'will-navigate');
  expect(cancelled).toBe(true);
  expect(page.url()).toBe(editor);
  expect(await opened.jsonValue()).toEqual([guide]);
});

test('a new browser tab leaves only the editor window in the app', async ({
  app,
}) => {
  const { page, opened } = await captureLinks(app);
  await page.evaluate((address) => {
    window.open(address, '_blank');
    window.open('about:blank', '_blank');
  }, guide);
  expect(
    await app.evaluate(
      ({ BrowserWindow }) => BrowserWindow.getAllWindows().length,
    ),
  ).toBe(1);
  expect(await opened.jsonValue()).toEqual([guide]);
});

test('an outside redirect keeps the editor open without starting a browser', async ({
  app,
}) => {
  const { page, opened } = await captureLinks(app);
  const editor = page.url();
  const next = new URL('?redirect', editor).href;
  await page.route(next, (route) =>
    route.fulfill({ status: 302, headers: { location: guide } }),
  );
  const cancelled = await navigationCancelled(app, next, 'will-redirect');
  expect(cancelled).toBe(true);
  expect(page.url()).toBe(editor);
  expect(await opened.jsonValue()).toEqual([]);
});

test('the editor tells the author when the browser cannot open a link', async ({
  app,
}) => {
  const { page } = await captureLinks(app);
  const errors = await app.evaluateHandle(({ shell, dialog }) => {
    const messages: string[] = [];
    shell.openExternal = async () => {
      throw new Error('No browser');
    };
    dialog.showErrorBox = (title) => {
      messages.push(title);
    };
    return messages;
  });
  await page.evaluate((address) => {
    window.open(address, '_blank');
  }, guide);
  expect(await errors.jsonValue()).toEqual(['Could not open the link']);
});

function preparePlayer(app: ElectronApplication, address: string) {
  return app.evaluate(
    ({ BrowserWindow }, { address, config }) =>
      BrowserWindow.getAllWindows()[0].webContents.executeJavaScript(
        `window.ipc.testInPlayer('{}', ${JSON.stringify(address)}, ${JSON.stringify(config)})`,
      ),
    { address, config: test.info().outputPath('config.json') },
  );
}

test('the player opens once when the final link is ready', async ({ app }) => {
  const { page, opened } = await captureLinks(app);
  const player = 'http://localhost:4201/index.html';
  expect(await preparePlayer(app, player)).toMatchObject({
    success: true,
  });
  expect(await opened.jsonValue()).toEqual([]);
  await page.evaluate((address) => {
    window.open(address, '_blank');
  }, player);
  expect(await opened.jsonValue()).toEqual([player]);
});

test('a player address must be a web link', async ({ app }) => {
  const { opened } = await captureLinks(app);
  const result = await preparePlayer(app, 'about:blank');
  expect(await opened.jsonValue()).toEqual([]);
  expect(result).toMatchObject({ success: false });
});

test('the editor reloads on its start page and after a route change', async ({
  app,
}) => {
  const { page, opened } = await captureLinks(app);
  for (const route of ['/', '/projects?view=all#editor']) {
    await page.evaluate(
      (route) => window.history.pushState(null, '', route),
      route,
    );
    const address = page.url();
    await Promise.all([
      page.waitForEvent('domcontentloaded'),
      page.evaluate(() => window.location.reload()),
    ]);
    await expect(page.locator('#app-routes')).toBeVisible();
    expect(page.url()).toBe(address);
  }
  expect(await opened.jsonValue()).toEqual([]);
});

test('the editor explains which links it cannot open', async ({ app }) => {
  const { page, opened } = await captureLinks(app);
  const errors = await app.evaluateHandle(({ dialog }) => {
    const messages: string[] = [];
    dialog.showErrorBox = (_title, message) => {
      messages.push(message);
    };
    return messages;
  });
  await page.evaluate(() => {
    window.open();
    window.open('about:blank');
    window.open(window.location.href);
  });
  expect(await errors.jsonValue()).toEqual([]);
  await page.evaluate(() => {
    window.open('tel:1234', '_blank');
  });
  expect(await errors.jsonValue()).toEqual([
    'This kind of link cannot be opened.',
  ]);
  expect(await opened.jsonValue()).toEqual([]);
});

test('a terminal link opens only after the author confirms its address', async ({
  app,
}) => {
  const { page, opened } = await captureLinks(app);
  // Feed the terminal a hyperlink when it reports its size, without starting a shell.
  await app.evaluate(({ ipcMain }, url) => {
    ipcMain.removeHandler('terminal:start');
    ipcMain.handle('terminal:start', () => ({ sessionId: 'lesson' }));
    ipcMain.removeHandler('terminal:resize');
    ipcMain.handle('terminal:resize', ({ sender }, sessionId) => {
      sender.send('terminal:data', {
        sessionId,
        stream: 'stdout',
        data: `\r\x1b]8;;${url}\x07Guide\x1b]8;;\x07`,
      });
    });
  }, guide);
  const questions = await page.evaluateHandle(() => {
    const messages: string[] = [];
    window.confirm = (message) => {
      messages.push(String(message));
      return messages.length === 2;
    };
    return messages;
  });
  await page.getByRole('button', { name: 'Open Terminal' }).click();
  const screen = page.locator('.xterm-screen');
  await expect(screen).toContainText('Guide');
  const position = { x: 15, y: 6 };
  await screen.click({ position });
  expect(await questions.jsonValue()).toEqual([expect.stringContaining(guide)]);
  expect(await opened.jsonValue()).toEqual([]);
  await screen.click({ position });
  expect(await questions.jsonValue()).toHaveLength(2);
  expect(await opened.jsonValue()).toEqual([guide]);
});
