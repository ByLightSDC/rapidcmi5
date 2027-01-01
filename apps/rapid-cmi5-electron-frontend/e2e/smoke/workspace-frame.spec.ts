import {
  courseButton,
  expandFileFolder,
  chooseMoreTool,
  chooseInsert,
  openCourseList,
  courseInFolder,
  exportCourseFromHeader,
  chooseInProjectMenu,
  enableDeveloperTools,
  openProjectMenu,
  openSettingsItem,
  openSample,
  showTool,
  toolButton,
  toRecentProjects,
  tutorialButton,
} from '../screens';
import { expect, Page, test } from './support/test';
import {
  createFirstCourse,
  submitCourse,
  launchEmptyProject,
  openProject,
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
  writeFiles,
} from './support/slides';

// The frame around an open project: what its controls do with unsaved text,
// what stays in reach in a small window, and where Settings lead.

const text = 'First text';
const typed = ' and more';

const question = (page: Page) =>
  page.getByRole('dialog').filter({ hasText: 'Save your changes?' });
const panelTitle = (page: Page, name: string) =>
  page.getByRole('heading', { name, exact: true });

async function launchSandbox(page: Page, address = '/') {
  await page.goto(address);
  await openSample(page);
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
  'Source Control in the course menu': {
    leave: async (page: Page) => {
      if (!(await toolButton(page, 'git').isVisible()))
        await enableDeveloperTools(page);
      await page.setViewportSize({ width: 800, height: 850 });
      await openProjectMenu(page);
      await page
        .getByRole('menuitemcheckbox', { name: 'Source Control' })
        .click();
      await page.setViewportSize({ width: 1366, height: 850 });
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
  const leaving = arrived === tutorialButton;
  test(`${exit} ${leaving ? 'asks about an unsaved slide' : 'saves an unsaved slide'} and stays on failure`, async ({
    page,
  }) => {
    const answer = async (name: string) => {
      const dialog = question(page);
      await expect(dialog).toBeVisible();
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

    if (leaving) {
      await leave(page);
      await expect(question(page)).toContainText(
        "Your latest changes to First aren't saved yet.",
      );
      await answer('Cancel');
      await expect(question(page)).toBeHidden();
      await stayed();
    }
    await refuseNextWrite(page);
    await leave(page);
    if (leaving) await answer('Save');
    const failure = page.getByRole('dialog');
    await expect(failure.getByText(/refused access/)).toBeVisible();
    await failure
      .getByRole('button', { name: leaving ? 'Cancel' : 'Close', exact: true })
      .click();
    await expect(failure).toBeHidden();
    await stayed();

    await leave(page);
    if (leaving) await answer('Save');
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
    .getByRole('button', { name: "Don't save", exact: true })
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
  await chooseMoreTool(page, 'Edit Markdown');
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
  await expect(page).toHaveTitle('RapidCMI5 tutorial · RapidCMI5');
  await expect(courseButton(page)).toBeVisible();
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
  await expect(page).toHaveTitle('Recent projects · RapidCMI5');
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
  await openSample(page);
  await expect(saveButton(page)).toBeVisible({ timeout: 30_000 });
  await expect(
    page.getByRole('button', { name: /^Use .* theme$/ }),
  ).toBeHidden();
  await showTool(page, 'files');
  await expect(panelTitle(page, 'Project Files')).toBeVisible();
  await chooseInProjectMenu(page, 'Close project');
  await expect(tutorialButton(page)).toBeVisible();
});

test('an open course menu keeps the project in its tab', async ({
  page,
  context,
}) => {
  await launchSandbox(page);
  await openProjectMenu(page);
  const other = await context.newPage();
  await other.goto('/');
  await openSample(other);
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
  await expect(courseButton(page)).toBeInViewport({ ratio: 1 });
  // Half of the window is left for the header and the editor.
  const editor = page.getByRole('region', { name: 'Editor' });
  const { y, height } = (await editor.boundingBox()) ?? { y: 0, height: 0 };
  expect(height).toBeGreaterThan(40);
  expect(y + height).toBeLessThanOrEqual(256);
  await toRecentProjects(page);
  await expect(tutorialButton(page)).toBeVisible();
});

test('the course menu opens above the Block Library', async ({ page }) => {
  await launchSandbox(page);
  await chooseInsert(page, 'Block Library');
  await expect(
    page.getByRole('heading', { name: 'Block Library' }),
  ).toBeInViewport();
  // The library now covers the middle of the menu.
  await page.setViewportSize({ width: 480, height: 640 });
  await courseButton(page).click();
  const settings = page.getByRole('menuitem', { name: 'Project settings' });
  await settings.click({ timeout: 5_000 });
  await expect(
    page.getByRole('dialog').getByText('Project Settings', { exact: true }),
  ).toBeVisible();
});

test('a phone reaches every tool from the course menu by keyboard', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await launchSandbox(page);
  await expect(
    page.getByRole('toolbar', { name: 'Workspace tools' }),
  ).toBeHidden();
  const menuButton = courseButton(page);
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
  await expandFileFolder(tree.getByText('first', { exact: true }));
  await expandFileFolder(tree.getByText('introduction', { exact: true }));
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

  await openSample(page);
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

test('the slide tools fit above the outline and keep overflow actions reachable beside a dock', async ({
  page,
}) => {
  await launchSandbox(page);
  const tools = page.getByRole('toolbar', { name: 'Slide tools' });
  const header = page.locator('header').filter({ has: saveButton(page) });
  const lists = tools.getByRole('button', { name: 'Bulleted List' });
  // The desktop dock takes 30 percent by default and up to 55 percent of a 1280 wide window.
  for (const width of [1440, 1024, 896, 576]) {
    await page.setViewportSize({ width, height: 900 });
    for (const region of [header, tools]) {
      await expect
        .poll(() =>
          region.evaluate((node) => node.scrollWidth - node.clientWidth),
        )
        .toBe(0);
    }
    if (width >= 896) {
      await expect(saveButton(page)).toHaveText('Save');
      await expect(header.getByRole('button', { name: 'Preview' })).toHaveText(
        'Preview',
      );
    }
    if (width >= 1024) {
      await expect(lists).toBeVisible();
      const row = await tools.boundingBox();
      const outline = await page
        .getByRole('heading', { name: 'Course outline' })
        .boundingBox();
      expect(row?.x).toBe(0);
      expect(row?.width).toBe(width);
      expect((row?.y ?? 0) + (row?.height ?? 0)).toBeLessThanOrEqual(
        outline?.y ?? 0,
      );
    }
  }
  await expect(lists).toBeHidden();
  await tools
    .getByRole('button', { name: 'More formatting and Markdown' })
    .click();
  const more = page.getByRole('dialog', { name: 'More slide tools' });
  for (const name of [
    'Bulleted List',
    'Numbered List',
    'Bold',
    'Add Slide',
    'Delete Slide',
    'Edit Markdown',
  ]) {
    await expect(more.getByRole('button', { name, exact: true })).toBeVisible();
  }
  await page.keyboard.press('Escape');
  await expect(
    tools.getByRole('button', { name: 'More formatting and Markdown' }),
  ).toBeFocused();
});

test('Settings groups the course controls and keeps all three theme cards together', async ({
  page,
}) => {
  await launchSandbox(page);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true });
  await expect(
    settings.getByText('Current course', { exact: true }),
  ).toBeVisible();
  await expect(settings).toHaveCSS('width', '884px');
  await expect(settings).toHaveCSS('height', '642px');
  await settings.getByRole('button', { name: 'Course details' }).click();
  await expect(
    settings.getByRole('button', { name: 'Rename course' }),
  ).toBeVisible();
  await settings.getByRole('button', { name: 'Lab connections' }).click();
  await expect(
    settings.getByRole('heading', { name: /Find the delay/ }),
  ).toBeVisible();
  await expect(
    settings.getByRole('button', { name: 'Edit on slide' }),
  ).toBeVisible();
  await settings
    .getByRole('button', { name: 'Appearance', exact: true })
    .click();
  await page.setViewportSize({ width: 390, height: 760 });
  const cards = settings.getByRole('radiogroup').locator('label');
  await expect(cards).toHaveCount(3);
  expect(
    await cards.evaluateAll(
      (labels) =>
        new Set(labels.map((label) => label.getBoundingClientRect().top)).size,
    ),
  ).toBe(1);
  await page.setViewportSize({ width: 1024, height: 900 });
  await settings
    .getByRole('button', { name: 'Player appearance', exact: true })
    .first()
    .click();
  await expect(
    settings.getByRole('group', { name: 'Content Width' }),
  ).toBeVisible();
  await settings.getByRole('button', { name: 'Done' }).click();
  await expect(settings).toBeHidden();
});

test('Export stays in the course when saving fails', async ({ page }) => {
  await openCourse(page, [text]);
  await typeAfter(page, text, typed);
  await page.keyboard.press('ArrowLeft');
  await refuseNextWrite(page);
  await exportCourseFromHeader(page);
  const dialog = page.getByRole('dialog');
  await expect(dialog).toHaveAccessibleName("Couldn't save the course");
  await expect(dialog).toContainText(
    /Slide 1.*first\/introduction\/slide-1\.md.*refused access/,
  );
  await expect(page.getByText('Export Course', { exact: true })).toBeHidden();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(richText(page)).toHaveText(text + typed);
  await expect(saveButton(page)).toBeEnabled();
  await richText(page).focus();
  await page.keyboard.type('!');
  await expect(richText(page)).toHaveText(text + ' and mor!e');
  expect(await readProjectFile(page, slidePath(1))).toBe(text);
});

test('a cancelled switch and a failed save keep the course and its text', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 850 });
  await createFirstCourse(page);
  await submitCourse(page, 'Second', 'second');
  await expect(courseButton(page)).toHaveAccessibleDescription('second');
  await richText(page).click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(typed);
  await expect(saveButton(page)).toBeEnabled();
  for (const fail of [false, true]) {
    await openCourseList(page);
    await courseInFolder(page, 'first').click();
    const dialog = question(page);
    if (fail) {
      await refuseNextWrite(page);
      await dialog.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(dialog.getByText(/refused access/)).toBeVisible();
    }
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(courseButton(page)).toHaveAccessibleDescription('second');
    await expect(richText(page)).toContainText(typed);
    await expect(saveButton(page)).toBeEnabled();
  }
});

