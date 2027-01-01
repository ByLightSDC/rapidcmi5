import { getContrastRatio } from '@mui/material/styles';
import { previewButton, lessonPreview, backToEditor } from '../screens';
import { expect, test, Page } from './support/test';
import { readProjectFile, saveFiles } from './support/project';
import { block, field, openBlock } from './support/quiz';
import { slideText } from './support/replaceText';
import { keyBeforeSelectionChange } from './support/selection';
import {
  openCourse,
  openSlide,
  richText,
  saveButton,
  slidePath,
} from './support/slides';

const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true });
const reading = (page: Page) => lessonPreview(page).getByRole('main');
const preview = async (page: Page) => {
  await previewButton(page).click();
  await expect(reading(page)).toBeVisible();
};

const back = async (page: Page) => {
  await backToEditor(page).click();
  await expect(previewButton(page)).toBeFocused();
};

const blocks = [
  '::::tabs\n:::tabContent{title="Bay"}\nLake\n:::\n\n:::tabContent{title="Sea"}\nWaves\n:::\n::::',
  ':::tip{title="Tides"}\nShore\n:::',
  '| Depth |\n| --- |\n| Shallow |',
  '```js\nSample\n```',
].join('\n\n');

test('Preview lets readers select and copy without editing the slide', async ({
  page,
}) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await openBlock(page, blocks);
  const original = await readProjectFile(page, slidePath(1));
  const before = await slideText(page);
  const slide = reading(page);
  await preview(page);
  // A lesson with one slide and no activity is passed as soon as it is read.
  await page.getByRole('button', { name: 'Keep reviewing' }).click();
  for (const word of ['Intro', 'Lake', 'Shore', 'Shallow', 'Sample']) {
    const text = slide.getByText(word, { exact: true }).first();
    await keyBeforeSelectionChange(page, 'c');
    await text.dblclick();
    await page.keyboard.press('Control+c');
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toContain(word);
    await page.keyboard.press('Control+x');
    await page.keyboard.type('Changed');
    await page.keyboard.press('Control+v');
    await page.keyboard.press('Control+b');
    await page.keyboard.press('Control+k');
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await expect(text).toBeVisible();
  }
  await slide.getByRole('tab', { name: 'Sea' }).click();
  await expect(slide.getByText('Waves')).toBeVisible();
  await expect(slide.locator('[contenteditable=true]')).toHaveCount(0);
  await expect(slide.locator('[contenteditable=false]').first()).toBeVisible();
  await back(page);
  expect(await slideText(page)).toBe(before);
  await expect(saveButton(page)).toBeDisabled();
  expect(await readProjectFile(page, slidePath(1))).toBe(original);
});

test('Preview keeps its dialogs readable in the other theme', async ({
  page,
}) => {
  await openBlock(page, blocks);
  await preview(page);
  await button(page, 'Keep reviewing').click();
  for (const theme of ['Dark theme', 'Light theme']) {
    await button(page, theme).click();
    await button(page, 'Reading settings').click();
    const dialog = page.getByRole('dialog', { name: 'Reading settings' });
    await expect(dialog).toBeVisible();
    const paper = await dialog.evaluate(
      (element) => getComputedStyle(element).backgroundColor,
    );
    for (const text of ['Reading settings', 'Text size', 'Small', 'Default']) {
      const ink = await dialog
        .getByText(text, { exact: true })
        .evaluate((element) => getComputedStyle(element).color);
      expect(getContrastRatio(ink, paper), text).toBeGreaterThan(4.5);
    }
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  }
});

test('Preview keeps the unsaved text and slide history', async ({ page }) => {
  await openBlock(page, blocks);
  const slide = richText(page);
  await slide.getByText('Intro').click();
  await page.keyboard.press('Home');
  await page.keyboard.type('New ');
  await preview(page);
  await reading(page).getByText('Outro').dblclick();
  await page.keyboard.press('Control+z');
  await expect(reading(page)).toContainText('New Intro');
  for (const name of ['Undo', 'Redo', 'More formatting and Markdown']) {
    await expect(button(page, name)).toHaveCount(0);
  }
  await back(page);
  await slide.getByText('New Intro').click();
  await page.keyboard.press('Home');
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight');
  await page.keyboard.type('A');
  await expect(slide).toContainText('New AIntro');
  await expect(saveButton(page)).toBeEnabled();
  await button(page, 'Undo').click();
  await expect(slide).not.toContainText('AIntro');
  const undone = await slideText(page);
  await preview(page);
  await page.keyboard.press('Control+Shift+z');
  expect(await slideText(page)).toBe(undone);
  await back(page);
  await button(page, 'Redo').click();
  await expect(slide).toContainText('New AIntro');
});

