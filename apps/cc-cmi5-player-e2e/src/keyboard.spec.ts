import type { Locator, Page } from '@playwright/test';
import { expect, test } from './support/test';

const block = (kind: string, content: object) =>
  `:::${kind}\n\`\`\`json\n${JSON.stringify(content)}\n\`\`\`\n:::`;

const slide = (...text: string[]) => ({
  labs: [],
  isSetUp: false,
  text: text.join('\n\n'),
});

const question = (type: string, text: string, typeAttributes: object) => ({
  cmi5QuestionId: text,
  type,
  question: text,
  typeAttributes,
});

const quiz = block('quiz', {
  cmi5QuizId: 'quiz',
  title: 'Rivers',
  completionRequired: 'attempted',
  moveOnCriteria: 'completed',
  passingScore: 60,
  questions: [
    question('trueFalse', 'Is water wet?', { correctAnswer: 'true' }),
    question('selectAll', 'Which are rivers?', {
      options: [
        { text: 'Rhine', correct: true },
        { text: 'Etna', correct: false },
        { text: 'Po', correct: true },
      ],
    }),
    question('multipleChoice', 'Which is a lake?', {
      options: [
        { text: 'Alps', correct: false },
        { text: 'Como', correct: true },
      ],
    }),
    question('matching', 'Match them', {
      matching: [
        { option: 'Italy', response: 'Rome' },
        { option: 'France', response: 'Paris' },
      ],
    }),
    question('freeResponse', 'Name a sea', {
      correctAnswer: 'North',
      grading: 'exact',
    }),
  ],
});

const flags = block('ctf', {
  cmi5QuizId: 'flags',
  title: 'Flags',
  completionRequired: 'attempted',
  moveOnCriteria: 'completed',
  passingScore: 80,
  questions: ['alpha', 'bravo'].map((correctAnswer, index) =>
    question('freeResponse', `Flag question ${index + 1}?`, {
      correctAnswer,
      grading: 'exact',
    }),
  ),
});

const runner = block('codeRunner', {
  cmi5QuizId: 'code',
  title: 'Add numbers',
  description: 'Write add.',
  programmingLanguage: 'python',
  languageVersion: '3',
  student: 'x = 1',
  evaluator: 'print(x)',
  completionRequired: 'attempted',
});

/** Presses Tab, or Shift+Tab, until the control has the focus. */
async function tabTo(page: Page, control: Locator, key = 'Tab') {
  await expect(control).toBeAttached();
  for (let step = 0; step < 40; step++) {
    if (await control.evaluate((item) => item === document.activeElement)) {
      return;
    }
    await page.keyboard.press(key);
  }
  await expect(control).toBeFocused();
}

const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true });

test('quiz marks use the system controls in forced colours', async ({
  page,
  openLesson,
}) => {
  await openLesson(slide(quiz));
  const choose = async (mark: Locator) => {
    await expect(mark).toHaveCSS('appearance', 'none');
    await page.emulateMedia({ forcedColors: 'active' });
    await expect(mark).toHaveCSS('appearance', 'auto');
    await tabTo(page, mark);
    await page.keyboard.press('Space');
    await expect(mark).toBeChecked();
    await page.emulateMedia({ forcedColors: 'none' });
    await expect(mark).toBeChecked();
  };
  await choose(page.getByRole('radio', { name: 'True', exact: true }));
  await button(page, 'Next Question').click();
  await choose(page.getByRole('checkbox', { name: 'Rhine' }));
});

