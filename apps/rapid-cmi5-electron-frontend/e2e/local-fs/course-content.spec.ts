import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import JSZip from 'jszip';
import { parse, stringify } from 'yaml';
import {
  clickModalButton,
  createRepo,
  openSaveModal,
  selectFirstTreeNodeInDesigner,
  selectRecentRepo,
  uncheckAutoCommit,
  waitForModalToClose,
} from '../e2e-utils.';
import { expect, test } from './fixtures';

async function courseArchive() {
  const zip = new JSZip();
  const root = 'compiled_course/blocks/original';
  const lesson = {
    auName: 'Imported lesson',
    dirPath: 'original/lesson',
    slides: [{ slideTitle: 'Welcome', filepath: 'original/lesson/welcome.md' }],
  };
  zip.file(
    `${root}/RC5.yaml`,
    stringify({
      courseTitle: 'Original',
      courseId: 'https://example.com/original',
      rc5Version: '0.0.1',
      blocks: [{ blockName: 'Original', aus: [lesson] }],
    }),
  );
  zip.file(
    `${root}/lesson/welcome.md`,
    '# Welcome\n\nImported from the archive.',
  );
  zip.file(`${root}/lesson/config.json`, JSON.stringify(lesson));
  zip.file(`${root}/lesson/index.html`, '<title>Published player</title>');
  return zip.generateAsync({ type: 'nodebuffer' });
}

for (const title of ['imported-course', 'Imported Course']) {
  test(`imports a published ZIP as "${title}" and opens the renamed lesson`, async ({
    localFolder,
  }) => {
    const { page, folder } = localFolder;
    await localFolder.selectFolder(folder);
    const repo = 'course-import';
    await createRepo(page, repo, 'main', 'E2E', 'e2e@example.com');
    await page.getByTestId('create-course-button').click();
    const dialog = page.getByRole('dialog');
    await dialog.getByTestId('field-courseName').fill(title);
    await dialog
      .getByTestId('field-courseId')
      .fill('https://example.com/import');
    await dialog.locator('input[type="file"]').setInputFiles({
      name: 'published.zip',
      mimeType: 'application/zip',
      buffer: await courseArchive(),
    });
    await expect(dialog.getByTestId('field-firstAuName')).toBeHidden();
    await dialog.getByTestId('submit-button').click();
    const directory = 'imported-course';
    // Both titles should use the same folder, while retaining the display title.
    await expect.poll(() => readdir(join(folder, repo))).toContain(directory);
    await waitForModalToClose(page);
    await expect(
      page.getByRole('combobox', { name: 'Course Directory' }),
    ).toHaveValue(directory);
    await expect(
      page.getByRole('treeitem', { name: /Imported lesson/ }),
    ).toBeVisible();
    await selectFirstTreeNodeInDesigner(page);
    await expect(
      page.getByText('Imported from the archive.', { exact: true }),
    ).toBeVisible();
    const root = join(folder, repo, directory);
    const manifest = parse(await readFile(join(root, 'RC5.yaml'), 'utf8'));
    expect(manifest.courseTitle).toBe(title);
    expect(manifest.courseId).toMatch(/^https:\/\/example\.com\/import\//);
    expect(manifest.blocks[0].aus[0].slides[0].filepath).toBe(
      `${directory}/lesson/welcome.md`,
    );
    expect(await readdir(join(root, 'lesson'))).toEqual(['welcome.md']);
  });
}

test('the diagram editor keeps the last valid preview and saves corrected source and alignment', async ({
  localFolder,
}) => {
  const { page, folder } = localFolder;
  await localFolder.selectFolder(folder);
  const repo = 'diagram-editor';
  await createRepo(page, repo, 'main', 'E2E', 'e2e@example.com');
  await selectFirstTreeNodeInDesigner(page);
  const editor = page.locator('[contenteditable="true"]').first();
  await editor.click();
  await editor.press('Control+End');
  await page
    .getByRole('button', { name: 'Block Library', exact: true })
    .click();
  const library = page.locator('#block-library');
  await library.getByRole('heading', { name: /^Media/ }).click();
  await library.getByRole('button', { name: 'insert-mermaid-diagram' }).click();
  await page.getByRole('button', { name: 'Close Block Library' }).click();
  const diagram = page.getByTestId('mermaid-diagram');
  await expect(diagram.locator('svg')).toContainText('Decision');
  await page.getByRole('button', { name: 'Edit diagram' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit diagram' });
  const source = dialog.getByRole('textbox', { name: 'Mermaid source' });
  const preview = dialog.getByTestId('mermaid-diagram').locator('svg');
  await expect(preview).toContainText('Decision');
  await source.fill('flowchart LR\n A[Unclosed');
  await expect(
    dialog.getByText('Showing the last version that worked'),
  ).toBeVisible();
  await expect(preview).toContainText('Decision');
  await expect(
    dialog.getByRole('button', { name: 'Save anyway' }),
  ).toBeEnabled();

  await source.fill('flowchart LR\n A[Draft] --> B[Published]');
  await expect(preview).toContainText('Published');
  await clickModalButton(page, 'Save');
  await waitForModalToClose(page);
  await page.getByRole('button', { name: 'Toggle diagram alignment' }).click();
  await page.getByRole('button', { name: 'Align Right', exact: true }).click();
  await expect(diagram).toHaveAttribute('data-mermaid-align', 'right');
  await openSaveModal(page);
  await uncheckAutoCommit(page);
  await clickModalButton(page, 'Save');
  await waitForModalToClose(page);

  const reopened = await localFolder.restart();
  await selectRecentRepo(reopened, repo);
  await selectFirstTreeNodeInDesigner(reopened);
  const restored = reopened.getByTestId('mermaid-diagram');
  await expect(restored).toHaveAttribute('data-mermaid-align', 'right');
  await expect(restored.locator('svg')).toContainText('Published');
  await expect(restored.locator('svg')).not.toContainText('Decision');
});
