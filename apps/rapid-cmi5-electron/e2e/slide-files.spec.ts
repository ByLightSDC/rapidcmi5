import { firstEditor } from './first-editor';
import { expect } from '@playwright/test';
import git from 'isomorphic-git';
import fs from 'node:fs';
import path from 'node:path';
import {
  makeListedProject,
  projectId,
  recentProject,
  test,
} from './app-profile';

const author = { name: 'Author', email: 'author@example.com' };

test('slides with any file ending show their text and keep it in a save', async ({
  profile,
}) => {
  await makeListedProject(profile);
  const dir = path.join(profile.projects, projectId);
  const files = ['first.MD', 'second.mdx', 'third.markdown', 'fourth.txt'];
  const slides = [...files, './/fifth.mdx', 'last.md'].map((name) => ({
    slideTitle: path.parse(name).name,
    filepath: `maps/intro/${name}`,
  }));
  const course = {
    courseTitle: 'Maps',
    courseId: 'https://example.com/maps',
    blocks: [
      {
        blockName: 'Maps',
        aus: [{ auName: 'intro', dirPath: 'maps/intro', slides }],
      },
    ],
  };
  fs.mkdirSync(path.join(dir, 'maps/intro'), { recursive: true });
  // Every JSON text is also YAML.
  fs.writeFileSync(path.join(dir, 'maps/RC5.yaml'), JSON.stringify(course));
  for (const { slideTitle, filepath } of slides)
    fs.writeFileSync(path.join(dir, filepath), `Text of ${slideTitle}\n`);
  for (const filepath of [
    'maps/RC5.yaml',
    ...slides.map((slide) => path.posix.normalize(slide.filepath)),
  ])
    await git.add({ fs, dir, filepath });
  await git.commit({ fs, dir, message: 'Course', author });

  const app = await profile.launch();
  const page = await firstEditor(app);
  await recentProject(page, projectId).click();
  const editor = page.getByRole('textbox', { name: 'editable markdown' });
  const slideInTree = (title: string) =>
    page
      .getByRole('tree', { name: 'directory tree' })
      .getByRole('treeitem', { name: title });
  for (const { slideTitle } of slides) {
    await slideInTree(slideTitle).click();
    await expect(editor).toHaveText(`Text of ${slideTitle}`);
  }

  await editor.click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type(' and more');
  await page.getByRole('button', { name: 'Save Files', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(
    page.getByRole('button', { name: 'Saving', exact: true }),
  ).toBeHidden();
  await expect(dialog).toBeHidden();

  const read = (name: string) =>
    fs.readFileSync(path.join(dir, 'maps/intro', name), 'utf8').trim();
  await expect.poll(() => read('last.md')).toBe('Text of last and more');
  // The save gives every slide the ending of a new one. A name that has this
  // ending already keeps its spelling.
  expect(fs.readdirSync(path.join(dir, 'maps/intro')).sort()).toEqual([
    'fifth.md',
    'first.MD',
    'fourth.md',
    'last.md',
    'second.md',
    'third.md',
  ]);
  expect(read('first.MD')).toBe('Text of first');
  for (const name of ['second', 'third', 'fourth', 'fifth'])
    expect(read(`${name}.md`)).toBe(`Text of ${name}`);
});
