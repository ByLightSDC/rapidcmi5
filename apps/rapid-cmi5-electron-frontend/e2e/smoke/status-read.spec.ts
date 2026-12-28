import { expect, Page, test } from './support/test';
import { build } from 'esbuild';
import { openTutorial, showTool } from '../screens';

// Git is read with a fresh file system while the editor is not loaded, so
// the two never share the browser store.
declare const reader: Pick<typeof import('@zenfs/core'), 'configure' | 'fs'> &
  Pick<typeof import('@zenfs/dom'), 'IndexedDB'> &
  Pick<typeof import('isomorphic-git'), 'add' | 'commit'>;

// A page of the same origin that does not load the editor.
const outsideEditor = '/assets/plugins.json';

async function openReader(page: Page) {
  await page.goto(outsideEditor);
  const bundle = await build({
    stdin: {
      // Git expects the Buffer global that the editor installs.
      contents: `
        import { Buffer } from 'buffer';
        globalThis.Buffer = Buffer;
        export { configure, fs } from '@zenfs/core';
        export { IndexedDB } from '@zenfs/dom';
        export { add, commit } from 'isomorphic-git';
      `,
      resolveDir: __dirname,
    },
    bundle: true,
    globalName: 'reader',
    write: false,
  });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.evaluate(async () => {
    const projects = await reader.IndexedDB.create({ storeName: 'rc5DB' });
    projects.attributes.set('no_atime', undefined);
    await reader.configure({ mounts: { '/inBrowser': projects } });
  });
}

/** Makes one change of each kind in the sandbox and returns the index bytes. */
async function changeSandbox(page: Page) {
  await openReader(page);
  return page.evaluate(async () => {
    const { fs, add, commit } = reader;
    const dir = '/inBrowser/sandbox';
    const repo = { fs, dir, gitdir: dir + '/.rapid-git' };
    const write = (name: string, text: string) =>
      fs.promises.writeFile(`${dir}/${name}`, text);
    for (const name of ['staged', 'deleted', 'resized', 'touched']) {
      await write(`${name}.txt`, 'notes');
      await add({ ...repo, filepath: `${name}.txt` });
    }
    await commit({
      ...repo,
      message: 'Notes',
      author: { name: 'Author', email: 'author@example.com' },
    });

    // A time well after the commit, so a changed file never looks unchanged.
    const later = new Date(Date.now() + 60_000);
    await write('staged.txt', 'staged');
    await add({ ...repo, filepath: 'staged.txt' });
    await fs.promises.unlink(`${dir}/deleted.txt`);
    await write('untracked.txt', 'new');
    await write('removed.txt', 'new');
    await add({ ...repo, filepath: 'removed.txt' });
    await fs.promises.unlink(`${dir}/removed.txt`);
    await write('resized.txt', 'NOTES');
    await fs.promises.utimes(`${dir}/resized.txt`, later, later);
    await fs.promises.utimes(`${dir}/touched.txt`, later, later);
    return Array.from(await fs.promises.readFile(repo.gitdir + '/index'));
  });
}

async function readIndex(page: Page) {
  await openReader(page);
  return page.evaluate(async () =>
    Array.from(
      await reader.fs.promises.readFile('/inBrowser/sandbox/.rapid-git/index'),
    ),
  );
}

async function launchSandbox(page: Page) {
  await page.goto('/');
  await openTutorial(page);
  // The save button replaces its spinner once Git has loaded the project.
  await expect(
    page.getByRole('button', { name: 'Save Files', exact: true }),
  ).toBeVisible({ timeout: 30_000 });
}

test('reading the Git status leaves the index of a browser project as it was', async ({
  page,
}) => {
  await launchSandbox(page);
  const before = await changeSandbox(page);

  await launchSandbox(page);
  await showTool(page, 'git');
  await expect(page.getByText('Calculating repository status...')).toBeHidden();
  // The header and one row for each change the author can act on.
  const rows = page.getByRole('table').getByRole('row');
  await expect(rows).toHaveCount(6);
  for (const [name, status] of [
    ['deleted.txt', 'Deleted'],
    ['removed.txt', 'Added Then Deleted'],
    ['resized.txt', 'Modified'],
    ['staged.txt', 'Staged'],
    ['untracked.txt', 'Untracked'],
  ]) {
    await expect(rows.filter({ hasText: name })).toContainText(status);
  }

  expect(await readIndex(page)).toEqual(before);
});
