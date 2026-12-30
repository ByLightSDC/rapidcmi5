import type { Page } from '@playwright/test';
import type { Lms } from './support/lms';
import { expect, test } from './support/test';

const quiz = {
  cmi5QuizId: 'lakes',
  title: 'Lakes',
  completionRequired: 'passed',
  moveOnCriteria: 'completed-and-passed',
  passingScore: 80,
  questions: [
    {
      cmi5QuestionId: 'lakes-1',
      question: 'Which lake is the deepest?',
      type: 'freeResponse',
      typeAttributes: { correctAnswer: 'Como', grading: 'exact' },
    },
  ],
};
const lesson = {
  labs: [],
  isSetUp: false,
  text: `:::quiz\n\`\`\`json\n${JSON.stringify(quiz)}\n\`\`\`\n:::`,
};

const field = (page: Page) => page.getByPlaceholder('Your Answer...');
const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true });
const quizSlide = (page: Page) => page.getByTestId('player-slide-tab-0');

async function submit(page: Page, answer: string) {
  await field(page).fill(answer);
  await button(page, 'Submit').click();
  await expect(button(page, 'Retry quiz')).toBeVisible();
}

/** What the LMS holds for the quiz of the lesson. */
function savedResult({ launch, states }: Lms) {
  const id = `${launch.get('activityId')}/states/courseAUProgress`;
  const { activityStatus = {} } =
    JSON.parse(states.get(id) ?? '{}').progress ?? {};
  const [status] = Object.values<{
    passed?: boolean;
    score?: { raw: number };
  }>(activityStatus);
  return { passed: status?.passed, score: status?.score?.raw };
}

test('a quiz stays passed after a lower retake and a reload', async ({
  page,
  lms,
  openLesson,
}) => {
  const saved = () => savedResult(lms);
  await openLesson(lesson);
  await submit(page, 'Como');
  await expect(quizSlide(page)).toHaveAccessibleName(/passed/i);
  await expect.poll(saved).toEqual({ passed: true, score: 100 });
  const progress = page.getByRole('progressbar', { name: 'Slide progress' });
  const earned = await progress.getAttribute('aria-valuenow');
  expect(Number(earned)).toBeGreaterThan(0);

  await button(page, 'Retry quiz').click();
  await submit(page, 'Garda');
  await expect.poll(saved).toEqual({ passed: true, score: 0 });
  await expect(page.getByText('Your earlier pass still counts')).toBeVisible();
  await expect(page.getByText('you scored 0% this time')).toBeVisible();
  await expect(quizSlide(page)).toHaveAccessibleName(/passed/i);

  await page.reload();
  await expect(quizSlide(page)).toHaveAccessibleName(/passed/i);
  const reopened = await progress.getAttribute('aria-valuenow');
  expect(Number(reopened)).toBeGreaterThanOrEqual(Number(earned));
  await quizSlide(page).click();
  await expect(field(page)).toHaveValue('Garda');
  await expect.poll(saved).toEqual({ passed: true, score: 0 });
});

test('comments do not occupy a tab, a column or a quiz', async ({
  page,
  openLesson,
}) => {
  const comment = '<!-- Read this later. -->';
  const text = [
    '##',
    `::::tabs\n${comment}\n\n:::tabContent{title="Bay"}\nFirst tab\n:::\n::::`,
    `::::gridContainer\n:::grid\nNorth\n:::\n\n${comment}\n\n:::grid\nSouth\n:::\n::::`,
    lesson.text.replace(':::quiz', `:::quiz\n${comment}\n`),
  ].join('\n\n');
  await openLesson({ ...lesson, text });
  await expect(page.getByText('First tab', { exact: true })).toBeVisible();
  await expect(page.getByTestId('directive-grid-cell')).toHaveCount(2);
  await expect(page.getByText('North', { exact: true })).toBeVisible();
  await expect(page.getByText('South', { exact: true })).toBeVisible();
  await expect(field(page)).toBeVisible();
  await expect(page.getByText(/Read this later/)).toHaveCount(0);
  await expect(
    page.locator('.mdxeditor h2:empty, .mdxeditor h2:has(> br:only-child)'),
  ).toHaveCount(0);
});
