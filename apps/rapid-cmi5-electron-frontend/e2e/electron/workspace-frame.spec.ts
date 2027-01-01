import {
  courseButton,
  createProject,
  enableDeveloperTools,
  openSettingsSection,
  newProjectButton,
  openSettingsItem,
  recentProject,
  showTool,
  toolButton,
  toRecentProjects,
} from '../screens';
import { firstEditor } from '../../../rapid-cmi5-electron/e2e/first-editor';
import {
  ElectronApplication,
  expect,
  Page,
  test as base,
} from '@playwright/test';
import {
  createRepo,
  electronTestArgs,
  electronTestEnv,
  observeUnload,
} from '../e2e-utils.';

// What only the desktop app has around an open project: the terminal, the path
// of the project, and the settings of the computer. The main process answers
// here with made up values, so no shell starts and no file of the app changes.

const test = base.extend<{ app: ElectronApplication; page: Page }>({
  app: async ({ playwright }, use) => {
    const app = await playwright._electron.launch({
      args: [
        `--user-data-dir=${test.info().outputPath('profile')}`,
        ...electronTestArgs(),
      ],
      env: electronTestEnv(),
    });
    await use(app);
    await app.close();
  },
  page: async ({ app }, use) => {
    const page = await firstEditor(app);
    await expect(newProjectButton(page)).toBeVisible({
      timeout: 60_000,
    });
    await use(page);
  },
});

const newProject = (page: Page) =>
  createRepo(page, 'desk-project', 'main', 'test', 'test@example.com');

test('one terminal session lasts while the author moves through the project', async ({
  app,
  page,
}) => {
  const starts = await app.evaluateHandle(({ ipcMain }) => {
    const sessions: string[] = [];
    ipcMain.removeHandler('terminal:start');
    ipcMain.handle('terminal:start', ({ sender }) => {
      const sessionId = `session-${sessions.length + 1}`;
      sessions.push(sessionId);
      setTimeout(
        () =>
          sender.send('terminal:data', {
            sessionId,
            stream: 'stdout',
            data: 'Still running',
          }),
        500,
      );
      return { sessionId };
    });
    ipcMain.removeHandler('terminal:resize');
    ipcMain.handle('terminal:resize', () => undefined);
    return sessions;
  });
  const output = page.locator('.xterm-screen');
  await enableDeveloperTools(page);
  await page.getByRole('button', { name: 'Terminal' }).click();
  await expect(output).toContainText('Still running');
  // A development build starts a second session at once and ends the first.
  const started = await starts.jsonValue();
  const settings = await openSettingsSection(page, 'Developer tools');
  await settings.getByRole('switch', { name: 'Developer tools' }).click();
  await expect(settings).toContainText('keeps their sessions running');
  await settings.getByRole('button', { name: 'Apply settings' }).click();
  await expect(output).toBeHidden();
  await expect(page.getByRole('button', { name: 'Terminal' })).toBeHidden();
  await enableDeveloperTools(page);
  await page.getByRole('button', { name: 'Terminal' }).click();
  await expect(output).toContainText('Still running');

  await newProject(page);
  await expect(output).toContainText('Still running');
  for (const tool of ['files', 'git', 'design'] as const) {
    await showTool(page, tool);
    await expect(toolButton(page, tool)).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(output).toContainText('Still running');
  }
  await toRecentProjects(page);
  await expect(recentProject(page, 'desk-project')).toBeVisible();
  await expect(output).toContainText('Still running');
  expect(await starts.jsonValue()).toEqual(started);
});

test('the project says that it is on this computer, and in which folder', async ({
  page,
}) => {
  await newProject(page);
  await page.getByRole('button', { name: /^On this computer/ }).click();
  const popover = page.getByRole('dialog');
  await expect(popover).toContainText(/localFileSystem.desk-project/);
  // The popover tells where the project is. It knows nothing of unsaved text.
  await expect(popover).not.toContainText(/saved/i);
});

test('cfg.json can be opened again after a failed read, and keeps its change', async ({
  app,
  page,
}) => {
  await app.evaluate(({ ipcMain }) => {
    let content = JSON.stringify({
      colour: 'plain',
      locations: [{ name: 'default', url: '*', config: {} }],
    });
    let reads = 0;
    ipcMain.removeHandler('fs:readPlayerConfig');
    ipcMain.handle('fs:readPlayerConfig', () => {
      reads += 1;
      if (reads === 1) throw new Error('The file is busy');
      return JSON.parse(content);
    });
    ipcMain.removeHandler('fs:writePlayerConfig');
    ipcMain.handle('fs:writePlayerConfig', (_event, _call, text: string) => {
      content = text;
    });
  });
  await openSettingsItem(page, 'Edit cfg.json');
  const settings = page.getByTestId('settings-dialog');
  await expect(settings.getByRole('alert')).toContainText(
    'cfg.json could not be read',
  );
  const edit = settings.getByRole('button', { name: 'Edit cfg.json' });
  await expect(edit).toBeFocused();

  await edit.press('Enter');
  const text = page.getByRole('dialog').getByRole('textbox', { name: /JSON/ });
  await expect(text).toHaveValue(/plain/);
  await text.fill((await text.inputValue()).replace('plain', 'bright'));
  const answer = (name: string) =>
    page.getByRole('dialog').getByRole('button', { name, exact: true }).click();
  await answer('Save');
  await answer('Cancel');
  await expect(text).toBeHidden();
  await openSettingsItem(page, 'Edit cfg.json');
  await expect(text).toHaveValue(/bright/);
});

