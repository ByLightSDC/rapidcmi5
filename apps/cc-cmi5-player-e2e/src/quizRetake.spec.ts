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
  await expect(
    page.getByRole('alert').getByText('Your earlier pass still counts'),
  ).toBeVisible();
  await expect(page.getByText('you scored 0% this time')).toBeVisible();
  await expect(quizSlide(page)).toHaveAccessibleName(/passed/i);

  await page.reload();
  await expect(quizSlide(page)).toHaveAccessibleName(/passed/i);
  const reopened = await progress.getAttribute('aria-valuenow');
  expect(Number(reopened)).toBeGreaterThanOrEqual(Number(earned));
  await quizSlide(page).click();
  const card = page.getByRole('group', { name: 'Quiz result' });
  await expect(card).toContainText('Last attempt');
  await expect(card).toContainText('Your earlier pass still counts');
  await expect(card).not.toContainText('Not passed yet');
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

const finalQuiz = {
  ...lesson,
  singleSlide: true,
  moveOn: 'CompletedAndPassed',
} as const;
const online = (page: Page) =>
  page.evaluate(() => window.dispatchEvent(new Event('online')));
const progressReads = (lms: Lms) =>
  lms.requests.filter(
    (r) => r.startsWith('GET ') && r.endsWith('courseAUProgress'),
  ).length;

function verbs(lms: Lms) {
  return lms.statements.map(({ verb }) => verb?.id.split('/').pop());
}

async function pass(page: Page) {
  await field(page).fill('Como');
  await button(page, 'Submit').click();
  await expect(page.getByTestId('unit-result-grade')).toHaveText('100%');
}

async function exit(page: Page, lms: Lms) {
  await page
    .getByTestId('player-exit-slide')
    .getByRole('button', { name: 'Exit lesson' })
    .click();
  await expect(page).toHaveURL('about:blank');
  expect(verbs(lms).at(-1)).toBe('terminated');
  expect(verbs(lms).filter((v) => v === 'terminated')).toHaveLength(1);
}

async function passOffline(page: Page) {
  await expect(field(page)).toBeVisible();
  let failed = 0;
  let offline = true;
  await page.route('**/lrs/**', (route) => {
    if (!offline) return route.fallback();
    if (route.request().postData()?.includes('verbs/completed')) failed++;
    return route.abort('internetdisconnected');
  });
  await pass(page);
  // Wait for the ordinary retries, including the fallback after a failed pass.
  await expect.poll(() => failed, { timeout: 14000 }).toBe(3);
  return () => {
    offline = false;
    return online(page);
  };
}

const credit = (lms: Lms) =>
  verbs(lms)
    .filter((v) => v === 'completed' || v === 'passed')
    .sort();

for (const moveOn of ['CompletedAndPassed', 'CompletedOrPassed'] as const) {
  const expected =
    moveOn === 'CompletedAndPassed' ? ['completed', 'passed'] : ['passed'];
  test(`${moveOn} recovers the final quiz before later exit`, async ({
    page,
    openLesson,
    lms,
  }) => {
    lms.returnURL = 'about:blank';
    await openLesson({ ...finalQuiz, moveOn });
    const reconnect = await passOffline(page);
    const reads = progressReads(lms);
    await reconnect();
    await expect.poll(() => credit(lms)).toEqual(expected);
    expect(progressReads(lms)).toBe(reads + 1);
    expect(savedResult(lms)).toEqual({ passed: true, score: 100 });
    await button(page, 'Continue to exit').click();
    await exit(page, lms);
    expect(credit(lms)).toEqual(expected);
  });

  test(`${moveOn} recovers the final quiz before immediate exit`, async ({
    page,
    openLesson,
    lms,
  }) => {
    lms.returnURL = 'about:blank';
    await openLesson({ ...finalQuiz, moveOn });
    const reconnect = await passOffline(page);
    await button(page, 'Continue to exit').click();
    const reads = progressReads(lms);
    await reconnect();
    await exit(page, lms);
    expect(progressReads(lms)).toBe(reads + 1);
    expect(savedResult(lms)).toEqual({ passed: true, score: 100 });
    expect(credit(lms)).toEqual(expected);
  });
}

