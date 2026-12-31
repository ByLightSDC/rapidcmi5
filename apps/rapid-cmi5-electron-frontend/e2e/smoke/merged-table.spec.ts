import { expect } from '@playwright/test';
import {
  test,
  openSlide,
  editor,
  startEmptyParagraph,
  save,
  slidePath,
} from './support/clearAnimation';
import { openProject, readProjectFile } from './support/project';
import { lessonPreview, chooseMoreTool } from '../screens';
test('merged table paste', async ({ page }) => {
  await openSlide(page, 'Intro\n\nOutro');
  await startEmptyParagraph(page, 0);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.bringToFront();
  const table =
    '<p><strong>Forecast</strong></p><table><thead><tr><th colspan="2">Station</th><th>Time</th></tr></thead><tbody><tr><th scope="row" rowspan="2">A</th><td><strong>Dry</strong></td><td>5 s</td></tr><tr><td>Rain<table><tr><td>Cold</td></tr></table></td><td>4 s</td></tr></tbody></table>';
  await page.evaluate(
    (html) =>
      navigator.clipboard.write([
        new ClipboardItem({
          'text/plain': new Blob(['Station\tTime\nA\tDry\t5 s\nRain\t4 s'], {
            type: 'text/plain',
          }),
          'text/html': new Blob([html], { type: 'text/html' }),
        }),
      ]),
    table,
  );
  await page.keyboard.press('Control+v');
  await expect(editor(page).locator('tbody th[colspan="2"]')).toHaveText(
    'Station',
  );
  await save(page);
  const saved = await readProjectFile(page, slidePath);
  expect(saved).toContain('<th colspan="2">Station</th><th>Time</th>');
  expect(saved?.match(/Cold/g)).toHaveLength(1);
  await openProject(page);
  await expect(editor(page).locator('th[rowspan="2"]')).toHaveText('A');
  await expect(editor(page).locator('td table')).toContainText('Cold');
  await chooseMoreTool(page, 'Edit Markdown');
  await expect(page.locator('.cm-content').first()).toBeVisible();
  await page.getByRole('button', { name: 'Back to editor' }).click();
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await expect(lessonPreview(page).locator('td table')).toContainText('Cold');
});

test('Add row puts typing in the new row above a total', async ({ page }) => {
  await openSlide(
    page,
    'Intro\n\n<table class="rc5-table"><thead><tr><th>Station</th></tr></thead>' +
      '<tbody><tr><td>Lake</td></tr></tbody><tfoot><tr><td>Total</td></tr></tfoot></table>\n\nOutro',
  );
  const table = editor(page).first().locator('table').first();
  await table.getByText('Lake', { exact: true }).hover();
  await table.getByRole('button', { name: 'Add row to bottom' }).click();
  const rows = table.locator('tbody tr');
  await expect(rows).toHaveCount(4);
  await page.keyboard.type('Bay');
  await expect(rows.nth(2)).toContainText('Bay');
  await expect(
    rows.nth(3).locator('td').filter({ hasText: 'Total' }),
  ).toHaveText('Total');
});
