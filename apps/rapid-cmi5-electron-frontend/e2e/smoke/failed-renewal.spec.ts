import { test, expect, Page } from './support/test';
import {
  newProjectField,
  openTutorial,
  showAdvanced,
  startNewProject,
  tutorialButton,
} from '../screens';
import { readProjectFile, saveFiles } from './support/project';

// The web app signs in with its real sign-in client. Only the answers of the
// sign-in service are made up, so no account or server is used. The page clock
// moves by hand to the end of a sign-in, which lasts five minutes.

const service = 'https://sign-in.example.com';
const typed = 'Typed before the renewal';
const typedLater = ' and after it';

type Answer = 'renews' | 'refuses' | 'fails' | 'incomplete' | 'unreachable';

interface SignInService {
  /** What the next renewal gets. */
  answer: Answer;
  person: string;
  /** What happens at the first sign-in. */
  start: 'works' | 'denied' | 'unreachable' | 'incomplete';
  renewals: number;
  /** Waits before the first sign-in is answered. */
  beforeStart?: () => Promise<void>;
}

const encode = (part: object) =>
  Buffer.from(JSON.stringify(part)).toString('base64url');

async function signInService(
  page: Page,
  start: SignInService['start'] = 'works',
): Promise<SignInService> {
  const state: SignInService = {
    answer: 'renews',
    person: 'Ann Author',
    start,
    renewals: 0,
  };
  let nonce = '';
  await page.addInitScript((url) => {
    Object.assign(window, {
      _env_: {
        NX_PUBLIC_KEYCLOAK_URL: url,
        NX_PUBLIC_KEYCLOAK_REALM: 'example',
        NX_PUBLIC_KEYCLOAK_CLIENT_ID: 'editor',
        NX_PUBLIC_KEYCLOAK_SCOPE: 'openid',
      },
    });
  }, service);
  // The page of the server would replace the settings above.
  await page.route('**/env-config.js', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: '' }),
  );
  await page.route(`${service}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'GET') {
      nonce = url.searchParams.get('nonce') ?? '';
      const result =
        state.start === 'denied' ? 'error=access_denied' : 'code=made-up';
      const back = `${url.searchParams.get('redirect_uri')}#${result}&state=${url.searchParams.get('state')}`;
      await route.fulfill({
        contentType: 'text/html',
        body: `<a href="${back}">Continue</a>`,
      });
      return;
    }
    const form = new URLSearchParams(request.postData() ?? '');
    const isRenewal = form.get('grant_type') === 'refresh_token';
    if (isRenewal) state.renewals += 1;
    else await state.beforeStart?.();
    const first = state.start === 'incomplete' ? 'incomplete' : 'renews';
    const answer = isRenewal ? state.answer : first;
    if (
      answer === 'unreachable' ||
      (!isRenewal && state.start === 'unreachable')
    ) {
      await route.abort('internetdisconnected');
      return;
    }
    const headers = {
      'access-control-allow-origin': new URL(page.url()).origin,
      'access-control-allow-credentials': 'true',
    };
    if (answer === 'refuses' || answer === 'fails') {
      await route.fulfill({ status: answer === 'fails' ? 500 : 400, headers });
      return;
    }
    const now = await page.evaluate(() => Math.floor(Date.now() / 1000));
    const token = [
      encode({ alg: 'none' }),
      encode({
        iss: `${service}/realms/example`,
        sub: state.person,
        name: state.person,
        email: `${state.person.split(' ')[0]}@example.com`,
        iat: now,
        exp: now + 300,
        nonce,
      }),
      'signature',
    ].join('.');
    await route.fulfill({
      headers,
      json: {
        access_token: token,
        refresh_token: token,
        ...(answer !== 'incomplete' && { id_token: token }),
      },
    });
  });
  return state;
}

const signInPage = (page: Page) =>
  page.getByRole('link', { name: 'Continue', exact: true });
const slideEditor = (page: Page) =>
  page.getByRole('textbox', { name: 'editable markdown' });
const notice = (page: Page) => page.getByRole('alert');
const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true });

async function signIn(page: Page) {
  await signInPage(page).click();
  await expect(tutorialButton(page)).toBeVisible();
}

async function openSandbox(page: Page) {
  await openTutorial(page);
  await expect(button(page, 'Save Files')).toBeVisible({ timeout: 60_000 });
}

/** Opens the editor for a person who signed in and types without saving. */
async function openWithUnsavedText(page: Page) {
  const state = await signInService(page);
  await page.clock.install();
  await page.goto('/');
  await signIn(page);
  await openSandbox(page);
  await slideEditor(page).click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(typed);
  await expect(slideEditor(page)).toContainText(typed);
  return state;
}

