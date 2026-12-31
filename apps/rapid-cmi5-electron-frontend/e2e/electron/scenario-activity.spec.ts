import { clickGrip } from '../smoke/support/properties';
import { chooseMoreTool, chooseInsert, newProjectButton } from '../screens';
import {
  test,
  expect,
  _electron as electron,
  Locator,
  Page,
  ElectronApplication,
} from '@playwright/test';
import {
  createRepo,
  closeTestApp,
  electronTestArgs,
  electronTestEnv,
  selectFirstTreeNodeInDesigner,
} from '../e2e-utils.';

/**
 * Unified Scenario activity form (CCUI-3063)
 *
 * One SCENARIO entry in the Block Library. The form offers three deployment
 * types; each maps onto markdown that already exists:
 *   One person and Class use :::scenario with promptClass false and true respectively.
 *   Team uses :::consoles.
 *
 * Only one scenario is allowed per lesson (Basic Auth and SSO can't be mixed),
 * so SCENARIO is disabled while the lesson has one of either kind.
 */

const REPO_NAME = 'e2e-scenario-repo';

// MiniForm autosave debounce is 500ms
const AUTOSAVE_SETTLE_MS = 1000;

let electronApp: ElectronApplication;

test.describe.configure({ mode: 'serial' });

async function getElectronWindow(): Promise<Page> {
  electronApp = await electron.launch({
    args: electronTestArgs(),
    env: electronTestEnv(),
  });

  await electronApp.evaluate(async ({ session }) => {
    await session.defaultSession.clearStorageData();
  });

  const window = await electronApp.firstWindow();
  await expect(newProjectButton(window)).toBeVisible({ timeout: 30000 });
  return window;
}

async function closeElectronWindow(): Promise<void> {
  if (electronApp) {
    await closeTestApp(electronApp);
  }
}

/** New repo, first slide open in the visual editor, cursor in the slide */
async function openSlideInEditor(window: Page): Promise<void> {
  await createRepo(window, REPO_NAME, 'main', 'test', 'test@gmai.com');
  await selectFirstTreeNodeInDesigner(window);

  // block insertion needs a collapsed cursor in the slide
  const content = window.locator('[contenteditable="true"]').first();
  await expect(content).toBeVisible();
  await content.click();
  await content.press('Control+End');
}

/** Open the Block Library and return its entry for a scenario */
async function getInsertScenarioButton(window: Page): Promise<Locator> {
  const drawer = window.locator('#block-library');
  if (!(await drawer.isVisible())) {
    await chooseInsert(window, 'Block Library');
  }
  await expect(drawer).toBeVisible();

  const scenarioButton = drawer.getByTestId('insert-activity-scenario');
  await expect(scenarioButton).toBeVisible();
  return scenarioButton;
}

/** The scenario activity form on the current slide */
function getScenarioForm(window: Page): Locator {
  return window
    .getByTestId('form')
    .filter({ has: window.getByTestId('scenario-type-individual') });
}

async function showSettings(window: Page) {
  const settings = getScenarioForm(window).getByRole('button', {
    name: 'Lab settings',
  });
  if ((await settings.getAttribute('aria-expanded')) === 'false')
    await settings.click();
}

async function selectScenarioType(
  window: Page,
  type: 'individual' | 'class' | 'team',
): Promise<void> {
  await window.getByTestId(`scenario-type-${type}`).click();
  await expect(window.getByTestId(`scenario-type-${type}`)).toHaveAttribute(
    'data-selected',
    'true',
  );
  await window.waitForTimeout(AUTOSAVE_SETTLE_MS);
}

/**
 * The Block Library stays open until it is closed, and it covers controls on
 * the right of the slide, such as Edit Markdown and the activity's delete button.
 */
async function closeBlockLibrary(window: Page): Promise<void> {
  const drawer = window.locator('#block-library');
  if (await drawer.isVisible()) {
    await window.getByRole('button', { name: 'Close Block Library' }).click();
    await expect(drawer).toBeHidden();
  }
}

/** Switch to markdown source, read it, and switch back to the visual editor */
async function readSlideMarkdown(window: Page): Promise<string> {
  await closeBlockLibrary(window);
  await chooseMoreTool(window, 'Edit Markdown');
  const source = window.locator('.cm-content').first();
  await expect(source).toBeVisible();
  const markdown = await source.innerText();
  await window.getByRole('button', { name: 'Back to editor' }).click();
  await expect(source).toBeHidden();
  return markdown;
}

