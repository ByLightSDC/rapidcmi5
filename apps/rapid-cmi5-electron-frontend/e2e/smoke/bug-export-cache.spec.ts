import {
  Browser,
  expect,
  Download,
  JSHandle,
  Page,
  test,
} from './support/test';
import { waitingPanel } from './support/project';
import JSZip from 'jszip';
import { readFile } from 'node:fs/promises';
import { exportCourseFromHeader, openSample, openTutorial } from '../screens';

declare global {
  interface FileSystemDirectoryHandle {
    keys(): AsyncIterableIterator<string>;
  }
}

// An export builds the package in a folder of the browser's private file
// system, which every tab of the editor shares. These tests hold an export
// after it has copied its first course file and check the archive it saves.

// Each export has a folder of its own in this directory.
const cacheDirectory = 'rapid-cmi5-cache-v2';
// Earlier versions of the editor built every export in this one folder.
const legacyDirectory = 'rapid-cmi5-cache';
const legacyBuild = {
  'cmi5-player/index.html': '<html></html>',
  'cmi5-player/compiled_course/blocks/sandbox/intro/slide-1.md': '# Intro',
};

const player = {
  'index.html': '<html><script src="main.js"></script></html>',
  'cfg.json': '{"base":"./"}',
  'favicon.ico': 'icon',
  'main.js': 'document.title = "player";',
  'assets/player.css': 'body { margin: 0; }',
};

// The package keeps the player files as they were downloaded, points each
// lesson at them and carries the text of the sandbox course.
const lesson = 'compiled_course/blocks/sandbox/intro';
const completeArchive = {
  ...player,
  'UCC_Schema.json': expect.stringMatching(
    /"https:\/\/example\.com\/getting-started\/[\da-f-]{36}\/sandbox\/intro"/,
  ),
  'cmi5.xml': expect.stringMatching(
    /<course id="https:\/\/example\.com\/getting-started\/[\da-f-]{36}">/,
  ),
  'compiled_course/blocks/sandbox/RC5.yaml': expect.stringContaining(
    'filepath: sandbox/intro/slide-1.md',
  ),
  [`${lesson}/cfg.json`]: '{"base":"../../../../"}',
  [`${lesson}/config.json`]: expect.stringContaining(
    '"filepath": "sandbox/intro/slide-1.md"',
  ),
  [`${lesson}/favicon.ico`]: player['favicon.ico'],
  [`${lesson}/index.html`]:
    '<html><script src="../../../../main.js"></script></html>',
  [`${lesson}/slide-1.md`]: expect.stringContaining(
    '# Getting started with RapidCMI5',
  ),
};

/** Builds the small ZIP that stands in for the player download. */
async function playerPackage() {
  const zip = new JSZip();
  for (const [name, content] of Object.entries(player)) {
    zip.file(name, content);
  }
  return zip.generateAsync({ type: 'nodebuffer' });
}

async function launchSandbox(page: Page) {
  await page.goto('/');
  await openTutorial(page);
  // The save button replaces its spinner once Git has loaded the project.
  await expect(
    page.getByRole('button', { name: 'Save Files', exact: true }),
  ).toBeVisible({ timeout: 30_000 });
}

/**
 * Starts an export and holds it once the first course file is written into
 * the build folder. Returns the function that lets the export go on.
 */
