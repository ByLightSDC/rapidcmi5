import { waitForCourseSave, chooseMoreTool } from '../screens';
import { chooseBlockWidth } from './support/properties';

import { expect, Page, test } from './support/test';
import { openProject, readProjectFile } from './support/project';
import { block, field, openBlock, openSettings, stored } from './support/quiz';
import {
  openCourse,
  richText,
  save,
  saveButton,
  slidePath,
  typeAfter,
  writeFiles,
} from './support/slides';

const question = (text: string) => ({
  title: text,
  question: text,
  type: 'freeResponse',
  typeAttributes: { correctAnswer: 'yes', grading: 'any', note: 'kept' },
});
// The quiz has settings that the form does not show.
const quiz = {
  cmi5QuizId: 'lakes',
  extra: { keep: 'me' },
  title: 'Lakes',
  passingScore: 80,
  completionRequired: 'passed',
  moveOnCriteria: 'passed',
  questions: [question('Is it deep?')],
  rc5id: 'fixed',
};
const undo = (page: Page) => page.keyboard.press('ControlOrMeta+z');
const redo = (page: Page) => page.keyboard.press('ControlOrMeta+Shift+z');

/** Types over a field and waits for the form to save it in the slide. */
async function edit(page: Page, name: string, value: string) {
  const before = await stored(page);
  await field(page, name).fill(value);
  await expect.poll(() => stored(page)).not.toEqual(before);
}

async function savedBlock(page: Page) {
  await save(page);
  const text = (await readProjectFile(page, slidePath(1))) ?? '';
  const [raw, json] =
    /^:::\w.*\n```json\n([\s\S]*?)\n```\n:::$/m.exec(text) ?? [];
  return { raw, content: JSON.parse(json) };
}

for (const name of ['quiz', 'ctf']) {
  test(`an undone ${name} title does not return with the next edit`, async ({
    page,
  }) => {
    await openBlock(page, block(name, quiz));
    await openSettings(page);
    await edit(page, 'title', 'Rivers');
    await richText(page).getByText('Intro', { exact: true }).click();
    await undo(page);
    await expect(field(page, 'title')).toHaveValue('Lakes');
    await redo(page);
    await expect(field(page, 'title')).toHaveValue('Rivers');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(field(page, 'title')).toHaveValue('Lakes');

    await edit(page, 'passingScore', '70');
    // The saved text is the same as when only the score was ever edited.
    expect((await savedBlock(page)).raw).toBe(
      block(name, {
        ...quiz,
        passingScore: 70,
        questions: [{ ...quiz.questions[0], cmi5QuestionId: 'lakes_q1' }],
      }),
    );
  });
}

for (const [action, act] of [
  ['opened', async (page: Page) => field(page, 'title').click()],
  [
    'given a score out of range and undone',
    async (page: Page) => {
      await field(page, 'passingScore').fill('101');
      // The form saves by itself in this time.
      await page.waitForTimeout(1_000);
      await undo(page);
      await expect(field(page, 'passingScore')).toHaveValue('80');
    },
  ],
] as const) {
  test(`a quiz saved as a paragraph keeps its text when ${action}`, async ({
    page,
  }) => {
    const { rc5id, ...content } = quiz;
    // The editor escapes the first bracket of such a paragraph.
    const text = `:::quiz{#q1}\n${JSON.stringify({
      ...content,
      questions: [{ ...quiz.questions[0], cmi5QuestionId: 'my-own-id' }],
    }).replace('[', '\\[')}\n:::`;
    await openBlock(page, text);
    await openSettings(page);
    await expect(field(page, 'title')).toHaveValue('Lakes');
    await act(page);
    await typeAfter(page, 'Intro', '!');
    await save(page);
    expect(await readProjectFile(page, slidePath(1))).toBe(
      `Intro!\n\n${text}\n\nOutro`,
    );
  });
}

