import { expect, test, type Page } from '@playwright/test';

const lesson = {
  auName: 'Lesson preview',
  dirPath: 'preview',
  slideDwellSeconds: 0,
  slides: [
    {
      slideTitle: 'Equations',
      filepath: 'preview/equations.md',
      content: '# Equations\n\nArea is $x^2$.\n\n$$\n\\frac{1}{2}\n$$',
    },
    {
      slideTitle: 'Diagram',
      filepath: 'preview/diagram.md',
      content:
        '# Diagram\n\n```mermaid\nflowchart LR\n A[Start] --> B[Finish]\n```',
    },
  ],
};

const courseYaml =
  'courseTitle: Preview\ncourseId: https://example.com/preview\nblocks: []\n';

async function mockLesson(page: Page, config: object, course = courseYaml) {
  // The static build runs at the server root, while webpack mounts a course.
  await page.route('**/env-config.js', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: 'window._env_ = { NX_PUBLIC_PLAYER_PUBLIC_PATH: location.pathname };',
    }),
  );
  await page.route('**/RC5.yaml', (route) =>
    route.fulfill({
      contentType: 'application/yaml',
      body: course,
    }),
  );
  await page.route('**/config.json', (route) =>
    route.fulfill({ json: config }),
  );
}

async function launchLesson(page: Page, config: object, course = courseYaml) {
  await mockLesson(page, config, course);
  await page.goto(
    '?endpoint=test&fetch=test&actor=test&activityId=test&registration=test',
  );
}

const registration = 'ef1e7db9-e8b1-4a33-abe7-2d6d06fbe629';
const activityId = 'https://example.com/course/preview';
const actor = { objectType: 'Agent', mbox: 'mailto:student@example.com' };

async function mockLaunch(page: Page, baseURL: string | undefined) {
  await mockLesson(page, lesson);
  const query = new URLSearchParams({
    endpoint: new URL('/xapi/', baseURL).href,
    fetch: new URL('/launch-token', baseURL).href,
    actor: JSON.stringify(actor),
    activityId,
    registration,
  });
  const requests = { lesson: 0, token: 0 };
  page.on('request', (request) => {
    if (request.url().endsWith('/config.json')) requests.lesson++;
  });
  await page.route('**/launch-token', (route) => {
    requests.token++;
    return route.fulfill({ json: { 'auth-token': 'test-only' } });
  });
  return { url: `?${query}`, requests };
}

test('a failed launch data request does not consume the single-use token URL again', async ({
  page,
  baseURL,
}) => {
  const launch = await mockLaunch(page, baseURL);
  await page.route('**/xapi/**', (route) => route.fulfill({ status: 503 }));
  await page.goto(launch.url);
  await expect(page.getByRole('alert')).toContainText(
    'Error initializing CMI5 with new session',
  );
  expect(launch.requests).toEqual({ lesson: 1, token: 1 });
});

test('a cmi5 launch reuses the session on refresh and sends termination before returning to the LMS', async ({
  page,
  baseURL,
}) => {
  const launch = await mockLaunch(page, baseURL);
  const returnURL = new URL('/return-to-lms', baseURL).href;
  let progressReads = 0;
  const statements: { verb: { id: string } }[] = [];
  await page.route('**/xapi/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/xapi/statements') {
      const statement = request.postDataJSON();
      statements.push(statement);
      return route.fulfill({ json: [statement.id] });
    }
    const stateId = url.searchParams.get('stateId');
    if (stateId === 'LMS.LaunchData') {
      return route.fulfill({
        json: { launchMode: 'Normal', contextTemplate: {}, returnURL },
      });
    }
    if (request.method() === 'GET') {
      if (stateId === `${activityId}/states/courseAUProgress`) progressReads++;
      return route.fulfill({ status: 404 });
    }
    return route.fulfill({ status: 204 });
  });
  await page.route(returnURL, (route) =>
    route.fulfill({ body: 'Back in LMS' }),
  );

  await page.goto(launch.url);
  // Slides can render before authentication finishes. Wait for the LRS read.
  await expect.poll(() => progressReads).toBe(1);
  expect(launch.requests).toEqual({ lesson: 1, token: 1 });
  await page.reload();
  await expect.poll(() => progressReads).toBe(2);
  expect(launch.requests).toEqual({ lesson: 2, token: 1 });
  await page.getByRole('tab', { name: 'Exit', exact: true }).click();
  await page.getByRole('button', { name: 'Exit Course' }).click();
  await expect(page).toHaveURL(returnURL);

  const sessionVerbs = statements.filter(({ verb }) =>
    /\/(initialized|terminated)$/.test(verb.id),
  );
  expect(sessionVerbs).toMatchObject(
    ['initialized', 'terminated'].map((verb) => ({
      id: expect.stringMatching(
        /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i,
      ),
      actor,
      verb: { id: `http://adlnet.gov/expapi/verbs/${verb}` },
      object: { id: activityId },
      context: { registration },
    })),
  );
});