/** Moves the clock past the end of the sign-in. */
async function endSignIn(page: Page, state: SignInService) {
  const before = state.renewals;
  await page.clock.fastForward('05:01');
  await expect.poll(() => state.renewals).toBe(before + 1);
}

/** Goes on typing without a click, which needs the focus and the cursor. */
async function typeOn(page: Page) {
  await page.keyboard.type(typedLater);
  await expect(slideEditor(page)).toContainText(typed + typedLater);
}

/** The lower edge of the lesson list, which reaches down to the window's end. */
async function endOfLessonList(page: Page) {
  const list = page.getByRole('navigation', { name: 'Lesson Navigation' });
  const box = await list.boundingBox();
  if (!box) throw new Error('The lesson list is not shown.');
  return box.y + box.height;
}

/** Makes the browser refuse to store what the sign-in client needs later. */
async function fillStorage(page: Page) {
  const free = await page.evaluateHandle(() => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith('kc-callback-')) {
        throw new DOMException('The storage is full.', 'QuotaExceededError');
      }
      setItem.call(this, key, value);
    };
    return () => {
      Storage.prototype.setItem = setItem;
    };
  });
  return () => free.evaluate((restore) => restore());
}

/** The author that new projects propose, as this browser keeps it. */
const storedAuthor = (page: Page) =>
  page.evaluate(() => localStorage.getItem('rapidcmi5.gitUser'));

const rememberAuthor = (page: Page) =>
  page.getByRole('checkbox', { name: 'Remember as my Git account' }).check();

async function openAuthorFields(page: Page) {
  await startNewProject(page);
  await showAdvanced(page);
  return {
    name: newProjectField(page, 'author'),
    email: newProjectField(page, 'email'),
  };
}

test('a refused renewal keeps the text, which can be saved before signing in again', async ({
  page,
}) => {
  const state = await openWithUnsavedText(page);
  state.answer = 'refuses';
  await endSignIn(page, state);

  await expect(notice(page)).toContainText('You are signed out.');
  await typeOn(page);

  // Signing in again leaves the page, so it asks while text is not saved.
  await button(page, 'Sign in').click();
  const question = page.getByRole('dialog');
  await expect(question).toContainText('Text that is not saved is lost');
  await button(page, 'Cancel').click();
  await expect(question).toBeHidden();
  await expect(button(page, 'Sign in')).toBeFocused();
  await expect(slideEditor(page)).toContainText(typed + typedLater);

  await expect(await saveFiles(page)).toBeHidden();
  state.person = 'Ben Builder';
  await button(page, 'Sign in').click();
  await signIn(page);
  await expect(notice(page)).toBeHidden();

  const author = await openAuthorFields(page);
  await expect(author.name).toHaveValue('ben builder');
  await expect(author.email).toHaveValue('ben@example.com');
  await button(page, 'Cancel').click();
  await openSandbox(page);
  await expect(slideEditor(page)).toContainText(typed + typedLater);
});

test('signing in again without saving opens the sign-in page', async ({
  page,
}) => {
  const state = await openWithUnsavedText(page);
  state.answer = 'refuses';
  await endSignIn(page, state);

  await button(page, 'Sign in').click();
  await button(page, 'Sign in without saving').click();

  await expect(signInPage(page)).toBeVisible();
});

test('a service that cannot be reached for a while keeps the text and the sign-in', async ({
  page,
}) => {
  const state = await openWithUnsavedText(page);
  state.answer = 'unreachable';
  await endSignIn(page, state);
  await expect(notice(page)).toContainText(
    'Your sign-in could not be renewed.',
  );
  await typeOn(page);

  state.answer = 'renews';
  await page.clock.fastForward('00:31');

  await expect(notice(page)).toBeHidden();
  await expect(slideEditor(page)).toContainText(typed + typedLater);
  expect(state.renewals).toBe(2);

  // The new sign-in is renewed at its own end like any other.
  await endSignIn(page, state);
  await expect(notice(page)).toBeHidden();
});

test('the renewal is tried again as soon as the browser is online', async ({
  page,
}) => {
  const state = await openWithUnsavedText(page);
  state.answer = 'unreachable';
  await endSignIn(page, state);
  await expect(notice(page)).toBeVisible();

  state.answer = 'renews';
  await page.evaluate(() => window.dispatchEvent(new Event('online')));

  await expect(notice(page)).toBeHidden();
  await expect(slideEditor(page)).toContainText(typed);
});

