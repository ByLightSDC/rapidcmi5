import {
  expect,
  test as base,
  type ElectronApplication,
} from '@playwright/test';
import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  createRepo,
  electronTestArgs,
  electronTestEnv,
  selectRecentRepo,
} from '../e2e-utils.';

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
    dialog.showMessageBox = async (...args: unknown[]) => {
      messages.push((args[1] as Electron.MessageBoxOptions).message);
      return { response: 0, checkboxChecked: false };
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

interface ServedFile {
  type: string;
  body: Buffer | string;
}

/** Starts a server that keeps what it is asked for and passes "/to/" on. */
async function startServer(files: Record<string, ServedFile> = {}) {
  const asked: (string | undefined)[] = [];
  const server = createServer(({ url }, response) => {
    asked.push(url);
    const file = files[url?.slice(1) ?? ''];
    const [, next] = url?.split('/to/') ?? [];
    response.setHeader('access-control-allow-origin', '*');
    if (file) response.setHeader('content-type', file.type);
    if (next)
      response.writeHead(302, { location: decodeURIComponent(next) }).end();
    else response.end(file?.body ?? 'answered');
  });
  await new Promise<void>((done) =>
    server.listen(0, '127.0.0.1', () => done()),
  );
  const bound = server.address();
  if (!bound || typeof bound === 'string')
    throw new Error('The server has no port.');
  return {
    asked,
    site: `http://127.0.0.1:${bound.port}`,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

/** Saves the address of the service in the settings, as the page does. */
const saveService = (app: ElectronApplication, rangeRestApiUrl: string) =>
  callFromPage(
    app,
    `userSettingsApi.setSSOConfig(${JSON.stringify({
      ssoEnabled: false,
      keycloakUrl: '',
      redirectUrl: '',
      rangeRestApiUrl,
      quizBankApiUrl: '',
      keycloakRealm: '',
      keycloakClientId: '',
      keycloakScope: '',
    })})`,
  );

test('desktop API requests go to the saved service origins', async ({
  app,
}) => {
  await captureLinks(app);
  const note = test.info().outputPath('note.txt');
  writeFileSync(note, 'a private note');
  const file = pathToFileURL(note).href;
  const service = await startServer();
  const other = await startServer();
  const send = (url: string) =>
    callFromPage(app, `electronAPI.fetch(${JSON.stringify({ url })})`);
  const passOn = (next: string) =>
    `${service.site}/to/${encodeURIComponent(next)}`;
  const refusal = `${other.site} is not one of them.`;
  try {
    expect(await send(`${service.site}/`)).toContain(
      `${service.site} is not one of them.`,
    );
    expect(service.asked).toEqual([]);

    expect(await saveService(app, `${service.site}/api`)).toEqual({
      saved: true,
    });
    const answered = { status: 200, body: 'answered' };
    expect(await send(`${service.site}/v1`)).toMatchObject(answered);
    expect(await send(passOn(`${service.site}/v2`))).toMatchObject(answered);
    expect(service.asked.at(-1)).toBe('/v2');

    expect(await send(`${other.site}/`)).toContain(refusal);
    expect(await send(passOn(`${other.site}/`))).toContain(refusal);
    expect(other.asked).toEqual([]);

    for (const address of [file, 'data:text/plain,text', 'about:blank'])
      expect(await send(address)).toContain(
        'The app sends requests only to HTTP and HTTPS addresses.',
      );
    expect(typeof (await send(passOn(file)))).toBe('string');
  } finally {
    service.close();
    other.close();
  }
});

test('the page runs no script from another server and no text as code', async ({
  app,
}) => {
  const { page } = await captureLinks(app);
  const other = await startServer({
    'run.js': { type: 'text/javascript', body: 'document.title = "changed";' },
  });
  const title = await page.title();
  const answers = await page.evaluate(async (site) => {
    const run = (script: HTMLScriptElement) =>
      new Promise((resolve) => {
        script.onload = () => resolve('loaded');
        script.onerror = () => resolve('refused');
        document.head.append(script);
        if (!script.src) resolve('added');
      });
    const outside = document.createElement('script');
    outside.src = `${site}/run.js`;
    const inline = document.createElement('script');
    inline.textContent = 'document.title = "changed";';
    const picture = document.createElement('img');
    picture.setAttribute('onerror', 'document.title = "changed"');
    const failed = new Promise((resolve) =>
      picture.addEventListener('error', resolve),
    );
    picture.src = 'data:image/png,none';
    await failed;
    let evaluated: unknown;
    try {
      evaluated = new Function('return "ran"')();
    } catch (error) {
      evaluated = error instanceof Error && error.name;
    }
    return {
      outside: await run(outside),
      inline: await run(inline),
      evaluated,
    };
  }, other.site);
  other.close();

  expect(answers).toEqual({
    outside: 'refused',
    inline: 'added',
    evaluated: 'EvalError',
  });
  expect(other.asked).toEqual([]);
  expect(await page.title()).toBe(title);
});

/** A second of silence as a WAV file. */
function silence() {
  const samples = 8000;
  const header = Buffer.alloc(44);
  header.write('RIFF');
  header.writeUInt32LE(36 + samples, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(samples, 24);
  header.writeUInt32LE(samples, 28);
  header.writeUInt16LE(1, 32);
  header.writeUInt16LE(8, 34);
  header.write('data', 36);
  header.writeUInt32LE(samples, 40);
  return Buffer.concat([header, Buffer.alloc(samples, 128)]);
}

test('a slide shows its pictures, media, frames and diagram', async ({
  app,
}) => {
  const page = await app.firstWindow();
  await page.waitForLoadState();
  const media: Record<string, ServedFile> = {
    'a.png': {
      type: 'image/png',
      body: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
        'base64',
      ),
    },
    'a.wav': { type: 'audio/wav', body: silence() },
    'a.vtt': {
      type: 'text/vtt',
      body: 'WEBVTT\n\n00:00.000 --> 00:01.000\nSpoken words\n',
    },
  };
  const frame = {
    type: 'text/html',
    body: '<body><script>document.body.append("frame at work")</script>',
  };
  const { site, close } = await startServer({ ...media, frame });
  await page
    .context()
    .route('https://www.youtube.com/**', (route) =>
      route.fulfill({ contentType: frame.type, body: frame.body }),
    );

  await createRepo(page, 'e2e-slide', 'main', 'test', 'test@example.com');
  const lesson = join(
    test.info().outputPath('profile'),
    'RapidCMI5Test/localFileSystem/e2e-slide/introduction/introduction',
  );
  mkdirSync(join(lesson, 'Assets'));
  for (const [name, { body }] of Object.entries(media))
    writeFileSync(join(lesson, 'Assets', name), body);
  writeFileSync(
    join(lesson, 'slide-1.md'),
    [
      '# Everything',
      ...['./Assets', site].flatMap((from) => [
        `![Picture](${from}/a.png)`,
        `<audio src="${from}/a.wav" controls="true" data-caption-src="${from}/a.vtt"></audio>`,
        `<video src="${from}/a.wav" controls="true"></video>`,
      ]),
      '::youtube{#lake}',
      `<iframe src="${site}/frame"></iframe>`,
      `<iframe src="${site}/frame" sandbox="allow-scripts"></iframe>`,
      '```mermaid\ngraph TD\n  A[Start] --> B[Finish]\n```',
      '',
    ].join('\n\n'),
  );
  await page.reload();
  const refused = await page.evaluateHandle(() => {
    const loads: string[] = [];
    document.addEventListener('securitypolicyviolation', (event) =>
      loads.push(`${event.effectiveDirective} ${event.blockedURI}`),
    );
    return loads;
  });
  await selectRecentRepo(page, 'e2e-slide');

  const loaded = () =>
    page.evaluate(() => ({
      pictures: [...document.images].map(({ naturalWidth }) => naturalWidth),
      media: [
        ...document.querySelectorAll<HTMLMediaElement>('audio, video'),
      ].map(({ duration }) => duration),
    }));
  await expect.poll(loaded).toEqual({ pictures: [1, 1], media: [1, 1, 1, 1] });
  for (const transcript of [1, 2]) {
    await page.getByText('Show transcript').first().click();
    await expect(page.getByText('Spoken words')).toHaveCount(transcript);
  }
  const frames = page.locator('iframe');
  await expect(frames).toHaveCount(3);
  for (const each of await frames.all())
    await expect(each.contentFrame().getByText('frame at work')).toBeAttached();
  const diagram = page.locator('[data-mermaid-status]');
  await diagram.scrollIntoViewIfNeeded();
  await expect(diagram).toHaveAttribute('data-mermaid-status', 'rendered');
  expect(await refused.jsonValue()).toEqual([]);
  close();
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
  const errors = await app.evaluateHandle(({ dialog, ipcMain }) => {
    const messages: string[] = [];
    dialog.showMessageBox = (...args: unknown[]) => {
      messages.push((args[1] as Electron.MessageBoxOptions).detail ?? '');
      return new Promise((resolve) =>
        ipcMain.once('test:answer', () =>
          resolve({ response: 0, checkboxChecked: false }),
        ),
      );
    };
    return messages;
  });
  await page.evaluate(() => {
    window.open();
    window.open('about:blank');
    window.open(window.location.href);
  });
  expect(await errors.jsonValue()).toEqual([]);

  const openThree = () =>
    page.evaluate(() => {
      for (const number of [1, 2, 3]) window.open(`tel:${number}`, '_blank');
    });
  const message = 'This kind of link cannot be opened.';
  await openThree();
  expect(await errors.jsonValue()).toEqual([message]);
  await app.evaluate(({ ipcMain }) => {
    ipcMain.emit('test:answer');
  });
  await openThree();
  expect(await errors.jsonValue()).toEqual([message, message]);
  expect(await opened.jsonValue()).toEqual([]);
});

/**
 * Puts scripts in the place of the programs that Linux opens links with, and
 * gives a function that reads which addresses they got.
 */
async function replacePrograms(app: ElectronApplication) {
  const folder = test.info().outputPath('programs');
  const list = join(folder, 'opened.txt');
  mkdirSync(folder);
  writeFileSync(list, '');
  for (const name of ['xdg-open', 'xdg-email'])
    writeFileSync(join(folder, name), `#!/bin/sh\necho "$1" >> '${list}'\n`, {
      mode: 0o755,
    });
  await app.evaluate((_electron, folder) => {
    process.env.PATH = `${folder}:${process.env.PATH}`;
  }, folder);
  return () => readFileSync(list, 'utf8').split('\n').filter(Boolean);
}

const linuxPrograms =
  'The case replaces the programs that Linux opens links with.';

test('a page in a slide opens the mail program and no other', async ({
  app,
}) => {
  test.skip(process.platform !== 'linux', linuxPrograms);
  const page = await app.firstWindow();
  await page.waitForLoadState();
  const started = await replacePrograms(app);
  const type = 'text/html';
  const links = (name: string) =>
    `<a href="x-lesson:${name}">Start</a> <a href="mailto:${name}@example.com">Write</a> <a href="mailto:">Compose</a>`;
  const { site, close } = await startServer({
    outer: {
      type,
      body: `${links('outer')}<iframe src="inner"></iframe><iframe src="x-lesson:load"></iframe>`,
    },
    inner: { type, body: links('inner') },
  });

  await createRepo(page, 'e2e-links', 'main', 'test', 'test@example.com');
  writeFileSync(
    join(
      test.info().outputPath('profile'),
      'RapidCMI5Test/localFileSystem/e2e-links/introduction/introduction/slide-1.md',
    ),
    [
      '# Links',
      `<iframe src="${site}/outer" width="600" height="300"></iframe>`,
      `<iframe src="${site}/outer" sandbox="allow-scripts allow-top-navigation-to-custom-protocols"></iframe>`,
      '',
    ].join('\n\n'),
  );
  await page.reload();
  await selectRecentRepo(page, 'e2e-links');

  const frames = page.locator('iframe');
  await expect(frames).toHaveCount(2);
  for (const each of await frames.all())
    await expect(
      each
        .contentFrame()
        .locator('iframe')
        .first()
        .contentFrame()
        .getByText('Write'),
    ).toBeAttached();
  const outer = frames.first().contentFrame();
  const innerOf = (frame: typeof outer) =>
    frame.locator('iframe').first().contentFrame();
  const mails: string[] = [];
  const write = async (name: string, frame: typeof outer) => {
    await frame.getByText('Compose').click();
    mails.push('mailto:');
    await expect.poll(started).toEqual(mails);
    await frame.getByText('Write').click();
    mails.push(`mailto:${name}@example.com`);
    await expect.poll(started).toEqual(mails);
  };
  await innerOf(outer).getByText('Start').click();
  await write('inner', innerOf(outer));
  await write('outer', outer);
  await outer.getByText('Start').click();
  // The mail link comes last, so a program that started before it is in the list.
  const sandboxed = innerOf(frames.last().contentFrame());
  await sandboxed.getByText('Start').click();
  await write('inner', sandboxed);
  close();
});

test('another window of the app, such as a sign-in, starts the program it needs', async ({
  app,
}) => {
  test.skip(process.platform !== 'linux', linuxPrograms);
  await app.firstWindow();
  const started = await replacePrograms(app);
  const { site, close } = await startServer({
    login: { type: 'text/html', body: '<iframe src="x-card:read"></iframe>' },
  });
  await app.evaluate(async ({ BrowserWindow }, address) => {
    await new BrowserWindow().loadURL(address);
  }, `${site}/login`);

  await expect.poll(started).toEqual(['x-card:read']);
  close();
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
  await page.getByRole('button', { name: 'Terminal' }).click();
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
