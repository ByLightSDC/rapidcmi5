import { expect, Page, test } from './support/test';
import {
  cloneProject,
  createProject,
  folderButton,
  newProjectButton,
  newProjectField,
  startNewProject,
  openSample,
  projectMessage,
  recentProject,
  recentProjects,
  toRecentProjects,
  tutorialButton,
} from '../screens';
import {
  courseDirectory,
  createFirstCourse,
  readProjectFile,
} from './support/project';

const project = 'local-project';

/** Keeps the next question about the folder waiting until it is let go. */
async function holdFolder(page: Page) {
  const held = await page.evaluateHandle(() => {
    const query = FileSystemHandle.prototype.queryPermission;
    let release: () => void = () => undefined;
    const released = new Promise<void>((resolve) => (release = resolve));
    FileSystemHandle.prototype.queryPermission = async function (options) {
      await released;
      return query.call(this, options);
    };
    return () => release();
  });
  return () => held.evaluate((release) => release());
}

/** The keys of the projects that the browser has in its list now. */
const listedProjects = (page: Page) =>
  page.evaluate(async () => {
    const open = indexedDB.open('keyval-store');
    await new Promise((resolve) => (open.onsuccess = resolve));
    const keys = open.result
      .transaction('keyval')
      .objectStore('keyval')
      .getAllKeys();
    await new Promise((resolve) => (keys.onsuccess = resolve));
    open.result.close();
    return keys.result.map(String).filter((key) => key.startsWith('courses/'));
  });

test('New project focuses the name and offers the course name next', async ({
  page,
}) => {
  await page.goto('/');
  await startNewProject(page);
  const name = newProjectField(page, 'name');
  await expect(name).toBeFocused();
  await name.press('Tab');
  await expect(newProjectField(page, 'course')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(newProjectButton(page)).toBeFocused();
});

test('a second project waits while the first one opens', async ({ page }) => {
  await createFirstCourse(page);
  await page.goto('/');
  await expect(recentProject(page, project)).toBeVisible();
  const release = await holdFolder(page);
  await recentProject(page, project).click();
  const wait = page.getByRole('dialog', { name: 'Opening local-project…' });
  await expect(wait).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(wait).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(wait).toBeFocused();
  await expect(tutorialButton(page)).toHaveCount(0);
  await release();
  await expect(courseDirectory(page)).toHaveAccessibleDescription('first');
  await expect(
    page.getByRole('textbox', { name: 'editable markdown' }).first(),
  ).toBeFocused();
});

test('removing a project from the list leaves its folder', async ({ page }) => {
  await createFirstCourse(page);
  await toRecentProjects(page);
  await page
    .getByRole('button', { name: `Project options for ${project}` })
    .click();
  await page.getByRole('menuitem', { name: 'Remove from list' }).click();
  await expect(recentProject(page, project)).toBeHidden();
  await page.reload();
  await expect(tutorialButton(page)).toBeVisible();
  await expect(recentProject(page, project)).toBeHidden();
  expect(await readProjectFile(page, 'first/RC5.yaml')).toContain('First');
});

test('a browser that cannot choose a folder still opens the tutorial', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Reflect.deleteProperty(window, 'showDirectoryPicker');
  });
  await page.goto('/');
  await expect(
    recentProjects(page).getByText('Needs Chrome or Edge on a computer'),
  ).toBeVisible();
  await expect(folderButton(page)).toBeDisabled();
  await expect(newProjectButton(page)).toBeDisabled();
  await expect(recentProjects(page)).toContainText(
    'Network foundations and Getting started',
  );
  await expect(recentProjects(page)).toContainText(
    '2 courses · 4 lessons · 7 slides',
  );
  await openSample(page);
  await expect(courseDirectory(page)).toHaveValue('Network foundations');
});

test('the tutorial says in plain sight what deletes it', async ({ page }) => {
  await page.goto('/');
  const warning = recentProjects(page).getByText(
    'Clearing site data deletes it.',
  );
  await expect(warning).toBeVisible();
  await expect(tutorialButton(page)).toHaveAccessibleDescription(
    /Kept only in this browser.*Clearing site data deletes it\./,
  );
});

test('a project stays listed while another tab has a folder open', async ({
  page,
  context,
}) => {
  await createFirstCourse(page);
  const other = await context.newPage();
  await other.goto('/');
  const remove = async () => {
    await other
      .getByRole('button', { name: `Project options for ${project}` })
      .click();
    // A folder that works is not replaced.
    await expect(
      other.getByRole('menuitem', { name: /^Locate folder/ }),
    ).toHaveCount(0);
    await other.getByRole('menuitem', { name: 'Remove from list' }).click();
  };
  await remove();
  await expect(
    projectMessage(other, /Close that tab, then remove this project\.$/),
  ).toBeVisible();
  await expect(recentProject(other, project)).toBeVisible();

  await page.close();
  await remove();
  await expect(recentProject(other, project)).toBeHidden();
});

