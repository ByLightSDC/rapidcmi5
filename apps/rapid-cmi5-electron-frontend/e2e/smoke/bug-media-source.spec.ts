import { expect, Page, test } from '@playwright/test';
import {
  createFirstCourse,
  openProject,
  readProjectFile,
} from './support/project';

const slidePath = 'first/introduction/slide-1.md';

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true });
}

function editor(page: Page) {
  return page.getByRole('textbox', { name: 'editable markdown' });
}

// Edits the last word of a paragraph in rich text, saves and reads the slide.
async function editAndSave(page: Page, word: string, added: string) {
  await editor(page).getByText(word, { exact: true }).click();
  await page.keyboard.press('End');
  await page.keyboard.type(added);
  await page.clock.fastForward(1_500);
  await expect(button(page, 'Save Files')).toBeEnabled();
  await button(page, 'Save Files').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox').check();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(button(page, 'Save Files')).toBeDisabled();
  const saved = await readProjectFile(page, slidePath);
  if (saved === null) throw new Error(`${slidePath} is missing.`);
  return saved;
}

// Writes the slide in Edit Markdown, edits a word in rich text and saves, then
// reopens the project, edits another word in rich text and saves again.
async function saveThroughRichText(page: Page, blocks: string[]) {
  await page.clock.install();
  await createFirstCourse(page);
  await button(page, 'Edit Markdown').click();
  const source = page.locator('.cm-content').first();
  await source.fill(['Before', ...blocks, 'After'].join('\n\n'));
  await expect(source.locator('.cm-line').last()).toHaveText('After');
  await page.clock.fastForward(1_500);
  await button(page, 'Edit Rich Text').click();
  await expect(editor(page)).toContainText('After');
  const first = await editAndSave(page, 'Before', ' now');
  expect(first).toMatch(/^Before now\n\n/);
  expect(first).toMatch(/\n\nAfter$/);
  await openProject(page);
  await expect(editor(page)).toContainText('Before now');
  await expect(editor(page)).toContainText('After');
  const saved = await editAndSave(page, 'After', ' all');
  expect(saved).toMatch(/^Before now\n\n/);
  expect(saved).toMatch(/\n\nAfter all$/);
  return saved;
}

// Reads the attributes and the children of the only element that matches the
// selector. Each child element is listed with its attributes in name order.
function parse(page: Page, markup: string, selector: string) {
  return page.evaluate(
    ({ markup, selector }) => {
      const found = new DOMParser()
        .parseFromString(markup, 'text/html')
        .querySelectorAll(selector);
      if (found.length !== 1) {
        throw new Error(`Expected one ${selector}, found ${found.length}.`);
      }
      const children = [...found[0].childNodes].flatMap((node) => {
        if (node instanceof Element) {
          const attributes = [...node.attributes].map(
            ({ name, value }) => `${name}="${value}"`,
          );
          return [[node.localName, ...attributes.sort()].join(' ')];
        }
        const text = node.textContent?.trim() ?? '';
        return text ? [text] : [];
      });
      const attributes = Object.fromEntries(
        [...found[0].attributes].map(({ name, value }) => [name, value]),
      );
      return { attributes, children };
    },
    { markup, selector },
  );
}

const audioSource = './Assets/Audio/clip.mp3';
const videoSource = './Assets/Videos/clip.webm';

test('media and pictures in the form the editor writes keep their markup', async ({
  page,
}) => {
  const blocks = [
    `<audio src="${audioSource}" controls="true" data-audio-id="talk" data-caption-src="./Assets/Audio/clip.vtt"></audio>`,
    `<video src="${videoSource}" controls="true" data-video-id="tour" data-caption-src="./Assets/Videos/clip.vtt"></video>`,
    '<img width="320" alt="Harbour" id="harbour" src="./Assets/Images/harbour.png" />',
  ];
  expect(await saveThroughRichText(page, blocks)).toBe(
    ['Before now', ...blocks, 'After all'].join('\n\n'),
  );
});

const fallback = 'Your browser cannot play this clip.';

test('audio keeps every source, track and fallback text', async ({ page }) => {
  const saved = await saveThroughRichText(page, [
    [
      '<audio controls>',
      `  <source src="${audioSource}" type="audio/mpeg" />`,
      '  <source src="./Assets/Audio/clip.ogg" type="audio/ogg" />',
      '  <track kind="captions" src="./Assets/Audio/clip.vtt" srclang="en" label="English" />',
      `  ${fallback}`,
      '</audio>',
    ].join('\n'),
  ]);
  const { children } = await parse(page, saved, 'audio');
  // Learners lose the second format, the caption language and the fallback text.
  test.fail(true, 'Audio keeps only its first source and caption file.');
  expect(children).toEqual([
    `source src="${audioSource}" type="audio/mpeg"`,
    'source src="./Assets/Audio/clip.ogg" type="audio/ogg"',
    'track kind="captions" label="English" src="./Assets/Audio/clip.vtt" srclang="en"',
    fallback,
  ]);
});

test('video keeps every source, track and fallback text', async ({ page }) => {
  const saved = await saveThroughRichText(page, [
    [
      '<video controls>',
      `  <source src="${videoSource}" type="video/webm" />`,
      '  <source src="./Assets/Videos/clip.mp4" type="video/mp4" />',
      '  <track kind="captions" src="./Assets/Videos/clip.vtt" srclang="en" label="English" />',
      `  ${fallback}`,
      '</video>',
    ].join('\n'),
  ]);
  const { children } = await parse(page, saved, 'video');
  // Learners lose the second format, the caption language and the fallback text.
  test.fail(true, 'Video keeps only its first source and caption file.');
  expect(children).toEqual([
    `source src="${videoSource}" type="video/webm"`,
    'source src="./Assets/Videos/clip.mp4" type="video/mp4"',
    'track kind="captions" label="English" src="./Assets/Videos/clip.vtt" srclang="en"',
    fallback,
  ]);
});

test('a picture keeps a width given as a percentage', async ({ page }) => {
  const saved = await saveThroughRichText(page, [
    '<img width="50%" alt="Harbour" id="harbour" src="./Assets/Images/harbour.png" />',
  ]);
  const { attributes } = await parse(page, saved, 'img');
  // The picture is saved at a fixed width in pixels instead of half the page.
  test.fail(true, 'A percentage width is saved as a number of pixels.');
  expect(attributes).toEqual({
    width: '50%',
    alt: 'Harbour',
    id: 'harbour',
    src: './Assets/Images/harbour.png',
  });
});
