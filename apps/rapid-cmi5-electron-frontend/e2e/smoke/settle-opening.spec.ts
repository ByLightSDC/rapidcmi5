import { settleOpening } from '@rapid-cmi5/storage-contract';
import { expect, test } from './support/test';
import { openSample, pickFolder } from '../screens';

test('a folder that is no project is read as a failed opening', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showDirectoryPicker', {
      value: () => navigator.storage.getDirectory(),
    });
  });
  await page.goto('/');
  await pickFolder(page);
  expect(await settleOpening(page, expect)).toMatch(
    /^the editor showed the error "Couldn't open [^]+"$/,
  );
});

test('a tutorial whose storage does not open is read as a failed opening', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (name, version) {
      if (name === 'rc5DB')
        throw new DOMException('Storage is blocked', 'UnknownError');
      return open.call(this, name, version);
    };
  });
  await page.goto('/');
  await openSample(page);
  expect(await settleOpening(page, expect)).toMatch(
    /^the editor showed the error "Couldn't open RapidCMI5 tutorial: .+"$/,
  );
});

test('a slide without its file is an opened project, and another alert is not', async ({
  page,
}) => {
  const missing =
    'The file "first/one.md" of this slide is missing. Put the file back and open the course again, or delete the slide in the Course outline.';
  const show = (...alerts: string[]) =>
    page.setContent(`
      <button data-testid="course-outline">Course</button>
      <button data-testid="create-lesson">Lesson</button>
      <nav aria-label="Lesson Navigation">
        <ul role="tree"><li role="treeitem">Introduction</li></ul>
      </nav>
      ${alerts.map((text) => `<div role="alert">${text}<button>Preview</button></div>`).join('')}
    `);
  await show(missing);
  expect(await settleOpening(page, expect)).toBeNull();
  await show(missing, 'The disk failed.');
  expect(await settleOpening(page, expect)).toMatch(
    /the error "The disk failed/,
  );
  await show('The file "first/one.md" of this slide is missing.');
  expect(await settleOpening(page, expect)).toMatch(/is missing/);
});

test('the same words elsewhere are no failed opening', async ({ page }) => {
  // The parts of an editor that is ready, beside a text for screen readers and
  // content of a lesson.
  await page.setContent(`
    <section aria-label="Recent projects">
      <div role="status">Couldn't open Networks: it was not found</div>
    </section>
    <button data-testid="course-outline">Course</button>
    <button data-testid="create-lesson">Lesson</button>
    <button>Save Files</button>
    <nav aria-label="Lesson Navigation">
      <ul role="tree"><li role="treeitem">Introduction</li></ul>
    </nav>
    <h2>Can't open this lesson</h2>
  `);
  expect(await settleOpening(page, expect)).toBeNull();
});
