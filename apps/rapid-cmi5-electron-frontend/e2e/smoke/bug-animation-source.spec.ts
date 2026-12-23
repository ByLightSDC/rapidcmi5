import { expect, Page, test } from '@playwright/test';
import { load } from 'js-yaml';
import {
  createFirstCourse,
  openProject,
  readProjectFile,
} from './support/project';

const slidePath = 'first/introduction/slide-1.md';
const body = '\n\nIntro\n\n:::anim{#anim_a}\nMorning visit\n:::\n\nEvening';

const entry = [
  '  - id: anim_1',
  '    order: 1',
  '    targetNodeKey: ""',
  '    directiveId: anim_a',
  '    entranceEffect: fadeIn',
  '    trigger: onSlideOpen',
  '    duration: 1',
  '    delay: 0',
  '    enabled: true',
].join('\n');

const slideWith = (fields: string) => `---\n${fields}\n---${body}`;

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true });
}

function editor(page: Page) {
  return page.getByRole('textbox', { name: 'editable markdown' });
}

function treeSlide(page: Page, number: number) {
  return page
    .getByTestId('course-tree')
    .getByText(`Slide ${number}`, { exact: true });
}

function writeSlide(page: Page, file: string, text: string) {
  return page.evaluate(
    async ({ file, text }) => {
      let folder = await navigator.storage.getDirectory();
      for (const name of ['local-project', 'first', 'introduction']) {
        folder = await folder.getDirectoryHandle(name);
      }
      const handle = await folder.getFileHandle(file);
      const writer = await handle.createWritable();
      await writer.write(text);
      await writer.close();
    },
    { file, text },
  );
}

// The slide is written to the project folder as another tool would, then opened.
async function openSlide(page: Page, text: string) {
  expect(await readProjectFile(page, slidePath)).not.toBeNull();
  await writeSlide(page, 'slide-1.md', text);
  expect(await readProjectFile(page, slidePath)).toBe(text);
  await openProject(page);
  await expect(button(page, 'Save Files')).toBeVisible({ timeout: 30_000 });
  await treeSlide(page, 1).click();
  await expect(
    editor(page).getByText('Morning visit', { exact: true }),
  ).toBeVisible();
}

async function append(page: Page, paragraph: string, suffix: string) {
  await editor(page).getByText(paragraph, { exact: true }).click();
  await page.keyboard.press('End');
  await page.keyboard.type(suffix);
  await expect(
    editor(page).getByText(paragraph + suffix, { exact: true }),
  ).toBeVisible();
}

async function writeSource(page: Page, text: string) {
  await button(page, 'Edit Markdown').click();
  const source = page.locator('.cm-content').first();
  await source.fill(text);
  await expect(source.locator('.cm-line')).toHaveText(text.split('\n'));
}

async function save(page: Page) {
  await expect(button(page, 'Save Files')).toBeEnabled();
  await button(page, 'Save Files').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox').check();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(button(page, 'Save Files')).toBeDisabled();
}

function animationsIn(text: string | null) {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(text ?? '');
  if (!match) throw new Error('The slide has no frontmatter.');
  const fields = load(match[1]);
  if (!fields || typeof fields !== 'object' || !('animations' in fields)) {
    return undefined;
  }
  return fields.animations;
}

// The editor writes the node key it finds for each target, so it is left out of comparisons.
function withoutNodeKeys(animations: unknown) {
  if (!Array.isArray(animations)) return animations;
  return animations.map((animation: unknown) =>
    animation && typeof animation === 'object'
      ? Object.fromEntries(
          Object.entries(animation).filter(([key]) => key !== 'targetNodeKey'),
        )
      : animation,
  );
}

// Every case edits a paragraph of the body, so the body is checked whole before the frontmatter is compared.
function expectBody(saved: string | null, edited: string) {
  expect(saved?.slice(-edited.length)).toBe(edited);
}

const secondPath = 'first/introduction/slide-2.md';

// Slide 2 is made and saved once, and each case starts from the bytes it was saved with.
async function addSecondSlide(page: Page) {
  await createFirstCourse(page);
  await button(page, 'Add Slide').click();
  await expect(treeSlide(page, 2)).toBeVisible();
  await writeSource(page, 'Afternoon');
  await button(page, 'Edit Rich Text').click();
  await expect(
    editor(page).getByText('Afternoon', { exact: true }),
  ).toBeVisible();
  await save(page);
  const second = await readProjectFile(page, secondPath);
  if (second === null) throw new Error('Slide 2 was not saved.');
  expect(second.split('Afternoon')).toHaveLength(2);
  return second;
}

