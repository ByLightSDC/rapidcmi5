import type { Page } from '@playwright/test';
import { expect, test } from './support/test';

const block = (
  kind: 'quiz' | 'ctf',
  title: string,
  answers: string[],
  id = title,
) => {
  const content = {
    cmi5QuizId: id,
    title,
    completionRequired: 'attempted',
    moveOnCriteria: 'completed',
    passingScore: 80,
    questions: answers.map((correctAnswer, index) => ({
      cmi5QuestionId: `${title}-${index + 1}`,
      question: `${title} question ${index + 1}?`,
      type: 'freeResponse',
      typeAttributes: { correctAnswer, grading: 'exact' },
    })),
  };
  return `:::${kind}\n\`\`\`json\n${JSON.stringify(content)}\n\`\`\`\n:::`;
};

const slide = {
  labs: [],
  isSetUp: false,
  text: [
    block('quiz', 'Lakes', ['Como']),
    block('ctf', 'First', ['alpha', 'delta']),
    block('ctf', 'Second', ['bravo', 'charlie']),
  ].join('\n\n'),
};

const answer = (page: Page, question: string) =>
  page.getByRole('textbox', { name: `Answer: ${question}?`, exact: true });

const places: [string, (page: Page) => ReturnType<typeof answer>][] = [
  ['another flag activity', (page) => answer(page, 'First question 1')],
  ['a quiz', (page) => page.getByPlaceholder('Your Answer...')],
];
for (const [place, find] of places) {
  test(`a saved flag that arrives late leaves the learner in ${place}`, async ({
    page,
    lms,
    openLesson,
  }) => {
    const activityId = lms.launch.get('activityId');
    lms.states.set(
      `${activityId}/states/ctfProgress/0/Second`,
      JSON.stringify({
        ctfId: 'Second',
        slideNumber: 0,
        currentQuestion: 1,
        answers: { 0: 'bravo', 1: 'other' },
        grades: { 0: 1 },
        score: 0,
        submitted: false,
      }),
    );
    let release: () => void = () => undefined;
    const released = new Promise<void>((resolve) => (release = resolve));
    await page.route(/ctfProgress%2F0%2FSecond/, async (route) => {
      await released;
      await route.fallback();
    });
    await openLesson(slide);
    // A slide opens with the focus in its last flag activity.
    await expect(answer(page, 'Second question 1')).toBeFocused();

    const field = find(page);
    await field.click();
    await page.keyboard.type('al');
    release();
    await expect(answer(page, 'Second question 2')).toHaveValue('other');
    // The activity selects a new answer a moment after it is shown.
    await page.waitForTimeout(300);
    await expect(field).toBeFocused();
    await page.keyboard.type('pha');
    await expect(field).toHaveValue('alpha');
    await expect(answer(page, 'Second question 2')).toHaveValue('other');
  });
}

test('a slide with two flag activities opens with the focus in the last one', async ({
  page,
  openLesson,
}) => {
  await openLesson({
    ...slide,
    text: [
      block('ctf', 'First', ['alpha', 'delta']),
      block('ctf', 'Second', ['bravo', 'charlie']),
    ].join('\n\n'),
  });
  await expect(answer(page, 'Second question 1')).toBeVisible();
  // The last activity has the focus for a moment either way, so look after the opening has settled.
  await page.waitForTimeout(500);
  await expect(answer(page, 'Second question 1')).toBeFocused({ timeout: 0 });
});

test('a flag activity takes the focus for the question that is chosen in it', async ({
  page,
  openLesson,
}) => {
  await openLesson(slide);
  await expect(answer(page, 'Second question 1')).toBeFocused();

  await answer(page, 'First question 1').click();
  await page.getByRole('button', { name: /Second question 2/ }).click();
  await expect(answer(page, 'Second question 2')).toBeFocused();

  await page.locator('label').filter({ hasText: 'First question 1?' }).click();
  await expect(answer(page, 'First question 1')).toBeFocused();
  await page.keyboard.type('alpha');
  await page.keyboard.press('Enter');
  await expect(answer(page, 'First question 2')).toBeFocused();
});

test('a flag activity does not take the focus back from a field that is chosen next', async ({
  page,
  openLesson,
}) => {
  await page.clock.install({ time: 0 });
  await openLesson(slide);
  await expect(answer(page, 'Second question 1')).toBeFocused();
  // The activity selects the answer a moment after the question is shown, so hold that moment.
  await page.clock.pauseAt(60_000);

  await page.getByRole('button', { name: /Second question 2/ }).click();
  await expect(answer(page, 'Second question 2')).toBeFocused();
  await answer(page, 'First question 1').click();
  await page.clock.runFor(300);
  await expect(answer(page, 'First question 1')).toBeFocused();
  await page.keyboard.type('alpha');
  await expect(answer(page, 'First question 1')).toHaveValue('alpha');
  await expect(answer(page, 'Second question 2')).toHaveValue('');
});

test('a flag activity keeps the focus when another one has the same id', async ({
  page,
  openLesson,
}) => {
  await openLesson({
    ...slide,
    text: [
      block('ctf', 'First', ['alpha', 'delta'], 'shared'),
      block('ctf', 'Second', ['bravo', 'charlie'], 'shared'),
    ].join('\n\n'),
  });
  await expect(answer(page, 'Second question 1')).toBeFocused();

  await page.getByRole('button', { name: /Second question 2/ }).click();
  // The activity selects the answer a moment after the question is shown.
  await page.waitForTimeout(300);
  await expect(answer(page, 'Second question 2')).toBeFocused();

  await answer(page, 'Second question 2').fill('charlie');
  await page.getByRole('button', { name: 'Check answer' }).last().click();
  await page.waitForTimeout(300);
  await expect(answer(page, 'Second question 1')).toBeFocused();
});