test.describe('Scenario activity form', () => {
  test('Block Library offers a single Scenario entry', async () => {
    const window = await getElectronWindow();

    try {
      await openSlideInEditor(window);
      const scenarioButton = await getInsertScenarioButton(window);

      await expect(scenarioButton).toBeEnabled();
      // Authors choose Team inside the lab form.
      await expect(
        window
          .locator('#block-library')
          .getByTestId('insert-activity-consoles'),
      ).toHaveCount(0);
    } finally {
      await closeElectronWindow();
    }
  });

  test('New scenario starts on the type chooser and saves each type', async () => {
    const window = await getElectronWindow();

    try {
      await openSlideInEditor(window);
      await (await getInsertScenarioButton(window)).click();

      // 1. Three panels, nothing selected, no settings section yet
      for (const type of ['individual', 'class', 'team']) {
        const card = window.getByTestId(`scenario-type-${type}`);
        await expect(card).toBeVisible();
        await expect(card).toHaveAttribute('data-selected', 'false');
      }
      await expect(
        window.getByRole('heading', { name: /settings$/i }),
      ).toHaveCount(0);

      await selectScenarioType(window, 'team');
      await showSettings(window);
      await expect(
        window.getByRole('heading', { name: 'Team settings' }),
      ).toBeVisible();
      let markdown = await readSlideMarkdown(window);
      expect(markdown).toContain(':::consoles');
      expect(markdown).not.toContain(':::scenario');
      expect(markdown).not.toContain('promptClass');

      // round trip: the reloaded form re-derives Team from the markdown
      await expect(window.getByTestId('scenario-type-team')).toHaveAttribute(
        'data-selected',
        'true',
      );

      await selectScenarioType(window, 'class');
      await showSettings(window);
      await expect(
        window.getByRole('heading', { name: 'Class settings' }),
      ).toBeVisible();
      await expect(
        getScenarioForm(window).getByRole('textbox', { name: /Class ID/ }),
      ).toBeVisible();
      markdown = await readSlideMarkdown(window);
      expect(markdown).toContain(':::scenario');
      expect(markdown).not.toContain(':::consoles');
      expect(markdown).toMatch(/"promptClass":\s*true/);
      await expect(window.getByTestId('scenario-type-class')).toHaveAttribute(
        'data-selected',
        'true',
      );

      await selectScenarioType(window, 'individual');
      await showSettings(window);
      await expect(
        window.getByRole('heading', { name: 'One person settings' }),
      ).toBeVisible();
      await expect(
        getScenarioForm(window).getByRole('textbox', { name: /Class ID/ }),
      ).toHaveCount(0);
      markdown = await readSlideMarkdown(window);
      expect(markdown).toContain(':::scenario');
      expect(markdown).toMatch(/"promptClass":\s*false/);
      expect(markdown).not.toContain('defaultClassId');
      await expect(
        window.getByTestId('scenario-type-individual'),
      ).toHaveAttribute('data-selected', 'true');
    } finally {
      await closeElectronWindow();
    }
  });

  test('Scenario entry is disabled while the lesson has a scenario', async () => {
    const window = await getElectronWindow();

    try {
      await openSlideInEditor(window);
      let scenarioButton = await getInsertScenarioButton(window);
      await expect(scenarioButton).toBeEnabled();

      await scenarioButton.click();
      await selectScenarioType(window, 'individual');

      // Individual / Class block a second scenario
      scenarioButton = await getInsertScenarioButton(window);
      await expect(scenarioButton).toBeDisabled();
      await expect(scenarioButton).toContainText(
        'This lesson already has a scenario',
      );

      // switching to Team (SSO) keeps it blocked
      await selectScenarioType(window, 'team');
      await expect(await getInsertScenarioButton(window)).toBeDisabled();

      // deleting the activity frees the slot
      await closeBlockLibrary(window);
      await showSettings(window);
      await getScenarioForm(window).hover();
      await clickGrip(
        window,
        window.getByRole('button', { name: 'Consoles block actions' }),
      );
      await window.getByRole('menuitem', { name: 'Delete block' }).click();
      await expect(window.getByTestId('scenario-type-team')).toHaveCount(0);
      await expect(await getInsertScenarioButton(window)).toBeEnabled();
    } finally {
      await closeElectronWindow();
    }
  });
});
