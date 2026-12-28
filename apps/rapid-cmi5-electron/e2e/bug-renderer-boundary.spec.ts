import { expect, type ElectronApplication } from '@playwright/test';
import path from 'node:path';
import { test, type Profile } from './app-profile';

/** Captures browser requests in the main process for the lifetime of this profile. */
async function launch(profile: Profile) {
  const app = await profile.launch();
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
  return { app, page: await app.firstWindow(), opened };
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
  profile,
}) => {
  const { app, page, opened } = await launch(profile);
  const editor = page.url();
  const cancelled = await navigationCancelled(app, guide, 'will-navigate');
  expect(cancelled).toBe(true);
  expect(page.url()).toBe(editor);
  expect(await opened.jsonValue()).toEqual([guide]);
});

test('a new browser tab leaves only the editor window in the app', async ({
  profile,
}) => {
  const { app, page, opened } = await launch(profile);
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
  profile,
}) => {
  const { app, page, opened } = await launch(profile);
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
  profile,
}) => {
  const { app, page } = await launch(profile);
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

function preparePlayer(
  app: ElectronApplication,
  profile: Profile,
  address: string,
) {
  return app.evaluate(
    ({ BrowserWindow }, { address, config }) =>
      BrowserWindow.getAllWindows()[0].webContents.executeJavaScript(
        `window.ipc.testInPlayer('{}', ${JSON.stringify(address)}, ${JSON.stringify(config)})`,
      ),
    { address, config: path.join(profile.folder, 'config.json') },
  );
}

test('the player opens once when the final link is ready', async ({
  profile,
}) => {
  const { app, page, opened } = await launch(profile);
  const player = 'http://localhost:4201/index.html';
  expect(await preparePlayer(app, profile, player)).toMatchObject({
    success: true,
  });
  expect(await opened.jsonValue()).toEqual([]);
  await page.evaluate((address) => {
    window.open(address, '_blank');
  }, player);
  expect(await opened.jsonValue()).toEqual([player]);
});

test('a player address must be a web link', async ({ profile }) => {
  const { app, opened } = await launch(profile);
  const result = await preparePlayer(app, profile, 'about:blank');
  expect(await opened.jsonValue()).toEqual([]);
  expect(result).toMatchObject({ success: false });
});

test('the editor reloads on its start page and after a route change', async ({
  profile,
}) => {
  const { page, opened } = await launch(profile);
  for (const route of ['/', '/projects?view=all#editor']) {
    await page.evaluate((route) => history.pushState(null, '', route), route);
    const address = page.url();
    await Promise.all([
      page.waitForEvent('domcontentloaded'),
      page.evaluate(() => location.reload()),
    ]);
    await expect(page.locator('#app-routes')).toBeVisible();
    expect(page.url()).toBe(address);
  }
  expect(await opened.jsonValue()).toEqual([]);
});
