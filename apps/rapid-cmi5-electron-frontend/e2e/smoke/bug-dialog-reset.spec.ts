import { expect, Page, test } from './support/test';
import {
  chooseMoreTool,
  newProjectField,
  openTutorial,
  openSettingsSection,
  pressCreate,
  showAdvanced,
  showTool,
  startNewProject,
} from '../screens';

/** Enters the address and leaves its field, which is when a name is offered. */
async function enterAddress(page: Page, address: string) {
  await page.goto('/');
  await startNewProject(page);
  await showAdvanced(page);
  const name = newProjectField(page, 'name');
  await expect(name).toHaveValue('');
  const url = newProjectField(page, 'remoteUrl');
  await url.fill(address);
  await url.press('Tab');
  return { name, url };
}

test('a repository URL supplies a project name', async ({ page }) => {
  const { name } = await enterAddress(
    page,
    'https://example.com/group/atlas.git',
  );
  await expect(name).toHaveValue('atlas');
});

test('an invalid repository URL leaves the project name empty', async ({
  page,
}) => {
  const { name, url } = await enterAddress(page, 'invalid address/atlas.git');
  await pressCreate(page);
  await expect(url).toHaveAttribute('aria-invalid', 'true');
  await expect(name).toBeFocused();
  await expect(name).toHaveValue('');
});

async function typeDuringImport(page: Page, refresh: 'before' | 'during') {
  await page.goto('/');
  await openTutorial(page);
  // The save button replaces its spinner once Git has loaded the project.
  await expect(
    page.getByRole('button', { name: 'Save Files', exact: true }),
  ).toBeVisible({ timeout: 30_000 });
  await showTool(page, 'files');
  const tree = page.getByRole('tree');
  const folder = tree.getByText('sandbox', { exact: true });
  // Files are imported in order. Reading the next file means the first tree refresh has finished.
  const release = await folder.evaluateHandle((element) => {
    const transfer = new DataTransfer();
    const first = new File(['notes'], 'notes.txt');
    const second = new File(['index'], 'index.txt');
    let resume: () => void;
    let finishSecond: () => void;
    const waiting = new Promise<void>((resolve) => {
      finishSecond = resolve;
    });
    const ready = new Promise<void>((resolve) => {
      resume = resolve;
    });
    first.arrayBuffer = async () => {
      await ready;
      return Blob.prototype.arrayBuffer.call(first);
    };
    second.arrayBuffer = async () => {
      document.documentElement.dataset.nextFile = 'true';
      await waiting;
      return Blob.prototype.arrayBuffer.call(second);
    };
    transfer.items.add(first);
    transfer.items.add(second);
    element.dispatchEvent(
      new DragEvent('drop', { bubbles: true, dataTransfer: transfer }),
    );
    return (next: boolean) => (next ? finishSecond() : resume());
  });
  const finish = async () => {
    await release.evaluate((resume) => resume(false));
    await expect(page.locator('html')).toHaveAttribute(
      'data-next-file',
      'true',
    );
  };
  if (refresh === 'before') await finish();
  await showTool(page, 'design');
  await page.getByTestId('create-lesson').click();
  const name = page.getByTestId('field-auName');
  await name.fill('N Hill');
  await name.press('Home');
  await name.press('ArrowRight');
  await expect(name).toHaveValue('N Hill');
  if (refresh === 'during') await finish();
  await expect(name).toBeFocused();
  await page.keyboard.type('ew');
  const value = await name.inputValue();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await showTool(page, 'files');
  // The current course folder is already open while the second file waits.
  const notes = tree.getByText('notes.txt', { exact: true });
  const index = tree.getByText('index.txt', { exact: true });
  await expect(notes).toBeVisible();
  await expect(index).toHaveCount(0);
  await release.evaluate((resume) => resume(true));
  await release.dispose();
  await expect(index).toBeVisible();
  await expect(notes).toBeVisible();
  return value;
}

test('a lesson name can be edited after a file import', async ({ page }) => {
  expect(await typeDuringImport(page, 'before')).toBe('New Hill');
});

test('a lesson name can be edited through a file import', async ({ page }) => {
  expect(await typeDuringImport(page, 'during')).toBe('New Hill');
});

/** Opens a slide with a class scenario. */
async function openScenario(page: Page) {
  await page.goto('/');
  await openTutorial(page);
  await expect(
    page.getByRole('button', { name: 'Save Files', exact: true }),
  ).toBeVisible({ timeout: 30_000 });
  await chooseMoreTool(page, 'Edit Markdown');
  await page
    .locator('.cm-content')
    .first()
    .fill(
      'Intro\n\n:::scenario\n```json\n{"uuid":"123e4567-e89b-42d3-a456-426614174000","name":"Range","moveOnCriteria":"completed","promptClass":true,"defaultClassId":"class-a","rc5id":"lab"}\n```\n:::\n',
    );
  await page
    .getByRole('button', { name: 'Back to editor', exact: true })
    .click();
  await expect(page.getByTestId('field-defaultClassId')).toHaveValue('class-a');
}

/** Opens a slide with a class scenario and pauses the page's timers. */
async function openClassScenario(page: Page) {
  await page.clock.install();
  await openScenario(page);
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 5_000);
}