test('a twelve second outage recovers without an online event', async ({
  page,
  openLesson,
  lms,
}) => {
  await openLesson(finalQuiz);
  await expect(field(page)).toBeVisible();
  const start = Date.now();
  const retries: number[] = [];
  await page.route('**/lrs/**', (route) => {
    const request = route.request();
    const elapsed = Date.now() - start;
    if (
      request.method() === 'GET' &&
      request.url().includes('courseAUProgress')
    )
      retries.push(elapsed);
    return elapsed < 12000 ? route.fulfill({ status: 503 }) : route.fallback();
  });
  await pass(page);
  await expect.poll(() => verbs(lms), { timeout: 22000 }).toContain('passed');
  expect(retries).toHaveLength(2);
  expect(retries[0]).toBeGreaterThanOrEqual(4900);
  expect(retries[1] - retries[0]).toBeGreaterThanOrEqual(9900);
  expect(savedResult(lms)).toEqual({ passed: true, score: 100 });
  expect(verbs(lms)).toContain('completed');
});

test('reconnecting after a failed attempt preserves the pass from another window', async ({
  page,
  context,
  openLesson,
  lms,
}) => {
  await openLesson(finalQuiz);
  await expect(field(page)).toBeVisible();
  await page.route('**/lrs/**', (route) => route.abort('internetdisconnected'));
  await submit(page, 'Garda');
  const other = await context.newPage();
  await other.goto(page.url());
  await pass(other);
  await expect.poll(() => verbs(lms)).toContain('passed');
  await expect
    .poll(() => savedResult(lms))
    .toEqual({ passed: true, score: 100 });
  await other.close();
  await page.unroute('**/lrs/**');
  const saved = page.waitForResponse(
    (r) =>
      r.url().includes('courseAUProgress') && r.request().method() !== 'GET',
  );
  await online(page);
  const { progress } = (await saved).request().postDataJSON();
  expect(progress.auProgress).toBe(100);
  expect(Object.values(progress.activityStatus)).toMatchObject([
    { passed: true, score: { raw: 100 } },
  ]);
  expect(savedResult(lms)).toEqual({ passed: true, score: 100 });
  const id = `${lms.launch.get('activityId')}/states/courseAUProgress`;
  expect(JSON.parse(lms.states.get(id) ?? '{}').progress.auProgress).toBe(100);
  expect(verbs(lms).filter((v) => v === 'passed')).toHaveLength(1);
});

for (const held of ['read', 'write']) {
  test(`a retake during the recovery ${held} reaches the last save`, async ({
    page,
    lms,
    openLesson,
  }) => {
    lms.returnURL = 'about:blank';
    await openLesson(finalQuiz);
    await expect(field(page)).toBeVisible();
    lms.refusesWrites = true;
    const failed = page.waitForResponse(
      (r) =>
        r.status() === 500 &&
        r.url().includes('courseAUProgress') &&
        !!r.request().postData()?.includes('"raw":0'),
    );
    await submit(page, 'Garda');
    await failed;
    await expect(
      page.getByText(/Progress not confirmed/).first(),
    ).toBeVisible();
    lms.refusesWrites = false;
    let release = () => {
      return;
    };
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let blocked = false;
    await page.route('**/lrs/activities/state*', async (route) => {
      const request = route.request();
      if (
        !blocked &&
        request.url().includes('courseAUProgress') &&
        (request.method() === 'GET') === (held === 'read')
      ) {
        blocked = true;
        await gate;
      }
      await route.fallback();
    });
    await online(page);
    try {
      await expect.poll(() => blocked).toBe(true);
      await online(page);
      await button(page, 'Try again').click();
      await pass(page);
      await expect
        .poll(() => savedResult(lms))
        .toEqual({ passed: true, score: 100 });
    } finally {
      release();
    }
    await expect.poll(() => verbs(lms)).toContain('passed');
    await button(page, 'Continue to exit').click();
    await exit(page, lms);
    expect(savedResult(lms)).toEqual({ passed: true, score: 100 });
  });
}

