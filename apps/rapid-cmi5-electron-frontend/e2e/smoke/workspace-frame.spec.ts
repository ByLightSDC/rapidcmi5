import { expect, Page, test } from '@playwright/test';
import {
  chooseInProjectMenu,
  openProjectMenu,
  openSettingsItem,
  openTutorial,
  showTool,
  toolButton,
  toRecentProjects,
  tutorialButton,
} from '../screens';
import {
  askOtherTab,
  endNotice,
  readProjectFile,
  waitingPanel,
} from './support/project';
import {
  openCourse,
  richText,
  saveButton,
  slidePath,
  typeAfter,
} from './support/slides';

// The frame around an open project: what its controls do with unsaved text,
// what stays in reach in a small window, and where Settings lead.

const text = 'First text';
const typed = ' and more';

const question = (page: Page) =>
  page.getByRole('dialog').filter({ hasText: 'Save Changes First?' });
const panelTitle = (page: Page, name: string) =>
  page.getByRole('heading', { name, exact: true });

async function launchSandbox(page: Page, address = '/') {
  await page.goto(address);
  await openTutorial(page);
  // The save button replaces its spinner once Git has loaded the project.
  await expect(saveButton(page)).toBeVisible({ timeout: 30_000 });
}

/** Makes the next write of the slide fail, below the editor. */
async function refuseNextWrite(page: Page) {
  await page.evaluate(() => {
    const files = FileSystemFileHandle.prototype;
    const create = files.createWritable;
    files.createWritable = async function (options) {
      if (this.name !== 'slide-1.md') return create.call(this, options);
      files.createWritable = create;
      throw new DOMException('Cannot write file', 'NotAllowedError');
    };
  });
}

const exits = {
  'Project Files in the rail': {
    leave: (page: Page) => showTool(page, 'files'),
    arrived: (page: Page) => panelTitle(page, 'Project Files'),
  },
  'Source Control in the project menu': {
    leave: async (page: Page) => {
      await openProjectMenu(page);
      await page
        .getByRole('menuitemcheckbox', { name: 'Source Control' })
        .click();
    },
    arrived: (page: Page) => page.getByTestId('git-editor'),
  },
  'Recent projects': { leave: toRecentProjects, arrived: tutorialButton },
  'Close project': {
    leave: (page: Page) => chooseInProjectMenu(page, 'Close project'),
    arrived: tutorialButton,
  },
};

