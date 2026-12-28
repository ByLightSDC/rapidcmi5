import {
  expect,
  test as base,
  type ElectronApplication,
} from '@playwright/test';
import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { electronTestArgs, electronTestEnv } from '../e2e-utils.';

const test = base.extend<{ app: ElectronApplication }>({
  app: async ({ playwright }, runTest, info) => {
    // The app writes the lesson for the player into the folder it runs in, so
    // it runs beside its profile and the lesson of a developer stays.
    const cwd = info.outputPath('checkout');
    mkdirSync(cwd, { recursive: true });
    const app = await playwright._electron.launch({
      args: [
        ...electronTestArgs().map((arg) =>
          arg.startsWith('./') ? resolve(arg) : arg,
        ),
        `--user-data-dir=${info.outputPath('profile')}`,
      ],
      cwd,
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

/** Calls the main process from the page, and gives the answer or the text of the refusal. */
function callFromPage(app: ElectronApplication, call: string) {
  return app.evaluate(
    ({ BrowserWindow }, call) =>
      BrowserWindow.getAllWindows()[0].webContents.executeJavaScript(
        `window.${call}.catch((error) => error.message)`,
      ),
    call,
  );
}

function preparePlayer(app: ElectronApplication, address: string, other = '') {
  const sent = ['{"auName":"Now"}', address, other];
  return callFromPage(
    app,
    `ipc.testInPlayer(${sent.map((value) => JSON.stringify(value)).join()})`,
  );
}

/** Where the player reads the lesson, below the folder the app runs in. */
const playerLesson = () =>
  join(
    test.info().outputPath('checkout'),
    'apps/cc-cmi5-player/src/test/au/config.json',
  );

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

test('the lesson for the player leaves every other file as it is', async ({
  app,
}) => {
  await captureLinks(app);
  const other = test.info().outputPath('notes.json');
  writeFileSync(other, 'mine');

  const player = 'http://localhost:4201/index.html';
  expect(await preparePlayer(app, player, other)).toEqual({ success: true });

  expect(readFileSync(other, 'utf8')).toBe('mine');
  expect(readFileSync(playerLesson(), 'utf8')).toBe('{"auName":"Now"}');
});

test('the app sends requests only to web addresses', async ({ app }) => {
  await captureLinks(app);
  const note = test.info().outputPath('note.txt');
  writeFileSync(note, 'a private note');
  const file = pathToFileURL(note).href;
  const server = createServer((request, response) => {
    if (request.url === '/moved')
      response.writeHead(302, { location: file }).end();
    else response.end('answered');
  });
  await new Promise<void>((done) =>
    server.listen(0, '127.0.0.1', () => done()),
  );
  const bound = server.address();
  if (!bound || typeof bound === 'string')
    throw new Error('The server has no port.');
  const site = `http://127.0.0.1:${bound.port}`;
  const send = (url: string) =>
    callFromPage(app, `electronAPI.fetch(${JSON.stringify({ url })})`);
  try {
    expect(await send(`${site}/`)).toMatchObject({
      status: 200,
      body: 'answered',
    });
    for (const address of [file, 'data:text/plain,text', 'about:blank'])
      expect(await send(address)).toContain(
        'The app sends requests only to HTTP and HTTPS addresses.',
      );
    expect(JSON.stringify(await send(`${site}/moved`))).not.toContain(
      'a private note',
    );
  } finally {
    server.closeAllConnections();
    server.close();
  }
});

test('a player address must be a web link', async ({ app }) => {
  const { opened } = await captureLinks(app);
  const result = await preparePlayer(app, 'about:blank');
  expect(await opened.jsonValue()).toEqual([]);
  expect(result).toMatchObject({ success: false });
  expect(existsSync(playerLesson())).toBe(false);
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
    ipcMain.handle('terminal:resize', ({ sender }, _page, sessionId) => {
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