test('a failing service can be tried again until it refuses', async ({
  page,
}) => {
  const state = await openWithUnsavedText(page);
  state.answer = 'fails';
  await endSignIn(page, state);
  await expect(notice(page)).toContainText(
    'Your sign-in could not be renewed.',
  );
  await typeOn(page);

  await button(page, 'Try again').click();
  await expect.poll(() => state.renewals).toBe(2);
  await expect(button(page, 'Try again')).toBeEnabled();
  await expect(notice(page)).toContainText(
    'Your sign-in could not be renewed.',
  );

  state.answer = 'refuses';
  await button(page, 'Try again').click();
  await expect(notice(page)).toContainText('You are signed out.');
  await expect(slideEditor(page)).toContainText(typed + typedLater);
});

test('an incomplete renewal keeps the text and cuts nothing off', async ({
  page,
}) => {
  const state = await openWithUnsavedText(page);
  const end = await endOfLessonList(page);
  state.answer = 'incomplete';
  await endSignIn(page, state);

  await expect(notice(page)).toContainText(
    'Your sign-in could not be renewed.',
  );
  await typeOn(page);
  // The notice takes its height from the editor, so its end does not move down.
  await expect.poll(() => endOfLessonList(page)).toBeLessThanOrEqual(end);
});

test('a refused renewal keeps an open dialog, and the next one names nobody', async ({
  page,
}) => {
  const state = await signInService(page);
  await page.clock.install();
  await page.goto('/');
  await signIn(page);
  await openAuthorFields(page);
  const project = newProjectField(page, 'name');
  await project.pressSequentially('my-pro');
  state.answer = 'refuses';
  await endSignIn(page, state);
  await expect(page.getByText('You are signed out.')).toBeVisible();

  await page.keyboard.type('ject');
  await expect(project).toHaveValue('my-project');

  await button(page, 'Cancel').click();
  await expect(page.getByRole('dialog')).toBeHidden();
  const author = await openAuthorFields(page);
  await expect(author.name).toHaveValue('');
  await expect(author.email).toHaveValue('');
});

test('an open form follows the sign-in until an author is typed', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showDirectoryPicker', {
      value: () => navigator.storage.getDirectory(),
    });
  });
  const state = await signInService(page);
  await page.clock.install();
  await page.goto('/');
  await signIn(page);
  const author = await openAuthorFields(page);
  const project = newProjectField(page, 'name');
  await project.fill('local-project');
  const create = button(page, 'Create project');

  state.person = 'Ann Married';
  await endSignIn(page, state);
  await expect(author.name).toHaveValue('ann married');

  state.answer = 'refuses';
  await endSignIn(page, state);
  await expect(author.name).toHaveValue('');
  await expect(author.email).toHaveValue('');
  await expect(project).toHaveValue('local-project');
  await create.click();
  await expect(author.name).toHaveAttribute('aria-invalid', 'true');

  await author.name.fill('Pen Name');
  await author.email.fill('pen@example.com');
  await rememberAuthor(page);
  await create.click();
  await expect(page.getByRole('dialog')).toBeHidden({ timeout: 30_000 });
  await expect
    .poll(() =>
      readProjectFile(page, '.rapid-git/config', { duringSave: true }),
    )
    .toMatch(/email = pen@example\.com\s+name = Pen Name/);
  expect(await storedAuthor(page)).toBe(
    JSON.stringify({ authorName: 'Pen Name', authorEmail: 'pen@example.com' }),
  );
});

test('an open form keeps a typed author that the sign-in proposes later', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showDirectoryPicker', {
      value: () => navigator.storage.getDirectory(),
    });
  });
  const state = await signInService(page);
  await page.clock.install();
  await page.goto('/');
  await signIn(page);
  const author = await openAuthorFields(page);
  await newProjectField(page, 'name').fill('local-project');
  await author.email.fill('ben@example.com');

  state.person = 'Ben Builder';
  await endSignIn(page, state);
  await expect(author.name).toHaveValue('ben builder');
  state.answer = 'refuses';
  await endSignIn(page, state);
  await expect(author.name).toHaveValue('');
  await expect(author.email).toHaveValue('ben@example.com');

  await author.name.fill('Pen Name');
  await rememberAuthor(page);
  await button(page, 'Create project').click();
  await expect(page.getByRole('dialog')).toBeHidden({ timeout: 30_000 });
  await expect
    .poll(() => storedAuthor(page))
    .toBe(
      JSON.stringify({
        authorName: 'Pen Name',
        authorEmail: 'ben@example.com',
      }),
    );
});

