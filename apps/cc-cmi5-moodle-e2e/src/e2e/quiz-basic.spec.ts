import { test, expect } from '../fixtures/moodle-course-fixture';
import { resume } from '../support/resume';
import { outline, selectSlide, showSlides, slides } from '../support/slides';
import type { FrameLocator, Locator, Page } from '@playwright/test';

async function submit(player: FrameLocator, answer: string, score: number) {
  const slide = player.getByRole('main');
  await expect(slide.getByText('What color is blue')).toBeVisible({
    timeout: 15000,
  });
  await slide.getByRole('textbox', { name: 'Your answer' }).fill(answer);
  const submitButton = slide.getByRole('button', {
    name: 'Submit',
    exact: true,
  });
  await expect(submitButton).toBeEnabled();
  await submitButton.click();
  const result = slide.getByRole('group', { name: 'Quiz result' });
  await expect(result.getByText(`Your score: ${score}%`)).toBeVisible({
    timeout: 15000,
  });
  await expect(
    result.getByRole('button', { name: 'Retry quiz' }),
  ).toBeVisible();
  return result;
}

test.describe('basic quiz @quizzes', () => {
  test.use({ auName: 'Quiz:Basic' });
  test.beforeEach(async ({ player }) => {
    await selectSlide(player);
  });

  test('renders the activity directive', async ({ player }) => {
    await expect(
      player.getByRole('main').getByTestId('directive-activity'),
    ).toBeVisible({ timeout: 15000 });
  });

  test('submit correct answer and resume with a pass @quiz-interaction', async ({
    player,
    page,
    relaunch,
  }) => {
    const result = await submit(player, 'blue', 100);
    await expect(
      result.getByRole('button', { name: 'Review Answers' }),
    ).toBeVisible();
    await checkPass(player, page, relaunch, 100);
  });

  test('submit incorrect answer for 0% @quiz-interaction', async ({
    player,
  }) => {
    const result = await submit(player, 'red', 0);
    await expect(
      result.getByRole('heading', { name: 'Not passed yet' }),
    ).toBeVisible();
  });

  test('Review Answers shows the correct answer @quiz-interaction', async ({
    player,
  }) => {
    const result = await submit(player, 'red', 0);
    await result.getByRole('button', { name: 'Review Answers' }).click();
    await expect(
      player.getByRole('main').getByText('The Correct Answer is blue'),
    ).toBeVisible({ timeout: 15000 });
  });
});

// The result is visible before the LMS has necessarily stored the last answer.
async function exitAndResume(
  player: FrameLocator,
  page: Page,
  relaunch: () => Promise<FrameLocator>,
) {
  await showSlides(player);
  await outline(player)
    .getByRole('button', { name: 'Exit course', exact: true })
    .click();
  const exit = player.getByTestId('player-exit-slide');
  await exit.getByRole('button', { name: 'Exit Course' }).click();
  // While saving, the same button says Exiting. It disappears when the lesson ends.
  await expect(exit.getByRole('button', { name: /^Exit/ })).toBeHidden({
    timeout: 15000,
  });
  return resume(page, relaunch);
}

async function checkPass(
  player: FrameLocator,
  page: Page,
  relaunch: () => Promise<FrameLocator>,
  raw: number,
) {
  await expect(slides(player).first()).toHaveAccessibleName(/, passed$/);
  const resumed = await exitAndResume(player, page, relaunch);
  expect(resumed.progress).toMatchObject({ auCompleted: true, auPassed: true });
  expect(Object.values(resumed.progress.activityStatus)).toMatchObject([
    { completed: true, passed: true, score: { raw } },
  ]);
  await selectSlide(resumed.player);
  await expect(slides(resumed.player).first()).toHaveAccessibleName(
    /, passed$/,
  );
  await expect(
    resumed.player.getByRole('textbox', { name: 'Your answer' }),
  ).toHaveValue('blue');
}

async function answerQuiz(slide: Locator, count: number) {
  const previous = slide.getByRole('button', { name: 'Previous Question' });
  await expect(previous).toBeVisible({ timeout: 15000 });
  // A later launch can start on the last question that the learner answered.
  for (let i = 1; i < count && (await previous.isEnabled()); i++)
    await previous.click();
  const next = slide.getByRole('button', { name: 'Next Question' });
  for (let i = 0; i < count; i++) {
    await slide
      .getByRole('textbox', { name: 'Your answer' })
      .fill(i < 15 ? 'blue' : 'red');
    if (i + 1 < count) await next.click();
  }
  await expect(next).toHaveCount(0);
  await slide.getByRole('button', { name: 'Submit', exact: true }).click();
  return slide.getByRole('group', { name: 'Quiz result' });
}

for (const [auName, count] of [
  ['Quiz:Threshold', 23],
  ['Quiz:Ungraded', 24],
] as const) {
  test.describe(`${auName} @threshold`, () => {
    test.use({ auName });
    test('15 of 23 scores 65% and 16 of 23 passes at 70%', async ({
      player,
      page,
      relaunch,
    }) => {
      await selectSlide(player);
      const slide = player.getByRole('main');
      const first = await answerQuiz(slide, count);
      await expect(first.getByText('Required score: 70%')).toBeVisible();
      await expect(first.getByText('Your score: 65%')).toBeVisible();
      await expect(
        first.getByRole('heading', { name: 'Not passed yet' }),
      ).toBeVisible();
      const resumed = await exitAndResume(player, page, relaunch);
      expect(Object.values(resumed.progress.activityStatus)).toMatchObject([
        { completed: true, score: { raw: 65 } },
      ]);
      await selectSlide(resumed.player);
      const review = resumed.player.getByRole('main');
      await expect(
        review.getByText(`Question ${count} of ${count}`, { exact: true }),
      ).toBeVisible();
      await expect(
        review.getByRole('textbox', { name: 'Your answer' }),
      ).toHaveValue('red');
      for (let i = count; i > 16; i--)
        await review.getByRole('button', { name: 'Previous Question' }).click();
      const answer = review.getByRole('textbox', { name: 'Your answer' });
      await expect(answer).toHaveValue('red');
      await answer.fill('blue');
      await review.getByRole('button', { name: 'Submit', exact: true }).click();
      const second = review.getByRole('group', { name: 'Quiz result' });
      await expect(second.getByText('Your score: 70%')).toBeVisible();
      await expect(
        second.getByRole('heading', { name: 'Passed' }),
      ).toBeVisible();
      await checkPass(resumed.player, page, relaunch, 70);
    });
  });
}
