import { expect, test } from '@playwright/test';
import { createGitRemote } from '../git-remote';
import { readProjectFile } from './support/project';

const remoteUrl = 'https://git.example.org/course.git';
const slide = 'course/lesson/one.md';
const courseFile = (title: string) => `courseTitle: ${title}
courseId: https://example.com/course
blocks:
  - blockName: course
    aus:
      - auName: Lesson
        dirPath: course/lesson
        slides:
          - slideTitle: One
            type: slide
            filepath: ${slide}
`;

test('a save after a pull keeps what the remote changed in the open course', async ({
  page,
}) => {
  const remote = createGitRemote();
  try {
    remote.commit({
      'course/RC5.yaml': courseFile('Course'),
      [slide]: 'The first text\n',
    });
    await page.route(`${remoteUrl}/**`, (route) => {
      const request = route.request();
      const answer = remote.answer(request.url(), request.postDataBuffer());
      return route.fulfill({
        ...(answer ?? { status: 403 }),
        headers: { 'access-control-allow-origin': '*' },
      });
    });
    await page.addInitScript(() => {
      Object.defineProperty(window, 'showDirectoryPicker', {
        value: () => navigator.storage.getDirectory(),
      });
    });
    await page.goto('/');
    await page.getByTestId('clone-repo-button').click();
    const dialog = page.getByRole('dialog');
    await dialog.getByTestId('field-repoRemoteUrl').fill(remoteUrl);
    await dialog.getByTestId('field-repoDirName').fill('local-project');
    await dialog.getByTestId('field-repoBranch').fill('work');
    await dialog.getByTestId('view-expand').click();
    await dialog.getByTestId('field-repoUsername').fill('author');
    await dialog.getByTestId('field-repoPassword').fill('test');
    await dialog.getByTestId('field-authorName').fill('Smoke Author');
    await dialog.getByTestId('field-authorEmail').fill('author@example.com');
    await dialog.getByTestId('submit-button').click();
    await expect(dialog).toBeHidden({ timeout: 30_000 });

    await page.getByRole('button', { name: 'select-design' }).click();
    const editor = page.getByRole('textbox', { name: 'editable markdown' });
    await expect(editor).toContainText('The first text');

    await page.getByTestId('git-editor-button').click();
    remote.commit({
      'course/RC5.yaml': courseFile('Remote title'),
      [slide]: 'The text of the remote\n',
    });
    await page.getByRole('button', { name: 'Pull from Remote' }).click();
    await dialog.getByTestId('field-repoUsername').fill('author');
    await dialog.getByTestId('field-repoPassword').fill('test');
    await dialog.getByTestId('submit-button').click();
    await expect(dialog).toBeHidden();

    await page.getByRole('button', { name: 'select-design' }).click();
    await expect(editor).toContainText('The text of the remote');
    await editor.getByText('The text of the remote').click();
    await page.keyboard.press('End');
    await page.keyboard.type(' and of the author');
    await page.getByRole('button', { name: 'Save Files', exact: true }).click();
    await dialog.getByRole('checkbox', { name: 'Commit' }).uncheck();
    await dialog.getByRole('checkbox', { name: 'Push' }).uncheck();
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(dialog).toBeHidden();

    expect(await readProjectFile(page, slide)).toContain(
      'The text of the remote and of the author',
    );
    expect(await readProjectFile(page, 'course/RC5.yaml')).toContain(
      'courseTitle: Remote title',
    );
  } finally {
    remote.remove();
  }
});