/** Reads the scenario from the Markdown of the slide. */
async function readScenario(page: Page) {
  await chooseMoreTool(page, 'Edit Markdown');
  const source = page.locator('.cm-content').first().locator('.cm-line');
  await expect(source.first()).toHaveText('Intro');
  const lines = await source.allTextContents();
  const block = lines.slice(lines.indexOf('```json') + 1, lines.indexOf('```'));
  expect(lines).toContain(':::scenario');
  return JSON.parse(block.join('\n'));
}

/** Goes back to a class deployment and reads what the slide then holds. */
async function readAsClass(page: Page) {
  await page.getByRole('button', { name: 'Select Class Deployment' }).click();
  await expect(page.getByTestId('field-defaultClassId')).toHaveValue('');

  await page.clock.runFor(1_500);
  await page.clock.resume();
  return readScenario(page);
}

const withoutClass = {
  uuid: '123e4567-e89b-42d3-a456-426614174000',
  name: 'Range',
  moveOnCriteria: 'completed',
  promptClass: true,
  rc5id: 'lab',
};

test('a class that a team exercise removed stays removed', async ({ page }) => {
  await openClassScenario(page);
  await page.getByRole('button', { name: 'Select Team Exercise' }).click();
  await expect(page.getByTestId('field-defaultClassId')).toBeHidden();
  // The timers are paused, so only leaving the form can save the change.
  await page.getByTestId('field-name').click();
  await page
    .getByRole('textbox', { name: 'editable markdown' })
    .getByText('Intro', { exact: true })
    .click();
  expect(await readAsClass(page)).toEqual(withoutClass);
});

test('a class stays removed when a letter is typed during the save', async ({
  page,
}) => {
  await openClassScenario(page);
  // The letter follows the form's save timer in the same task, so that it
  // always arrives after the save and before the form is drawn again.
  await page.evaluate(() => {
    const wait = window.setTimeout;
    const autoSaveDelay = 500;
    const waitAndType = (run: () => void, delay?: number) =>
      wait(() => {
        run();
        if (delay !== autoSaveDelay) return;
        Object.assign(window, { setTimeout: wait });
        document.execCommand('insertText', false, '2');
      }, delay);
    Object.assign(window, { setTimeout: waitAndType });
  });
  await page.getByRole('button', { name: 'Select Team Exercise' }).click();
  const name = page.getByTestId('field-name');
  await name.click();
  await name.press('End');
  await page.clock.runFor(1_500);
  await expect(name).toHaveValue('Range2');
  expect(await readAsClass(page)).toEqual({ ...withoutClass, name: 'Range2' });
});

test('every letter typed right after a save is kept', async ({ page }) => {
  await openScenario(page);
  // The browser may handle a key between any two tasks of the page, so each
  // save gets its letter one task later than the save before it.
  const letters = 'abcdefgh';
  for (const [tasks, letter] of [...letters].entries()) {
    await page.evaluate(
      ([letter, tasks]) => {
        const wait = window.setTimeout;
        const autoSaveDelay = 500;
        const { port1, port2 } = new MessageChannel();
        let left = tasks;
        port1.onmessage = () => {
          if (left-- > 0) return port2.postMessage(null);
          document.execCommand('insertText', false, letter);
          document.documentElement.dataset.typed = letter;
        };
        const waitAndType = (run: () => void, delay?: number) =>
          wait(() => {
            if (delay !== autoSaveDelay) return run();
            Object.assign(window, { setTimeout: wait });
            // The field has the focus before the save, however slow the page is.
            const field = document.querySelector<HTMLInputElement>(
              '[data-testid="field-name"]',
            );
            field?.focus();
            field?.setSelectionRange(field.value.length, field.value.length);
            run();
            port2.postMessage(null);
          }, delay);
        Object.assign(window, { setTimeout: waitAndType });
      },
      [letter, tasks] as const,
    );
    // Each change of the type gives the form the data that was just saved.
    const type = tasks % 2 ? 'Class Deployment' : 'Team Exercise';
    await page.getByRole('button', { name: `Select ${type}` }).click();
    await expect(page.locator('html')).toHaveAttribute('data-typed', letter);
  }
  // Leaving the form for the Markdown saves the last letter.
  await expect(page.getByTestId('field-name')).toHaveValue(`Range${letters}`);
  expect((await readScenario(page)).name).toBe(`Range${letters}`);
});

test('Lab connections opens the slide with its unsaved class setting intact', async ({
  page,
}) => {
  await openScenario(page);
  const field = page.getByTestId('field-defaultClassId');
  await field.fill('class-b');
  await expect(
    page
      .getByRole('group', { name: 'Deployment type' })
      .getByRole('button', { name: 'Class Deployment' }),
  ).toHaveAttribute('aria-pressed', 'true', { timeout: 3000 });
  const settings = await openSettingsSection(page, 'Lab connections');
  await expect(settings.getByText('Range', { exact: true })).toBeVisible();
  await settings.getByRole('button', { name: 'Edit on slide' }).click();
  await expect(settings).toBeHidden();
  await expect(field).toHaveValue('class-b');
});
