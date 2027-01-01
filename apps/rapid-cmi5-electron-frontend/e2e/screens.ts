import { expect, type Locator, Page } from '@playwright/test';

// The specs reach the controls around the editor through this file, so that a
// new screen changes them in one place.

const tools = {
  design: 'Course outline',
  files: 'Project Files',
  git: 'Source Control',
  changes: 'Changes',
};

/** The button of a tool. Its name can go on to say what waits in the tool. */
export const toolButton = (page: Page, tool: keyof typeof tools) =>
  page
    .getByRole('toolbar', { name: 'Workspace tools' })
    .getByRole('button', { name: new RegExp('^' + tools[tool]) });

/** Expands a folder only if the current course did not open it already. */
export async function expandFileFolder(folder: Locator) {
  const row = folder.locator('xpath=ancestor::*[@aria-expanded][1]');
  if ((await row.getAttribute('aria-expanded')) === 'false')
    await folder.click();
}

export const courseButton = (page: Page) =>
  page.getByRole('button', { name: /^Course menu, / });

export async function openCourseList(page: Page) {
  await chooseInProjectMenu(page, 'Switch course');
}

/** The visible title can repeat, so the folder identifies the row. */
export const courseInFolder = (page: Page, path: string) =>
  page.getByRole('menuitemradio').and(page.getByTestId('course-' + path));

export async function startNewCourse(page: Page) {
  await chooseInProjectMenu(page, 'New course');
}

export async function openAdvancedCourseFields(page: Page) {
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Advanced', exact: true })
    .click();
}

export async function confirmSlideDeletion(page: Page) {
  await page
    .getByRole('dialog', { name: 'Delete Slide' })
    .getByRole('button', { name: 'Delete', exact: true })
    .click();
}

export async function exportCourseFromHeader(page: Page) {
  await page.getByRole('button', { name: 'Export', exact: true }).click();
}

/** Enables the device preference through the same controls on both hosts. */
export async function enableDeveloperTools(page: Page) {
  const settings = await openSettingsSection(page, 'Developer tools');
  const toggle = settings.getByRole('switch', { name: 'Developer tools' });
  if (await toggle.isChecked()) {
    await settings.getByRole('button', { name: 'Done' }).click();
  } else {
    await toggle.click();
    await settings.getByRole('button', { name: 'Apply settings' }).click();
  }
  await settings.waitFor({ state: 'hidden' });
}

export async function showTool(page: Page, tool: keyof typeof tools) {
  if (tool === 'git' && !(await toolButton(page, tool).isVisible())) {
    await enableDeveloperTools(page);
  }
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
  await courseButton(page).click();
}

export async function chooseInProjectMenu(page: Page, item: string) {
  await openProjectMenu(page);
  await page.getByRole('menuitem', { name: item, exact: true }).click();
}