test('a recovery without an answer does not hold back the pass of a retake', async ({
  page,
  openLesson,
  lms,
}) => {
  await openLesson(finalQuiz);
  await expect(field(page)).toBeVisible();
  let down = true;
  let tries = 0;
  let isHeld = false;
  await page.route('**/lrs/**', (route) => {
    const request = route.request();
    const isPass = request.postData()?.includes('verbs/passed');
    if (down) {
      if (isPass) tries++;
      const isSave = request.url().includes('courseAUProgress');
      return isPass || isSave
        ? route.fulfill({ status: 503 })
        : route.fallback();
    }
    if (
      request.method() !== 'GET' ||
      !request.url().includes('courseAUProgress')
    )
      return route.fallback();
    isHeld = true;
    return undefined;
  });
  await pass(page);
  await button(page, 'Keep reviewing').click();
  await expect.poll(() => tries, { timeout: 14000 }).toBe(3);
  down = false;
  await online(page);
  await expect.poll(() => isHeld).toBe(true);
  await button(page, 'Try again').click();
  await submit(page, 'Como');
  await expect.poll(() => verbs(lms), { timeout: 14000 }).toContain('passed');
  expect(savedResult(lms)).toEqual({ passed: true, score: 100 });
});

test('an outage since the opening recovers without an online event', async ({
  page,
  openLesson,
  lms,
}) => {
  let down = true;
  let failed = 0;
  await page.route('**/lrs/**', (route) => {
    if (!down || !route.request().url().includes('courseAUProgress'))
      return route.fallback();
    failed++;
    return route.fulfill({ status: 503 });
  });
  await openLesson(finalQuiz);
  await expect(field(page)).toBeVisible();
  const before = failed;
  await pass(page);
  await expect.poll(() => failed).toBeGreaterThan(before);
  await page.waitForTimeout(1000);
  down = false;
  await expect
    .poll(() => savedResult(lms), { timeout: 20000 })
    .toEqual({ passed: true, score: 100 });
  await expect.poll(() => verbs(lms)).toContain('passed');
});

test('online checks a lost pass after the grade was saved', async ({
  page,
  openLesson,
  lms,
}) => {
  await openLesson(finalQuiz);
  let tries = 0;
  await page.route('**/lrs/statements*', (route) => {
    if (route.request().postData()?.includes('verbs/passed') && ++tries <= 3)
      return route.abort('internetdisconnected');
    return route.fallback();
  });
  await pass(page);
  await expect.poll(() => tries).toBe(3);
  await expect
    .poll(() => savedResult(lms))
    .toEqual({ passed: true, score: 100 });
  const reads = progressReads(lms);
  const questions = () =>
    lms.requests.filter((r) => r.startsWith('GET /lrs/statements')).length;
  const before = questions();
  await online(page);
  await expect.poll(() => verbs(lms)).toContain('passed');
  expect(questions()).toBe(before + 1);
  expect(progressReads(lms)).toBe(reads);
});

for (const status of [401, 403]) {
  test(`a statement read refused with ${status} still allows the pass and exit`, async ({
    page,
    openLesson,
    lms,
  }) => {
    lms.returnURL = 'about:blank';
    let attempts = 0;
    let reads = 0;
    await page.route('**/lrs/statements*', (route) => {
      if (route.request().method() === 'GET') {
        reads++;
        return route.fulfill({ status });
      }
      if (
        route.request().postData()?.includes('verbs/passed') &&
        ++attempts === 1
      )
        return route.fulfill({ status: 503 });
      return route.fallback();
    });
    await openLesson(finalQuiz);
    await pass(page);
    await expect.poll(() => verbs(lms)).toContain('passed');
    await online(page);
    await button(page, 'Continue to exit').click();
    await exit(page, lms);
    expect(attempts).toBe(2);
    expect(reads).toBe(1);
  });
}