async function leaveAndSaveAnother(page: Page, text: string, second: string) {
  await writeSlide(page, 'slide-2.md', second);
  expect(await readProjectFile(page, secondPath)).toBe(second);
  await openSlide(page, text);
  await treeSlide(page, 2).click();
  await expect(
    editor(page).getByText('Afternoon', { exact: true }),
  ).toBeVisible();
  await append(page, 'Afternoon', ' later');
  await save(page);
  expect(await readProjectFile(page, secondPath)).toBe(
    second.replace('Afternoon', 'Afternoon later'),
  );
  const saved = await readProjectFile(page, slidePath);
  expectBody(saved, body);
  return saved;
}

const comments = '# Trip itinerary\ntitle: "Trip"   # shown in the menu\n';

// Both inputs are opened in one project, and the slide without animations is checked first as the control.
test('the comments of an animated slide are kept when another slide is saved as those of a slide without animations are', async ({
  page,
}) => {
  const second = await addSecondSlide(page);
  const plain = slideWith(comments);
  expect(await leaveAndSaveAnother(page, plain, second)).toBe(plain);
  const original = slideWith(`${comments}\nanimations:\n${entry}`);
  const saved = await leaveAndSaveAnother(page, original, second);
  const at = saved?.indexOf('animations:') ?? -1;
  expect(at).toBeGreaterThan(0);
  const head = saved?.slice(0, at);
  // The author loses the comments and spacing of an animated slide they only looked at.
  test.fail(true, 'Opening an animated slide rewrites its other fields.');
  expect(head).toBe(original.slice(0, original.indexOf('animations:')));
});

async function editNextParagraph(page: Page, text: string) {
  await openSlide(page, text);
  await append(page, 'Evening', ' later');
  await save(page);
  const saved = await readProjectFile(page, slidePath);
  expectBody(saved, body.replace('Evening', 'Evening later'));
  return saved;
}

// Both lists are opened in one project, and the valid list is checked first as the control.
test('an animation list the editor cannot read is kept when a paragraph is edited as a valid list is', async ({
  page,
}) => {
  await createFirstCourse(page);
  const valid = slideWith(`title: Trip\nanimations:\n${entry}`);
  expect(
    withoutNodeKeys(animationsIn(await editNextParagraph(page, valid))),
  ).toEqual(withoutNodeKeys(animationsIn(valid)));
  const list = entry.replace('duration: 1', 'duration: 1s');
  const original = slideWith(`title: Trip\nanimations:\n${list}`);
  const expected = animationsIn(original);
  expect(expected).toStrictEqual([
    {
      id: 'anim_1',
      order: 1,
      targetNodeKey: '',
      directiveId: 'anim_a',
      entranceEffect: 'fadeIn',
      trigger: 'onSlideOpen',
      duration: '1s',
      delay: 0,
      enabled: true,
    },
  ]);
  const animations = animationsIn(await editNextParagraph(page, original));
  // The author loses every animation of the slide without a word when one value is malformed.
  test.fail(true, 'An unreadable animation list is removed on save.');
  expect(animations).toStrictEqual(expected);
});

// Older slides name their target by node key alone, without a directive ID.
const legacy = slideWith(
  `title: Trip\nanimations:\n${entry
    .replace('targetNodeKey: ""', 'targetNodeKey: "7"')
    .replace('    directiveId: anim_a\n', '')}`,
);

async function editLegacyInSource(page: Page, from: string, to: string) {
  await openSlide(page, legacy);
  const edited = legacy.replace(from, to);
  expect(edited).not.toBe(legacy);
  await writeSource(page, edited);
  await save(page);
  await button(page, 'Edit Rich Text').click();
  await append(page, 'Evening', ' later');
  await save(page);
  const saved = await readProjectFile(page, slidePath);
  expectBody(saved, body.replace('Evening', 'Evening later'));
  const animations = animationsIn(saved);
  if (!Array.isArray(animations) || animations.length !== 1) {
    throw new Error('The slide does not hold exactly one animation.');
  }
  return animations[0];
}

// Both edits are made in one project, and the duration edit is checked first as the control.
test('an older animation keeps a target key changed in source as it keeps a changed duration', async ({
  page,
}) => {
  await createFirstCourse(page);
  expect(legacy).not.toContain('directiveId');
  expect(
    await editLegacyInSource(page, 'duration: 1', 'duration: 2'),
  ).toMatchObject({ duration: 2, targetNodeKey: '7' });
  const animation = await editLegacyInSource(
    page,
    'targetNodeKey: "7"',
    'targetNodeKey: "9"',
  );
  // The author's new target for an older animation is replaced by the one the editor remembers.
  test.fail(true, 'A target key edited in source reverts on save.');
  expect(animation).toMatchObject({ targetNodeKey: '9' });
});
