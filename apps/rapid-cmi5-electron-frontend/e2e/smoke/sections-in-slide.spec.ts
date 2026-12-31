import { lessonPreview, chooseMoreTool } from '../screens';
import { expect, Page, test } from './support/test';
import { readProjectFile } from './support/project';
import {
  openCourse,
  richText,
  save,
  saveButton,
  slidePath,
} from './support/slides';

const section = (title: string, body: string) =>
  `:::accordionContent{title="${title}"}\n${body}\n:::`;
const step = (title: string, body: string) =>
  `:::stepContent{title="${title}"}\n${body}\n:::`;
const accordion = (...sections: string[]) =>
  `::::accordion\n${sections.join('\n\n')}\n::::`;
const steps = (...sections: string[]) =>
  `::::steps\n${sections.join('\n\n')}\n::::`;
const slide = (content: string) => `Intro\n\n${content}\n\nOutro`;

const visit = section('Visit', 'Lake');
const stay = section('Stay', 'Hill');
const eat = section('Eat', 'Bread');
const threeSections = accordion(visit, stay, eat);
const threeSteps = steps(
  step('Visit', 'Lake'),
  step('Stay', 'Hill'),
  step('Eat', 'Bread'),
);

const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true });
/** The buttons of an open section of an accordion. */
const tools = (page: Page, title: string) =>
  page.getByRole('group', { name: `${title} section`, exact: true });
const tool = (page: Page, title: string, name: string) =>
  tools(page, title).getByRole('button', { name, exact: true });
async function sectionCommand(page: Page, title: string, name: string) {
  await tool(page, title, 'More section actions').click();
  return page.getByRole('menuitem', { name, exact: true });
}
const headers = (page: Page) =>
  richText(page).locator('button[aria-expanded]:not([aria-haspopup])');
const openHeaders = (page: Page) =>
  richText(page).locator('button[aria-expanded="true"]:not([aria-haspopup])');
const heading = (page: Page) =>
  richText(page).getByRole('heading', { level: 3 });
const openStep = (page: Page) =>
  richText(page).locator('[aria-current="step"]');
const undoRemoval = (page: Page) =>
  page
    .getByRole('status')
    .filter({ hasText: 'Section removed' })
    .getByRole('button');

/** Opens a course with one slide that an earlier session left. */
async function open(page: Page, text: string) {
  await openCourse(page, ['Ready']);
  await chooseMoreTool(page, 'Edit Markdown');
  await page.locator('.cm-content').first().fill(text);
  await button(page, 'Back to editor').click();
  await expect(richText(page)).toContainText('Outro');
}

/** Saves the slide and returns its file. */
async function saved(page: Page) {
  // The editor sees an edit only after a short delay.
  await expect(saveButton(page)).toBeEnabled();
  await save(page);
  return readProjectFile(page, slidePath(1));
}

/** Fills in the window that names a section. */
async function typeName(page: Page, noun: string, name: string) {
  await expect(
    page.getByRole('textbox', { name: `Name of the ${noun}` }),
  ).toBeFocused();
  await page.keyboard.type(name);
  await page.keyboard.press('Enter');
}

/** Puts the caret in the text of the slide, which then listens to every key. */
const goToIntro = (page: Page) =>
  richText(page).getByText('Intro', { exact: true }).click();

async function typeIn(page: Page, field: string, text: string) {
  // The field that holds all steps has the name of the open one as well.
  const body = page.getByRole('textbox', { name: field, exact: true }).last();
  await body.locator('p').last().click();
  await page.keyboard.press('End');
  await page.keyboard.type(text);
  await expect(body).toContainText(text);
}