test('a refused pass ends its ordinary retries and lets the learner leave', async ({
  page,
  openLesson,
  lms,
}) => {
  lms.returnURL = 'about:blank';
  let attempts = 0;
  await page.route('**/lrs/statements*', (route) => {
    if (!route.request().postData()?.includes('verbs/passed'))
      return route.fallback();
    attempts++;
    return route.fulfill({ status: 400 });
  });
  await openLesson(finalQuiz);
  await pass(page);
  await expect.poll(() => attempts).toBe(3);
  await online(page);
  await button(page, 'Continue to exit').click();
  await exit(page, lms);
  expect(attempts).toBe(3);
});

for (const status of [200, 401, 403]) {
  test(`progress answered with ${status} starts no recovery`, async ({
    page,
    openLesson,
    lms,
  }) => {
    await openLesson(finalQuiz);
    await expect(field(page)).toBeVisible();
    let writes = 0;
    await page.route('**/lrs/activities/state*', (route) => {
      if (
        route.request().method() === 'GET' ||
        !route.request().url().includes('courseAUProgress')
      )
        return route.fallback();
      writes++;
      return route.fulfill({ status });
    });
    await pass(page);
    await expect.poll(() => verbs(lms)).toContain('passed');
    expect(writes).toBeGreaterThan(0);
    const before = progressReads(lms);
    await page.clock.install();
    await online(page);
    await page.clock.fastForward(65000);
    await button(page, 'Continue to exit').click();
    expect(progressReads(lms)).toBe(before);
  });
}

test('a continuing outage stops after five rounds until the next online event', async ({
  page,
  openLesson,
  lms,
}) => {
  await page.clock.install();
  await openLesson(finalQuiz);
  await expect(field(page)).toBeVisible();
  const before = progressReads(lms);
  await online(page);
  await page.route('**/lrs/activities/state*', (route) => {
    if (!route.request().url().includes('courseAUProgress'))
      return route.fallback();
    return route.fulfill({
      status: route.request().method() === 'GET' ? 429 : 408,
    });
  });
  let reads = 0;
  page.on('response', (r) => {
    if (r.status() === 429) reads++;
  });
  await submit(page, 'Garda');
  await expect(page.getByText(/Progress not confirmed/).first()).toBeVisible();
  expect(progressReads(lms)).toBe(before);
  for (const [i, seconds] of [5, 10, 20, 40, 60].entries()) {
    await page.clock.fastForward(seconds * 1000 + 100);
    await expect.poll(() => reads).toBe(i + 1);
  }
  await page.clock.fastForward(120000);
  expect(reads).toBe(5);
  await expect(page.getByText(/Progress not confirmed/).first()).toBeVisible();
  await expect(page.getByText(/progress is not loaded/)).toHaveCount(0);
  await online(page);
  await expect.poll(() => reads).toBe(6);
});

test('a lower retake before confirmation does not promise the earlier pass', async ({
  page,
  lms,
  openLesson,
}) => {
  await openLesson({ ...lesson, singleSlide: true });
  await expect(field(page)).toBeVisible();
  lms.refusesWrites = true;
  await field(page).fill('Como');
  await button(page, 'Submit').click();
  await button(page, 'Keep reviewing').click();
  await button(page, 'Try again').click();
  await submit(page, 'Garda');
  const card = page.getByRole('group', { name: 'Quiz result' });
  await expect(card).toContainText('Last attempt');
  await expect(card).not.toContainText('Your earlier pass still counts');
  lms.refusesWrites = false;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect.poll(() => savedResult(lms)).toEqual({ passed: true, score: 0 });
  expect(verbs(lms)).not.toContain('passed');
});