test('a phone can start the first course and delete the whole project', async ({
  page,
}) => {
  await launchEmptyProject(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await openProject(page);
  await expect(courseButton(page)).toHaveText('local-project');
  await openProjectMenu(page);
  await page.getByRole('menuitemcheckbox', { name: 'Course outline' }).click();
  await expect(
    page.getByRole('button', { name: 'New course', exact: true }),
  ).toBeVisible();
  await submitCourse(page, 'Second', 'second');
  await expect(courseButton(page)).toHaveAccessibleDescription('second');
  await openProjectMenu(page);
  await page.getByRole('menuitemcheckbox', { name: 'Course outline' }).click();
  await expect(page.getByTestId('create-lesson')).toBeInViewport({ ratio: 1 });
  await page.getByRole('button', { name: 'Hide side panel' }).click();
  await chooseInProjectMenu(page, 'Delete project…');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('local-project');
  await expect(dialog).toContainText('all courses');
  await expect(dialog).toContainText('commit and push');
  await dialog.getByRole('textbox').fill('local-project');
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(tutorialButton(page)).toBeVisible();
  expect(await readProjectFile(page, 'second/RC5.yaml')).toBeNull();
});

test('a single broken course can be retried from the title after repair', async ({
  page,
}) => {
  await createFirstCourse(page);
  const path = 'first/RC5.yaml';
  const manifest = await readProjectFile(page, path);
  if (!manifest) throw new Error('Missing course file');
  await writeFiles(page, { [path]: 'blocks: [' });
  await openProject(page);
  await expect(page.getByText(/could not be read/).first()).toContainText(
    'choose Retry',
  );
  await expect(courseButton(page)).toHaveText('first');
  await openProjectMenu(page);
  await expect(
    page.getByRole('menuitem', { name: 'Rename course' }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('menuitem', { name: 'Delete course…' }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('menuitem', { name: 'Switch course' }),
  ).toHaveCount(0);
  await writeFiles(page, { [path]: manifest });
  await page.getByRole('menuitem', { name: 'Retry' }).click();
  await expect(courseButton(page)).toHaveAccessibleDescription('first');
  await expect(richText(page)).toContainText('Slide');
});

test('the course menu opens the outline over the slide at the first choice', async ({
  page,
}) => {
  await createFirstCourse(page);
  await page.setViewportSize({ width: 600, height: 900 });
  const choose = async (name: string) => {
    await openProjectMenu(page);
    await page.getByRole('menuitemcheckbox', { name }).click();
  };
  for (const tool of ['Changes', 'Project Files']) {
    await choose(tool);
    await expect(panelTitle(page, tool)).toBeVisible();
    await page.keyboard.press('Escape');
    await choose('Course outline');
    await expect(richText(page)).toBeAttached();
    // The slide takes the focus a moment after it has opened.
    await page.waitForTimeout(500);
    await expect(page.getByTestId('course-tree')).toBeVisible();
  }
});

test('the sample project is deleted by the name that the author sees', async ({
  page,
}) => {
  await launchSandbox(page);
  await chooseInProjectMenu(page, 'Delete project…');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('RapidCMI5 tutorial?');
  await expect(dialog).not.toContainText('sandbox');
  await dialog.getByRole('textbox').fill('sandbox');
  const remove = dialog.getByRole('button', { name: 'Delete', exact: true });
  await expect(remove).toBeDisabled();
  await dialog.getByRole('textbox').fill('RapidCMI5 tutorial');
  await remove.click();
  await expect(dialog).toBeHidden();
  await expect(tutorialButton(page)).toBeVisible();
});
