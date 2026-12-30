import { expect, test } from './support/test';
import {
  courseDirectory,
  createFirstCourse,
  openProject,
  readProjectFile,
  renameCourse,
} from './support/project';

test('a refused folder creation leaves the same name available for a retry', async ({
  page,
}) => {
  await createFirstCourse(page);
  await openProject(page);
  await expect(courseDirectory(page)).toHaveAccessibleDescription('first');
  await page.evaluate(() => {
    const prototype = FileSystemDirectoryHandle.prototype;
    const getDirectory = prototype.getDirectoryHandle;
    prototype.getDirectoryHandle = async function (name, options) {
      if (options?.create && name === 'renamed') {
        prototype.getDirectoryHandle = getDirectory;
        document.documentElement.dataset.refused = name;
        throw new DOMException('Folder creation refused.', 'NotAllowedError');
      }
      return getDirectory.call(this, name, options);
    };
  });
  await renameCourse(page, 'Renamed');
  await expect(page.locator('html')).toHaveAttribute('data-refused', 'renamed');
  await expect(page.getByText(/The course could not be renamed/)).toBeVisible();
  await expect(courseDirectory(page)).toHaveAccessibleDescription('first');
  expect(await readProjectFile(page, 'renamed/RC5.yaml')).toBeNull();
  await renameCourse(page, 'Renamed');
  await expect(courseDirectory(page)).toHaveAccessibleDescription('renamed');
  expect(await readProjectFile(page, 'renamed/RC5.yaml')).toContain(
    'renamed/introduction/slide-1.md',
  );
});