async function stubPrograms(app: ElectronApplication) {
  // AI Tools starts an assistant, which this case does not need.
  await app.evaluate(({ ipcMain }) => {
    for (const agent of ['claude', 'codex']) {
      ipcMain.removeHandler(`${agent}:start`);
      ipcMain.handle(`${agent}:start`, () => ({ sessionId: 'none' }));
      for (const call of ['input', 'resize', 'stop']) {
        ipcMain.removeHandler(`${agent}:${call}`);
        ipcMain.handle(`${agent}:${call}`, () => undefined);
      }
    }
  });
}

test('a project stays editable after returning to Recent Projects with AI Tools open', async ({
  app,
  page,
}) => {
  await stubPrograms(app);
  await newProject(page);
  await enableDeveloperTools(page);
  await page.getByRole('button', { name: 'AI Tools', exact: true }).click();
  await expect(page.locator('.xterm textarea')).toBeFocused();
  await toRecentProjects(page);
  await expect(recentProject(page, 'desk-project')).toBeVisible();
  await recentProject(page, 'desk-project').click({ timeout: 6000 });
  await expect(page.getByRole('dialog', { name: 'AI Tools' })).toBeHidden();
  const slide = page
    .getByRole('textbox', { name: 'editable markdown' })
    .first();
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBoxSync = () => 1;
  });
  observeUnload(app);
  await slide.click();
  await page.keyboard.type('Harbor');
  await expect(slide).toContainText('Harbor');
});

test('the outline fits long names with and without AI Tools', async ({
  app,
  page,
}) => {
  await stubPrograms(app);
  const lesson = 'Choosing a safe route into the harbor on a foggy morning';
  await createProject(page, {
    name: 'harbor',
    course: 'Practical navigation for the coastal passage',
    lesson,
  });
  const tree = page.getByTestId('course-tree');
  await expect(tree.getByText(lesson, { exact: true })).toBeVisible();
  const add = courseButton(page);
  for (const tools of [false, true]) {
    if (tools) {
      await enableDeveloperTools(page);
      await page.getByRole('button', { name: 'AI Tools', exact: true }).click();
      await expect(page.locator('.xterm textarea')).toBeFocused();
    }
    for (const width of tools ? [1280, 1024] : [1024, 1280]) {
      await app.evaluate(
        ({ BrowserWindow }, w) =>
          BrowserWindow.getAllWindows()[0].setSize(w, 850),
        width,
      );
      await expect.poll(() => page.evaluate(() => innerWidth)).toBe(width);
      if (tools && width === 1024) {
        await expect(
          page.getByRole('separator', { name: 'Resize side panel' }),
        ).toBeHidden();
        await showTool(page, 'design');
      }
      await expect(add).toBeVisible();
      for (const control of [add, page.getByTestId('create-lesson'), tree]) {
        await expect
          .poll(
            () =>
              control.evaluate((element) => {
                const overflow: number[] = [];
                for (
                  let node: Element | null = element;
                  node;
                  node = node.parentElement
                ) {
                  if (node.scrollWidth > node.clientWidth + 1)
                    overflow.push(node.scrollWidth - node.clientWidth);
                }
                return overflow;
              }),
            { timeout: 2500 },
          )
          .toEqual([]);
      }
      await expect(add).toBeInViewport({ ratio: 1 });
    }
  }
});

test('the course outline stays when AI Tools opens in the default window', async ({
  app,
  page,
}) => {
  await stubPrograms(app);
  // The app opens its window at this size.
  const width = await app.evaluate(
    ({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds().width,
  );
  expect(width).toBe(1280);
  await newProject(page);
  const outline = page.getByRole('heading', {
    name: 'Course outline',
    exact: true,
  });
  await expect(outline).toBeVisible();
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBoxSync = () => 1;
  });
  observeUnload(app);
  const slide = page
    .getByRole('textbox', { name: 'editable markdown' })
    .first();
  await enableDeveloperTools(page);
  await slide.click();
  await page.keyboard.press('End');
  await page.keyboard.type(' harbor');
  await page.keyboard.press('Control+Shift+ArrowLeft');
  await page.getByRole('button', { name: 'AI Tools', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'AI Tools', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  // The side panel stands beside the editor only while its handle is there.
  await expect(
    page.getByRole('separator', { name: 'Resize side panel' }),
  ).toBeVisible();
  await expect(outline).toBeVisible();
  const terminal = page.locator('.xterm textarea');
  await expect(terminal).toBeFocused();
  const zoom = (factor: number) =>
    app.evaluate(
      ({ BrowserWindow }, value) =>
        BrowserWindow.getAllWindows()[0].webContents.setZoomFactor(value),
      factor,
    );
  const sheet = page.getByRole('dialog', { name: 'AI Tools' });
  await zoom(2);
  await expect(sheet).toBeVisible();
  await expect(
    sheet.getByRole('button', { name: 'Hide AI Tools', exact: true }),
  ).toBeInViewport();
  await page.keyboard.press('Escape');
  await expect(sheet).toBeVisible();
  await zoom(1);
  await expect(sheet).toBeHidden();
  await expect(terminal).toBeFocused();
  await page
    .getByRole('button', { name: 'Hide AI Tools', exact: true })
    .click();
  await expect(slide).toBeFocused();
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe(
    'harbor',
  );
});

for (const [item, action] of [
  ['TLS Certificates', 'Close'],
  ['Clear Data', 'Cancel'],
] as const) {
  test(`${item} opens from Settings and gives the focus back`, async ({
    page,
  }) => {
    await openSettingsItem(page, item);
    await expect(page.getByTestId('settings-dialog')).toBeHidden();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: action, exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(
      page.getByRole('button', { name: 'Settings', exact: true }),
    ).toBeFocused();
  });
}