for (const name of ['quiz', 'ctf']) {
  test(`a refused ${name} score stays when Undo takes back the width`, async ({
    page,
  }) => {
    await openBlock(page, block(name, quiz));
    await openSettings(page);
    const score = field(page, 'passingScore');
    const message = page.getByText('There is a maximum value of 100');
    const narrow = richText(page).locator('[data-block-override="true"]');
    await score.press('End');
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Backspace');
    await page.keyboard.type('101');
    await expect(score).toHaveValue('101');
    await expect(message).toBeVisible();
    // The form saves by itself in this time.
    await page.waitForTimeout(1_000);

    await chooseBlockWidth(page, page, 'S');
    await expect(narrow).not.toHaveCount(0);
    await expect(score).toHaveValue('101');

    await richText(page).getByText('Intro', { exact: true }).click();
    await undo(page);
    await expect(narrow).toHaveCount(0);
    // A form that takes the content again would do so in this time.
    await page.waitForTimeout(500);
    await expect(score).toHaveValue('101');
    await expect(message).toBeVisible();

    await undo(page);
    await expect(score).toHaveValue('80');
    await expect(message).toBeHidden();
  });
}

test('Undo right after typing takes back only the typed text', async ({
  page,
}) => {
  await openBlock(page, block('quiz', quiz));
  await openSettings(page);
  await edit(page, 'title', 'Rivers');
  await field(page, 'title').press('End');
  await page.keyboard.type(' and seas');
  await undo(page);
  await expect(field(page, 'title')).toHaveValue('Rivers');
  await expect(field(page, 'title')).toBeFocused();
  expect((await stored(page)).title).toBe('Rivers');

  await undo(page);
  await expect(field(page, 'title')).toHaveValue('Lakes');
  await redo(page);
  await redo(page);
  await expect(field(page, 'title')).toHaveValue('Rivers and seas');
  expect((await savedBlock(page)).content.title).toBe('Rivers and seas');
});

for (const way of ['Save Files', 'a switch to Markdown'] as const) {
  test(`an undone title stays away when ${way} follows the next edit at once`, async ({
    page,
  }) => {
    await openBlock(page, block('quiz', quiz));
    await openSettings(page);
    // Save Files turns on a moment after the first edit of the slide.
    await typeAfter(page, 'Intro', '!');
    await expect(saveButton(page)).toBeEnabled();
    // No timer of the form runs, so only the save or the switch can write.
    await page.clock.install();
    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 60_000);
    const leave = async () => {
      if (way === 'Save Files') {
        await saveButton(page).click();
        await page.clock.resume();
        const dialog = page.getByRole('dialog');
        await waitForCourseSave(page);
        await expect(dialog).toBeHidden();
        return (await readProjectFile(page, slidePath(1))) ?? '';
      }
      await chooseMoreTool(page, 'Edit Markdown');
      await page.clock.resume();
      return page.locator('.cm-content').innerText();
    };
    await field(page, 'title').press('End');
    await page.keyboard.type(' and seas');
    await undo(page);
    await expect(field(page, 'title')).toHaveValue('Lakes');
    await field(page, 'passingScore').fill('70');
    const text = await leave();
    expect(text).toContain('"passingScore": 70');
    expect(text).toContain('"title": "Lakes"');
    expect(text).not.toContain('and seas');
  });
}

test('typing after Undo at once keeps every letter', async ({ page }) => {
  await openBlock(page, block('quiz', quiz));
  await openSettings(page);
  await field(page, 'title').press('End');
  await page.keyboard.type(' X');
  await undo(page);
  await expect(field(page, 'title')).toHaveValue('Lakes');
  await page.keyboard.press('End');
  await page.keyboard.type(' and more');
  await expect(field(page, 'title')).toHaveValue('Lakes and more');
  expect((await savedBlock(page)).content.title).toBe('Lakes and more');
});

test('the questions follow Undo with the cursor in one of them', async ({
  page,
}) => {
  await openBlock(
    page,
    block('quiz', {
      ...quiz,
      questions: [question('Is it deep?'), question('Is it cold?')],
    }),
  );
  const text = field(page, 'questions[0].question');
  await edit(page, 'questions[0].question', 'Is it wide?');
  await edit(page, 'questions[0].question', 'Is it long?');
  await undo(page);
  await expect(text).toHaveValue('Is it wide?');
  await expect(text).toBeFocused();
  await undo(page);
  await expect(text).toHaveValue('Is it deep?');

  await page.getByRole('button', { name: 'Delete question 1' }).click();
  await expect.poll(async () => (await stored(page)).questions).toHaveLength(1);
  await expect(text).toHaveValue('Is it cold?');
  await richText(page).getByText('Intro', { exact: true }).click();
  await undo(page);
  await expect(text).toHaveValue('Is it deep?');
  expect((await savedBlock(page)).content.questions).toHaveLength(2);
});

