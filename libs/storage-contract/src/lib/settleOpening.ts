import type { Expect, Page } from '@playwright/test';

/**
 * How long a run waits for any one thing before it counts as hung. A run that
 * works never waits this long, however busy the machine is. The limit is
 * twice the ninety seconds after which the editor gives up on a step of an
 * opening and says so, so that a stalled opening is read as what the author
 * sees.
 */
export const hungAfter = 180_000;

/**
 * What one slide says in place of its text when its file is gone. The project
 * is open then, and the checks of the files tell what was lost.
 */
const slideWithoutFile =
  /^The file ".+" of this slide is missing\. Put the file back and open the course again, or delete the slide in the Course outline\./;

/**
 * Waits until the opening of a project ends in the editor and returns null,
 * or what the author saw instead of a clean opening. The editor shows the
 * designer last, after any dialog about the project, but it can show it before
 * the lessons of the course have loaded. Until then the lessons panel holds
 * what it held before, which is no course or the course of the last visit,
 * while the button for a new lesson already tells whether a course is
 * selected. So the opening ends when the two agree, or with an error. A
 * selected course has opened only when the panel lists its lessons, because
 * the panel shows an error of its own in their place when it cannot. A
 * success message is not an answer, because the editor shows one whether or
 * not the course loads. The caller's `expect` holds the time limit, and an
 * editor that never ends the opening fails the run in the harness, outside
 * any mark.
 */
export async function settleOpening(page: Page, expect: Pick<Expect, 'poll'>) {
  const designer = page.getByTestId('course-outline');
  const selected = page.getByTestId('create-lesson');
  const noCourse = page.getByText('Please create a course to get started.');
  // A dialog about the project hides the page behind it from assistive tools.
  const behindDialog = { includeHidden: true };
  const lessons = page
    .getByRole('navigation', { name: 'Lesson Navigation', ...behindDialog })
    .getByRole('treeitem', behindDialog);
  const courseClosed = page.getByText(/^The course ".+" could not be read/);
  const lessonsFailed = page.getByTestId('lesson-tree-error');
  const ready = page.getByRole('button', {
    name: 'Save Files',
    exact: true,
    ...behindDialog,
  });
  // The slide then has no editor, and no button to save it.
  const missingSlide = page
    .getByRole('alert')
    .filter({ hasText: slideWithoutFile });
  const dialog = page.getByRole('dialog').getByRole('heading');
  // The start screen says beside a project, or below the button for a folder,
  // why it did not open. Other content can use the same words.
  const notOpened = page
    .getByRole('region', {
      name: 'Recent projects',
      exact: true,
      ...behindDialog,
    })
    .locator('[data-row-message], [data-pick-message]');
  const failed = page
    .getByRole('alert')
    .filter({ hasNotText: /successfully/ })
    .filter({ hasNotText: slideWithoutFile })
    .or(page.getByText(/^Failed to /))
    .or(notOpened)
    .or(courseClosed)
    .or(lessonsFailed);
  await expect
    .poll(
      async () => {
        if (await failed.count()) return true;
        if (!(await designer.isVisible())) return false;
        return (await selected.isVisible())
          ? (await ready.or(missingSlide).first().isVisible()) &&
              (await lessons.count()) > 0 &&
              !(await noCourse.isVisible())
          : noCourse.isVisible();
      },
      { message: 'the opening ends' },
    )
    .toBe(true);
  const seen: string[] = [];
  if (await dialog.count())
    seen.push(`the dialog "${await dialog.first().innerText()}"`);
  if (await noCourse.isVisible()) seen.push('no course');
  if (await failed.count())
    seen.push(`the error "${await failed.first().innerText()}"`);
  return seen.length ? `the editor showed ${seen.join(' and ')}` : null;
}
