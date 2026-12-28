import { expect, Page } from '@playwright/test';
import {
  button,
  editor,
  openSlide,
  save,
  slidePath,
  test,
} from './support/clearAnimation';
import { readProjectFile } from './support/project';

const picture =
  '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="teal"/></svg>';

// The markup is what the editor writes, so a slide that did not change keeps
// its bytes in a save.
const media = [
  {
    tag: 'img',
    title: 'Insert Image',
    markup:
      '<img alt="Harbour" id="harbour" src="./Assets/Images/first.svg" />',
    file: {
      name: 'second.svg',
      mimeType: 'image/svg+xml',
      buffer: Buffer.from(picture),
    },
  },
  {
    tag: 'audio',
    title: 'Insert Audio',
    markup:
      '<audio src="./Assets/Audio/first.mp3" controls="true" data-audio-id="talk" data-caption-src="./Assets/Audio/first.vtt"></audio>',
    file: {
      name: 'second.mp3',
      mimeType: 'audio/mpeg',
      buffer: Buffer.from('sound'),
    },
  },
  {
    tag: 'video',
    title: 'Insert Video',
    markup:
      '<video src="./Assets/Videos/first.webm" controls="true" data-video-id="tour"></video>',
    file: {
      name: 'second.webm',
      mimeType: 'video/webm',
      buffer: Buffer.from('film'),
    },
  },
];
type Media = (typeof media)[number];

const slideWith = (...blocks: string[]) =>
  ['Intro', ...blocks, 'Outro'].join('\n\n');

const readSlide = (page: Page) => readProjectFile(page, slidePath);

/**
 * Selects the block as a whole. The click is on its left edge, below the buttons
 * of the block. An image has a layer for its labels in front of it, which takes
 * the click, so the click is forced.
 */
async function select(page: Page, { tag }: Media) {
  const block = editor(page).locator(tag);
  await expect(async () => {
    const height = await block.evaluate((element) => element.clientHeight);
    await block.click({ position: { x: 4, y: height / 2 }, force: true });
    expect(
      await editor(page).evaluate((element) => {
        const { _editorState: state } = Reflect.get(element, '__lexicalEditor');
        return state._selection?._nodes?.size;
      }),
    ).toBe(1);
  }).toPass({ timeout: 15_000 });
}

async function insert(page: Page, { title, file }: Media) {
  await button(page, title).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText(title);
  await dialog.locator('input[type="file"]').first().setInputFiles(file);
  await dialog.getByRole('button', { name: 'insert' }).click();
  await expect(dialog).toBeHidden();
}

/** Checks that the second file has a line of its own below the first block. */
async function expectBoth(page: Page, first: Media, second: Media) {
  await save(page);
  const lines = (await readSlide(page))?.split('\n\n');
  expect(lines).toEqual([
    'Intro',
    first.markup,
    expect.stringMatching(new RegExp(`^<${second.tag} [^\\n]*>$`)),
    'Outro',
  ]);
  expect(lines?.[2]).toMatch(/src="[^"]*second[^"]*"/);
}

for (const first of media) {
  for (const second of media) {
    test(`${second.title} beside a selected ${first.tag} keeps both, and one Undo takes it back`, async ({
      page,
    }) => {
      const before = slideWith(first.markup);
      await openSlide(page, before);
      await select(page, first);
      await insert(page, second);
      await expectBoth(page, first, second);

      await button(page, 'Undo').click();
      await save(page);
      expect(await readSlide(page)).toBe(before);
    });
  }
}

test('a picture pasted beside a selected audio keeps both', async ({
  page,
}) => {
  const [image, audio] = media;
  const before = slideWith(audio.markup);
  await openSlide(page, before);
  await select(page, audio);
  await editor(page).evaluate((element, content) => {
    const clipboardData = new DataTransfer();
    clipboardData.items.add(
      new File([content], 'second.svg', { type: 'image/svg+xml' }),
    );
    element.dispatchEvent(
      new ClipboardEvent('paste', { bubbles: true, clipboardData }),
    );
  }, picture);
  await expect(editor(page).locator('img')).toBeVisible();
  await expectBoth(page, audio, image);

  await button(page, 'Undo').click();
  await save(page);
  expect(await readSlide(page)).toBe(before);
});

test('an audio beside a selected picture in a list stays in that list item', async ({
  page,
}) => {
  const [image, audio] = media;
  const before = slideWith(`* Lake\n* ${image.markup}\n* Hill`);
  await openSlide(page, before);
  await select(page, image);
  await insert(page, audio);
  await save(page);
  const lines = (await readSlide(page))?.split('\n');
  expect(lines).toEqual([
    'Intro',
    '',
    '* Lake',
    expect.stringMatching(/^\* <img [^>]*first[^>]*><audio [^>]*second[^>]*>/),
    '* Hill',
    '',
    'Outro',
  ]);

  await button(page, 'Undo').click();
  await save(page);
  expect(await readSlide(page)).toBe(before);
});