for (const [exit, { leave, arrived }] of Object.entries(exits)) {
  test(`${exit} asks about an unsaved slide and follows the answer`, async ({
    page,
  }) => {
    const answer = async (name: string) => {
      const dialog = question(page);
      await expect(dialog).toBeVisible();
      if (name === 'Save') await dialog.getByRole('checkbox').uncheck();
      await dialog.getByRole('button', { name, exact: true }).click();
    };
    const stayed = async () => {
      await expect(richText(page)).toHaveText(text + typed);
      await expect(toolButton(page, 'design')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(panelTitle(page, 'Course outline')).toBeVisible();
      expect(await readProjectFile(page, slidePath(1))).toBe(text);
    };
    await openCourse(page, [text]);
    await typeAfter(page, text, typed);
    await expect(saveButton(page)).toBeEnabled();

    await leave(page);
    await answer('Cancel');
    await expect(question(page)).toBeHidden();
    await stayed();

    await refuseNextWrite(page);
    await leave(page);
    await answer('Save');
    await expect(question(page).getByText(/refused access/)).toBeVisible();
    await answer('Cancel');
    await expect(question(page)).toBeHidden();
    await stayed();

    await leave(page);
    await answer('Save');
    await expect(arrived(page)).toBeVisible();
    await expect(question(page)).toBeHidden();
    expect(await readProjectFile(page, slidePath(1))).toContain(text + typed);
  });
}

test('Discard leaves the file of the slide as it was', async ({ page }) => {
  await openCourse(page, [text]);
  await typeAfter(page, text, typed);
  await expect(saveButton(page)).toBeEnabled();
  await chooseInProjectMenu(page, 'Close project');
  await question(page)
    .getByRole('button', { name: 'Discard', exact: true })
    .click();
  await expect(tutorialButton(page)).toBeVisible();
  expect(await readProjectFile(page, slidePath(1))).toBe(text);
});

test('the tool that shows hides its panel and asks nothing', async ({
  page,
}) => {
  await openCourse(page, [text]);
  await typeAfter(page, text, typed);
  await expect(saveButton(page)).toBeEnabled();
  const outline = toolButton(page, 'design');
  await outline.click();
  await expect(panelTitle(page, 'Course outline')).toBeHidden();
  await expect(outline).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(richText(page)).toHaveText(text + typed);
  await outline.click();
  await expect(panelTitle(page, 'Course outline')).toBeVisible();
  await expect(richText(page)).toHaveText(text + typed);
});

test('a slide with source that cannot be read keeps its tool', async ({
  page,
}) => {
  await launchSandbox(page);
  await page
    .getByRole('button', { name: 'Edit Markdown', exact: true })
    .click();
  const source = page.locator('.cm-content').first();
  await source.fill('---\ntitle: one: two\n---\n\nUnsaved text');
  const warning = page.getByRole('dialog');
  for (const leave of [
    () => showTool(page, 'files'),
    () => chooseInProjectMenu(page, 'Close project'),
  ]) {
    await leave();
    await expect(warning).toContainText('Invalid YAML Frontmatter');
    await warning.getByRole('button', { name: 'Ok' }).click();
    await expect(warning).toBeHidden();
    await expect(toolButton(page, 'design')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(source).toContainText('Unsaved text');
  }
});

test('the open project names the page, and its settings open from the menu', async ({
  page,
}) => {
  await launchSandbox(page);
  await expect(page).toHaveTitle('sandbox · RapidCMI5');
  await chooseInProjectMenu(page, 'Project settings');
  await expect(
    page.getByRole('dialog').getByTestId('field-authorName'),
  ).toBeVisible();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Cancel' })
    .click();
  await toRecentProjects(page);
  await expect(tutorialButton(page)).toBeVisible();
  await expect(page).not.toHaveTitle(/sandbox/);
});

test('the start screen has Settings and a theme button of its own', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  await page.getByRole('button', { name: 'Use dark theme' }).click();
  await expect(
    page.getByRole('button', { name: 'Use light theme' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const settings = page.getByTestId('settings-dialog');
  await settings.getByRole('button', { name: 'About', exact: true }).click();
  await expect(settings.getByText(/^Version \d/)).toBeVisible();
});

test('a dialog of More settings gives the focus back to Settings', async ({
  page,
}) => {
  await launchSandbox(page);
  await openSettingsItem(page, 'Clear Data');
  const dialog = page.getByTestId('reset-persistence');
  await expect(dialog).toBeVisible();
  await expect(page.getByTestId('settings-dialog')).toBeHidden();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole('button', { name: 'Settings', exact: true }),
  ).toBeFocused();
});

test('an address without navigation keeps the tools of an open project', async ({
  page,
}) => {
  await page.goto('/?nav_disabled=true');
  await expect(tutorialButton(page)).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Settings', exact: true }),
  ).toBeHidden();
  await openTutorial(page);
  await expect(saveButton(page)).toBeVisible({ timeout: 30_000 });
  await expect(
    page.getByRole('button', { name: /^Use .* theme$/ }),
  ).toBeHidden();
  await showTool(page, 'files');
  await expect(panelTitle(page, 'Project Files')).toBeVisible();
  await chooseInProjectMenu(page, 'Close project');
  await expect(tutorialButton(page)).toBeVisible();
});

test('an open project menu keeps the project in its tab', async ({
  page,
  context,
}) => {
  await launchSandbox(page);
  await openProjectMenu(page);
  const other = await context.newPage();
  await other.goto('/');
  await openTutorial(other);
  await askOtherTab(other);
  await expect(waitingPanel(other).getByRole('alert')).toContainText(
    'an open dialog',
  );
  await page.bringToFront();
  await expect(page.getByRole('menu')).toBeVisible();
  await expect(endNotice(page)).toBeHidden();
  await page.keyboard.press('Escape');
  // The menu counts as open until it has faded out and left the page.
  await expect(page.locator('.MuiPopover-root')).toHaveCount(0);
  await other.bringToFront();
  await askOtherTab(other);
  await expect(endNotice(page)).toContainText('moved to another tab');
});

test('a notice leaves room for the frame in a low window', async ({
  page,
  context,
}) => {
  // A window of 1280 by 1024 pixels has this size when it is zoomed to 400%.
  await page.setViewportSize({ width: 320, height: 256 });
  await launchSandbox(page);
  const other = await context.newPage();
  await other.goto('/assets/plugins.json');
  await other.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        navigator.locks
          .request('rapidcmi5:browser-store', { steal: true }, () => {
            resolve();
            // The lock is held until this page closes.
            return new Promise(() => undefined);
          })
          // A refused request fails the setup. A later loss changes nothing.
          .catch(reject);
      }),
  );
  await page.bringToFront();
  await expect(endNotice(page)).toBeVisible();
  for (const name of ['Copy text', 'Download text']) {
    const button = endNotice(page).getByRole('button', { name });
    await button.scrollIntoViewIfNeeded();
    await expect(button).toBeInViewport({ ratio: 1 });
  }
  await expect(
    page.getByRole('button', { name: /^Project menu, / }),
  ).toBeInViewport({ ratio: 1 });
  // Half of the window is left for the header and the editor.
  const editor = page.getByRole('region', { name: 'Editor' });
  const { y, height } = (await editor.boundingBox()) ?? { y: 0, height: 0 };
  expect(height).toBeGreaterThan(40);
  expect(y + height).toBeLessThanOrEqual(256);
  await toRecentProjects(page);
  await expect(tutorialButton(page)).toBeVisible();
});

