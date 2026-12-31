import { expect, Page, test } from './support/test';
import { block, openBlock, openSettings } from './support/quiz';
import { richText, saveButton } from './support/slides';

const quiz = {
  cmi5QuizId: 'lakes',
  title: 'Lakes',
  passingScore: 80,
  moveOnCriteria: 'passed',
  completionRequired: 'passed',
  questions: [
    {
      question: 'Which lake?',
      type: 'freeResponse',
      typeAttributes: { correctAnswer: 'yes', grading: 'exact' },
      cmi5QuestionId: 'lakes_q1',
    },
  ],
};
const download = {
  files: [
    { name: 'Worksheet', path: 'worksheet.pdf', type: 'application/pdf' },
    { name: 'Answers', path: 'answers.pdf', type: 'application/pdf' },
  ],
};
const codeRunner = {
  title: 'Sum',
  description: 'Add two numbers.',
  student: '',
  evaluator: '',
  cmi5QuizId: 'sum',
  moveOnCriteria: 'completed',
  programmingLanguage: 'python3',
  languageVersion: '3.12.3',
};
const scenario = {
  uuid: '123e4567-e89b-42d3-a456-426614174000',
  name: 'Range',
  moveOnCriteria: 'completed',
  promptClass: true,
  defaultClassId: 'class-a',
};

/**
 * The text fields, buttons and selects of each block in the order of Tab, from
 * the first field or the settings button. The download comes before the quiz
 * so that Shift+Tab from the title returns to a control outside the quiz.
 */
const forms = [
  [
    'files[0].name',
    'download button 0',
    'delete button 0',
    'files[1].name',
    'download button 1',
    'delete button 1',
  ],
  [
    'title',
    'question-number',
    'add-question',
    'more-question-actions',
    'activity-settings',
    'Block properties',
    'More block actions',
    'cmi5QuizId',
    'passingScore',
    'Move On Criteria',
    'Toggle LRS details',
    'Response Type',
    'Question type',
    'remove-question',
    'questions[0].question',
    'questions[0].typeAttributes.correctAnswer',
  ],
  // A CTF asks for text only, so its types are neither shown nor changed.
  [
    'activity-settings',
    'Block properties',
    'More block actions',
    'question-number',
    'add-question',
    'more-question-actions',
    'remove-question',
    'cmi5QuizId',
    'passingScore',
    'Move On Criteria',
    'Toggle LRS details',
    'title',
    'questions[0].question',
    'questions[0].typeAttributes.correctAnswer',
  ],
  [
    'activity-settings',
    'Block properties',
    'More block actions',
    'Move On Criteria',
    'Toggle LRS details',
    'Select One person',
    'Class',
    'Select Team',
    'name',
    'uuid',
    'defaultClassId',
  ],
  // The code editors come next, and they use Tab themselves.
  ['title', 'description'],
  ['YouTube URL or Video ID', 'IFRAME'],
];

/** The name of the control with the focus, or else its label or its tag. */
const focused = (page: Page) =>
  page.evaluate(() => {
    const element = document.activeElement;
    const [labelId = ''] =
      element?.getAttribute('aria-labelledby')?.split(' ') ?? [];
    return (
      element?.getAttribute('name') ??
      element?.getAttribute('aria-label') ??
      document.getElementById(labelId)?.firstChild?.textContent ??
      (element instanceof HTMLInputElement
        ? element.labels?.[0]?.textContent
        : element?.tagName)
    );
  });

/** What the slide editor holds. */
const slideState = (page: Page) =>
  richText(page).evaluate((element) =>
    JSON.stringify(Reflect.get(element, '__lexicalEditor').getEditorState()),
  );

