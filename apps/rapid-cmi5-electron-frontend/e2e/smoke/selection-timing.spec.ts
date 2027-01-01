import { expect } from '@playwright/test';
import {
  append,
  button,
  editor,
  openSlide,
  test,
} from './support/clearAnimation';
import { expectSaved, expectNoSaveNotice } from '../screens';
import { slideText } from './support/replaceText';
import { keyBeforeSelectionChange } from './support/selection';

test('Ctrl+K acts on the link just clicked before selectionchange', async ({
  page,
}) => {
  await openSlide(
    page,
    'Intro\n\nSee [the docs](https://example.com/) here\n\nOutro',
  );
  const body = editor(page);
  await body.getByText('Outro').click();
  await keyBeforeSelectionChange(page, 'k');
  const link = body.getByRole('link', { name: 'the docs' });
  await link.click();
  await page.keyboard.press('ControlOrMeta+k');
  const text = page.getByRole('dialog').getByRole('textbox').first();
  await expect(text).toHaveValue('the docs');
  await text.fill('the guide');
  await button(page, 'Apply link').click();
  await expect(body.getByRole('link', { name: 'the guide' })).toHaveAttribute(
    'href',
    'https://example.com/',
  );
  await button(page, 'Undo').click();
  await expect(link).toBeVisible();
});

test('Enter follows End in a tab before selectionchange and slash uses the empty line', async ({
  page,
}) => {
  await openSlide(
    page,
    '::::tabs\n:::tabContent{title="One"}\nInside\n:::\n::::\n\nOutro',
  );
  const tab = page.getByRole('textbox', {
    name: 'One tab content',
    includeHidden: true,
  });
  await editor(page).getByText('Outro').click();
  await keyBeforeSelectionChange(page, 'Enter');
  await tab.getByText('Inside').click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.press('/');
  await expect(
    page.getByRole('dialog', { name: 'Search blocks' }),
  ).toBeVisible();
  await expect(tab.locator('p')).toHaveText(['Inside', '']);
  await page.keyboard.press('Escape');
  await expect(tab).toBeFocused();
  await expect(tab.locator('p')).toHaveText(['Inside', '/']);
});

test('slash uses the tab just clicked before selectionchange', async ({
  page,
}) => {
  await openSlide(
    page,
    '::::tabs\n:::tabContent{title="One"}\nInside\n:::\n::::\n\nOutro',
  );
  const tab = page.getByRole('textbox', { name: 'One tab content' });
  await tab.getByText('Inside').click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  const line = tab.locator('p').nth(1);
  await expect(line).toBeEmpty();
  await editor(page).getByText('Outro').click();
  await keyBeforeSelectionChange(page, '/');
  await line.click();
  await page.keyboard.press('/');
  const search = page.getByRole('combobox', { name: 'Search blocks' });
  await expect(search).toBeFocused();
  await expect(
    page.getByRole('option', { name: 'Accordion', exact: true }),
  ).toBeDisabled();
  await search.pressSequentially('text');
  await page.keyboard.press('Escape');
  await expect(tab).toBeFocused();
  await expect(tab.locator('p')).toHaveText(['Inside', '/text']);
  await expect(editor(page).getByText('Outro', { exact: true })).toBeVisible();
});

