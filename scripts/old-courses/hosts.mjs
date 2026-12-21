import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, extname, join, normalize } from 'node:path';

const { _electron, chromium } = createRequire('/repo/node_modules/')(
  'playwright',
);

const userData = {
  '0.28.0': 'rapid-cmi5-electron',
  '0.16.0': 'rapid-cmi5-electron',
  '0.11.0': 'rapid-cmi5',
};

async function prepare(page) {
  page.setDefaultTimeout(4000);
  await page.setViewportSize({ width: 1600, height: 950 });
  await page
    .getByTestId('create-repo-button')
    .first()
    .waitFor({ timeout: 20_000 });
}

/** Runs `close` once, however often it is asked for. */
function once(close) {
  let closing;
  return () => (closing ??= close());
}

/** Starts a released desktop app and returns its window. */
async function openDesktop(version) {
  const app = await _electron.launch({
    executablePath: '/app/RapidCMI5',
    args: ['--no-sandbox'],
    timeout: 40_000,
  });
  const close = once(() => app.close());
  try {
    const page = await app.firstWindow();
    await prepare(page);
    return {
      page,
      projects: `/work/home/.config/${userData[version]}/RapidCMI5/localFileSystem`,
      close,
      /** The dialogs of the system cannot be driven, so they are answered. */
      async exportCourse(editor, name) {
        await app.evaluate(({ dialog, shell }, filePath) => {
          dialog.showSaveDialog = async () => ({ canceled: false, filePath });
          shell.showItemInFolder = () => undefined;
        }, `/work/packages/${name}.zip`);
        await editor.exportCourse();
      },
    };
  } catch (error) {
    await close();
    throw error;
  }
}

const contentTypes = {
  '.css': 'text/css',
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
};

/** Reads a file and gives the status of the answer when that fails. */
async function readOrStatus(path, pathname) {
  try {
    return { body: await readFile(path) };
  } catch (error) {
    const missing = error.code === 'ENOENT' || error.code === 'EISDIR';
    if (!missing) console.error(`Cannot read ${pathname}: ${error.code}`);
    return { status: missing ? 404 : 500, missing };
  }
}

/**
 * Serves the built editor. A missing path without a file extension is a route
 * of the app and gets the page itself. A missing file is a 404, and any other
 * failure to read, the page included, is a 500 that is also reported.
 */
export async function serve(folder) {
  const server = createServer(async (request, response) => {
    const { pathname } = new URL(request.url, 'http://localhost');
    let path = join(folder, normalize(decodeURIComponent(pathname)));
    let found = await readOrStatus(path, pathname);
    if (found.missing && !extname(path)) {
      path = join(folder, 'index.html');
      found = await readOrStatus(path, '/index.html');
      // A route always has the page, so a missing page is an error.
      if (found.missing) found.status = 500;
    }
    if (found.status) {
      response.statusCode = found.status;
      response.end();
      return;
    }
    response.setHeader(
      'content-type',
      contentTypes[extname(path)] ?? 'application/octet-stream',
    );
    response.end(found.body);
  });
  await new Promise((done, fail) => {
    server.once('error', fail);
    server.listen(4300, '127.0.0.1', done);
  });
  return server;
}

/**
 * Opens the built editor in Chrome. Chrome asks the person before a page may
 * write to a folder of the computer, and a script cannot answer that. The
 * picker therefore gives a folder in the private storage of the browser, which
 * has the same interface. Its files are copied out when the browser closes.
 */
async function openBrowser() {
  const projects = '/work/projects';
  const server = await serve('/app');
  let browser;
  const shutDown = async () => {
    try {
      await browser?.close();
    } finally {
      await new Promise((done) => server.close(() => done()));
    }
  };
  try {
    browser = await chromium.launch({
      channel: 'chrome',
      headless: true,
      // The sandbox around the browser already has no network and no real home.
      chromiumSandbox: false,
    });
    const context = await browser.newContext({ acceptDownloads: true });
    await context.addInitScript(() => {
      window.showDirectoryPicker = async () => {
        const root = await navigator.storage.getDirectory();
        return root.getDirectoryHandle('projects', { create: true });
      };
    });
    const page = await context.newPage();
    await page.goto('http://localhost:4300/');
    await prepare(page);
    return {
      page,
      projects,
      // The files are copied out first, and the browser and the server are
      // closed even when that fails.
      close: once(async () => {
        try {
          const files = await page.evaluate(readStorage);
          for (const [path, base64] of files) {
            await mkdir(dirname(join(projects, path)), { recursive: true });
            await writeFile(
              join(projects, path),
              Buffer.from(base64, 'base64'),
            );
          }
        } finally {
          await shutDown();
        }
      }),
      async exportCourse(editor, name) {
        // Both are awaited together, so that a failed export does not leave
        // the wait for the download unobserved.
        const [download] = await Promise.all([
          page.waitForEvent('download', { timeout: 30_000 }),
          editor.exportCourse(),
        ]);
        await download.saveAs(`/work/packages/${name}.zip`);
      },
    };
  } catch (error) {
    await shutDown();
    throw error;
  }
}

/** Runs in the page and returns each file with its content as base64. */
async function readStorage() {
  const files = [];
  const read = async (folder, prefix) => {
    for await (const [name, handle] of folder.entries()) {
      if (name === '.git') continue;
      const path = prefix + name;
      if (handle.kind === 'directory') {
        await read(handle, `${path}/`);
      } else {
        const bytes = new Uint8Array(
          await (await handle.getFile()).arrayBuffer(),
        );
        let text = '';
        for (const byte of bytes) text += String.fromCharCode(byte);
        files.push([path, btoa(text)]);
      }
    }
  };
  const root = await navigator.storage.getDirectory();
  await read(await root.getDirectoryHandle('projects'), '');
  return files;
}

export const openHost = (host) =>
  host.endsWith('-web') ? openBrowser() : openDesktop(host);
