import { inflateSync } from 'node:zlib';
import { expect, Page, test } from './support/test';
import { readProjectFile } from './support/project';
import {
  chooseMoreTool,
  createProject,
  expectSaved,
  expectNoSaveNotice,
  showTool,
} from '../screens';

const remoteUrl = 'https://git.example.org/course.git';
const branchRef = '.rapid-git/refs/heads/main';
const slide = 'first/introduction/slide-1.md';

// Each pkt-line of the Git wire protocol starts with its length in four hex
// digits.
function pktLine(payload: Buffer | string) {
  const bytes = Buffer.from(payload);
  return Buffer.concat([
    Buffer.from((bytes.length + 4).toString(16).padStart(4, '0')),
    bytes,
  ]);
}

const flush = Buffer.from('0000');

// The remote answers over smart HTTP as an empty repository, accepts every
// push and records the branch updates that it receives.
async function serveRemote(page: Page) {
  const updates: string[] = [];
  const headers = { 'access-control-allow-origin': '*' };
  await page.route(`${remoteUrl}/**`, async (route) => {
    const request = route.request();
    if (request.url() === `${remoteUrl}/info/refs?service=git-receive-pack`) {
      await route.fulfill({
        headers,
        contentType: 'application/x-git-receive-pack-advertisement',
        body: Buffer.concat([
          pktLine('# service=git-receive-pack\n'),
          flush,
          pktLine(
            `${'0'.repeat(40)} capabilities^{}\0report-status side-band-64k\n`,
          ),
          flush,
        ]),
      });
      return;
    }
    if (request.url() === `${remoteUrl}/git-receive-pack`) {
      const body = request.postDataBuffer() ?? Buffer.alloc(0);
      const refs: string[] = [];
      let offset = 0;
      for (;;) {
        const size = parseInt(body.subarray(offset, offset + 4).toString(), 16);
        if (!size) break;
        const [command] = body
          .subarray(offset + 4, offset + size)
          .toString()
          .split('\0');
        const [, oid, ref] = command.trim().split(' ');
        updates.push(`${ref} ${oid}`);
        refs.push(ref);
        offset += size;
      }
      const report = Buffer.concat([
        pktLine('unpack ok\n'),
        ...refs.map((ref) => pktLine(`ok ${ref}\n`)),
        flush,
      ]);
      await route.fulfill({
        headers,
        contentType: 'application/x-git-receive-pack-result',
        body: Buffer.concat([
          pktLine(Buffer.concat([Buffer.from([1]), report])),
          flush,
        ]),
      });
      return;
    }
    await route.fulfill({ status: 404, headers });
  });
  return updates;
}

async function editProject(page: Page, withRemote: boolean) {
  // The picker returns a real directory in this browser context, as in the
  // local project smoke test.
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showDirectoryPicker', {
      value: () => navigator.storage.getDirectory(),
    });
  });
  await page.clock.install();
  await page.goto('/');
  const dialog = page.getByRole('dialog');
  await createProject(page, {
    name: 'local-project',
    course: 'First',
    ...(withRemote ? { remoteUrl } : {}),
  });
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await chooseMoreTool(page, 'Edit Markdown');
  await page.locator('.cm-content').first().fill('# Revised\n');
}

for (const withRemote of [true, false]) {
  for (const action of ['shortcut', 'button']) {
    test(`Save by ${action} with ${withRemote ? 'a remote' : 'no remote'} writes without a commit or push`, async ({
      page,
    }) => {
      const updates = await serveRemote(page);
      await editProject(page, withRemote);
      const before = await readProjectFile(page, branchRef);
      const earlier = updates.slice();
      await expectNoSaveNotice(page);
      if (action === 'shortcut') await page.keyboard.press('ControlOrMeta+s');
      else
        await page
          .getByRole('button', { name: 'Save Files', exact: true })
          .press('Enter');
      await expectSaved(page, 'line');
      await expect(page.getByRole('dialog')).toBeHidden();
      expect(await readProjectFile(page, slide)).toContain('# Revised');
      expect(await readProjectFile(page, branchRef)).toBe(before);
      expect(updates).toEqual(earlier);
    });
  }
}

// Reads a file of the project as bytes, or null when it does not exist.
function readProjectBytes(page: Page, path: string) {
  return page.evaluate(async (path) => {
    let folder = await (
      await navigator.storage.getDirectory()
    ).getDirectoryHandle('local-project');
    const parts = path.split('/');
    const name = parts.pop() ?? '';
    try {
      for (const part of parts) folder = await folder.getDirectoryHandle(part);
      const file = await (await folder.getFileHandle(name)).getFile();
      return Array.from(new Uint8Array(await file.arrayBuffer()));
    } catch (error) {
      if (error instanceof DOMException && error.name === 'NotFoundError')
        return null;
      throw error;
    }
  }, path);
}

// Git keeps a new commit as a loose object, which is compressed with zlib and
// holds the message after the first empty line.
async function readCommitMessage(page: Page, oid: string) {
  const bytes = await readProjectBytes(
    page,
    `.rapid-git/objects/${oid.slice(0, 2)}/${oid.slice(2)}`,
  );
  if (!bytes) throw new Error(`The commit ${oid} is not stored.`);
  const text = inflateSync(Buffer.from(bytes)).toString();
  expect(text).toMatch(/^commit \d+\0tree /);
  return text.slice(text.indexOf('\n\n') + 2);
}

test('Changes commits the whole message when Commit follows at once', async ({
  page,
}) => {
  await editProject(page, false);
  await showTool(page, 'changes');
  const form = page.getByRole('form', { name: 'Commit changes' });
  const field = form.getByRole('textbox', { name: 'Commit message' });
  await expect(form.getByRole('button', { name: 'Commit' })).toBeEnabled();
  const subject = 'Rewrite the introduction';
  await field.click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 60_000);
  await page.keyboard.type(subject.slice(0, -1));
  await page.clock.runFor(100);
  await page.keyboard.type(subject.slice(-1));
  await form
    .getByRole('button', { name: 'Commit', exact: true })
    .press('Enter');
  await page.clock.resume();
  await expect(form.getByText('Changes committed.')).toBeVisible();
  const after = await readProjectFile(page, branchRef);
  if (!after) throw new Error('The branch has no commit.');
  expect(await readCommitMessage(page, after.trim())).toBe(subject + '\n');
});
