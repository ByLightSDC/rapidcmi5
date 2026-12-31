import { chooseInsert } from '../screens';
import { test, expect } from './support/test';
import { createFirstCourse } from './support/project';

for (const kind of ['Image', 'Audio', 'Video']) {
  test(`clearing the ${kind} address asks for a file before insertion`, async ({
    page,
  }) => {
    await createFirstCourse(page);
    await chooseInsert(page, kind);
    const dialog = page.getByRole('dialog');
    const source = dialog.getByRole('combobox', { name: kind, exact: true });
    await source.fill('https://example.com/lake');
    await source.clear();
    await source.press('Tab');
    await dialog
      .getByRole('button', {
        name: `Insert ${kind.toLowerCase()}`,
        exact: true,
      })
      .click();
    await expect(source).toHaveAttribute('aria-invalid', 'true');
    await expect(dialog).toContainText('Choose a file or enter an address.');
  });
}