test('the project menu opens above the Block Library', async ({ page }) => {
  await launchSandbox(page);
  await page.getByRole('button', { name: 'Block Library' }).click();
  await expect(
    page.getByRole('heading', { name: 'Block Library' }),
  ).toBeInViewport();
  // The library now covers the middle of the menu.
  await page.setViewportSize({ width: 480, height: 640 });
  await page.getByRole('button', { name: /^Project menu, / }).click();
  const settings = page.getByRole('menuitem', { name: 'Project settings' });
  await settings.click({ timeout: 5_000 });
  await expect(
    page.getByRole('dialog').getByText('Project Settings', { exact: true }),
  ).toBeVisible();
});

test('a phone reaches every tool from the project menu by keyboard', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await launchSandbox(page);
  await expect(
    page.getByRole('toolbar', { name: 'Workspace tools' }),
  ).toBeHidden();
  const menuButton = page.getByRole('button', { name: /^Project menu, / });
  await menuButton.press('Enter');
  const files = page.getByRole('menuitemcheckbox', { name: 'Project Files' });
  await files.press('Enter');
  await expect(panelTitle(page, 'Project Files')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Hide side panel' }),
  ).toBeInViewport({ ratio: 1 });
  await page.getByRole('button', { name: 'Hide side panel' }).press('Enter');
  await expect(panelTitle(page, 'Project Files')).toBeHidden();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test('a file chosen in the raised panel is not left under it', async ({
  page,
}) => {
  await openCourse(page, [text]);
  // At this width the rail is gone, and the panel lies on top of the editor.
  await page.setViewportSize({ width: 800, height: 800 });
  const showFiles = async () => {
    await openProjectMenu(page);
    await page.getByRole('menuitemcheckbox', { name: 'Project Files' }).click();
    await expect(panelTitle(page, 'Project Files')).toBeVisible();
  };
  const tree = page.getByRole('tree', { name: 'directory tree' });
  const file = tree.getByText('slide-1.md', { exact: true });
  const editor = page.getByRole('region', { name: 'Editor' });

  await showFiles();
  await tree.getByText('first', { exact: true }).click();
  await tree.getByText('introduction', { exact: true }).click();
  // A folder opens in the tree, so the panel stays.
  await expect(panelTitle(page, 'Project Files')).toBeVisible();
  await file.click();
  await expect(panelTitle(page, 'Project Files')).toBeHidden();
  await expect(editor).toBeFocused();
  await expect(editor.getByText('slide-1.md', { exact: true })).toBeVisible();

  // Choosing the file that is already open uncovers it too.
  await showFiles();
  await file.click();
  await expect(panelTitle(page, 'Project Files')).toBeHidden();
  await expect(editor).toBeFocused();
});

test('the skip link passes the controls of the header', async ({ page }) => {
  const skip = page.getByRole('link', { name: 'Skip to main content' });
  const inHeader = page.locator('header :focus');
  /** Goes back with the keyboard, past the few controls between here and the link. */
  const reachLink = async () => {
    const isReached = () =>
      skip.evaluate((link) => link === document.activeElement);
    for (let step = 0; step < 20 && !(await isReached()); step += 1)
      await page.keyboard.press('Shift+Tab');
    await expect(skip).toBeFocused();
  };
  await page.goto('/');
  await expect(tutorialButton(page)).toBeVisible();
  const address = page.url();
  // The start screen opens with the focus on its heading, after the link.
  await expect(
    page.getByRole('heading', { name: 'Recent projects', level: 1 }),
  ).toBeFocused();
  await reachLink();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expect(inHeader).toHaveCount(0);
  await expect(page.locator('main :focus')).toHaveCount(1);
  expect(page.url()).toBe(address);

  await openTutorial(page);
  await expect(saveButton(page)).toBeVisible({ timeout: 30_000 });
  await page
    .getByRole('button', { name: 'Recent projects', exact: true })
    .focus();
  await reachLink();
  await page.keyboard.press('Enter');
  const editor = page.getByRole('region', { name: 'Editor' });
  await expect(editor).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(editor.locator(':focus')).toHaveCount(1);
  await expect(inHeader).toHaveCount(0);
});