test('a slow and incomplete first sign-in signs nobody in', async ({
  page,
}) => {
  const state = await signInService(page, 'incomplete');
  await page.clock.install();
  await page.goto('/');
  // The client takes a sign-in for ended after more than twice its lifetime.
  state.beforeStart = () => page.clock.fastForward('10:10');
  await signIn(page);

  await expect(notice(page)).toContainText('You are not signed in.');
  await page.clock.fastForward('05:01');
  const author = await openAuthorFields(page);
  await expect(author.name).toHaveValue('');
  await expect(page.getByText('You are not signed in.')).toBeVisible();
  expect(state.renewals).toBe(0);
});

test('a first sign-in that stays incomplete signs nobody in later', async ({
  page,
}) => {
  const state = await signInService(page, 'incomplete');
  await page.clock.install();
  await page.goto('/');
  await signIn(page);
  await expect(notice(page)).toContainText('You are not signed in.');

  await page.clock.fastForward('05:01');
  const author = await openAuthorFields(page);
  await expect(author.name).toHaveValue('');
  await expect(page.getByText('You are not signed in.')).toBeVisible();
  expect(state.renewals).toBe(0);
  await button(page, 'Cancel').click();

  state.start = 'works';
  await button(page, 'Sign in').click();
  await signIn(page);
  await expect(notice(page)).toBeHidden();
});

test('a sign-in page that cannot be opened is reported and can be tried again', async ({
  page,
}) => {
  const state = await openWithUnsavedText(page);
  state.answer = 'refuses';
  await endSignIn(page, state);
  const freeStorage = await fillStorage(page);

  await button(page, 'Sign in').click();
  await button(page, 'Sign in without saving').click();

  await expect(notice(page)).toContainText(
    'The sign-in page could not be opened.',
  );
  await expect(slideEditor(page)).toContainText(typed);

  await freeStorage();
  await button(page, 'Sign in').click();
  await button(page, 'Sign in without saving').click();
  await expect(signInPage(page)).toBeVisible();
});

test('the app opens and says so when the first sign-in page cannot be opened', async ({
  page,
}) => {
  await signInService(page);
  await page.addInitScript(() => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith('kc-callback-')) {
        throw new DOMException('The storage is full.', 'QuotaExceededError');
      }
      setItem.call(this, key, value);
    };
  });
  await page.goto('/');

  await expect(notice(page)).toContainText('You are not signed in.');
  await expect(notice(page)).toContainText(
    'The sign-in page could not be opened.',
  );
  await openSandbox(page);
});

test('signing in asks first while the service may be down', async ({
  page,
}) => {
  const state = await openWithUnsavedText(page);
  await expect(await saveFiles(page)).toBeHidden();
  state.answer = 'unreachable';
  await endSignIn(page, state);
  await expect(notice(page)).toContainText(
    'Your sign-in could not be renewed.',
  );

  await button(page, 'Sign in').click();
  const question = page.getByRole('dialog');
  await expect(question).toContainText('The sign-in service may be down.');
  await expect(question).not.toContainText('Text that is not saved');
  await button(page, 'Cancel').click();
  await expect(question).toBeHidden();
  await slideEditor(page).click();
  await page.keyboard.press('Control+End');
  await typeOn(page);

  // With text that is not saved, one question names both consequences.
  await button(page, 'Sign in').click();
  await expect(question).toContainText('The sign-in service may be down.');
  await expect(question).toContainText('Text that is not saved is lost');
  await button(page, 'Sign in without saving').click();
  await expect(signInPage(page)).toBeVisible();
});

for (const start of ['denied', 'unreachable'] as const) {
  test(`the app can be used without a sign-in when the first one is ${start}`, async ({
    page,
  }) => {
    const state = await signInService(page, start);
    await page.goto('/');
    await signIn(page);

    await expect(notice(page)).toContainText('You are not signed in.');
    await openSandbox(page);
    await expect(slideEditor(page)).toBeVisible();

    state.start = 'works';
    await button(page, 'Sign in').click();
    if (start === 'unreachable') {
      await expect(page.getByRole('dialog')).toContainText(
        'The sign-in service may be down.',
      );
      await button(page, 'Open sign-in page').click();
    }
    await signIn(page);
    await expect(notice(page)).toBeHidden();
  });
}

test('a renewed sign-in shows nothing', async ({ page }) => {
  const state = await openWithUnsavedText(page);
  await endSignIn(page, state);

  await typeOn(page);
  await expect(notice(page)).toBeHidden();
});
