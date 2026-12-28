import { expect, Locator, Page, test } from '@playwright/test';
import { inflateSync } from 'node:zlib';
import { readProjectFile, submitCourse } from './support/project';
import { startNewProject } from '../screens';

type SaveOption = 'shouldAutoCommit' | 'shouldAutoPush';

const remoteUrl = 'https://git.example.org/course.git';
const branchRef = '.rapid-git/refs/heads/main';
const slide = 'first/introduction/slide-1.md';
const subject = 'Rewrite the introduction';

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

// The author creates a project, linked to the remote when Push to Remote is
// tested, edits the first slide and opens the save dialog.
async function openSaveDialog(page: Page, withRemote: boolean) {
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
  await startNewProject(page);
  await page.getByTestId('field-repoDirName').fill('local-project');
  await page.getByTestId('field-repoBranch').fill('main');
  await dialog.getByTestId('view-expand').click();
  await page.getByTestId('field-authorName').fill('Smoke Author');
  await page.getByTestId('field-authorEmail').fill('author@example.com');
  if (withRemote) {
    await page.getByTestId('field-repoUsername').fill('author');
    await page.getByTestId('field-repoPassword').fill('token');
    await dialog
      .getByRole('textbox', { name: 'Remote Repository URL' })
      .fill(remoteUrl);
  }
  await dialog.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await submitCourse(page, 'First', 'first');
  await expect(dialog).toBeHidden();
  // The next message waits until this one is gone, and the clock stops below.
  const created = page
    .getByRole('alert')
    .filter({ hasText: 'Course Created Successfully' });
  await created.getByRole('button', { name: 'Close' }).click();
  await expect(created).toBeHidden();
  await page
    .getByRole('button', { name: 'Edit Markdown', exact: true })
    .click();
  await page.locator('.cm-content').first().fill('# Revised\n');
  await page.getByRole('button', { name: 'Save Files', exact: true }).click();
  await expect(dialog.getByRole('checkbox').first()).toBeChecked();
  // The form stores a changed option after 100 ms, and with the clock stopped
  // that happens only when the test moves it.
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 60_000);
  return dialog;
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

type Change = (page: Page, dialog: Locator) => Promise<void>;

// The author clears an option with the space bar. The given time then passes
// on the stopped clock.
function clearOption(option: SaveOption, elapsed: number): Change {
  return async (page, dialog) => {
    const checkbox = dialog.locator(`input[name="${option}"]`);
    await checkbox.focus();
    await page.keyboard.press('Space');
    await expect(checkbox).not.toBeChecked();
    if (elapsed) await page.clock.runFor(elapsed);
  };
}

// The author replaces the commit message. The form stores all but the last
// character, the author types that one, and the given time then passes on the
// stopped clock.
function typeMessage(elapsed: number): Change {
  return async (page, dialog) => {
    const field = dialog.getByRole('textbox', { name: 'Commit Message' });
    await field.click();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.type(subject.slice(0, -1));
    await page.clock.runFor(100);
    await page.keyboard.type(subject.slice(-1));
    if (elapsed) await page.clock.runFor(elapsed);
    await expect(field).toHaveValue(subject);
  };
}

// After the change the author leaves the form with Tab through the info button
// of its last option, then presses Enter on Save. No time passes on the
// stopped clock, however long the key presses take.
async function saveByKeyboard(
  page: Page,
  withRemote: boolean,
  change: Change,
  passed: SaveOption[],
) {
  const updates = await serveRemote(page);
  const dialog = await openSaveDialog(page, withRemote);
  expect(await readProjectFile(page, '.rapid-git/HEAD')).toBe(
    'ref: refs/heads/main\n',
  );
  const before = await readProjectFile(page, branchRef);
  await change(page, dialog);
  const route = [
    ...passed.map((option) => dialog.locator(`input[name="${option}"]`)),
    dialog.getByRole('button', { name: 'button-info' }).last(),
    dialog.getByRole('button', { name: 'Discard', exact: true }),
    dialog.getByRole('button', { name: 'Cancel', exact: true }),
    dialog.getByRole('button', { name: 'Save', exact: true }),
  ];
  for (const control of route) {
    await page.keyboard.press('Tab');
    await expect(control).toBeFocused();
  }
  await page.keyboard.press('Enter');
  const toast = page.getByText(/^Files Saved/);
  await expect(toast).toBeVisible();
  await expect(dialog).toBeHidden();
  expect(await readProjectFile(page, slide)).toContain('# Revised');
  return {
    message: await toast.textContent(),
    before,
    after: await readProjectFile(page, branchRef),
    updates,
  };
}

test.describe('Commit Changes cleared by keyboard', () => {
  test('saves without a commit when the form had its delay', async ({
    page,
  }) => {
    const { message, before, after } = await saveByKeyboard(
      page,
      false,
      clearOption('shouldAutoCommit', 100),
      [],
    );
    expect(message).toBe('Files Saved Locally');
    expect(after).toBe(before);
  });

  test('saves without a commit when Save follows at once', async ({ page }) => {
    const { before, after } = await saveByKeyboard(
      page,
      false,
      clearOption('shouldAutoCommit', 0),
      [],
    );
    // The author asked for no commit and gets one.
    test.fail(true, 'The save commits although Commit Changes was cleared.');
    expect(after).toBe(before);
  });
});

test.describe('Push to Remote cleared by keyboard', () => {
  test('commits without a push when the form had its delay', async ({
    page,
  }) => {
    const { message, before, after, updates } = await saveByKeyboard(
      page,
      true,
      clearOption('shouldAutoPush', 100),
      [],
    );
    expect(message).toBe('Files Saved & Committed Locally');
    expect(after).not.toBe(before);
    expect(updates).toEqual([]);
  });

  test('commits without a push when Save follows at once', async ({ page }) => {
    const { before, after, updates } = await saveByKeyboard(
      page,
      true,
      clearOption('shouldAutoPush', 0),
      [],
    );
    expect(after).not.toBe(before);
    // The author asked to keep the commit local and it is published.
    test.fail(true, 'The save pushes although Push to Remote was cleared.');
    expect(updates).toEqual([]);
  });
});

test.describe('Commit message typed before leaving by keyboard', () => {
  async function commitMessage(page: Page, elapsed: number) {
    const { message, before, after } = await saveByKeyboard(
      page,
      false,
      typeMessage(elapsed),
      ['shouldAutoCommit'],
    );
    expect(message).toBe('Files Saved & Committed Locally');
    expect(after).not.toBe(before);
    if (!after) throw new Error('The save made no commit.');
    return readCommitMessage(page, after.trim());
  }

  test('commits the whole message when the form had its delay', async ({
    page,
  }) => {
    expect(await commitMessage(page, 100)).toBe(`${subject}\n`);
  });

  test('commits the whole message when Save follows at once', async ({
    page,
  }) => {
    const committed = await commitMessage(page, 0);
    // The commit is saved without the last character that the author typed.
    test.fail(true, 'The commit message lacks the last typed character.');
    expect(committed).toBe(`${subject}\n`);
  });
});
