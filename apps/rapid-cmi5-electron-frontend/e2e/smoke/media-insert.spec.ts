import { chooseInsert } from '../screens';
import { expect, Locator, Page } from '@playwright/test';
import {
  append,
  button,
  editor,
  openSlide,
  save,
  slidePath,
  test,
} from './support/clearAnimation';
import { openProject, readProjectFile } from './support/project';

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
async function select(field: Locator, { tag }: Media) {
  const block = field.locator(tag);
  await expect(async () => {
    const height = await block.evaluate((element) => element.clientHeight);
    await block.click({ position: { x: 4, y: height / 2 }, force: true });
    expect(
      await field.evaluate((element) => {
        const { _editorState: state } = Reflect.get(element, '__lexicalEditor');
        return state._selection?._nodes?.size;
      }),
    ).toBe(1);
  }).toPass({ timeout: 15_000 });
}

async function insert(page: Page, { title, file }: Media) {
  await chooseInsert(page, title.replace(/^Insert /, ''));
  const dialog = page.getByRole('dialog');
  const kind = title.replace(/^Insert /, '').toLowerCase();
  await expect(dialog).toContainText(`Insert ${kind}`);
  await expect(
    dialog.getByRole('button', { name: `Choose local ${kind}` }),
  ).toBeVisible();
  await dialog.locator('input[type="file"]').first().setInputFiles(file);
  await dialog.getByRole('button', { name: `Insert ${kind}` }).click();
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
      await select(editor(page), first);
      await insert(page, second);
      await expectBoth(page, first, second);

      await button(page, 'Undo').click();
      await save(page);
      expect(await readSlide(page)).toBe(before);
    });
  }
}

async function pastePicture(field: Locator) {
  await field.evaluate((element, content) => {
    const clipboardData = new DataTransfer();
    clipboardData.items.add(
      new File([content], 'second.svg', { type: 'image/svg+xml' }),
    );
    element.dispatchEvent(
      new ClipboardEvent('paste', { bubbles: true, clipboardData }),
    );
  }, picture);
}

test('a picture pasted beside a selected audio keeps both', async ({
  page,
}) => {
  const [image, audio] = media;
  const before = slideWith(audio.markup);
  await openSlide(page, before);
  await select(editor(page), audio);
  await pastePicture(editor(page));
  await expect(editor(page).locator('img')).toBeVisible();
  await expectBoth(page, audio, image);

  await button(page, 'Undo').click();
  await save(page);
  expect(await readSlide(page)).toBe(before);
});

for (const second of media.slice(1)) {
  test(`${second.title} beside a selected picture in a list stays in that list item`, async ({
    page,
  }) => {
    const [image] = media;
    const before = slideWith(`* Lake\n* ${image.markup}\n* Hill`);
    const expectList = async (intro: string) => {
      await save(page);
      expect((await readSlide(page))?.split('\n')).toEqual([
        intro,
        '',
        '* Lake',
        expect.stringMatching(
          new RegExp(
            `^\\* <img [^>]*first[^>]*><${second.tag} [^>]*second[^>]*></${second.tag}>$`,
          ),
        ),
        '* Hill',
        '',
        'Outro',
      ]);
    };
    await openSlide(page, before);
    await select(editor(page), image);
    await insert(page, second);
    await expectList('Intro');

    await button(page, 'Undo').click();
    await save(page);
    expect(await readSlide(page)).toBe(before);

    await button(page, 'Redo').click();
    await expectList('Intro');
    await openProject(page);
    await append(page, 'Intro', ' again');
    await expectList('Intro again');
  });
}

// These fields save one paragraph only.
const inlineFields = [
  {
    name: 'Admonition Title',
    before:
      'Intro\n\n:::tip{title="Note ![pic](./Assets/Images/first.svg)"}\nBody\n:::\n\nOutro',
  },
  {
    name: 'Footnote 1 definition',
    before: `Intro[^1]\n\nOutro\n\n[^1]: Note ${media[0].markup}`,
  },
];
for (const { name, before } of inlineFields) {
  for (const second of [media[0], media[2]]) {
    test(`${second.title} beside a selected picture in the field "${name}" keeps both`, async ({
      page,
    }) => {
      const [image] = media;
      const field = page.getByRole('textbox', { name });
      const added = field.locator(`${second.tag}[src]`);
      await openSlide(page, before);
      await select(field, image);
      if (second === image) await pastePicture(field);
      else await insert(page, second);
      await expect(added).toHaveCount(second === image ? 2 : 1);
      await editor(page).getByText('Outro', { exact: true }).click();
      await save(page);
      const expectSources = (slide: string | null) => {
        expect(slide?.match(/Images\/first\.svg/g)).toHaveLength(1);
        expect(slide?.match(/\/second[^"\s)]*\.\w+/g)).toHaveLength(1);
      };
      const saved = await readSlide(page);
      expectSources(saved);

      // An Undo may not reach a field in a block, and it must not lose a picture.
      await button(page, 'Undo').click();
      await append(page, 'Outro', ' again');
      await save(page);
      const undone = (await readSlide(page))?.replace('Outro again', 'Outro');
      // The slide writer separates the footnote group from the body with blank lines.
      const compact = (text?: string | null) =>
        text?.replace(/\n{2,}(?=\[\^1\]:)/, '\n\n');
      expect([before, compact(saved)]).toContain(compact(undone));

      await openSlide(page, saved ?? '');
      await expect(field.locator('img')).toHaveCount(second === image ? 2 : 1);
      await expect(added).toHaveCount(second === image ? 2 : 1);
      await append(page, 'Outro', ' again');
      await save(page);
      expectSources(await readSlide(page));
    });
  }
}
