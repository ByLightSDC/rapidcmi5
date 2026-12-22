import { expect, Download, JSHandle, Page, test } from '@playwright/test';
import JSZip from 'jszip';
import { readFile } from 'node:fs/promises';

// An export builds the package in a folder of the browser's private file
// system, which every tab of the editor shares. These tests hold an export
// after it has copied its first course file and check the archive it saves.

// The player and the sandbox course, as the export lays them out.
const completeArchive = [
  'UCC_Schema.json',
  'assets/player.css',
  'cfg.json',
  'cmi5.xml',
  'compiled_course/blocks/sandbox/RC5.yaml',
  'compiled_course/blocks/sandbox/intro/cfg.json',
  'compiled_course/blocks/sandbox/intro/config.json',
  'compiled_course/blocks/sandbox/intro/favicon.ico',
  'compiled_course/blocks/sandbox/intro/index.html',
  'compiled_course/blocks/sandbox/intro/slide-1.md',
  'favicon.ico',
  'index.html',
  'main.js',
];

/** A small stand-in for the player package that the editor downloads. */
async function playerPackage() {
  const zip = new JSZip();
  zip.file('index.html', '<html><script src="main.js"></script></html>');
  zip.file('cfg.json', '{"base":"./"}');
  zip.file('favicon.ico', new Uint8Array([0, 0, 1, 0]));
  zip.file('main.js', 'document.title = "player";');
  zip.file('assets/player.css', 'body { margin: 0; }');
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
 * its error in the dialog, and returns the names of the files in the archive
 * with the error, if any.
 */
async function finishExport(page: Page, release: JSHandle<() => void>) {
  const downloads: Download[] = [];
  page.on('download', (download) => downloads.push(download));
  await release.evaluate((resume) => resume());
  await expect(page.getByRole('alert').first()).toBeVisible({
    timeout: 30_000,
  });
  const error = page.getByRole('dialog').getByRole('alert');
  if (await error.isVisible()) {
    return { files: [], error: await error.innerText() };
  }
  await expect.poll(() => downloads.length).toBe(1);
  return { files: await archiveFiles(downloads[0]), error: '' };
}

async function archiveFiles(download: Download) {
  const archive = await JSZip.loadAsync(await readFile(await download.path()));
  return Object.values(archive.files)
    .filter((entry) => !entry.dir)
    .map((entry) => entry.name)
    .sort();
}

test.beforeEach(async ({ context }) => {
  const player = await playerPackage();
  await context.route('**/assets/cc-cmi5-player.zip', (route) =>
    route.fulfill({ body: player, contentType: 'application/zip' }),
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

  // A second tab empties the build folder of a running export, so the author gets no package.
  test.fail(true, 'A second tab clears the build folder of a running export.');
  expect(files, error).toEqual(completeArchive);
});