async function startHeldExport(page: Page) {
  const release = await page.evaluateHandle(() => {
    let resume: (() => void) | undefined;
    const held = new Promise<void>((resolve) => {
      resume = resolve;
    });
    const paths = new WeakMap<FileSystemWritableFileStream, string[]>();
    const create = FileSystemFileHandle.prototype.createWritable;
    const close = FileSystemWritableFileStream.prototype.close;
    FileSystemFileHandle.prototype.createWritable = async function (options) {
      const stream = await create.call(this, options);
      const root = await navigator.storage.getDirectory();
      paths.set(stream, (await root.resolve(this)) ?? []);
      return stream;
    };
    FileSystemWritableFileStream.prototype.close = async function () {
      await close.call(this);
      if (!paths.get(this)?.includes('compiled_course')) return;
      FileSystemFileHandle.prototype.createWritable = create;
      FileSystemWritableFileStream.prototype.close = close;
      document.documentElement.dataset.heldExport = 'true';
      await held;
    };
    return () => resume?.();
  });
  await exportCourseFromHeader(page);
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'File name' }).fill('course.zip');
  await dialog.getByRole('button', { name: 'Export', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute(
    'data-held-export',
    'true',
  );
  return release;
}

/**
 * Lets a held export go on, waits until it either saves its archive or shows
 * its error in the dialog, and returns the files of the archive with the
 * error, if any.
 */
async function finishExport(page: Page, release: JSHandle<() => void>) {
  const downloads: Download[] = [];
  page.on('download', (download) => downloads.push(download));
  const error = page.getByRole('dialog').getByRole('alert');
  await release.evaluate((resume) => resume());
  await expect
    .poll(async () => downloads.length > 0 || (await error.isVisible()), {
      timeout: 30_000,
    })
    .toBe(true);
  if (downloads.length === 0) {
    return { files: {}, error: await error.innerText() };
  }
  return { files: await archiveFiles(downloads[0]), error: '' };
}

/**
 * Reads every file of the archive as text, keyed by its path. The decoder
 * keeps a byte-order mark and refuses invalid bytes, so two archives with
 * equal text also have equal bytes.
 */
async function archiveFiles(download: Download) {
  const archive = await JSZip.loadAsync(await readFile(await download.path()));
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  const files: Record<string, string> = {};
  for (const entry of Object.values(archive.files)) {
    if (!entry.dir) {
      files[entry.name] = decoder.decode(await entry.async('uint8array'));
    }
  }
  return files;
}

/** Fills in the export dialog and starts the download. */
async function submitExport(page: Page, zipName: string) {
  await exportCourseFromHeader(page);
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'File name' }).fill(zipName);
  await dialog.getByRole('button', { name: 'Export', exact: true }).click();
}

/** Exports the course without holding it and returns the files it saves. */
async function quietExport(page: Page) {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    submitExport(page, 'quiet.zip'),
  ]);
  return archiveFiles(download);
}

/** The folders in the editor's build cache of the browser's private file system. */
async function buildFolders(page: Page) {
  return page.evaluate(async (directory) => {
    const root = await navigator.storage.getDirectory();
    const cache = await root.getDirectoryHandle(directory, { create: true });
    const names: string[] = [];
    for await (const name of cache.keys()) names.push(name);
    return names;
  }, cacheDirectory);
}

/** The names of the build locks that a tab of this origin holds. */
async function heldBuildLocks(page: Page) {
  return page.evaluate(async () => {
    const { held = [] } = await navigator.locks.query();
    return held
      .map((lock) => lock.name ?? '')
      .filter((name) => name.startsWith('rapid-cmi5:build:'));
  });
}

/**
 * Kills the process of every open tab, so that no page runs any more code.
 * Opening chrome://crash raises a fatal signal instead, and where the system
 * handles crashes slowly the process then keeps its locks and the tab does not
 * count as crashed until that has finished.
 */
async function killRenderers(browser: Browser) {
  const session = await browser.newBrowserCDPSession();
  const { processInfo } = await session.send('SystemInfo.getProcessInfo');
  for (const { id, type } of processInfo) {
    if (type === 'renderer') process.kill(id, 'SIGKILL');
  }
  await session.detach();
}

/**
 * Writes the files that an export of an earlier editor version has in its
 * shared folder while it is held after its first course file.
 */
async function writeLegacyBuild(page: Page) {
  await page.evaluate(
    async ({ directory, files }) => {
      const root = await navigator.storage.getDirectory();
      for (const [path, text] of Object.entries(files)) {
        const parts = path.split('/');
        let folder = await root.getDirectoryHandle(directory, { create: true });
        for (const part of parts.slice(0, -1)) {
          folder = await folder.getDirectoryHandle(part, { create: true });
        }
        const file = await folder.getFileHandle(parts[parts.length - 1], {
          create: true,
        });
        const stream = await file.createWritable();
        await stream.write(text);
        await stream.close();
      }
    },
    { directory: legacyDirectory, files: legacyBuild },
  );
}