test('renders inline and display math, loads a diagram, and returns to the first slide', async ({
  page,
}) => {
  await launchLesson(page, lesson);
  const equations = page.getByRole('heading', { name: 'Equations', level: 1 });
  await expect(equations).toBeVisible();
  await expect(page.locator('.katex math annotation')).toHaveText([
    'x^2',
    '\\frac{1}{2}',
  ]);
  await expect(page.locator('.katex-display')).toBeVisible();

  await page.getByRole('button', { name: 'Next Slide' }).click();
  await expect(
    page.getByRole('heading', { name: 'Diagram', level: 1 }),
  ).toBeVisible();
  const diagram = page.getByTestId('mermaid-diagram');
  await expect(diagram).toHaveAttribute('data-mermaid-status', 'rendered', {
    timeout: 20_000,
  });
  const svg = diagram.locator('svg');
  await expect(svg).toBeVisible();
  await expect(svg).toContainText('Start');
  await expect(svg).toContainText('Finish');

  await page.getByRole('button', { name: 'Previous slide' }).click();
  await expect(equations).toBeVisible();
  await expect(page.locator('.katex-display')).toBeVisible();
});

test('reports an invalid lesson without displaying a partial slide', async ({
  page,
}) => {
  await launchLesson(page, {
    ...lesson,
    slides: [{ slideTitle: 'Missing filepath' }],
  });
  await expect(page.getByRole('alert')).toContainText(
    'Error loading config.json',
  );
  await expect(page.getByRole('tabpanel')).toHaveCount(0);
  await expect(page.getByText('Authenticating...')).toHaveCount(0);
});

test('shows a course error for malformed YAML and recovers after a corrected reload', async ({
  page,
}) => {
  await launchLesson(page, lesson, 'courseTitle: Preview\nblocks: [');
  await expect(page.getByRole('alert')).toContainText('Error loading RC5.yaml');
  await expect(page.getByText('Authenticating...')).toHaveCount(0);
  await expect(page.getByRole('tabpanel')).toHaveCount(0);

  await page.route('**/RC5.yaml', (route) =>
    route.fulfill({ contentType: 'application/yaml', body: courseYaml }),
  );
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Equations' })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page).toHaveTitle('Lesson preview | RapidCMI5');
});

test('a malformed diagram leaves the next diagram and its alignment intact', async ({
  page,
}) => {
  await launchLesson(page, {
    ...lesson,
    slides: [
      {
        ...lesson.slides[0],
        content:
          '# Broken diagram\n\n```mermaid\nflowchart LR\n A[Unclosed\n```',
      },
      {
        ...lesson.slides[1],
        content: lesson.slides[1].content.replace(
          'mermaid',
          'mermaid align=right',
        ),
      },
    ],
  });
  const diagram = page.getByTestId('mermaid-diagram');
  await expect(diagram).toHaveAttribute('data-mermaid-status', 'error', {
    timeout: 20_000,
  });
  await expect(diagram).toContainText('Unable to render diagram');
  await expect(diagram).toContainText('A[Unclosed');
  await expect(diagram.locator('svg')).toHaveCount(0);

  await page.getByRole('button', { name: 'Next Slide' }).click();
  await expect(diagram).toHaveAttribute('data-mermaid-status', 'rendered');
  await expect(diagram).toHaveAttribute('data-mermaid-align', 'right');
  await expect(diagram.locator('svg')).toContainText('Finish');
  await expect(page.getByText('Unable to render diagram')).toHaveCount(0);
});

test('keyboard navigation skips disabled slide controls and Escape returns to the content', async ({
  page,
}) => {
  await launchLesson(page, {
    ...lesson,
    title: 'Keyboard practice',
    slides: [lesson.slides[0], { ...lesson.slides[1], content: '# Summary' }],
  });
  await expect(page).toHaveTitle('Keyboard practice | RapidCMI5');
  const main = page.getByRole('main');
  const controls = page.getByRole('toolbar', { name: 'Slide controls' });
  const previous = controls.getByRole('button', { name: 'Previous slide' });
  const next = controls.getByRole('button', { name: 'Next Slide' });
  await expect(previous).toBeDisabled();
  await expect(
    controls.getByRole('button', { name: 'Pause animations' }),
  ).toBeDisabled();
  await expect(main).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(next).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(main.getByRole('heading', { name: 'Summary' })).toBeVisible();
  await expect(main).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(next).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(previous).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(next).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(main).toBeFocused();
});

test('a one-slide lesson reaches Exit and can be revisited from the slide list', async ({
  page,
}) => {
  await launchLesson(page, { ...lesson, slides: [lesson.slides[0]] });
  const slide = page.getByRole('tab', { name: 'Equations' });
  const exit = page.getByRole('tab', { name: 'Exit', exact: true });
  await expect(slide).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('button', { name: 'Next Slide' }).click();
  await expect(exit).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('button', { name: 'Exit Course' })).toBeEnabled();
  await expect(page.getByRole('tabpanel')).toHaveCount(0);

  await slide.click();
  await expect(slide).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('button', { name: 'Exit Course' })).toHaveCount(
    0,
  );
  await expect(page.getByRole('heading', { name: 'Equations' })).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Previous slide' }),
  ).toBeDisabled();
});