test('a quiz is answered, submitted and reviewed from the keyboard', async ({
  page,
  openLesson,
}) => {
  await openLesson(slide(quiz));
  const next = async (text: string) => {
    await tabTo(page, button(page, 'Next Question'));
    await page.keyboard.press('Enter');
    const question = page.getByRole('group', { name: text });
    await expect(question).toBeFocused();
    expect(
      await question.evaluate((element) =>
        parseFloat(getComputedStyle(element).outlineOffset),
      ),
    ).toBeGreaterThanOrEqual(2);
  };

  await tabTo(page, page.getByRole('radio', { name: 'True', exact: true }));
  await page.keyboard.press('Space');
  await expect(page.getByRole('radio', { name: 'True' })).toBeChecked();

  await expect(page.getByText('4 left to answer')).toBeVisible();
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 940 });
    const nextButton = button(page, 'Next Question');
    const finder = button(page, 'find unanswered');
    await expect(nextButton).toBeVisible();
    await page.evaluate(async () => {
      await document.fonts.ready;
    });
    const row = await finder.boundingBox();
    const nextBox = await nextButton.boundingBox();
    expect((nextBox?.y ?? 0) + (nextBox?.height ?? 0) / 2).toBeCloseTo(
      (row?.y ?? 0) + (row?.height ?? 0) / 2,
      0,
    );
    const parent = await nextButton.locator('..').boundingBox();
    expect((nextBox?.x ?? 0) + (nextBox?.width ?? 0)).toBeCloseTo(
      (parent?.x ?? 0) + (parent?.width ?? 0),
      0,
    );
  }
  await next('Which are rivers?');
  for (const river of ['Rhine', 'Po']) {
    await tabTo(page, page.getByRole('checkbox', { name: river }));
    await page.keyboard.press('Space');
    await expect(page.getByRole('checkbox', { name: river })).toBeChecked();
  }
  await expect(page.getByRole('checkbox', { name: 'Etna' })).not.toBeChecked();

  await next('Which is a lake?');
  await tabTo(page, page.getByRole('radio', { name: 'Alps' }));
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('radio', { name: 'Como' })).toBeChecked();

  await next('Match them');
  for (const [option, match] of [
    ['Italy', 'Rome'],
    ['France', 'Paris'],
  ]) {
    await tabTo(page, page.getByRole('combobox', { name: option }));
    await page.keyboard.press('Enter');
    await tabTo(page, page.getByRole('option', { name: match }), 'ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('combobox', { name: option })).toHaveText(
      match,
    );
  }

  await tabTo(page, button(page, 'Next Question'));
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('textbox', { name: 'Your answer' }),
  ).toBeFocused();
  await page.keyboard.type('North');

  await expect(button(page, 'Submit')).toHaveClass(/MuiButton-contained/);
  await tabTo(page, button(page, 'Submit'));
  await page.keyboard.press('Enter');
  await expect(page.getByRole('group', { name: 'Quiz result' })).toBeFocused();

  await tabTo(page, button(page, 'Review Answers'));
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('group', { name: 'Is water wet?' }),
  ).toBeFocused();
  await tabTo(page, button(page, 'View question 2, correct'));
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('group', { name: 'Which are rivers?' }),
  ).toBeFocused();

  await tabTo(page, button(page, 'Close Question Nav'));
  await page.keyboard.press('Enter');
  await expect(button(page, 'find unanswered')).toBeFocused();
});

test('the code editor says how to leave it, and that works', async ({
  page,
  openLesson,
}) => {
  await openLesson(slide(runner));
  await expect(page.getByText(/^To leave the editor/)).toBeVisible();
  const editor = page.getByRole('textbox', { name: /Add numbers editor/ });
  await tabTo(page, editor);

  // Monaco chooses its keyboard layout from the platform in the user agent.
  const shortcut = await page.evaluate(() =>
    navigator.userAgent.includes('Macintosh') ? 'Control+Shift+m' : 'Control+m',
  );
  await page.keyboard.press(shortcut);
  await page.keyboard.press('Tab');

  await expect(editor).not.toBeFocused();
  await expect(editor).toHaveValue(/^x = 1/);
  await tabTo(page, button(page, 'Submit'));
});

/** Answers a run with a success once the test calls finish, and counts the runs. */
async function serveRuns(page: Page) {
  const waiting: (() => void)[] = [];
  const runs = { count: 0, finish: () => waiting.shift()?.() };
  await page.route('**/v1/cmi5/code-runner/execute', async (route) => {
    const answered = new Promise<void>((resolve) => waiting.push(resolve));
    runs.count++;
    await answered;
    await route.fulfill({
      json: {
        success: true,
        stdout: 'All right',
        stderr: '',
        cmpinfo: '',
        outcome: 0,
      },
    });
  });
  return runs;
}

