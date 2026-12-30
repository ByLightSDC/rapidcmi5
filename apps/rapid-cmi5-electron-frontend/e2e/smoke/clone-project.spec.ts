import { expect, Page, test } from './support/test';
import { createGitRemote, type GitRemote } from '../git-remote';
import {
  cloneDialog,
  cloneField,
  cloneProject,
  fillClone,
  pressClone,
  recentProject,
  showTool,
  startClone,
  toRecentProjects,
} from '../screens';

// The unit tests hold the cases of a clone. The first two here show what only a
// browser does: it asks the server before a request with a sign-in crosses to
// another site, and it gives the page no reason when a request does not get
// through. The last one holds the name that the project of a clone gets.

const remoteUrl = 'https://git.example.org/team/networks.git';
const account = { user: 'author', password: 'made-up' };

/** Has the remote answer the page, after a first answer that a case can set. */
async function serve(page: Page, remote: GitRemote) {
  const first: { answer?: 'missing' | 'cut' } = {};
  await page.route(`${remoteUrl}/**`, (route) => {
    const request = route.request();
    const { answer } = first;
    first.answer = undefined;
    if (answer === 'cut') return route.abort();
    return route.fulfill({
      ...(answer === 'missing'
        ? { status: 404 }
        : (remote.answer(
            request.url(),
            request.postDataBuffer(),
            false,
            request.headers()['authorization'],
          ) ?? { status: 403 })),
      headers: { 'access-control-allow-origin': '*' },
    });
  });
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showDirectoryPicker', {
      value: () => navigator.storage.getDirectory(),
    });
  });
  return first;
}

const expectOpened = async (page: Page) => {
  await expect(cloneDialog(page)).toBeHidden({ timeout: 30_000 });
  await expect(page).toHaveTitle('networks · RapidCMI5');
};

test('an open repository is cloned without a sign-in, and only once', async ({
  page,
}) => {
  const remote = createGitRemote();
  try {
    remote.commit({ 'notes.md': 'First\n' });
    const first = await serve(page, remote);
    first.answer = 'missing';
    await page.goto('/');
    await cloneProject(page, { url: remoteUrl });
    await expect(cloneField(page, 'url')).toHaveAccessibleDescription(
      /^No repository was found at this URL/,
    );

    first.answer = 'cut';
    await pressClone(page);
    await expect(cloneDialog(page).getByRole('alert')).toBeVisible();

    await pressClone(page);
    await expectOpened(page);
    expect(remote.signIns).toEqual([]);

    await toRecentProjects(page);
    await cloneProject(page, { url: remoteUrl });
    await expect(cloneField(page, 'name')).toBeFocused();
    await expect(cloneField(page, 'name')).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    await cloneDialog(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(recentProject(page, 'networks')).toHaveCount(1);
  } finally {
    remote.remove();
  }
});

test('a private repository asks for the sign-in until it is right', async ({
  page,
}) => {
  const remote = createGitRemote(account);
  try {
    remote.commit({ 'notes.md': 'First\n' });
    await serve(page, remote);
    await page.goto('/');
    await cloneProject(page, { url: remoteUrl });
    await expect(cloneField(page, 'user')).toHaveAccessibleDescription(
      /This server asks you to sign in/,
    );

    await fillClone(page, { ...account, password: 'mistyped' });
    await pressClone(page);
    await expect(cloneField(page, 'password')).toHaveAccessibleDescription(
      /This server refused the sign-in/,
    );

    await fillClone(page, { password: account.password });
    await pressClone(page);
    await expectOpened(page);
  } finally {
    remote.remove();
  }
});

test('a clone named with a space and a capital gets a name that a folder can have', async ({
  page,
}) => {
  const remote = createGitRemote();
  try {
    remote.commit({ 'notes.md': 'First\n' });
    await serve(page, remote);
    await page.goto('/');
    await cloneProject(page, { url: remoteUrl, name: 'new Repo' });
    await expect(cloneDialog(page)).toBeHidden({ timeout: 30_000 });
    await showTool(page, 'git');
    await expect(
      page.getByRole('heading', { level: 1, name: 'new-repo', exact: true }),
    ).toBeVisible();
  } finally {
    remote.remove();
  }
});

test('Clone keeps its introductory message at the field text size', async ({
  page,
}) => {
  await page.goto('/');
  await startClone(page);
  const size = (element: Element) => getComputedStyle(element).fontSize;
  const message = cloneDialog(page).getByText(/^Copies a Git repository/);
  expect(await message.evaluate(size)).toBe(
    await cloneField(page, 'url').evaluate(size),
  );
});
