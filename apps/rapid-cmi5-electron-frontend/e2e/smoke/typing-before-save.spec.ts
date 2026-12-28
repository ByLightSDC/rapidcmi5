import { expect, Page, test } from '@playwright/test';
import { openSettingsSection } from '../screens';
import { openProject, readProjectFile } from './support/project';
import {
  openCourse,
  richText,
  saveButton,
  slidePath,
  typeAfter,
} from './support/slides';

// With a saved Git account, the Save dialog first reads where the project is
// pushed to. The spec holds that read, as a slow disk does.

async function addGitAccount(page: Page) {
  await openSettingsSection(page, 'Integrations');
  await page.getByRole('button', { name: 'Add Git account' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add Git account' });
  await dialog.getByLabel('Server address').fill('https://git.example.com');
  await dialog.getByLabel('User name').fill('ada');
  await dialog.getByLabel('Token').fill('made up');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
}

/** Holds each read of the Git settings until the returned function is called. */
async function holdGitSettings(page: Page) {
  const release = await page.evaluateHandle(() => {
    let resume: () => void;
    const waiting = new Promise<void>((resolve) => {
      resume = resolve;
    });
    const prototype = FileSystemFileHandle.prototype;
    const getFile = prototype.getFile;
    prototype.getFile = async function () {
      if (this.name === 'config') {
        document.documentElement.dataset.waiting = 'config';
        await waiting;
      }
      return getFile.call(this);
    };
    return () => {
      prototype.getFile = getFile;
      resume();
    };
  });
  return () => release.evaluate((resume) => resume());
}

async function askToSave(page: Page) {
  const release = await holdGitSettings(page);
  await saveButton(page).click();
  await expect(page.locator('html')).toHaveAttribute('data-waiting', 'config');
  return release;
}

/** The slide, also while a dialog covers it and takes it from screen readers. */
const slide = (page: Page) =>
  page
    .getByRole('textbox', { name: 'editable markdown', includeHidden: true })
    .first();

/** Clicks the slide where it is on the screen and types, whatever covers it. */
async function tryToType(page: Page, text: string) {
  const box = await slide(page).boundingBox();
  if (!box) throw new Error('The slide is not on the screen.');
  await page.mouse.click(box.x + 40, box.y + 12);
  await page.keyboard.press('End');
  await page.keyboard.type(text);
}

test('a save stores everything that the slide showed when it was asked for', async ({
  page,
}) => {
  await openCourse(page, ['Base']);
  await addGitAccount(page);
  await typeAfter(page, 'Base', 'Plus');

  const release = await askToSave(page);
  await tryToType(page, 'Late');
  const shown = await slide(page).innerText();
  await release();

  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox').first().uncheck();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
  expect((await readProjectFile(page, slidePath(1)))?.trim()).toBe(
    shown.trim(),
  );
  await openProject(page);
  await expect(richText(page)).toHaveText(shown.trim());
});

test('a save that is cancelled before its dialog is filled in stays cancelled', async ({
  page,
}) => {
  await openCourse(page, ['Base']);
  await addGitAccount(page);
  await typeAfter(page, 'Base', 'Plus');

  const release = await askToSave(page);
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Looking for a saved sign-in');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(dialog).toBeHidden();
  await release();

  await typeAfter(page, 'BasePlus', 'Later');
  await expect(dialog).toBeHidden();
  await expect(saveButton(page)).toBeEnabled();
  expect((await readProjectFile(page, slidePath(1)))?.trim()).toBe('Base');
});