test('the keyboard changes the sections of an accordion', async ({ page }) => {
  await open(page, slide(threeSections));
  await goToIntro(page);
  // Enter closes the first section and opens the next two.
  for (const title of ['Visit', 'Stay', 'Eat']) {
    await button(page, title).focus();
    await page.keyboard.press('Enter');
  }
  await expect(openHeaders(page)).toHaveText(['Stay', 'Eat']);
  await tool(page, 'Stay', 'Rename section').focus();
  await page.keyboard.press('Enter');
  await typeName(page, 'section', 'Rest');
  await expect(tool(page, 'Rest', 'Rename section')).toBeFocused();

  await (await sectionCommand(page, 'Rest', 'Move section down')).focus();
  await page.keyboard.press('Enter');
  await expect(headers(page)).toHaveText(['Visit', 'Eat', 'Rest']);
  // The menu stays reachable at the end of the list.
  await expect(tool(page, 'Rest', 'More section actions')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('menuitem', { name: 'Move section down', exact: true }),
  ).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(openHeaders(page)).toHaveText(['Eat', 'Rest']);

  await tool(page, 'Eat', 'Remove section').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(tools(page, 'Visit')).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Space');
  await expect(headers(page)).toHaveText(['Visit', 'Rest']);
  await expect(openHeaders(page)).toHaveText(['Visit', 'Rest']);
  expect(await saved(page)).toBe(
    slide(accordion(visit, section('Rest', 'Hill'))),
  );
});

test('a double click changes one section of an accordion', async ({ page }) => {
  await open(page, slide(threeSections));
  for (const title of ['Stay', 'Eat']) {
    await button(page, title).click();
  }
  // The next section is under the pointer after the first click.
  await (await sectionCommand(page, 'Visit', 'Move section down')).dblclick();
  await expect(tool(page, 'Visit', 'More section actions')).toBeFocused();
  await expect(headers(page)).toHaveText(['Stay', 'Visit', 'Eat']);
  await tool(page, 'Stay', 'Remove section').dblclick();
  await expect(tools(page, 'Visit')).toBeFocused();
  await expect(openHeaders(page)).toHaveText(['Visit', 'Eat']);
  expect(await saved(page)).toBe(slide(accordion(visit, eat)));
});

for (const [place, before, after] of [
  ['a grid', '::::::gridContainer\n:::::grid{size="6"}', ':::::\n::::::'],
  ['a callout', ':::::tip{title="Port"}', ':::::'],
]) {
  test(`sections inside ${place} change and take text afterwards`, async ({
    page,
  }) => {
    const inside = (content: string) =>
      slide(`${before}\n${content}\n${after}`);
    await open(page, inside(threeSections));
    await button(page, 'Stay').click();
    await button(page, 'Eat').click();
    await typeIn(page, 'Stay content', ' top');
    await (await sectionCommand(page, 'Stay', 'Move section up')).click();
    await expect(tool(page, 'Stay', 'More section actions')).toBeFocused();
    await tool(page, 'Eat', 'Remove section').click();
    await undoRemoval(page).click();
    await expect(tools(page, 'Eat')).toBeFocused();
    await typeIn(page, 'Eat content', ' roll');
    await (await sectionCommand(page, 'Eat', 'Add section after')).click();
    await typeName(page, 'section', 'Swim');
    await typeIn(page, 'Swim content', '!');
    expect(await saved(page)).toBe(
      inside(
        accordion(
          section('Stay', 'Hill top'),
          visit,
          section('Eat', 'Bread roll'),
          section('Swim', 'New Accordion Content!'),
        ),
      ),
    );
  });
}

