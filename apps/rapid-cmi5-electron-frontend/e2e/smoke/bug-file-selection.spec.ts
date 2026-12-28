import { expect, Page, test } from '@playwright/test';
import { join } from 'node:path';

async function createProject(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showDirectoryPicker', {
      value: () => navigator.storage.getDirectory(),
    });
  });
  await page.goto('/');
  await page.getByTestId('create-repo-button').click();
  await page.getByTestId('field-repoDirName').fill('workshop');
  const dialog = page.getByRole('dialog');
  await dialog.getByTestId('view-expand').click();
  await page.getByTestId('field-authorName').fill('Smoke Author');
  await page.getByTestId('field-authorEmail').fill('author@example.com');
  await dialog.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await expect(
    page.getByText('Please create or open a course to begin editing'),
  ).toBeVisible();
}

const draft = 'Unfinished';

async function editFile(page: Page) {
  await createProject(page);
  await page.getByRole('button', { name: 'create new course' }).click();
  await page.getByTestId('field-courseName').fill('Maps');
  await page.getByTestId('field-courseId').fill('https://example.com/maps');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Create', exact: true })
    .click();
  await expect(
    page.getByRole('textbox', { name: 'editable markdown' }),
  ).toBeVisible();
  // Load the installed editor before opening Files so that its workers also use this origin.
  await page.context().route('**/vs/**', async (route) => {
    const file = new URL(route.request().url()).pathname.split('/vs/')[1];
    if (
      ![
        'loader.js',
        'editor/editor.main.js',
        'editor/editor.main.css',
        'base/worker/workerMain.js',
        'basic-languages/markdown/markdown.js',
        'basic-languages/yaml/yaml.js',
        'base/browser/ui/codicons/codicon/codicon.ttf',
      ].includes(file)
    )
      return route.abort();
    return route.fulfill({
      path: join('node_modules/monaco-editor/min/vs', file),
    });
  });
  await page.addScriptTag({ url: '/vs/loader.js' });
  await page.addScriptTag({
    content: `
    require.config({ paths: { vs: '/vs' } });
    require(['vs/editor/editor.main'], () => {
      document.documentElement.dataset.ready = 'true';
    });
  `,
  });
  await expect(page.locator('html')).toHaveAttribute('data-ready', 'true');
  await page.getByRole('button', { name: 'select-files' }).click();
  const tree = page.getByRole('tree');
  await tree.getByText('maps', { exact: true }).click();
  await tree.getByText('introduction', { exact: true }).click();
  const slide = tree.getByText('slide-1.md', { exact: true });
  await slide.click();
  const line = page.locator('.monaco-editor .view-lines .view-line').first();
  await expect(line).toContainText('Slide');
  const save = page.getByRole('button', { name: 'Save', exact: true });
  await expect(save).toBeDisabled();
  await line.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type(draft);
  await expect(line).toHaveText(draft);
  await expect(save).toBeEnabled();
  return { save, slide, line, tree };
}

async function slideOnDisk(page: Page) {
  return page.evaluate(async () => {
    let folder = await navigator.storage.getDirectory();
    for (const name of ['workshop', 'maps', 'introduction'])
      folder = await folder.getDirectoryHandle(name);
    const file = await folder.getFileHandle('slide-1.md');
    return (await file.getFile()).text();
  });
}

async function saveAndRefresh(page: Page, deny: boolean) {
  const { save, slide, line } = await editFile(page);
  if (deny) {
    await page.evaluate(() => {
      const proto = FileSystemDirectoryHandle.prototype;
      const keys = proto.keys;
      proto.keys = function () {
        if (this.name === 'workshop') {
          proto.keys = keys;
          document.documentElement.dataset.denied = 'true';
          throw new DOMException('Cannot list project', 'NotAllowedError');
        }
        return keys.call(this);
      };
    });
  }
  await save.click();
  if (deny)
    await expect(page.locator('html')).toHaveAttribute('data-denied', 'true');
  await expect(save).toBeDisabled();
  expect(await slideOnDisk(page)).toBe(draft);
  await expect(line).toHaveText(draft);
  return slide;
}

test('the selected file stays in the tree after a save', async ({ page }) => {
  const slide = await saveAndRefresh(page, false);
  await expect(slide).toBeVisible();
});

test('the selected file stays in the tree when listing fails', async ({
  page,
}) => {
  const slide = await saveAndRefresh(page, true);
  const visible = await slide.isVisible();
  // The author loses sight of the open file when its folder cannot be listed.
  test.fail(true, 'A failed refresh removes the file tree.');
  expect(visible).toBe(true);
});

test('a failed listing explains why the tree could not refresh', async ({
  page,
}) => {
  await saveAndRefresh(page, true);
  const error = page.getByText(
    /could not (list|read|refresh)|failed to (load|refresh|read)|cannot list/i,
  );
  const visible = await error.isVisible();
  // The author gets no explanation for the empty project tree.
  test.fail(true, 'The failed listing is silent.');
  expect(visible).toBe(true);
});

