import { Page } from '@playwright/test';

// The specs reach the controls around the editor through this file, so that a
// new screen changes them in one place. The helpers only use the controls. Each
// spec waits for the result that it needs.

const tools = {
  design: 'select-design',
  files: 'select-files',
  git: 'select-git',
};

export async function showTool(page: Page, tool: keyof typeof tools) {
  await page.getByRole('button', { name: tools[tool], exact: true }).click();
}

export async function toRecentProjects(page: Page) {
  await page
    .getByRole('button', { name: 'repo-selection-button', exact: true })
    .click();
}

/**
 * Opens the settings menu and chooses the item, when one is named. A spec that
 * holds the clock passes afterClick to run the animation that follows a click.
 */
export async function openSettingsItem(
  page: Page,
  item?: string,
  afterClick?: () => Promise<void>,
) {
  await page.getByRole('button', { name: 'User Settings' }).click();
  await afterClick?.();
  if (!item) return;
  await page.getByRole('menuitem', { name: item }).click();
  await afterClick?.();
}

export const tutorialButton = (page: Page) =>
  page.getByRole('button', { name: 'Launch Sandbox' });

export async function openTutorial(page: Page) {
  await tutorialButton(page).click();
}

export const recentProjects = (page: Page) =>
  page.getByTestId('recent-projects-card');

/** Opens the recent project whose entry starts with the name. */
export async function openRecent(page: Page, name: string) {
  // The entry also says when the project was opened, so only its start is
  // matched. The name is escaped so that each of its characters means itself.
  const start = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  await recentProjects(page)
    .getByRole('button', { name: new RegExp('^' + start) })
    .click();
}

export async function startNewProject(page: Page) {
  await page.getByTestId('create-repo-button').click();
}

export async function startClone(page: Page) {
  await page.getByTestId('clone-repo-button').click();
}

/** Opens a project from a folder that the author picks. */
export async function pickFolder(page: Page) {
  await page.getByTestId('open-repo-button').click();
}