test('the keyboard changes steps, and their numbers follow', async ({
  page,
}) => {
  await open(page, slide(threeSteps));
  await goToIntro(page);
  await expect(page.getByText('Step 1 of 3', { exact: true })).toBeVisible();
  await button(page, 'Step 2').focus();
  await page.keyboard.press('Enter');
  await expect(heading(page)).toHaveText('Stay');
  await page.getByTestId('next-step').focus();
  await page.keyboard.press('Enter');
  await expect(heading(page)).toHaveText('Eat');
  await page.getByTestId('previous-step').focus();
  await page.keyboard.press('Enter');
  await expect(heading(page)).toHaveText('Stay');
  await typeIn(page, 'Stay step content', ' top');

  await button(page, 'Guided steps settings').click();
  await page
    .getByRole('menuitem', { name: 'Move step up', exact: true })
    .focus();
  await page.keyboard.press('Enter');
  await expect(openStep(page)).toHaveText('1');
  await expect(heading(page)).toHaveText('Stay');
  await expect(button(page, 'Rename step')).toBeFocused();
  await button(page, 'Step 2').click();
  await expect(heading(page)).toHaveText('Visit');
  await button(page, 'Remove step').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(heading(page)).toHaveText('Stay');
  await expect(heading(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(button(page, 'Step 3')).toHaveCount(0);
  expect(await saved(page)).toBe(
    slide(steps(step('Stay', 'Hill top'), step('Eat', 'Bread'))),
  );
});

test('Undo of the slide brings back a removed section and what was open', async ({
  page,
}) => {
  await open(page, slide(`${threeSections}\n\n${threeSteps}`));
  await button(page, 'Stay').click();
  await tool(page, 'Stay', 'Remove section').click();
  await expect(headers(page)).toHaveCount(2);
  await button(page, 'Step 3').click();
  await button(page, 'Remove step').click();
  await expect(button(page, 'Step 3')).toHaveCount(0);
  await goToIntro(page);
  await expect(async () => {
    await page.keyboard.press('ControlOrMeta+z');
    await expect(headers(page)).toHaveCount(3, { timeout: 500 });
  }).toPass({ intervals: [100] });
  await expect(openHeaders(page)).toHaveText(['Visit', 'Stay']);
  await expect(heading(page)).toHaveText('Eat');
  await expect(openStep(page)).toHaveText('3');
});

test('the preview opens several sections and has no buttons', async ({
  page,
}) => {
  await open(page, slide(`${threeSections}\n\n${threeSteps}`));
  await expect(openHeaders(page)).toHaveText(['Visit']);
  await expect(tool(page, 'Stay', 'Remove section')).toBeVisible();
  await button(page, 'Preview').click();
  await expect(lessonPreview(page).getByRole('main')).toBeVisible();
  await expect(button(page, 'Visit')).toHaveAttribute('aria-expanded', 'false');
  await button(page, 'Visit').click();
  await button(page, 'Eat').click();
  await expect(
    lessonPreview(page).getByText('Bread', { exact: true }).first(),
  ).toBeVisible();
  await expect(
    lessonPreview(page)
      .getByRole('main')
      .locator('button[aria-expanded="true"]:not([aria-haspopup])'),
  ).toHaveText(['Visit', 'Eat']);
  for (const name of ['Rename section', 'Rename step']) {
    await expect(button(page, name)).toHaveCount(0);
  }
});

test('the buttons stay in reach on a narrow screen', async ({ page }) => {
  await open(page, slide(`${threeSections}\n\n${threeSteps}`));
  await page.setViewportSize({ width: 390, height: 844 });
  await button(page, 'Visit').click();
  await button(page, 'Stay').click();
  // The alignment buttons appear beside them while the section has the focus.
  await page.getByRole('textbox', { name: 'Stay content' }).click();
  for (const noun of ['section', 'step']) {
    if (noun === 'step') {
      await button(page, 'Step 2').click();
      await expect(openStep(page)).toHaveText('2');
    }
    for (const name of [
      `Rename ${noun}`,
      noun === 'section' ? 'More section actions' : 'Guided steps settings',
      `Add ${noun}`,
      `Remove ${noun}`,
    ]) {
      const command =
        name === 'Remove section'
          ? tool(page, 'Stay', name)
          : button(page, name);
      await command.scrollIntoViewIfNeeded();
      await expect(command).toBeInViewport({ ratio: 1 });
      // A trial click fails when something else covers the button.
      await command.click({ trial: true });
    }
    await button(
      page,
      noun === 'section' ? 'More section actions' : 'Guided steps settings',
    ).click();
    for (const direction of ['up', 'down']) {
      const action = page.getByRole('menuitem', {
        name: `Move ${noun} ${direction}`,
        exact: true,
      });
      await expect(action).toBeInViewport({ ratio: 1 });
      await action.click({ trial: true });
    }
    await page.keyboard.press('Escape');
  }
});