test('a row opens nothing after another tab chose another folder for it', async ({
  page,
  context,
}) => {
  await createFirstCourse(page);
  await page.goto('/');
  await expect(recentProject(page, project)).toBeVisible();

  // The folder is moved away, and another project has the same name elsewhere.
  await page.evaluate(async (name) => {
    const root = await navigator.storage.getDirectory();
    const elsewhere = await root.getDirectoryHandle('elsewhere', {
      create: true,
    });
    const other = await elsewhere.getDirectoryHandle(name, { create: true });
    const git = await other.getDirectoryHandle('.rapid-git', { create: true });
    for (const [file, text] of [
      ['HEAD', 'ref: refs/heads/main\n'],
      ['config', '[core]\n\trepositoryformatversion = 0\n'],
    ]) {
      const handle = await git.getFileHandle(file, { create: true });
      const writer = await handle.createWritable();
      await writer.write(text);
      await writer.close();
    }
    await root.removeEntry(name, { recursive: true });
  }, project);
  await recentProject(page, project).click();
  await expect(projectMessage(page, /^Not found/)).toBeVisible();
  const [moved] = await listedProjects(page);
  expect(moved).toBeDefined();

  const other = await context.newPage();
  await other.addInitScript((name) => {
    Object.defineProperty(window, 'showDirectoryPicker', {
      value: async () => {
        const root = await navigator.storage.getDirectory();
        const elsewhere = await root.getDirectoryHandle('elsewhere');
        return elsewhere.getDirectoryHandle(name);
      },
    });
  }, project);
  await other.goto('/');
  await recentProject(other, project).click();
  await other
    .getByRole('button', { name: `Locate folder… for ${project}` })
    .click();
  await other.getByRole('button', { name: 'Use this folder' }).click();
  await expect(recentProjects(other)).toBeHidden();
  // The project is shown first and takes its place in the list after that. A
  // tab that closes in between leaves the old row, which is then still right.
  await expect.poll(() => listedProjects(page)).not.toContain(moved);
  await other.close();
  // The browser gives the lock of a closed tab back a moment later.
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const { held = [] } = await navigator.locks.query();
        return held.filter(({ name }) => name?.includes('picked-folders'));
      }),
    )
    .toEqual([]);

  await page
    .getByRole('button', { name: `Try again to open ${project}` })
    .click();
  await expect(
    projectMessage(page, /This project is no longer in the list\./),
  ).toBeVisible();
  await page.reload();
  await recentProject(page, project).click();
  await expect(recentProjects(page)).toBeHidden();
});

test('the start screen has one main landmark, a title and the focus on it', async ({
  page,
}) => {
  await page.goto('/?nav_disabled=true');
  await expect(tutorialButton(page)).toBeVisible();
  await expect(page).toHaveTitle('Recent projects · RapidCMI5');
  await expect(page.getByRole('main')).toHaveCount(1);
  await expect(
    page.getByRole('heading', { name: 'Recent projects', level: 1 }),
  ).toBeFocused();
});

test('the help says what the browser and desktop copies of a project share', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'About Open folder' }).click();
  const open = page.getByRole('region', { name: 'Help for Open folder' });
  for (const fact of [
    'copies its Git history, staging state and configuration into .rapid-git once',
    'browser and desktop Git history and settings are independent',
    'Use push and pull to share commits through your remote',
    'Back up the entire folder, including hidden files',
    'Only rename when no .git folder exists',
    'Hooks and submodules are not supported in the browser',
  ])
    await expect(open).toContainText(fact);
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(open).toBeHidden();

  await page.getByRole('button', { name: 'About Clone' }).click();
  const clone = page.getByRole('region', { name: 'Help for Clone' });
  for (const fact of [
    'In the browser, you then choose the folder to save it in',
    'The desktop app saves it in your RapidCMI5 folder',
  ])
    await expect(clone).toContainText(fact);
});

test('every button of the start screen fits a narrow window', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/');
  await expect(tutorialButton(page)).toBeVisible();
  for (const button of await recentProjects(page).getByRole('button').all())
    await expect(button).toBeInViewport({ ratio: 1 });
});

test('a failed diagram download leaves the tutorial open and explains how to recover', async ({
  page,
}) => {
  await page.goto('/');
  await expect(tutorialButton(page)).toBeVisible();
  await page.route('**/*mermaid*.js', (route) =>
    route.abort('internetdisconnected'),
  );
  await openSample(page);
  await expect(courseDirectory(page)).toHaveValue('Network foundations');
  await expect(page.getByRole('dialog', { name: /Opening/ })).toHaveCount(0);
  const recovery =
    'This diagram could not be loaded. Save your changes, then reload the page.';
  await expect(
    page.locator('[data-mermaid-status="error"]').first(),
  ).toHaveText(recovery);
  await page.getByRole('button', { name: 'Edit diagram' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Edit diagram' });
  await expect(dialog.getByRole('alert')).toHaveText(recovery);
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.unroute('**/*mermaid*.js');
  await page.reload();
  await openSample(page);
  await expect(
    page.locator('[data-mermaid-status="rendered"]').first(),
  ).toBeVisible();
});

for (const action of ['Creating', 'Cloning']) {
  test(`${action} keeps the progress dialog visible until the picker is cancelled`, async ({
    page,
  }) => {
    await page.goto('/');
    await page.clock.install();
    const cancel = await page.evaluateHandle(() => {
      let close: () => void = () => undefined;
      window.showDirectoryPicker = () =>
        new Promise((_, reject) => {
          close = () => reject(new DOMException('Cancelled', 'AbortError'));
        });
      return () => close();
    });
    const name = 'harbor';
    if (action === 'Creating')
      await createProject(page, { name, course: 'Harbor Safety' });
    else
      await cloneProject(page, {
        url: 'https://git.example.org/team/harbor.git',
        name,
      });
    const status = page
      .getByRole('dialog')
      .getByRole('status')
      .filter({ hasText: action });
    for (const elapsed of [300, 7700]) {
      await page.clock.fastForward(elapsed);
      await expect(status).toBeVisible();
      await expect(status).toBeFocused();
      await expect(page.getByText(/Still working/)).toHaveCount(0);
    }
    await cancel.evaluate((close) => close());
    await expect(status).toHaveCount(0);
    await expect(
      page
        .getByRole('dialog')
        .getByRole('button', { name: 'Cancel', exact: true }),
    ).toBeEnabled();
  });
}
