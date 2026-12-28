import { test, expect } from '@playwright/test';
import { openTutorial } from '../screens';

test('Backspace in an empty block title keeps the block and its neighbour', async ({
  page,
}) => {
  await page.goto('/');
  await openTutorial(page);
  // The save button replaces its spinner once Git has loaded the project.
  await expect(
    page.getByRole('button', { name: 'Save Files', exact: true }),
  ).toBeVisible({ timeout: 60_000 });

  await page
    .getByRole('button', { name: 'Edit Markdown', exact: true })
    .click();
  await page
    .locator('.cm-content')
    .first()
    .fill('Text before\n\n:::example{title="Hello"}\nBody text\n:::\n');
  await page
    .getByRole('button', { name: 'Edit Rich Text', exact: true })
    .click();

  const title = page.getByRole('textbox', { name: 'Admonition Title' });
  await expect(title).toHaveText('Hello');
  await title.click();
  await title.press('ControlOrMeta+a');
  await title.press('Backspace');
  await expect(title).toHaveText('');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');

  // Typing shows that the caret is still in the title, and gives the editor
  // time to remove the block if it is going to.
  await page.keyboard.type('New');
  await expect(title).toHaveText('New');
  await expect(
    page.getByRole('textbox', { name: 'Admonition Content' }),
  ).toHaveText('Body text');
  await expect(page.getByText('Text before', { exact: true })).toBeVisible();
});
