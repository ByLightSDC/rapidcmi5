import { expect, Page, test } from '@playwright/test';
import * as git from 'isomorphic-git';
import { createFsFromVolume, Volume } from 'memfs';
import {
  createFirstCourse,
  openProject,
  readProjectFile,
} from './support/project';
import {
  animated,
  openAnimation,
  slide as animatedSlide,
} from './support/clearAnimation';
import {
  richText,
  saveButton,
  slidePath,
  typeAfter,
  writeFiles,
} from './support/slides';

const slide = slidePath(1);
const text = 'Harbour\n';
const repo = '/project';

/** The text of the slide in the last commit of the project. */
async function committedSlide(page: Page) {
  const files = await page.evaluate(async () => {
    const found: [string, number[]][] = [];
    const read = async (folder: FileSystemDirectoryHandle, path: string) => {
      for await (const [name, handle] of folder.entries()) {
        const place = `${path}/${name}`;
        if (handle instanceof FileSystemDirectoryHandle) {
          await read(handle, place);
        } else if (handle instanceof FileSystemFileHandle) {
          const bytes = await (await handle.getFile()).arrayBuffer();
          found.push([place, Array.from(new Uint8Array(bytes))]);
        }
      }
    };
    const root = await navigator.storage.getDirectory();
    const project = await root.getDirectoryHandle('local-project');
    await read(await project.getDirectoryHandle('.rapid-git'), '');
    return found;
  });
  const volume = new Volume();
  for (const [path, bytes] of files) {
    const place = repo + path;
    volume.mkdirSync(place.slice(0, place.lastIndexOf('/')), {
      recursive: true,
    });
    volume.writeFileSync(place, Buffer.from(bytes));
  }
  const place = { fs: createFsFromVolume(volume), gitdir: repo };
  const oid = await git.resolveRef({ ...place, ref: 'HEAD' });
  const { blob } = await git.readBlob({ ...place, oid, filepath: slide });
  return new TextDecoder().decode(blob);
}

async function openSaveDialog(page: Page) {
  await expect(saveButton(page)).toBeEnabled();
  await saveButton(page).click();
  return page.getByRole('dialog');
}

async function commitSave(page: Page) {
  const dialog = await openSaveDialog(page);
  await dialog.getByRole('checkbox', { name: 'Commit Changes' }).check();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(
    page.getByText('Files Saved & Committed Locally', { exact: true }),
  ).toBeVisible();
  await expect(dialog).toBeHidden();
}

/** Types in the slide and undoes it, and saves with a commit. */
async function undoAndSave(page: Page) {
  // The check of the text below does not see a space that is left at its end.
  await typeAfter(page, 'Harbour', 'lights');
  // The typing can take more than one step to undo.
  await expect(async () => {
    await page.keyboard.press('ControlOrMeta+z');
    await expect(richText(page)).toHaveText('Harbour', { timeout: 200 });
  }).toPass();
  await commitSave(page);
}

// Creating a course stages its files, and no commit follows. So the slide has
// an older staged text as soon as its file changes.
test('an undone edit in a new course is committed with the file on disk', async ({
  page,
}) => {
  await createFirstCourse(page, 'work');
  await writeFiles(page, { [slide]: text });
  await openProject(page);
  await expect(richText(page)).toHaveText('Harbour');

  await undoAndSave(page);

  expect(await committedSlide(page)).toBe(text);
  expect(await readProjectFile(page, slide)).toBe(text);
});

test('an undone edit is committed when the last commit has another text', async ({
  page,
}) => {
  await createFirstCourse(page, 'work');
  await typeAfter(page, await richText(page).innerText(), ' first');
  const dialog = await openSaveDialog(page);
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
  const first = await committedSlide(page);
  await writeFiles(page, { [slide]: text });
  await openProject(page);
  await expect(richText(page)).toHaveText('Harbour');

  await undoAndSave(page);

  expect(first).not.toBe(text);
  expect(await committedSlide(page)).toBe(text);
});

// The settings of an animation are not in the text that the editor shows.
test('an animation setting that was put back is committed with the file', async ({
  page,
}) => {
  await createFirstCourse(page, 'work');
  await writeFiles(page, {
    [slide]: animatedSlide(['one'], [animated('one', 'Harbour')]),
  });
  await openProject(page);
  const row = await openAnimation(page, 1);
  const duration = row.getByLabel('Duration (s)');
  // The first save gives the slide the spelling of the editor.
  await duration.fill('2');
  await commitSave(page);
  const spelled = await readProjectFile(page, slide);
  const changed = spelled?.replace('Harbour', 'Lighthouse') ?? '';
  expect(changed).toContain('duration: 2');
  await writeFiles(page, { [slide]: changed });
  await openProject(page);
  await expect(richText(page)).toContainText('Lighthouse');

  await openAnimation(page, 1);
  await duration.fill('3');
  await duration.fill('2');
  await commitSave(page);

  expect(await committedSlide(page)).toBe(changed);
  expect(await readProjectFile(page, slide)).toBe(changed);
});