test('an author can retry a failed listing', async ({ page }) => {
  const slide = await saveAndRefresh(page, true);
  const retry = page.getByRole('button', { name: /retry|try again/i });
  const offered = await retry.isVisible();
  if (offered) {
    // A new file distinguishes a fresh listing from the previous tree.
    await page.evaluate(async () => {
      const root = await navigator.storage.getDirectory();
      const folder = await root.getDirectoryHandle('workshop');
      await folder.getFileHandle('added.txt', { create: true });
    });
    await retry.click();
    await expect(page.getByRole('tree').getByText('added.txt')).toBeVisible();
    await expect(slide).toBeVisible();
  }
  // The author has no way to retry the missing listing.
  test.fail(true, 'Files offers no retry after a failed refresh.');
  expect(offered).toBe(true);
});

async function reopenFile(page: Page, edit: 'saved' | 'refused' | 'unsaved') {
  const { save, line } = await editFile(page);
  if (edit === 'refused') {
    const original = await slideOnDisk(page);
    await page.evaluate(() => {
      const proto = FileSystemFileHandle.prototype;
      const create = proto.createWritable;
      proto.createWritable = async function (options) {
        if (this.name === 'slide-1.md') {
          proto.createWritable = create;
          document.documentElement.dataset.refused = 'true';
          throw new DOMException('Cannot write file', 'NotAllowedError');
        }
        return create.call(this, options);
      };
    });
    await Promise.all([
      page
        .waitForEvent('dialog', { timeout: 15_000 })
        .then((warning) => warning.accept()),
      save.click(),
    ]);
    await expect(page.locator('html')).toHaveAttribute('data-refused', 'true');
    expect(await slideOnDisk(page)).toBe(original);
    await expect(line).toHaveText(draft);
    await expect(save).toBeEnabled();
  } else if (edit === 'saved') {
    await save.click();
    await expect(save).toBeDisabled();
    expect(await slideOnDisk(page)).toBe(draft);
  }
  await page.getByRole('button', { name: 'select-git' }).click();
  const git = page.getByTestId('git-editor');
  const cancel = page
    .getByRole('dialog')
    .getByRole('button', { name: 'Cancel' });
  await expect(git.or(cancel)).toBeVisible();
  if (edit !== 'saved' && (await cancel.isVisible())) {
    await cancel.click();
    await expect(cancel).toBeHidden();
  } else {
    await expect(git).toBeVisible();
    await page.getByRole('button', { name: 'select-files' }).click();
  }
  await expect(line).toHaveText(/Unfinished|Slide/);
  const displayed = (await line.innerText()).replace(/\u00a0/g, ' ');
  return {
    displayed,
    pending: await save.isEnabled(),
    saved: await slideOnDisk(page),
  };
}

test('after a successful write Files shows the saved text on return', async ({
  page,
}) => {
  const { displayed, pending, saved } = await reopenFile(page, 'saved');
  expect(pending).toBe(false);
  expect(displayed).toBe(saved);
});

test('a refused edit does not appear saved on return to Files', async ({
  page,
}) => {
  const { displayed, pending, saved } = await reopenFile(page, 'refused');
  // The author sees unwritten text with Save disabled after returning to Files.
  test.fail(true, 'The rejected edit looks saved.');
  expect(
    pending || displayed === saved,
    JSON.stringify({ displayed, saved, pending }),
  ).toBe(true);
});

test('an author can keep an unsaved edit when switching views', async ({
  page,
}) => {
  const { displayed } = await reopenFile(page, 'unsaved');
  // The author loses the unsaved draft when visiting Git.
  test.fail(true, 'Switching views discards the unsaved edit.');
  expect(displayed).toBe(draft);
});

async function changeFile(page: Page, saved: boolean) {
  const { save, slide, line, tree } = await editFile(page);
  if (saved) {
    await save.click();
    await expect(save).toBeDisabled();
  }
  await tree.getByText('RC5.yaml').click();
  const cancel = page
    .getByRole('dialog')
    .getByRole('button', { name: 'Cancel' });
  await expect(
    cancel.or(line.filter({ hasText: /course|blocks/i })),
  ).toBeVisible();
  if (await cancel.isVisible()) await cancel.click();
  else await slide.click();
  await expect(line).toHaveText(/Slide|Unfinished/);
  return line.innerText();
}

test('a saved edit survives changing files', async ({ page }) => {
  expect(await changeFile(page, true)).toBe(draft);
});

test('an author can keep an unsaved edit when changing files', async ({
  page,
}) => {
  const text = await changeFile(page, false);
  // The author loses the draft when opening another file.
  test.fail(true, 'Changing files discards the unsaved edit.');
  expect(text).toBe(draft);
});

test('closing the tab asks before dropping a file edit', async ({ page }) => {
  const { line, save } = await editFile(page);
  const close = async () => {
    const outcome = new Promise<string>((resolve) => {
      page.once('close', () => resolve('closed'));
      page.once('dialog', async (dialog) => {
        await dialog.dismiss();
        resolve(dialog.type());
      });
    });
    await page.close({ runBeforeUnload: true });
    return outcome;
  };
  expect(await close()).toBe('beforeunload');
  await expect(line).toHaveText(draft);
  await save.click();
  await expect(save).toBeDisabled();
  expect(await slideOnDisk(page)).toBe(draft);
  expect(await close()).toBe('closed');
});
