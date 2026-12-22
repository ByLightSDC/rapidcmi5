import { expect, Download, JSHandle, Page, test } from '@playwright/test';
import JSZip from 'jszip';
import { readFile } from 'node:fs/promises';

declare global {
  interface FileSystemDirectoryHandle {
    keys(): AsyncIterableIterator<string>;
  }
}

// An export builds the package in a folder of the browser's private file
// system, which every tab of the editor shares. These tests hold an export
// after it has copied its first course file and check the archive it saves.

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
  'UCC_Schema.json': expect.stringContaining('"https://sandbox/sandbox/intro"'),
  'cmi5.xml': expect.stringContaining('<course id="https://sandbox">'),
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
  [`${lesson}/slide-1.md`]: expect.stringContaining('# 🚀 Rapid CMI5'),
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
  await page.getByRole('button', { name: 'Launch Sandbox' }).click();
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
  await page.getByRole('button', { name: 'publish course' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Zip Name' }).fill('course.zip');
  await dialog.getByRole('button', { name: 'Download', exact: true }).click();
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

/** Exports the course without holding it and returns the files it saves. */
async function quietExport(page: Page) {
  await page.getByRole('button', { name: 'publish course' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Zip Name' }).fill('quiet.zip');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: 'Download', exact: true }).click(),
  ]);
  return archiveFiles(download);
}

/** The folders in the editor's build cache of the browser's private file system. */
async function buildFolders(page: Page) {
  return page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const cache = await root.getDirectoryHandle('rapid-cmi5-cache', {
      create: true,
    });
    const names: string[] = [];
    for await (const name of cache.keys()) names.push(name);
    return names;
  });
}

test.beforeEach(async ({ context }) => {
  const download = await playerPackage();
  await context.route('**/assets/cc-cmi5-player.zip', (route) =>
    route.fulfill({ body: download, contentType: 'application/zip' }),
  );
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
  await launchSandbox(await context.newPage());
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
  context,
}) => {
  const crashed = await context.newPage();
  await launchSandbox(crashed);
  await startHeldExport(crashed);
  expect(await buildFolders(crashed)).toHaveLength(1);
  // Chromium ends the tab's renderer when it opens this address.
  await Promise.all([
    crashed.waitForEvent('crash'),
    expect(crashed.goto('chrome://crash')).rejects.toThrow('ERR_ABORTED'),
  ]);

  const next = await context.newPage();
  await launchSandbox(next);
  expect(await buildFolders(next)).toEqual([]);
});
