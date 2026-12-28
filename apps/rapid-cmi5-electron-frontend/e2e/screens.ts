import { Page } from '@playwright/test';

// The specs reach the controls around the editor through this file, so that a
// new screen changes them in one place. The helpers only use the controls. Each
// spec waits for the result that it needs.

const tools = {
  design: 'Course outline',
  files: 'Project Files',
  git: 'Source Control',
};

/** The button of a tool. Its name can go on to say what waits in the tool. */
export const toolButton = (page: Page, tool: keyof typeof tools) =>
  page
    .getByRole('toolbar', { name: 'Workspace tools' })
    .getByRole('button', { name: new RegExp('^' + tools[tool]) });

export async function showTool(page: Page, tool: keyof typeof tools) {
  const button = toolButton(page, tool);
  // A click on the tool that shows already would hide it.
  if ((await button.getAttribute('aria-pressed')) === 'true') return;
  await button.click();
}

export async function toRecentProjects(page: Page) {
  await page
    .getByRole('button', { name: 'Recent projects', exact: true })
    .click();
}

export async function openProjectMenu(page: Page) {
  await page.getByRole('button', { name: /^Project menu, / }).click();
}

export async function chooseInProjectMenu(page: Page, item: string) {
  await openProjectMenu(page);
  await page.getByRole('menuitem', { name: item, exact: true }).click();
}

/** Opens Settings at the section and returns its dialog. */
export async function openSettingsSection(page: Page, section: string) {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const settings = page.getByTestId('settings-dialog');
  await settings.getByRole('button', { name: section, exact: true }).click();
  return settings;
}

/**
 * Opens More settings and presses the item. A spec that holds the clock passes
 * afterClick to run the animation that follows a click.
 */
export async function openSettingsItem(
  page: Page,
  item: string,
  afterClick?: () => Promise<void>,
) {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await afterClick?.();
  const settings = page.getByTestId('settings-dialog');
  await settings.getByRole('button', { name: 'More settings' }).click();
  await settings.getByRole('button', { name: item, exact: true }).click();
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
