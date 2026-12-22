import { expect, Page, test } from '@playwright/test';
import { join } from 'node:path';

async function enterAddress(page: Page, address: string) {
  await page.goto('/');
  await page.getByTestId('create-repo-button').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByTestId('view-expand').click();
  const name = dialog.getByTestId('field-repoDirName');
  await expect(name).toHaveValue('');
  await dialog
    .getByRole('textbox', { name: 'Remote Repository URL' })
    .fill(address);
  return name;
}

test('a repository URL supplies a project name', async ({ page }) => {
  const name = await enterAddress(page, 'https://example.com/group/atlas.git');
  await expect(name).toHaveValue('atlas');
});

test('an invalid repository URL leaves the project name empty', async ({
  page,
}) => {
  const name = await enterAddress(page, 'invalid address/atlas.git');
  await expect(page.getByText(/must be valid url/i)).toBeVisible();
  const value = await name.inputValue();
  // An invalid address gives the author a project name taken from that address.
  test.fail(true, 'An invalid URL fills the project name.');
  expect(value).toBe('');
});

async function typeDuringImport(page: Page, refresh: 'before' | 'during') {
  await page.goto('/');
  await page.getByRole('button', { name: 'Launch Sandbox' }).click();
  // The save button replaces its spinner once Git has loaded the project.
  await expect(
    page.getByRole('button', { name: 'Save Files', exact: true }),
  ).toBeVisible({ timeout: 30_000 });
  await page.route('**/vs/**', async (route) => {
    const file = new URL(route.request().url()).pathname.split('/vs/')[1];
    if (!/^(loader\.js|editor\/editor\.main\.(js|css))$/.test(file)) {
      return route.abort();
    }
    return route.fulfill({
      path: join('node_modules/monaco-editor/min/vs', file),
    });
  });
  await page.getByRole('button', { name: 'select-files' }).click();
  const folder = page.getByRole('tree').getByText('sandbox', { exact: true });
  // Files are imported in order. Reading the next file means the first tree refresh has finished.
  const release = await folder.evaluateHandle((element) => {
    const transfer = new DataTransfer();
    const first = new File(['notes'], 'notes.txt');
    const second = new File(['index'], 'index.txt');
    let resume: () => void;
    let finishSecond: () => void;
    const waiting = new Promise<void>((resolve) => {
      finishSecond = resolve;
    });
    const ready = new Promise<void>((resolve) => {
      resume = resolve;
    });
    first.arrayBuffer = async () => {
      await ready;
      return Blob.prototype.arrayBuffer.call(first);
    };
    second.arrayBuffer = async () => {
      document.documentElement.dataset.nextFile = 'true';
      await waiting;
      return Blob.prototype.arrayBuffer.call(second);
    };
    transfer.items.add(first);
    transfer.items.add(second);
    element.dispatchEvent(
      new DragEvent('drop', { bubbles: true, dataTransfer: transfer }),
    );
    return (next: boolean) => (next ? finishSecond() : resume());
  });
  const finish = async () => {
    await release.evaluate((resume) => resume(false));
    await expect(page.locator('html')).toHaveAttribute(
      'data-next-file',
      'true',
    );
  };
  if (refresh === 'before') await finish();
  await page.getByRole('button', { name: 'select-design' }).click();
  await page.getByTestId('create-lesson').click();
  const name = page.getByTestId('field-auName');
  await name.fill('N Hill');
  await name.press('Home');
  await name.press('ArrowRight');
  await expect(name).toHaveValue('N Hill');
  if (refresh === 'during') await finish();
  await expect(name).toBeFocused();
  await page.keyboard.type('ew');
  const value = await name.inputValue();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('button', { name: 'select-files' }).click();
  await release.evaluate((resume) => resume(true));
  await release.dispose();
  await folder.click();
  await expect(page.getByRole('tree').getByText('index.txt')).toBeVisible();
  await expect(page.getByRole('tree').getByText('notes.txt')).toBeVisible();
  return value;
}

test('a lesson name can be edited after a file import', async ({ page }) => {
  expect(await typeDuringImport(page, 'before')).toBe('New Hill');
});

test('a lesson name can be edited through a file import', async ({ page }) => {
  const text = await typeDuringImport(page, 'during');
  // A file import clears the lesson name while the author is typing.
  test.fail(true, 'Refreshing the project interrupts the lesson name edit.');
  expect(text).toBe('New Hill');
});