test('Tab and Shift+Tab go through the forms of the blocks', async ({
  page,
}) => {
  // The video itself is not needed, so no request leaves the machine.
  await page.route(/youtube\.com/, (route) =>
    route.fulfill({ contentType: 'text/html', body: 'video' }),
  );
  await openBlock(
    page,
    [
      // This form is in a tab, which has its own text editor.
      `:::::tabs\n::::tabContent{title="Visit"}\n${block('download', download)}\n::::\n:::::`,
      block('quiz', quiz),
      block('ctf', quiz),
      block('scenario', scenario),
      block('codeRunner', codeRunner),
      '::youtube{#dQw4w9WgXcQ}',
      '```mermaid\nflowchart LR\n  A[Oar]\n  click A href "https://example.com/a"\n```',
    ].join('\n\n'),
  );
  const blocks = richText(page).locator('> [data-lexical-decorator="true"]');
  await expect(blocks).toHaveCount(forms.length + 1);
  // The settings and the video field start closed.
  await openSettings(blocks.nth(1));
  await openSettings(blocks.nth(2));
  await blocks.nth(3).getByRole('button', { name: 'Lab settings' }).click();
  await blocks.nth(5).getByRole('button', { name: 'Edit video ID' }).click();
  const before = await slideState(page);

  for (const [index, [first, ...rest]] of forms.entries()) {
    // A block can hold a hidden input that chooses a file.
    const start =
      first === 'activity-settings'
        ? blocks
            .nth(index)
            .getByRole('button', { name: /^(CTF|Lab) settings$/ })
        : blocks
            .nth(index)
            .locator('input:visible, textarea:visible:not([aria-hidden])')
            .first();
    // The slide keeps this cursor while the focus is in the block.
    await richText(page).getByText('Intro', { exact: true }).click();
    if (first === 'activity-settings') await start.focus();
    else await start.click();
    expect(await focused(page)).toBe(first);
    for (const name of rest) {
      await page.keyboard.press('Tab');
      expect(await focused(page)).toBe(name);
    }
    for (const name of [first, ...rest].reverse().slice(1)) {
      await page.keyboard.press('Shift+Tab');
      expect(await focused(page)).toBe(name);
    }
    await page.keyboard.press('Shift+Tab');
    await expect(start).not.toBeFocused();
    await page.keyboard.press('Tab');
    await expect(start).toBeFocused();
  }

  // A link in a diagram is an SVG element, which is not editable text either.
  const link = blocks.last().locator('svg a');
  await richText(page).getByText('Intro', { exact: true }).click();
  await link.focus();
  await expect(link).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(link).not.toBeFocused();

  expect(await slideState(page)).toBe(before);
  await expect(saveButton(page)).toBeDisabled();
});

test('Tab still does its own work in the text of a slide', async ({ page }) => {
  await openBlock(page, '- Oar\n- Sail\n\n:::tip\nHigh water\n:::');
  const text = richText(page);

  // A typed character tells the editor where the cursor is before Tab does.
  await text.getByText('Intro', { exact: true }).click();
  await page.keyboard.press('End');
  await page.keyboard.type('!');
  await page.keyboard.press('Tab');
  await page.keyboard.type('one');
  await expect.poll(() => text.textContent()).toContain('Intro!\tone');

  const nested = text.locator('ul ul li');
  // A click at the left edge puts the cursor in front of the item.
  await text
    .getByText('Sail', { exact: true })
    .click({ position: { x: 1, y: 8 } });
  await page.keyboard.type('x');
  await expect(text.getByText('xSail', { exact: true })).toBeVisible();
  await page.keyboard.press('Backspace');
  await expect(text.getByText('Sail', { exact: true })).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(nested).toHaveText('Sail');
  await page.keyboard.press('Shift+Tab');
  await expect(nested).toHaveCount(0);

  await text.getByText('High water').click();
  await page.keyboard.press('End');
  await page.keyboard.type('!');
  await page.keyboard.press('Tab');
  await page.keyboard.type('mark');
  await expect.poll(() => text.textContent()).toContain('High water!\tmark');
});

for (const { kind, content, name } of [
  { kind: 'download', content: download, name: 'files[0].name' },
  { kind: 'scenario', content: scenario, name: 'defaultClassId' },
]) {
  test(`the ${kind} field stays readable on a narrow slide`, async ({
    page,
  }) => {
    await openBlock(page, block(kind, content));
    await page.setViewportSize({ width: 390, height: 780 });
    const field = page.getByTestId('field-' + name);
    await expect(field).toBeVisible();
    await expect
      .poll(() => field.evaluate((element) => element.clientWidth), {
        timeout: 2500,
      })
      .toBeGreaterThan(110);
    if (kind === 'download') {
      const center = (name: string) =>
        page
          .getByRole('button', { name, exact: true })
          .first()
          .evaluate((element) => {
            const rect = element.getBoundingClientRect();
            return rect.top + rect.height / 2;
          });
      expect(
        Math.abs(
          (await center('Download')) - (await center('Remove Worksheet')),
        ),
      ).toBeLessThan(1);
    }
    await field.fill('Updated');
    await expect(field).toHaveValue('Updated');
  });
}