/** Opens Settings at the section and returns its dialog. */
export async function openSettingsSection(page: Page, section: string) {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const settings = page.getByTestId('settings-dialog');
  const select = settings.getByRole('combobox', { name: /Settings section/ });
  await settings.waitFor();
  if (await select.isVisible()) {
    await select.click();
    await page.getByRole('option', { name: section, exact: true }).click();
  } else {
    await settings.getByRole('button', { name: section, exact: true }).click();
  }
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
  page.getByRole('button', { name: 'Open RapidCMI5 tutorial', exact: true });

export async function openSample(page: Page) {
  await tutorialButton(page).click();
}

export async function chooseGettingStarted(page: Page) {
  await page.getByTestId('course-tree').waitFor();
  if ((await page.getByTestId('course-folder').textContent()) !== 'sandbox') {
    await openCourseList(page);
    await courseInFolder(page, 'sandbox').click();
  }
  await page
    .getByTestId('course-tree')
    .getByText('intro', { exact: true })
    .waitFor();
}

export async function openTutorial(page: Page) {
  await openSample(page);
  await chooseGettingStarted(page);
}

export const recentProjects = (page: Page) =>
  page.getByRole('region', { name: 'Recent projects', exact: true });

/** The button that opens a recent project. */
export const recentProject = (page: Page, name: string) =>
  recentProjects(page).getByRole('button', {
    name: `Open ${name}`,
    exact: true,
  });

export async function openRecent(page: Page, name: string) {
  await recentProject(page, name).click();
}

/**
 * What the start screen says about a project, beside its name or its button.
 * Screen readers hear the same text from another element, which is left out.
 */
export const projectMessage = (page: Page, text: string | RegExp) =>
  recentProjects(page)
    .getByText(text)
    .and(page.locator(':not([role="status"])'));

export const newProjectButton = (page: Page) =>
  recentProjects(page).getByRole('button', { name: 'New project' });

export async function startNewProject(page: Page) {
  await newProjectButton(page).click();
}

const newProjectDialog = (page: Page) => page.getByTestId('new-project-dialog');

const newProjectLabels = {
  name: 'Project name',
  course: 'First course name',
  lesson: 'First lesson name',
  courseId: 'Course ID',
  branch: 'Branch',
  author: 'Author name',
  email: 'Author email',
  remoteUrl: 'Remote URL',
};
export type NewProjectField = keyof typeof newProjectLabels;

/** A field of the New project dialog. A required one has a star in its name. */
export const newProjectField = (page: Page, field: NewProjectField) =>
  newProjectDialog(page).getByRole('textbox', {
    name: new RegExp(`^${newProjectLabels[field]}`),
  });

/** Shows the additional fields and keeps the two names visible. */
export async function showAdvanced(page: Page) {
  const button = newProjectDialog(page).getByRole('button', {
    name: 'Advanced',
  });
  if ((await button.getAttribute('aria-expanded')) !== 'true')
    await button.click();
}

export async function pressCreate(page: Page) {
  await newProjectDialog(page)
    .getByRole('button', { name: 'Create project', exact: true })
    .click();
}

/**
 * Opens New project, fills it in and creates the project. A case that names no
 * lesson gets Introduction, as in a course that is added later.
 */
export async function createProject(
  page: Page,
  project: { name: string } & Partial<Record<NewProjectField, string>>,
) {
  await startNewProject(page);
  await showAdvanced(page);
  const values = {
    lesson: 'Introduction',
    author: 'Smoke Author',
    email: 'author@example.com',
    ...project,
  };
  for (const field of Object.keys(newProjectLabels) as NewProjectField[]) {
    const value = values[field];
    if (value !== undefined) await newProjectField(page, field).fill(value);
  }
  await pressCreate(page);
}

export async function startClone(page: Page) {
  await recentProjects(page)
    .getByRole('button', { name: 'Clone', exact: true })
    .click();
}

export const cloneDialog = (page: Page) => page.getByTestId('clone-dialog');

// The fields are filled in this order. The name comes first, because the dialog
// takes one from the URL when it has none.
const cloneLabels = {
  name: 'Project name',
  url: 'Repository URL',
  branch: 'Branch',
  user: 'User name',
  password: 'Personal access token',
  author: 'Author name',
  email: 'Author email',
};
export type CloneField = keyof typeof cloneLabels;

/** A field of the Clone dialog. A required one has a star in its label. */
export const cloneField = (page: Page, field: CloneField) =>
  cloneDialog(page)
    .getByLabel(new RegExp(`^${cloneLabels[field]}`))
    .and(page.locator('input'));

/** Shows every field of Clone except its URL and name, which always show. */
export async function showCloneAdvanced(page: Page) {
  const button = cloneDialog(page).getByRole('button', { name: 'Advanced' });
  if ((await button.getAttribute('aria-expanded')) !== 'true')
    await button.click();
}

/** Fills in the given fields of the open Clone dialog. */
export async function fillClone(
  page: Page,
  values: Partial<Record<CloneField, string>>,
) {
  await showCloneAdvanced(page);
  for (const field of Object.keys(cloneLabels) as CloneField[]) {
    const value = values[field];
    if (value !== undefined) await cloneField(page, field).fill(value);
  }
}

/** Presses the main button of Clone, which says Try again after a failure. */
export async function pressClone(page: Page) {
  await cloneDialog(page)
    .getByRole('button', { name: /^(Clone|Try again)$/ })
    .click();
}

/** Opens Clone, fills it in with a made-up author and clones the repository. */
export async function cloneProject(
  page: Page,
  project: { url: string } & Partial<Record<CloneField, string>>,
) {
  await startClone(page);
  await fillClone(page, {
    author: 'Smoke Author',
    email: 'author@example.com',
    ...project,
  });
  await pressClone(page);
}

/** The button for a project from a folder that the author picks. */
export const folderButton = (page: Page) =>
  recentProjects(page).getByRole('button', {
    name: 'Open folder',
    exact: true,
  });

export async function pickFolder(page: Page) {
  await folderButton(page).click();
}

/** Chooses a block or opens the library from the compact Insert list. */
export async function chooseInsert(page: Page, name: string) {
  await page.getByRole('button', { name: 'Insert', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Search blocks' })
    .getByRole('option', { name, exact: true })
    .click();
}

export async function openMoreTools(page: Page) {
  await page
    .getByRole('button', { name: 'More formatting and Markdown' })
    .click();
}

export async function chooseMoreTool(page: Page, name: string) {
  await openMoreTools(page);
  await page.getByRole('button', { name, exact: true }).click();
}

export const slideNavigation = (page: Page, current: number, count: number) =>
  page.getByRole('navigation', {
    name: `Slide ${current} of ${count}`,
    exact: true,
  });

export const previewButton = (page: Page) =>
  page.getByRole('button', { name: 'Preview', exact: true });
export const lessonPreview = (page: Page) =>
  page.getByRole('dialog', { name: 'Lesson preview' });
export const backToEditor = (page: Page) =>
  page.getByRole('button', { name: 'Back to editor', exact: true });

/** Waits through writing and staging, including a save that reports a problem. */
export async function waitForCourseSave(page: Page) {
  await page
    .getByRole('button', { name: 'Saving', exact: true })
    .waitFor({ state: 'hidden' });
}

/** The time can remain as plain text while a message announces the save. */
export const savedLine = (page: Page) =>
  page
    .getByTestId('save-line')
    .getByRole('status')
    .filter({ hasText: /^Saved / });

const savedMessage = (page: Page) =>
  page.getByRole('alert').filter({ hasText: /^Saved(?:$|\. The slide )/ });

export async function expectSaved(
  page: Page,
  surface: 'line' | 'message' | 'kept',
) {
  const [notice, other] =
    surface === 'line'
      ? [savedLine(page), savedMessage(page)]
      : [savedMessage(page), savedLine(page)];
  await expect(notice).toBeInViewport();
  if (surface === 'message') await expect(notice).toHaveText('Saved');
  if (surface === 'kept')
    await expect(notice).toContainText('was left as it was');
  expect(await other.count()).toBe(0);
  return notice;
}

export async function expectNoSaveNotice(page: Page) {
  await expect(savedLine(page)).toHaveCount(0);
  await expect(savedMessage(page)).toHaveCount(0);
}

export async function saveCourse(page: Page) {
  await page.getByRole('button', { name: 'Save Files', exact: true }).click();
  await waitForCourseSave(page);
}

export async function askToDiscardCourseEdits(page: Page) {
  await chooseInProjectMenu(page, 'Discard unsaved changes');
}

/** Creates a version only after the test has saved the files. */
export async function submitVersion(page: Page, message: string) {
  await showTool(page, 'changes');
  const form = page.getByRole('form', { name: 'Commit changes' });
  await form.getByRole('textbox', { name: 'Commit message' }).fill(message);
  const email = form.getByRole('textbox', { name: 'Email' });
  if ((await email.isVisible()) && !(await email.inputValue())) {
    await email.fill('author@example.com');
    await form.getByRole('textbox', { name: 'Author name' }).fill('Author');
  }
  await form.getByRole('button', { name: 'Commit', exact: true }).click();
  return form;
}

export async function commitSavedFiles(page: Page, message: string) {
  const form = await submitVersion(page, message);
  await form.getByText('Changes committed.', { exact: true }).waitFor();
  await showTool(page, 'design');
}