test('a learner answer leaves the last edit to the question intact', async ({
  page,
}) => {
  await openBlock(
    page,
    block('quiz', {
      cmi5QuizId: 'lakes',
      title: 'Lakes',
      passingScore: 80,
      completionRequired: 'passed',
      moveOnCriteria: 'passed',
      rc5id: 'fixed',
      questions: [
        {
          question: 'Lake',
          type: 'freeResponse',
          typeAttributes: { correctAnswer: 'yes', grading: 'exact' },
          cmi5QuestionId: 'lakes_q1',
        },
      ],
    }),
  );
  const question = field(page, 'questions[0].question');
  await question.press('End');
  await page.keyboard.type(' or sea?');
  await preview(page);
  const activity = page.getByTestId('activity-quiz');
  await expect(activity).toContainText('Lake or sea?');
  const before = await slideText(page);
  const answer = activity.getByPlaceholder('Your Answer...');
  await answer.fill('yes');
  await page.keyboard.press('Control+z');
  expect(await slideText(page)).toBe(before);
  await answer.fill('yes');
  await activity.getByRole('button', { name: 'Submit', exact: true }).click();
  await expect(activity).toContainText('100%');
  await button(page, 'Keep reviewing').click();
  await back(page);
  await expect(question).toHaveValue('Lake or sea?');
  await preview(page);
  await expect(answer).toHaveValue('');
  await back(page);
  await expect(saveButton(page)).toBeEnabled();
});

test('Back to editor keeps the last keystroke in each block', async ({
  page,
}) => {
  await openBlock(page, blocks);
  const slide = richText(page);
  for (const word of ['Lake', 'Shore', 'Shallow']) {
    await slide.getByText(word, { exact: true }).first().click();
    await page.keyboard.press('Home');
    await page.keyboard.type('A');
    await preview(page);
    await expect(reading(page)).toContainText('A' + word);
    await reading(page).getByText('Outro').dblclick();
    await back(page);
    await slide
      .getByText('A' + word, { exact: true })
      .first()
      .click();
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.type('B');
    await expect(slide).toContainText('AB' + word);
  }
});

test('Preview keeps code typed while completion is pending', async ({
  page,
}) => {
  await page.clock.install();
  await openBlock(page, '```js\nSample\n```');
  const code = richText(page).locator('.cm-content');
  await code.click();
  await page.keyboard.press('Home');
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 60_000);
  await page.keyboard.type('A');
  await button(page, 'Preview').dispatchEvent('click');
  await expect(reading(page)).toBeVisible();
  await page.clock.runFor(500);
  await page.clock.resume();
  await expect(reading(page)).toContainText('ASample');
  await back(page);
  await code.click();
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.type('B');
  await expect(code).toHaveText('ABSample');
  await page.keyboard.press('Control+z');
  await expect(code).toHaveText('ASample');
});

test('Preview opens links independently of the last editing position', async ({
  page,
}) => {
  await page
    .context()
    .route('https://example.com/**', (route) => route.fulfill({ body: 'Map' }));
  const link = (name: string) => `[**${name}**](https://example.com/${name})`;
  await openBlock(
    page,
    [
      link('Slide'),
      `::::tabs\n:::tabContent{title="Bay"}\nLake ${link('Tab')} [Local](./map)\n:::\n::::`,
      `:::tip{title="Tides"}\n${link('Callout')}\n:::`,
      `| Depth |\n| --- |\n| ${link('Cell')} |`,
      `::::steps\n:::stepContent{title="Walk"}\n${link('Step')}\n:::\n::::`,
      `::::accordion\n:::accordionContent{title="Harbour"}\n${link('Section')}\n:::\n::::`,
      `::::gridContainer\n:::grid\n${link('Column')}\n:::\n::::`,
    ].join('\n\n'),
  );
  const slide = richText(page);
  const url = page.url();
  await slide.getByText('Intro').click();
  await preview(page);
  const visit = async (name: string, keyboard = false) => {
    const anchor = reading(page).getByRole('link', { name, exact: true });
    const [child] = await Promise.all([
      page.context().waitForEvent('page', { timeout: 5000 }),
      keyboard ? anchor.press('Enter') : anchor.getByText(name).click(),
    ]);
    await expect(child).toHaveURL(`https://example.com/${name}`);
    await child.close();
    await expect(page).toHaveURL(url);
  };
  await visit('Tab');
  await visit('Callout', true);
  await visit('Cell');
  await visit('Step');
  await reading(page).getByText('Harbour', { exact: true }).click();
  await visit('Section');
  await visit('Column');
  await reading(page).getByRole('link', { name: 'Local' }).click();
  await expect(page).toHaveURL(url);
  await back(page);
  await slide.getByText('Lake', { exact: true }).click();
  await preview(page);
  await visit('Slide', true);
  await back(page);
  await expect(saveButton(page)).toBeDisabled();
});