const runnerResult = (page: Page) =>
  page.getByRole('alert').filter({ hasText: 'All right' });

test('Submit of a code runner keeps the focus while the code runs', async ({
  page,
  openLesson,
}) => {
  const runs = await serveRuns(page);
  await openLesson(slide(runner));
  await expect(page.getByText(/^To leave the editor/)).toBeVisible();
  await button(page, 'Submit').focus();
  await page.keyboard.press('Enter');

  const running = button(page, 'Running…');
  await expect(running).toBeDisabled();
  await expect(running).toBeFocused();
  await expect(
    page.getByRole('status').filter({ hasText: 'Your code is running.' }),
  ).toBeAttached();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Space');

  await expect.poll(() => runs.count).toBe(1);
  runs.finish();
  await expect(runnerResult(page)).toBeVisible();
  await expect(button(page, 'Submit')).toBeEnabled();
  await expect(button(page, 'Submit')).toBeFocused();
  await expect(page.getByText('Your code is running.')).toHaveCount(0);
  expect(runs.count).toBe(1);
});

test('Enter held on Submit of a code runner runs the code once', async ({
  page,
  openLesson,
}) => {
  const runs = await serveRuns(page);
  await openLesson(slide(runner));
  await expect(page.getByText(/^To leave the editor/)).toBeVisible();
  await button(page, 'Submit').focus();
  await page.keyboard.down('Enter');
  await expect.poll(() => runs.count).toBe(1);
  runs.finish();
  await expect(runnerResult(page)).toBeVisible();

  // Each further call without a release is a key repeat. A run that it starts
  // stays open, so the button would keep the name that it has during a run.
  await page.keyboard.down('Enter');
  await page.keyboard.down('Enter');
  await expect(button(page, 'Submit')).toBeFocused();
  await expect(runnerResult(page)).toBeVisible();
  expect(runs.count).toBe(1);

  await page.keyboard.up('Enter');
  await page.keyboard.press('Enter');
  await expect(button(page, 'Running…')).toBeFocused();
  await expect.poll(() => runs.count).toBe(2);
  runs.finish();
  await expect(runnerResult(page)).toBeVisible();
});

test('Submit of a code runner is grey while the code runs', async ({
  page,
  openLesson,
}) => {
  const runs = await serveRuns(page);
  await openLesson(slide(runner));
  await expect(page.getByText(/^To leave the editor/)).toBeVisible();
  await button(page, 'Submit').focus();
  await page.keyboard.press('Enter');

  // These are the colors of a disabled button in the default theme.
  const running = button(page, 'Running…');
  const expectGrey = async () => {
    await expect(running).toHaveCSS('background-color', 'rgb(242, 239, 237)');
    await expect(running).toHaveCSS('color', 'rgb(104, 93, 107)');
  };
  await expectGrey();
  await running.hover();
  await expectGrey();
  await page.mouse.down();
  await expectGrey();
  await page.mouse.up();

  await expect.poll(() => runs.count).toBe(1);
  runs.finish();
  await expect(button(page, 'Submit')).not.toHaveCSS(
    'background-color',
    'rgb(242, 239, 237)',
  );
});

