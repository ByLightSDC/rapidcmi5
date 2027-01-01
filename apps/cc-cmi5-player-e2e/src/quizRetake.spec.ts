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
  await expect(button(page, 'Try again')).toBeVisible();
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

test('a required quiz replaces reading in the footer until it is passed', async ({
  page,
  openLesson,
}) => {
  await openLesson(lesson);
  await expect(field(page)).toBeVisible();
  const footer = page.getByText('1 of 3').locator('..');
  await expect(footer).toContainText('Activity required');
  await submit(page, 'Como');
  await expect(footer).toContainText('Complete');
});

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
  const progress = page.getByRole('progressbar', { name: 'Lesson progress' });
  const earned = await progress.getAttribute('aria-valuenow');
  expect(Number(earned)).toBeGreaterThan(0);

  await button(page, 'Try again').click();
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
  await expect(page.getByText('Your score: 0%')).toBeVisible();
  await button(page, 'Review Answers').click();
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

/** Records the browser option on the actual save request as the page goes away. */
async function leavePage(page: Page, phase: 'hidden' | 'pagehide') {
  return page.evaluate((phase) => {
    const fetch = window.fetch;
    const writes: { body: string; keepalive: boolean }[] = [];
    window.fetch = (input, options) => {
      writes.push({
        body: String(options?.body),
        keepalive: new Request(input, options).keepalive,
      });
      return fetch.call(window, input, options);
    };
    try {
      if (phase === 'hidden') {
        Object.defineProperty(document, 'visibilityState', {
          value: 'hidden',
          configurable: true,
        });
        document.dispatchEvent(new Event('visibilitychange'));
      } else {
        window.dispatchEvent(new PageTransitionEvent('pagehide'));
      }
    } finally {
      Reflect.deleteProperty(document, 'visibilityState');
      window.fetch = fetch;
    }
    return writes;
  }, phase);
}

test('the latest answer can outlive the page while its save timer is waiting', async ({
  page,
  openLesson,
  lms,
}) => {
  await openLesson(lesson);
  await field(page).fill('Como');
  const writes = await leavePage(page, 'hidden');
  expect(writes).toContainEqual({
    body: expect.stringContaining('Como'),
    keepalive: true,
  });
  await expect
    .poll(() =>
      [...lms.states.values()].some((value) => value.includes('Como')),
    )
    .toBe(true);
});

test('pagehide during Exit sends the end once while a quiz save is still open', async ({
  page,
  openLesson,
}) => {
  let release: () => void = () => undefined;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  const ends: string[] = [];
  page.on('request', (request) => {
    if (request.postData()?.includes('verbs/terminated'))
      ends.push(request.url());
  });
  await page.route('**/lrs/activities/state*', async (route) => {
    if (route.request().postData()?.includes('Como')) await pending;
    await route.fallback();
  });
  await openLesson(lesson);
  await field(page).fill('Como');
  const answer = page.waitForRequest((request) =>
    Boolean(request.postData()?.includes('Como')),
  );
  try {
    await button(page, 'Lesson summary').click();
    await answer;
    const exit = page.getByTestId('player-exit-slide');
    await exit.getByRole('button', { name: 'Exit lesson' }).click();
    await expect(
      exit.getByRole('button', { name: 'Continue lesson' }),
    ).toBeHidden();
    expect(ends).toHaveLength(0);
    expect(await leavePage(page, 'pagehide')).toEqual([
      { body: expect.stringContaining('verbs/terminated'), keepalive: true },
    ]);
    expect(await leavePage(page, 'pagehide')).toEqual([]);
    await expect.poll(() => ends).toHaveLength(1);
  } finally {
    release();
  }
});

test('reloading a failed diagram restores a saved draft on the unfinished slide', async ({
  page,
  openLesson,
  lms,
}) => {
  const diagram = '```mermaid\ngraph TD\nA-->B\n```';
  await page.route('**/*mermaid*.js', (route) =>
    route.abort('internetdisconnected'),
  );
  await openLesson({ ...lesson, text: diagram + '\n\n' + lesson.text });
  const problem = page.locator('[data-mermaid-status="error"]');
  await expect(problem).toHaveText(
    'This diagram could not be loaded. Reload the page to try again.',
  );
  await page.unroute('**/*mermaid*.js');
  await field(page).fill('Como');
  await expect
    .poll(() =>
      [...lms.states.values()].some((value) => value.includes('Como')),
    )
    .toBe(true);
  await page.reload();
  await expect(page.locator('[data-mermaid-status="rendered"]')).toBeVisible();
  await expect(field(page)).toHaveValue('Como');
});

test('the latest quiz result replaces an earlier warning', async ({
  page,
  openLesson,
}) => {
  await openLesson(lesson);
  await submit(page, 'Garda');
  await expect(page.getByText('Not passed yet', { exact: true })).toBeVisible();
  await button(page, 'Try again').click();
  await expect(
    page.getByRole('alert').filter({ hasText: /Not passed yet/ }),
  ).toHaveCount(0, { timeout: 1000 });
  await submit(page, 'Como');
  await expect(
    page.getByRole('alert').filter({ hasText: /Quiz passed/i }),
  ).toHaveCount(0);
  await expect(page.getByText('Passed', { exact: true })).toBeVisible();
  await expect(
    page.getByRole('alert').filter({ hasText: /Not passed yet/ }),
  ).toHaveCount(0);
  await button(page, 'Next Slide').click();
  await expect(
    page.getByRole('alert').filter({ hasText: /Quiz passed/i }),
  ).toHaveCount(0);
});

test('the quiz result leaves its buttons uncovered on a short screen', async ({
  page,
  openLesson,
}) => {
  await page.setViewportSize({ width: 390, height: 615 });
  await openLesson(lesson);
  await submit(page, 'Garda');
  const notice = page.getByRole('alert').filter({ hasText: /Not passed yet/ });
  await expect(page.getByText('Your score: 0%')).toBeInViewport();
  await expect(notice).toHaveCount(0);
  await button(page, 'Try again').click({ trial: true });
  await button(page, 'Review Answers').click();
  await expect(notice).toHaveCount(0, { timeout: 1000 });
});

test('starting a second activity keeps the first quiz result visible', async ({
  page,
  openLesson,
}) => {
  const other = lesson.text
    .replace('"lakes"', '"second"')
    .replace('"Lakes"', '"Rivers"');
  let release: () => void = () => undefined;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/lrs/activities/state*', async (route) => {
    if (route.request().postData()?.includes('Garda')) await pending;
    await route.fallback();
  });
  await openLesson({
    ...lesson,
    text: [lesson.text, 'More.\n\n'.repeat(40), other].join('\n\n'),
  });
  const quizzes = page.getByTestId('activity-quiz');
  const first = quizzes.first();
  await first.getByPlaceholder('Your Answer...').fill('Garda');
  await first.getByRole('button', { name: 'Submit' }).click();
  await expect(first.getByText('Your score: 0%')).toBeVisible();
  await quizzes.last().scrollIntoViewIfNeeded();
  release();
  const notice = page.getByRole('alert').filter({ hasText: /Not passed yet/ });
  await expect(notice).toBeVisible();
  await quizzes
    .last()
    .getByRole('button', { name: 'Reset', exact: true })
    .click();
  await expect(notice).toBeVisible();
  await first.getByRole('button', { name: 'Try again' }).click();
  await expect(notice).toHaveCount(0, { timeout: 1000 });
});