async function openRunnerProperties(page: Page) {
  const slide = richText(page);
  const settings = slide
    .getByRole('button', { name: 'Code Runner settings' })
    .first();
  if ((await settings.getAttribute('aria-expanded')) === 'false')
    await settings.click();
  await expect(settings).toHaveAttribute('aria-expanded', 'true');
  await slide.getByRole('button', { name: 'Block properties' }).click();
}

test('Properties commits a text field on Enter, blur and Save', async ({
  page,
}) => {
  await openBlock(
    page,
    block('codeRunner', {
      title: 'Lakes',
      moveOnCriteria: 'passed',
      programmingLanguage: 'python',
      student: 'print(1)',
      evaluator: 'print(2)',
    }),
  );
  await openRunnerProperties(page);
  const pane = page.getByRole('complementary', { name: 'Properties' });
  const language = pane.getByTestId('field-programmingLanguage');
  const version = pane.getByTestId('field-languageVersion');
  await expect(language).toHaveValue('python');
  await page.clock.install();
  await language.fill('java');
  await page.clock.fastForward(1000);
  expect((await stored(page)).programmingLanguage).toBe('python');
  await language.press('Enter');
  expect((await stored(page)).programmingLanguage).toBe('java');
  await language.fill('ruby');
  await version.focus();
  expect((await stored(page)).programmingLanguage).toBe('ruby');
  await version.fill('3.1');
  await page.clock.fastForward(1500);
  expect((await savedBlock(page)).content).toMatchObject({
    programmingLanguage: 'ruby',
    languageVersion: '3.1',
  });
});