test('flag questions are chosen and answered from the keyboard', async ({
  page,
  openLesson,
}) => {
  await openLesson(slide(flags));
  const card = (number: number) =>
    page.getByRole('button', { name: `Flag question ${number}?` });
  const field = (number: number) =>
    page.getByRole('textbox', { name: `Answer: Flag question ${number}?` });

  await expect(field(1)).toBeFocused();
  const label = page.locator('label').filter({ hasText: 'Flag question 1?' });
  await expect(label).toBeVisible();
  await expect(label).toHaveAttribute(
    'for',
    await field(1).evaluate((field) => field.id),
  );
  await expect(card(2)).toHaveText(/Question 2/);
  await expect(field(1)).toHaveAccessibleDescription(/arrow keys/);
  await tabTo(page, card(2));
  await page.keyboard.press('Enter');
  await expect(field(2)).toBeFocused();
  await expect(
    page.locator('label').filter({ hasText: 'Flag question 2?' }),
  ).toBeVisible();
  await field(2).fill('bravo');
  await page.keyboard.press('Enter');
  await tabTo(page, card(1));
  await page.keyboard.press('Enter');
  await expect(field(1)).toBeFocused();

  // The last right answer closes the field, and its card shows the result.
  await field(1).fill('alpha');
  await page.keyboard.press('Enter');
  await expect(card(1)).toBeFocused();
  await expect(card(1)).toHaveAccessibleName(/Correct/);
  await tabTo(page, button(page, 'Hand in'), 'Shift+Tab');
  await page.keyboard.press('Enter');
  await expect(card(1)).toBeFocused();
});

test('a flag that is right shows no moving pieces when motion is reduced', async ({
  page,
  openLesson,
}) => {
  // Counts the pieces that the effect draws.
  await page.addInitScript(() => {
    const { arc } = CanvasRenderingContext2D.prototype;
    CanvasRenderingContext2D.prototype.arc = function (...values) {
      document.body.dataset['drawn'] = 'yes';
      return arc.apply(this, values);
    };
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openLesson(slide(flags));
  await page
    .getByRole('textbox', { name: 'Answer: Flag question 1?' })
    .fill('alpha');
  await page.keyboard.press('Enter');
  await expect(page.getByText('1 of 2 checked')).toBeVisible();
  await page.waitForTimeout(300);
  await expect(page.locator('body')).not.toHaveAttribute('data-drawn');
});

test('the contents of a slide keep the keyboard where the learner is', async ({
  page,
  openLesson,
}) => {
  await openLesson(slide('## Part one', 'One.', '## Part two', 'Two.'));
  const contents = button(page, 'On this page');
  await tabTo(page, contents);
  await page.keyboard.press('Enter');
  await tabTo(page, page.getByRole('link', { name: 'Part two' }));
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Part two' })).toBeFocused();

  await tabTo(page, button(page, 'Close On this page'));
  await page.keyboard.press('Enter');
  await expect(contents).toBeFocused();
  await expect(contents).toHaveAttribute('aria-expanded', 'false');
});

test('the student information opens from the keyboard', async ({
  page,
  openLesson,
}) => {
  await openLesson(slide('Text.'));
  const information = button(page, 'Student Information');
  const details = page
    .getByRole('dialog', { name: 'Student Information' })
    .filter({ hasText: 'User Name' });
  await expect(page.getByRole('main')).toBeFocused();
  await tabTo(page, information, 'Shift+Tab');
  await expect(details).toBeHidden();
  await page.keyboard.press('Space');
  await expect(details).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(details).toBeHidden();
  await page.keyboard.press('Enter');
  await expect(details).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(details).toBeHidden();
  await expect(information).toBeFocused();
});

test('a step and the activities fit on a phone', async ({
  page,
  openLesson,
}) => {
  await page.setViewportSize({ width: 360, height: 700 });
  const steps =
    '::::steps\n:::stepContent{title="First step"}\nThis step has a longer text.\n:::\n:::stepContent{title="Second step"}\nMore.\n:::\n::::';
  await openLesson(slide(steps, quiz, flags));

  const text = page.getByText('This step has a longer text.');
  await expect(text).toBeVisible();
  expect((await text.boundingBox())?.width).toBeGreaterThan(200);

  await button(page, 'find unanswered').click();
  await button(page, 'Edit question 5, not answered').click();
  for (const name of ['Submit', 'Hand in', 'Check answer']) {
    const box = await button(page, name).boundingBox();
    expect(box?.x, name).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0), name).toBeLessThanOrEqual(360);
  }
});