test('Back to editor discards the selection from a previous slide', async ({
  page,
}) => {
  await openCourse(page, ['Start', ':::tip\nLake\n:::\n\nEnd', 'Next']);
  await openSlide(page, 2);
  const slide = richText(page);
  await slide.getByText('End').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' here');
  await page.keyboard.press('Control+a');
  await preview(page);
  await expect(
    lessonPreview(page).getByRole('combobox', { name: 'Preview lesson' }),
  ).toHaveCount(0);
  await expect(reading(page)).toContainText('End here');
  await button(page, 'Next Slide').click();
  await expect(reading(page)).toContainText('Next');
  await back(page);
  await expect(slide).toHaveText('Next');
  await expect(slide).toHaveAttribute('contenteditable', 'true');
  await expect(saveButton(page)).toBeEnabled();
  await expect(await saveFiles(page)).toBeHidden();
  expect(await readProjectFile(page, slidePath(2))).toContain('End here');
  expect(await readProjectFile(page, slidePath(3))).toBe('Next');
});

test('Preview scrolls independently of the editor', async ({ page }) => {
  await openBlock(page, Array(50).fill('Waves').join('\n\n'));
  const slide = richText(page);
  await slide.getByText('Intro').click();
  await preview(page);
  const end = reading(page).getByText('Outro');
  await end.scrollIntoViewIfNeeded();
  await expect(end).toBeInViewport();
  await back(page);
  await expect(slide.getByText('Intro')).toBeInViewport();
});

test('Preview switches a large table without a layout per cell', async ({
  page,
}) => {
  const row = (text: string) => '| ' + Array(10).fill(text).join(' | ') + ' |';
  await openBlock(
    page,
    [row('Bay'), row('---'), ...Array(29).fill(row('Lake'))].join('\n'),
  );
  const cells = richText(page).locator('td:not([data-tool-cell])');
  await expect(cells).toHaveCount(290);
  const session = await page.context().newCDPSession(page);
  await session.send('Performance.enable');
  const layouts = async () => {
    const { metrics } = await session.send('Performance.getMetrics');
    const count = metrics.find((metric) => metric.name === 'LayoutCount');
    if (!count) throw new Error('Chromium did not report layout counts.');
    return count.value;
  };
  const before = await layouts();
  await preview(page);
  await expect(reading(page).locator('td')).toHaveCount(290);
  await expect(reading(page).locator('[contenteditable=true]')).toHaveCount(0);
  await back(page);
  await expect(cells.last().locator('[contenteditable]')).toHaveAttribute(
    'contenteditable',
    'true',
  );
  expect((await layouts()) - before).toBeLessThan(await cells.count());
});

test('quiz tags remain readable and a literal answer is graded unchanged', async ({
  page,
}) => {
  const question =
    'Which **tag** is <title> inside of? <b> or `<code>` [Help](https://example.com) <unknown>';
  const quiz = block('quiz', {
    cmi5QuizId: 'tags',
    title: 'Tags',
    passingScore: 80,
    completionRequired: 'passed',
    moveOnCriteria: 'passed',
    rc5id: 'tags',
    questions: [
      {
        question,
        type: 'multipleChoice',
        typeAttributes: {
          options: [
            { text: '<head>', correct: true },
            { text: '`<body>`', correct: false },
          ],
        },
        cmi5QuestionId: 'tags_one',
      },
    ],
  });
  await openBlock(page, quiz);
  const before = await slideText(page);
  await preview(page);
  const activity = page.getByTestId('activity-quiz');
  await expect(activity).toContainText(
    'Which tag is <title> inside of? <b> or <code>',
  );
  await expect(activity.locator('strong')).toContainText('tag');
  await expect(activity.getByRole('link', { name: 'Help' })).toBeVisible();
  await expect(activity).toContainText('<unknown>');
  await activity.getByText('<head>', { exact: true }).click();
  await activity.getByRole('button', { name: 'Submit', exact: true }).click();
  await expect(activity).toContainText('100%');
  await button(page, 'Keep reviewing').click();
  await button(page, 'Review Answers').click();
  await expect(
    activity.getByRole('button', { name: /View question 1/ }),
  ).toContainText('<title> inside of?');
  await expect(activity).toContainText('<title> inside of?');
  await back(page);
  expect(await slideText(page)).toBe(before);
});