for (const [name, wrap] of [
  [
    'tab',
    (text: string) =>
      `::::tabs\n:::tabContent{title="One"}\n${text}\n:::\n::::`,
  ],
  ['callout', (text: string) => `:::tip\n${text}\n:::`],
  ['cell', (text: string) => `| Header |\n| --- |\n| ${text} |`],
  [
    'step',
    (text: string) =>
      `::::steps\n:::stepContent{title="One"}\n${text}\n:::\n::::`,
  ],
  [
    'accordion',
    (text: string) =>
      `::::accordion\n:::accordionContent{title="One"}\n${text}\n:::\n::::`,
  ],
] as const) {
  for (const linked of [true, false]) {
    test(`Ctrl+K after a late click on a ${linked ? 'link' : 'word'} in the ${name} stays in the field`, async ({
      page,
    }) => {
      const original = linked
        ? 'See [the docs](https://example.com/) here'
        : 'See Inside here';
      await openSlide(page, `${wrap(original)}\n\nOutro`);
      const body = editor(page);
      const outro = body.getByText('Outro', { exact: true });
      const field = body
        .locator('[contenteditable="true"]:not(:has([contenteditable="true"]))')
        .filter({ hasText: 'See' });
      const target = field.getByText(linked ? 'the docs' : original, {
        exact: true,
      });
      const dialog = page.getByRole('dialog');
      const inputs = dialog.getByRole('textbox');
      const open = async () => {
        await outro.click();
        await keyBeforeSelectionChange(page, 'k');
        await target.click();
        await page.keyboard.press('ControlOrMeta+k');
        await expect(inputs.first()).toHaveValue(linked ? 'the docs' : '');
      };

      await open();
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(field).toBeFocused();
      expect(
        await field.evaluate((element) =>
          element.contains(document.getSelection()?.anchorNode ?? null),
        ),
      ).toBe(true);

      await open();
      await inputs.first().fill('NEW');
      await inputs.nth(1).fill('https://example.com/new');
      await button(page, 'Apply link').click();
      await expect(dialog).toBeHidden();
      await expect(body.locator(':scope > p').last()).toHaveText('Outro');
      const changed = field.getByRole('link', { name: 'NEW' });
      await expect(changed).toHaveAttribute('href', 'https://example.com/new');
      await button(page, 'Undo').click();
      await expect(changed).toHaveCount(0);
      await expect(target).toBeVisible();
      await expect(button(page, 'Redo')).toBeEnabled();
      await button(page, 'Redo').click();
      await expect(changed).toHaveAttribute('href', 'https://example.com/new');
      await expect(body.locator(':scope > p').last()).toHaveText('Outro');
    });
  }
}

test('Enter on an empty bold line before selectionchange keeps the next line bold', async ({
  page,
}) => {
  await openSlide(page, '**Bold**\n\nOutro');
  const body = editor(page);
  await body.getByText('Bold', { exact: true }).click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  const lines = body.locator(':scope > p');
  await expect(lines).toHaveText(['Bold', '', 'Outro']);
  await body.getByText('Outro').click();
  await keyBeforeSelectionChange(page, 'Enter');
  await lines.nth(1).click();
  await page.keyboard.press('Enter');
  await page.keyboard.type('Next');
  await expect(lines).toHaveText(['Bold', '', 'Next', 'Outro']);
  await expect(lines.nth(2).locator('strong')).toHaveText('Next');
});

test('Ctrl+S keeps the selection made before selectionchange', async ({
  page,
}) => {
  await openSlide(page, 'Intro\n\nMiddle\n\nOutro');
  await append(page, 'Outro', '!');
  await keyBeforeSelectionChange(page, 's');
  const body = editor(page);
  await body.getByText('Middle', { exact: true }).click();
  await page.keyboard.press('End');
  await expectNoSaveNotice(page);
  await page.keyboard.press('ControlOrMeta+s');
  await expectSaved(page, 'line');
  await expect(page.getByRole('dialog')).toBeHidden();
  await page.keyboard.type('ZZ');
  await expect(body).toContainText('MiddleZZ');
});

test('Backspace and letters leave the word that was selected before selectionchange', async ({
  page,
}) => {
  await openSlide(page, 'See **Atlas** here\n\nOutro');
  const body = editor(page);
  await body.getByText('Atlas', { exact: true }).dblclick();
  await expect(button(page, 'Bold').first()).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await keyBeforeSelectionChange(page, '!');
  await body.getByText('Outro', { exact: true }).click();
  await page.keyboard.press('End');
  await page.keyboard.press('Backspace');
  await page.keyboard.type('!');
  await expect.poll(() => slideText(page)).toBe('See **Atlas** here\n\nOutr!');
});
