import { serveLesson } from './support/lesson';
import { SignOn } from './support/signOn';
import { expect, test } from './support/test';

test('a lesson has a wait screen and explains an unreadable file', async ({
  page,
  openLesson,
}) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  let release: () => void = () => undefined;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/au/config.json', async (route) => {
    await pending;
    await route.fulfill({ body: '{' });
  });
  await openLesson({ labs: [], isSetUp: false });
  await expect(page.getByText('Opening lesson…')).toBeVisible();
  const canvas = page.locator('#app');
  const isDark = () =>
    canvas.evaluate((element) => {
      const color = getComputedStyle(element).backgroundColor;
      return Number(color.match(/\d+/)?.[0]) < 128;
    });
  await expect.poll(isDark).toBe(true);
  release();
  await expect(page.getByRole('alert')).toContainText(
    'The lesson files could not be opened.',
  );
  await expect.poll(isDark).toBe(true);
  await page.unroute('**/au/config.json');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('main')).toBeVisible();
});

const signInResponse = '**/protocol/openid-connect/token';

test('a team sign-in refusal explains how to reopen the lesson', async ({
  page,
  openLesson,
}) => {
  await page.route(signInResponse, (route) =>
    route.fulfill({ status: 403, json: {} }),
  );
  await openLesson({ kind: 'team' });
  const alert = page.getByRole('alert');
  await expect(alert).toContainText('We couldn’t sign you in');
  await expect(alert).toContainText('learning platform');
  await expect(page.getByRole('main')).toHaveCount(0);
});

test('a late team sign-in cannot open the lesson after the deadline', async ({
  page,
  openLesson,
}) => {
  let release: () => void = () => undefined;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(signInResponse, async (route) => {
    await pending;
    await route.fallback();
  });
  const request = page.waitForRequest(signInResponse);
  await openLesson({ kind: 'team' });
  await request;
  await expect(page.getByText('Signing you in…')).toBeVisible();
  const alert = page.getByRole('alert');
  await expect(alert).toContainText('We couldn’t sign you in', {
    timeout: 20000,
  });
  const reply = page.waitForResponse(signInResponse);
  release();
  await (await reply).finished();
  // Let the client process the reply and React paint any resulting change.
  await expect(
    page.getByRole('main').waitFor({ timeout: 500 }),
  ).rejects.toThrow(/Timeout/);
  await expect(alert).toContainText('learning platform');
  await expect(page.getByRole('main')).toHaveCount(0);
});

test('a blocked sign-in exchange in a frame explains how to reopen the lesson', async ({
  page,
  context,
  unexpected,
  playerOrigin,
  baseURL,
  lms,
}) => {
  // The browser keeps the redirect inside the platform frame on the same site.
  const signOnUrl = playerOrigin + '/sign-in';
  await new SignOn(unexpected, playerOrigin).serve(context, signOnUrl);
  await serveLesson(context, { kind: 'team', signOnUrl });
  const blocked = page.waitForRequest(signInResponse);
  await page.route(signInResponse, (route) => route.abort('blockedbyclient'));
  await page.route('**/platform', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<iframe width="1024" height="740"></iframe>',
    }),
  );
  await page.goto('/platform');
  const address = new URL(`index.html?${lms.launch}`, baseURL).href;
  await page
    .locator('iframe')
    .evaluate((frame, url) => frame.setAttribute('src', url), address);
  await blocked;
  const frame = page.frameLocator('iframe');
  await expect(frame.getByRole('alert')).toContainText('new window', {
    timeout: 20_000,
  });
  await expect(frame.getByRole('main')).toHaveCount(0);
});

test('a slow sign-in page cannot redirect the lesson after the deadline', async ({
  page,
  openLesson,
}) => {
  const signInPage = '**/protocol/openid-connect/auth?*';
  let release: () => void = () => undefined;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(signInPage, async (route) => {
    await pending;
    await route.fallback();
  });
  const request = page.waitForRequest(signInPage);
  await openLesson({ kind: 'team' });
  const navigation = await request;
  try {
    await expect
      .poll(() => navigation.failure(), { timeout: 20_000 })
      .toBeTruthy();
  } finally {
    release();
  }
  const alert = page.getByRole('alert');
  await expect(alert).toContainText('We couldn’t sign you in');
  await expect(page.getByRole('main')).toHaveCount(0);
});