test('the code runner and its code follow Undo', async ({ page }) => {
  await openBlock(
    page,
    block('codeRunner', {
      title: 'Lakes',
      description: 'Count them',
      moveOnCriteria: 'passed',
      programmingLanguage: 'python',
      student: 'print(1)',
      evaluator: 'print(2)',
    }),
  );
  await expect(page.getByRole('textbox', { name: 'Instructions' })).toHaveValue(
    'Count them',
    { timeout: 3000 },
  );
  const settings = page.getByRole('button', { name: 'Code Runner settings' });
  await expect(settings).toHaveAttribute('aria-expanded', 'false');
  const initial = await stored(page);
  await settings.click();
  await expect(field(page, 'programmingLanguage')).toHaveValue('python');
  expect(await stored(page)).toEqual(initial);
  await openRunnerProperties(page);
  const properties = page.getByRole('complementary', { name: 'Properties' });
  const language = properties.getByTestId('field-programmingLanguage');
  await expect(language).toHaveValue('python', { timeout: 4000 });
  await language.focus();
  await page.keyboard.press('Tab');
  await expect(properties.getByTestId('field-languageVersion')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(language).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(properties).toBeHidden();
  const code = page.locator('.monaco-editor .view-lines').first();
  await expect(code).toHaveText('print(1)');
  await code.click();
  await page.keyboard.press('ControlOrMeta+End');
  // In one step, so that the case does not depend on the speed of the keys.
  await page.keyboard.insertText(' # new');
  await expect
    .poll(async () => (await stored(page)).student)
    .toBe('print(1) # new');
  await richText(page).getByText('Intro', { exact: true }).click();
  await undo(page);
  await expect.poll(async () => (await stored(page)).student).toBe('print(1)');
  await expect(code).toHaveText('print(1)');
  await edit(page, 'title', 'Rivers');
  expect((await savedBlock(page)).content).toMatchObject({
    title: 'Rivers',
    student: 'print(1)',
  });
});

test('a quiz inside a tab follows Undo in its field', async ({ page }) => {
  await openBlock(
    page,
    `:::::tabs\n::::tabContent{title="Visit"}\n${block('quiz', quiz)}\n::::\n:::::`,
  );
  await openSettings(page);
  const title = field(page, 'title');
  await title.fill('Rivers');
  await page.waitForTimeout(1_000);
  await title.press('End');
  await page.keyboard.type('!');
  await undo(page);
  await expect(title).toHaveValue('Rivers');
  await undo(page);
  await expect(title).toHaveValue('Lakes');
  await field(page, 'passingScore').fill('70');
  await page.waitForTimeout(1_000);
  const { content } = await savedBlock(page);
  expect(content).toMatchObject({ title: 'Lakes', passingScore: 70 });
});

const runner = block('codeRunner', {
  title: 'Lakes',
  moveOnCriteria: 'passed',
  programmingLanguage: 'python',
  student: 'print(1)',
  evaluator: 'print(2)',
});

for (const destination of [
  'another field',
  'a paragraph',
  'another slide',
  'Close properties',
  'Save',
  'Ctrl+S',
  'Move down',
  'Delete block',
  'Undo',
]) {
  test(`Properties keeps a field with its block on ${destination}`, async ({
    page,
  }) => {
    const blocks = runner + '\n\n' + runner;
    if (destination === 'another slide') {
      await openCourse(page, ['Start', 'End']);
      await writeFiles(page, {
        [slidePath(1)]: `Intro\n\n${blocks}\n\nOutro\n`,
      });
      await openProject(page);
    } else await openBlock(page, blocks);

    const slide = richText(page);
    await openRunnerProperties(page);
    const pane = page.getByRole('complementary', { name: 'Properties' });
    const language = pane.getByTestId('field-programmingLanguage');
    await language.click();
    await language.press('End');
    await page.keyboard.type('3');
    if (destination === 'Save' || destination === 'Ctrl+S') {
      expect(await saveButton(page).isEnabled()).toBe(true);
    } else await page.keyboard.type('.12');

    switch (destination) {
      case 'another field':
        await slide.getByTestId('field-title').nth(1).click({ timeout: 5000 });
        break;
      case 'a paragraph':
        await slide.getByText('Outro', { exact: true }).click();
        break;
      case 'another slide':
        await page.getByTestId('course-tree').getByText('Slide 2').click();
        await expect(slide).toHaveText('End');
        break;
      case 'Ctrl+S': {
        await page.keyboard.press('ControlOrMeta+s');
        const dialog = page.getByRole('dialog');
        await waitForCourseSave(page);
        await expect(dialog).toBeHidden();
        break;
      }
      case 'Undo':
        await language.press('Escape');
        expect((await stored(page)).programmingLanguage).toBe('python3.12');
        await undo(page);
        await expect
          .poll(async () => (await stored(page)).programmingLanguage)
          .toBe('python');
        return;
      case 'Close properties':
      case 'Move down':
      case 'Delete block':
        await pane
          .getByRole('button', { name: destination })
          .click({ timeout: 5000 });
        break;
    }
    if (destination !== 'Ctrl+S') {
      await expect(saveButton(page)).toBeEnabled({ timeout: 3000 });
      await save(page);
    }
    const file = (await readProjectFile(page, slidePath(1))) ?? '';
    const values = Array.from(
      file.matchAll(/"programmingLanguage":\s*"([^"]+)"/g),
      (match) => match[1],
    );
    const changed =
      destination === 'Save' || destination === 'Ctrl+S'
        ? 'python3'
        : 'python3.12';
    expect(values).toEqual(
      destination === 'Delete block'
        ? ['python']
        : destination === 'Move down'
          ? ['python', changed]
          : [changed, 'python'],
    );
  });
}

for (const promptClass of [false, true]) {
  test(
    'Undo and Redo reload the lab name for ' +
      (promptClass ? 'a class' : 'one person'),
    async ({ page }) => {
      await openBlock(
        page,
        block('scenario', {
          name: 'First',
          uuid: '12345678-1234-4234-8234-123456789012',
          promptClass,
          moveOnCriteria: 'completed',
        }),
      );
      await edit(page, 'name', 'Second');
      await richText(page).getByText('Intro', { exact: true }).click();
      await undo(page);
      await expect.poll(() => stored(page)).toMatchObject({ name: 'First' });
      await expect(field(page, 'name')).toHaveValue('First');
      await redo(page);
      await expect(field(page, 'name')).toHaveValue('Second');
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      await expect(field(page, 'name')).toHaveValue('First');
    },
  );
}