/** Reads the files of the earlier version's folder, or null for a missing one. */
async function readLegacyBuild(page: Page) {
  return page.evaluate(
    async ({ directory, paths }) => {
      const read = async (path: string) => {
        const parts = path.split('/');
        try {
          let folder = await (
            await navigator.storage.getDirectory()
          ).getDirectoryHandle(directory);
          for (const part of parts.slice(0, -1)) {
            folder = await folder.getDirectoryHandle(part);
          }
          const file = await folder.getFileHandle(parts[parts.length - 1]);
          return await (await file.getFile()).text();
        } catch (error) {
          if (error instanceof DOMException && error.name === 'NotFoundError') {
            return null;
          }
          throw error;
        }
      };
      const files: Record<string, string | null> = {};
      for (const path of paths) files[path] = await read(path);
      return files;
    },
    { directory: legacyDirectory, paths: Object.keys(legacyBuild) },
  );
}

test.beforeEach(async ({ context }) => {
  const download = await playerPackage();
  await context.route('**/assets/cc-cmi5-player.zip', (route) =>
    route.fulfill({ body: download, contentType: 'application/zip' }),
  );
});

test('the editor announces the start when the browser declines a download', async ({
  page,
}) => {
  await launchSandbox(page);
  const session = await page.context().newCDPSession(page);
  await session.send('Page.setDownloadBehavior', { behavior: 'deny' });
  await submitExport(page, 'course.zip');
  await expect(
    page.getByText('Download started', { exact: true }),
  ).toBeVisible();
});

test('an export that pauses after its first course file saves every file', async ({
  page,
}) => {
  await launchSandbox(page);
  const release = await startHeldExport(page);
  const { files, error } = await finishExport(page, release);
  expect(files, error).toEqual(completeArchive);
});

test('opening a second tab during an export keeps the archive complete', async ({
  page,
  context,
}) => {
  await launchSandbox(page);
  const release = await startHeldExport(page);
  const other = await context.newPage();
  await other.goto('/');
  await openSample(other);
  await expect(waitingPanel(other)).toBeVisible();
  const { files, error } = await finishExport(page, release);

  expect(files, error).toEqual(completeArchive);
  expect(files).toEqual(await quietExport(page));
});

test('the next start removes the build folder of an export in a closed tab', async ({
  context,
}) => {
  const closed = await context.newPage();
  await launchSandbox(closed);
  await startHeldExport(closed);
  expect(await buildFolders(closed)).toHaveLength(1);
  await closed.close();

  const next = await context.newPage();
  await launchSandbox(next);
  expect(await buildFolders(next)).toEqual([]);
});

test('the next start removes the build folder of an export in a crashed tab', async ({
  browser,
  context,
}) => {
  const crashed = await context.newPage();
  await launchSandbox(crashed);
  await startHeldExport(crashed);
  const folders = await buildFolders(crashed);
  expect(folders).toHaveLength(1);
  expect(await heldBuildLocks(crashed)).toEqual([
    `rapid-cmi5:build:${folders[0]}`,
  ]);
  await Promise.all([crashed.waitForEvent('crash'), killRenderers(browser)]);

  // This file is on the editor's origin but does not start the editor, so the
  // tab shows what the crashed one left: its folder, and no lock.
  const next = await context.newPage();
  await next.goto('/assets/plugins.json');
  await expect.poll(() => heldBuildLocks(next)).toEqual([]);
  expect(await buildFolders(next)).toEqual(folders);

  await launchSandbox(next);
  expect(await buildFolders(next)).toEqual([]);
});

test("starting this version keeps the build folder of an earlier version's export", async ({
  page,
}) => {
  await page.goto('/');
  await writeLegacyBuild(page);
  await launchSandbox(page);

  expect(await readLegacyBuild(page)).toEqual(legacyBuild);
});

test('an export whose write fails shows the error and leaves no build folder or lock', async ({
  page,
}) => {
  await launchSandbox(page);
  // The private file system refuses to open the course manifest for writing.
  await page.evaluate(() => {
    const create = FileSystemFileHandle.prototype.createWritable;
    FileSystemFileHandle.prototype.createWritable = async function (options) {
      if (this.name === 'cmi5.xml') {
        throw new DOMException('The disk is full', 'QuotaExceededError');
      }
      return create.call(this, options);
    };
  });
  const downloads: Download[] = [];
  page.on('download', (download) => downloads.push(download));

  await submitExport(page, 'course.zip');

  await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible({
    timeout: 30_000,
  });
  expect(downloads).toEqual([]);
  expect(await buildFolders(page)).toEqual([]);
  expect(await heldBuildLocks(page)).toEqual([]);
});