test('the text of a slide is not announced as a field', async ({
  page,
  openLesson,
}) => {
  await openLesson(
    slide(
      'Text.',
      '::::accordion\n:::accordionContent{title="More"}\nInside.\n:::\n::::',
    ),
  );
  await page.getByRole('button', { name: 'More' }).click();
  await expect(page.getByText('Inside.')).toBeVisible();
  await expect(
    page.locator('[aria-readonly], [aria-autocomplete]'),
  ).toHaveCount(0);
});

test('a short code editor can grow and suggestions on the last line are reachable', async ({
  page,
  openLesson,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openLesson(slide(runner));
  const editor = page.locator('.monaco-editor').first();
  await expect(editor).toBeVisible();
  const frame = page.getByTestId('code-editor-frame');
  await expect(frame).toHaveCSS('resize', 'vertical');
  const height = () => frame.evaluate((el) => el.clientHeight);
  const start = await height();
  expect(start).toBeGreaterThanOrEqual(158);
  expect(start).toBeLessThan(200);
  await editor.locator('.view-line').first().click();
  await page.keyboard.press('Control+End');
  await page.keyboard.insertText(
    '\namount\nanimal\napple\narray\natom\nalpine\narrow\nair\na',
  );
  await page.keyboard.press('Control+Space');
  const choices = page.getByRole('option');
  await expect(choices.nth(5)).toBeVisible();
  await choices.first().click({ trial: true });
  await choices.last().click({ trial: true });
  await page.keyboard.press('Escape');
  const { right, bottom } = await frame.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    return { right: rect.right, bottom: rect.bottom };
  });
  await page.mouse.move(right - 4, bottom - 4);
  await page.mouse.down();
  await page.mouse.move(right - 4, bottom + 100, {
    steps: 5,
  });
  await page.mouse.up();
  await expect.poll(height).toBeGreaterThan(start + 80);
});

test('the code editor fits starter lines up to its initial height limit', async ({
  page,
  openLesson,
}) => {
  const code = (lines: number) =>
    block('codeRunner', {
      cmi5QuizId: 'code' + lines,
      title: 'Code ' + lines,
      programmingLanguage: 'python',
      languageVersion: '3',
      student: Array(lines).fill('x = 1').join('\n'),
      evaluator: 'print(x)',
      completionRequired: 'attempted',
    });
  await openLesson(slide(code(14), code(60)));
  const frames = page.getByTestId('code-editor-frame');
  await expect(frames).toHaveCount(2);
  const medium = await frames.first().evaluate((el) => el.clientHeight);
  expect(medium).toBeGreaterThan(200);
  expect(medium).toBeLessThan(400);
  await expect(frames.last()).toHaveCSS('height', '400px');
});

test('matching uses the phone width and reviews each pair once', async ({
  page,
  openLesson,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const pairs = [
    { option: 'Italy', response: 'Rome' },
    { option: 'France', response: 'Paris' },
  ];
  await openLesson(
    slide(
      block('quiz', {
        cmi5QuizId: 'cities',
        title: 'Capitals',
        completionRequired: 'attempted',
        moveOnCriteria: 'completed',
        passingScore: 60,
        questions: [question('matching', 'Match them', { matching: pairs })],
      }),
    ),
  );
  for (const { option, response } of pairs) {
    const field = page.getByRole('combobox', { name: option });
    await field.click();
    await page.getByRole('option', { name: response }).click();
    const labelBottom = await page
      .getByText(option, { exact: true })
      .evaluate((element) => element.getBoundingClientRect().bottom);
    const fieldTop = await field.evaluate(
      (element) => element.getBoundingClientRect().top,
    );
    expect(fieldTop).toBeGreaterThanOrEqual(labelBottom);
  }
  await button(page, 'Submit').click();
  await button(page, 'Review Answers').click();
  const review = page.getByRole('group', { name: 'Match them' });
  await expect(review.getByRole('combobox')).toHaveCount(0);
  await expect(review.getByText('Correct', { exact: true })).toHaveCount(2);
  for (const { response } of pairs)
    await expect(review.getByText(response, { exact: true })).toBeVisible();
  await button(page, 'Try again').click();
  await expect(page.getByRole('combobox')).toHaveCount(2);
});
