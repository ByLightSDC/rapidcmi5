import { expect, Page, test } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { build } from 'esbuild';

const slide = 'sandbox/intro/slide-1.md';

async function retryCommit(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Launch Sandbox' }).click();
  const save = page.getByRole('button', { name: 'Save Files', exact: true });
  await expect(save).toBeVisible({ timeout: 30_000 });

  // The slide is the only large file in the project, even after compression.
  const text = randomBytes(20_000).toString('base64');
  await page
    .getByRole('button', { name: 'Edit Markdown', exact: true })
    .click();
  await page.locator('.cm-content').first().fill(`# Revision\n\n${text}\n`);
  await save.click();
  const dialog = page.getByRole('dialog');
  const submit = dialog.getByRole('button', { name: 'Save', exact: true });
  await expect(dialog.getByRole('checkbox')).toBeChecked();

  // Git can retry a write internally after checking its parent directory.
  // Keep refusing the large compressed slide until the author sees the failure.
  // The rejected database write stands in for a full store but raises
  // ConstraintError instead of QuotaExceededError.
  const restore = await page.evaluateHandle(() => {
    const store = IDBObjectStore.prototype;
    const put = store.put;
    store.put = function (value, key) {
      if (
        this.name === 'rc5DB' &&
        value instanceof Uint8Array &&
        value.length > 10_000 &&
        value[0] === 0x78
      ) {
        document.documentElement.dataset.refusedBlob = 'true';
        return this.add(value, 0);
      }
      return put.call(this, value, key);
    };
    return () => {
      store.put = put;
    };
  });
  try {
    await submit.click();
    await expect(page.locator('html')).toHaveAttribute(
      'data-refused-blob',
      'true',
    );
    await expect(dialog.getByText(/could not stage/i)).toBeVisible();
  } finally {
    await restore.evaluate((reset) => reset());
    await restore.dispose();
  }
  await submit.click();
  await expect(page.getByText('Files Saved & Committed Locally')).toBeVisible();
  await page.reload();
  return text;
}

// The app can display working files even if their committed copies cannot be
// read. Open a fresh file system and Git reader after the app has unloaded.
declare const reader: Pick<typeof import('@zenfs/core'), 'configure' | 'fs'> &
  Pick<typeof import('@zenfs/dom'), 'IndexedDB'> &
  Pick<
    typeof import('isomorphic-git'),
    'listFiles' | 'readBlob' | 'resolveRef'
  >;

async function readCommit(page: Page) {
  const bundle = await build({
    stdin: {
      contents: `
        export { configure, fs } from '@zenfs/core';
        export { IndexedDB } from '@zenfs/dom';
        export { listFiles, readBlob, resolveRef } from 'isomorphic-git';
      `,
      resolveDir: __dirname,
    },
    bundle: true,
    globalName: 'reader',
    write: false,
  });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  return page.evaluate(async (slidePath) => {
    const { IndexedDB, configure, fs, resolveRef, listFiles, readBlob } =
      reader;
    const projects = await IndexedDB.create({ storeName: 'rc5DB' });
    projects.attributes.set('no_atime', undefined);
    await configure({ mounts: { '/inBrowser': projects } });
    const dir = '/inBrowser/sandbox';
    const repo = { fs, dir, gitdir: dir + '/.rapid-git' };
    const oid = await resolveRef({ ...repo, ref: 'HEAD' });
    const files = await listFiles({ ...repo, ref: 'HEAD' });
    const differences: string[] = [];
    const matching: string[] = [];
    for (const filepath of files) {
      const working: Uint8Array = await fs.promises.readFile(
        dir + '/' + filepath,
      );
      try {
        const { blob } = await readBlob({ ...repo, oid, filepath });
        if (
          working.length !== blob.length ||
          working.some((byte, i) => byte !== blob[i])
        ) {
          differences.push(filepath + ' differs from the saved file');
        } else {
          matching.push(filepath);
        }
      } catch (error) {
        if (!(error instanceof Error) || error.name !== 'DecompressionError')
          throw error;
        differences.push(filepath + ' cannot be decompressed');
      }
    }
    const saved = await fs.promises.readFile(dir + '/' + slidePath, 'utf8');
    return { files, saved, matching, differences };
  }, slide);
}

async function checkRetry(page: Page) {
  const text = await retryCommit(page);
  const { files, saved, matching, differences } = await readCommit(page);
  expect(files).toContain(slide);
  expect(saved).toContain(text);
  expect(matching).toContain('sandbox/RC5.yaml');
  return differences;
}

test('the saved slide and committed course manifest survive a retry', async ({
  page,
}) => {
  await checkRetry(page);
});

test('every file in a retried commit matches the saved project', async ({
  page,
}) => {
  const differences = await checkRetry(page);
  // A retry can report success even though the author cannot recover the slide from Git.
  test.fail(
    true,
    'The committed copy of the slide cannot be read after a retry.',
  );
  expect(differences).toEqual([]);
});
