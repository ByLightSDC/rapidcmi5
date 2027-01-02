import { saveCourse, chooseMoreTool, chooseInsert } from '../screens';
import { expect, Page, test } from './support/test';
import { crc32, deflateSync } from 'node:zlib';
import {
  createFirstCourse,
  readProjectFile,
  saveFiles,
} from './support/project';

const slidePath = 'first/introduction/slide-1.md';
const captions = Buffer.from('WEBVTT\n\n00:00.000 --> 00:01.000\nHello\n');

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true });
}

function editor(page: Page) {
  return page.getByRole('textbox', { name: 'editable markdown' });
}

function pngChunk(type: string, data: Buffer) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, checksum]);
}

// Builds a grey picture of the given size, so each test brings its own inert file.
function picture(name: string, width: number, height: number) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 128)]);
  const pixels = Buffer.concat(Array.from({ length: height }, () => row));
  const buffer = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(pixels)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
  return { name, mimeType: 'image/png', buffer };
}

// Counts the pictures that the page measures through an Image object, so a
// test can wait until the image dialog has read the size of a new picture.
async function countMeasuredPictures(page: Page) {
  await page.addInitScript(() => {
    const source = Object.getOwnPropertyDescriptor(
      HTMLImageElement.prototype,
      'src',
    );
    const setSource = source?.set;
    if (!source || !setSource) return;
    Object.defineProperty(HTMLImageElement.prototype, 'src', {
      ...source,
      set(this: HTMLImageElement, value: string) {
        this.addEventListener(
          'load',
          () => {
            const key = `measured${this.naturalWidth}x${this.naturalHeight}`;
            const counts = document.documentElement.dataset;
            counts[key] = String(Number(counts[key] ?? 0) + 1);
          },
          { once: true },
        );
        setSource.call(this, value);
      },
    });
  });
}

async function measured(page: Page, width: number, height: number) {
  const count = await page
    .locator('html')
    .getAttribute(`data-measured${width}x${height}`);
  return Number(count ?? 0);
}

async function start(page: Page) {
  await page.clock.install();
  await createFirstCourse(page);
}

async function save(page: Page) {
  await page.clock.fastForward(1_500);
  await expect(button(page, 'Save Files')).toBeEnabled();
  await saveCourse(page);
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(button(page, 'Save Files')).toBeDisabled();
}

async function readSlide(page: Page) {
  const text = await readProjectFile(page, slidePath);
  if (text === null) throw new Error(`${slidePath} is missing.`);
  return text;
}

// Reads every attribute of the only element that matches the selector.
async function savedAttributes(page: Page, selector: string) {
  const markup = await readSlide(page);
  return page.evaluate(
    ({ markup, selector }) => {
      const found = new DOMParser()
        .parseFromString(markup, 'text/html')
        .querySelectorAll(selector);
      if (found.length !== 1) {
        throw new Error(`Expected one ${selector}, found ${found.length}.`);
      }
      return Object.fromEntries(
        [...found[0].attributes].map(({ name, value }) => [name, value]),
      );
    },
    { markup, selector },
  );
}

function imageBlock(page: Page, alt: string) {
  return editor(page)
    .locator('[data-editor-block-type="image"]')
    .filter({ has: page.locator(`img[alt="${alt}"]`) });
}

// Puts the caret at the end of the slide heading and waits until it is there,
// because a late editor update can move a caret placed by a click.
async function caretAfterHeading(page: Page) {
  const heading = editor(page).locator('h1');
  await heading.getByText('Slide', { exact: true }).click();
  await page.keyboard.press('End');
  await expect
    .poll(() =>
      heading.evaluate((element) => {
        const selection = getSelection();
        const node = selection?.anchorNode;
        if (!selection?.isCollapsed || !node || !element.contains(node)) {
          return null;
        }
        const before = document.createRange();
        before.setStart(element, 0);
        before.setEnd(node, selection.anchorOffset);
        return before.toString();
      }),
    )
    .toBe('Slide');
}

// Each picture goes into a new paragraph right below the slide heading.
async function addPicture(page: Page, file: ReturnType<typeof picture>) {
  await caretAfterHeading(page);
  await page.keyboard.press('Enter');
  await chooseInsert(page, 'Image');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Insert image');
  await expect(
    dialog.getByRole('button', { name: 'Choose local image' }),
  ).toBeFocused();
  await dialog.locator('input[type="file"]').setInputFiles(file);
  await dialog.getByRole('button', { name: 'Insert image' }).click();
  await expect(dialog).toBeHidden();
  await expect(imageBlock(page, file.name.replace('.png', ''))).toBeVisible();
}

async function startWithPicture(page: Page) {
  await countMeasuredPictures(page);
  await start(page);
  await addPicture(page, picture('wide.png', 200, 100));
}

// Opens the image dialog, which fills in the size of the picture it measures.
async function editPicture(page: Page, alt: string) {
  await imageBlock(page, alt).hover();
  await button(page, 'edit').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Image settings');
  await expect(dialog.locator('input[name="alt-text"]')).toHaveValue(alt);
  return dialog;
}

async function applyPicture(page: Page) {
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await expect(dialog).toBeHidden();
}

// Reads the id, text, source and size of every saved picture, in slide order.
async function savedPictures(page: Page) {
  const markup = await readSlide(page);
  return page.evaluate(
    (markup) =>
      [
        ...new DOMParser()
          .parseFromString(markup, 'text/html')
          .querySelectorAll('img'),
      ].map((img) => ({
        id: img.getAttribute('id'),
        alt: img.getAttribute('alt'),
        src: img.getAttribute('src'),
        width: img.getAttribute('width'),
        height: img.getAttribute('height'),
      })),
    markup,
  );
}

// Gives the height of a saved picture for each pixel of its width. A picture
// saved without a size shows at its own proportions.
function proportion(
  saved: { width: string | null; height: string | null },
  own: number,
) {
  return saved.width && saved.height
    ? Number(saved.height) / Number(saved.width)
    : own;
}

test('a replaced picture stays after its alt text is edited again', async ({
  page,
}) => {
  await startWithPicture(page);
  const dialog = await editPicture(page, 'wide');
  await expect(dialog.locator('input[name="image-width"]')).toHaveValue('200');
  await dialog
    .locator('input[type="file"]')
    .setInputFiles(picture('broad.png', 400, 200));
  await expect(page.locator('html')).toHaveAttribute(
    'data-measured400x200',
    '1',
  );
  await applyPicture(page);
  await editPicture(page, 'broad');
  await expect(dialog.getByRole('combobox', { name: 'Image' })).toHaveValue(
    'broad.png',
  );
  await dialog.locator('input[name="alt-text"]').fill('Harbour at dusk');
  await applyPicture(page);
  await save(page);
  const [replaced, ...others] = await savedPictures(page);
  expect(others).toEqual([]);
  expect(replaced.id).toMatch(/^\d{14}-[0-9a-f-]{36}$/);
  expect(replaced.alt).toBe('Harbour at dusk');
  expect(replaced.src).toBe('./Assets/Images/broad.png');
  expect(proportion(replaced, 0.5)).toBe(0.5);
  // Choosing the first picture again from the Image list replaces it the same way.
  const before = await measured(page, 200, 100);
  await editPicture(page, 'Harbour at dusk');
  await dialog.getByRole('combobox', { name: 'Image' }).click();
  await page.getByRole('option', { name: 'wide.png', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute(
    'data-measured200x100',
    String(before + 1),
  );
  await applyPicture(page);
  await save(page);
  const [chosen, ...rest] = await savedPictures(page);
  expect(rest).toEqual([]);
  expect(chosen.id).toBe(replaced.id);
  expect(chosen.src).toBe('./Assets/Images/wide.png');
  expect(proportion(chosen, 0.5)).toBe(0.5);
});

test('uploading a taller picture keeps it in proportion', async ({ page }) => {
  await startWithPicture(page);
  const dialog = await editPicture(page, 'wide');
  await expect(dialog.locator('input[name="image-height"]')).toHaveValue('100');
  await dialog
    .locator('input[type="file"]')
    .setInputFiles(picture('tall.png', 100, 200));
  await expect(page.locator('html')).toHaveAttribute(
    'data-measured100x200',
    '1',
  );
  await applyPicture(page);
  await save(page);
  const [replaced, ...others] = await savedPictures(page);
  expect(others).toEqual([]);
  expect(replaced.src).toBe('./Assets/Images/tall.png');
  expect(proportion(replaced, 2)).toBe(2);
});

test('choosing a taller uploaded picture keeps it in proportion', async ({
  page,
}) => {
  await countMeasuredPictures(page);
  await start(page);
  await addPicture(page, picture('tall.png', 100, 200));
  await addPicture(page, picture('wide.png', 200, 100));
  const pictureId = (alt: string) =>
    imageBlock(page, alt).locator('img').getAttribute('id');
  const tallId = await pictureId('tall');
  const wideId = await pictureId('wide');
  expect(wideId).toMatch(/^\d{14}-[0-9a-f-]{36}$/);
  expect(tallId).toMatch(/^\d{14}-[0-9a-f-]{36}$/);
  const before = await measured(page, 100, 200);
  const dialog = await editPicture(page, 'wide');
  await expect(dialog.locator('input[name="image-height"]')).toHaveValue('100');
  await dialog.getByRole('combobox', { name: 'Image' }).click();
  await page.getByRole('option', { name: 'tall.png', exact: true }).click();
  await expect(dialog.locator('input[name="alt-text"]')).toHaveValue('tall');
  await expect(page.locator('html')).toHaveAttribute(
    'data-measured100x200',
    String(before + 1),
  );
  await applyPicture(page);
  await save(page);
  const pictures = await savedPictures(page);
  expect(pictures).toHaveLength(2);
  expect(pictures).toContainEqual({
    id: tallId,
    alt: 'tall',
    src: './Assets/Images/tall.png',
    width: null,
    height: null,
  });
  const replaced = pictures.find(({ id }) => id === wideId);
  if (!replaced) throw new Error('The replaced picture is missing.');
  expect(replaced.src).toBe('./Assets/Images/tall.png');
  expect(proportion(replaced, 2)).toBe(2);
});

async function writeSource(page: Page, lines: string[]) {
  await chooseMoreTool(page, 'Edit Markdown');
  const source = page.locator('.cm-content').first();
  await source.fill(lines.join('\n\n'));
  await expect(source.locator('.cm-line').first()).toHaveText(lines[0]);
  await page.clock.fastForward(1_500);
  await button(page, 'Back to editor').click();
  await expect(editor(page)).toContainText(lines[lines.length - 1]);
}

async function changeAudioCaption(page: Page) {
  await editor(page)
    .locator('audio')
    .locator('xpath=..')
    .click({ position: { x: 3, y: 3 } });
  await button(page, 'Edit Audio Settings').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Audio settings');
  await dialog.locator('input[accept=".vtt,.txt"]').setInputFiles({
    name: 'talk.vtt',
    mimeType: 'text/vtt',
    buffer: captions,
  });
  await expect(dialog).toContainText('talk.vtt');
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await expect(dialog).toBeHidden();
}

async function changeVideoCaption(page: Page) {
  await editor(page)
    .locator('video')
    .click({ position: { x: 20, y: 10 } });
  await button(page, 'Edit Video Settings').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Video settings');
  await dialog.getByTestId('view-expand').click();
  await dialog.locator('input[accept=".vtt"]').setInputFiles({
    name: 'tour.vtt',
    mimeType: 'text/vtt',
    buffer: captions,
  });
  await expect(
    dialog.getByRole('combobox', { name: 'Captions File (.vtt)' }),
  ).toHaveValue('tour.vtt');
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await expect(dialog).toBeHidden();
}

const audioPath = './Assets/Audio/talk.wav';
const videoPath = './Assets/Videos/tour.webm';

test('a caption change keeps the style of audio and video', async ({
  page,
}) => {
  await start(page);
  const audio = `<audio src="${audioPath}" controls="true" data-audio-id="talk" style="width: 100%"></audio>`;
  const video = `<video src="${videoPath}" controls="true" data-video-id="tour" style="width: 100%"></video>`;
  await writeSource(page, ['Before', audio, video, 'After']);
  await changeAudioCaption(page);
  await changeVideoCaption(page);
  await save(page);
  expect(
    await readProjectFile(page, 'first/introduction/Assets/Audio/talk.vtt'),
  ).toBe(captions.toString());
  expect(await readSlide(page)).toBe(
    [
      'Before',
      audio.replace('></', ' data-caption-src="./Assets/Audio/talk.vtt"></'),
      video.replace('></', ' data-caption-src="./Assets/Videos/tour.vtt"></'),
      'After',
    ].join('\n\n'),
  );
});

test('a caption change keeps the other attributes of audio', async ({
  page,
}) => {
  await start(page);
  await writeSource(page, [
    'Before',
    `<audio src="${audioPath}" controls="true" data-audio-id="talk" aria-label="Harbour interview" preload="none" style="width: 100%"></audio>`,
    'After',
  ]);
  await changeAudioCaption(page);
  await save(page);
  const attributes = await savedAttributes(page, 'audio');
  expect(attributes['data-caption-src']).toBe('./Assets/Audio/talk.vtt');
  expect(attributes).toEqual({
    src: audioPath,
    controls: 'true',
    'data-audio-id': 'talk',
    'aria-label': 'Harbour interview',
    preload: 'none',
    style: 'width: 100%',
    'data-caption-src': './Assets/Audio/talk.vtt',
  });
});

test('a caption change keeps the other attributes of video', async ({
  page,
}) => {
  await start(page);
  await writeSource(page, [
    'Before',
    `<video src="${videoPath}" controls="true" data-video-id="tour" aria-label="Harbour tour" poster="./Assets/Images/poster.png" style="width: 100%"></video>`,
    'After',
  ]);
  await changeVideoCaption(page);
  await save(page);
  const attributes = await savedAttributes(page, 'video');
  expect(attributes['data-caption-src']).toBe('./Assets/Videos/tour.vtt');
  expect(attributes).toEqual({
    src: videoPath,
    controls: 'true',
    'data-video-id': 'tour',
    'aria-label': 'Harbour tour',
    poster: './Assets/Images/poster.png',
    style: 'width: 100%',
    'data-caption-src': './Assets/Videos/tour.vtt',
  });
});

async function setStyle(
  page: Page,
  current: string,
  opacity: string,
  width?: string,
) {
  await imageBlock(page, 'wide').hover();
  await button(page, 'edit styles').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Edit Image Style');
  const slider = dialog.getByRole('slider', { name: 'Opacity' });
  await expect(slider).toHaveValue(current);
  const field = dialog.getByRole('spinbutton', { name: 'Opacity' });
  await expect(field).toBeFocused();
  await field.fill(opacity);
  await expect(slider).toHaveValue(opacity);
  if (width) {
    await dialog.getByRole('button', { name: width, exact: true }).click();
    await expect(
      dialog.getByRole('button', { name: width, exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');
  }
  await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(dialog).toBeHidden();
}

// Sets a style and saves it, then edits the heading so that Save is enabled
// and sets the opacity again with a content width, which shows in the saved
// picture that the second dialog was applied.
async function restyle(page: Page, opacity: string) {
  await startWithPicture(page);
  await setStyle(page, '1', '0.5');
  await save(page);
  const { id, ...styled } = await savedAttributes(page, 'img');
  expect(styled).toEqual({
    alt: 'wide',
    src: './Assets/Images/wide.png',
    style: 'opacity: 0.5; ',
  });
  await caretAfterHeading(page);
  await page.keyboard.type(' tour');
  await setStyle(page, '0.5', opacity, 'M');
  await save(page);
  expect(await readSlide(page)).toMatch(/^# Slide tour\n/);
  const { id: savedId, ...attributes } = await savedAttributes(page, 'img');
  expect(savedId).toBe(id);
  expect(attributes['data-content-width']).toBe('medium');
  return attributes;
}

test('a new style from the image toolbar replaces the old one', async ({
  page,
}) => {
  expect(await restyle(page, '0.3')).toEqual({
    alt: 'wide',
    'data-content-width': 'medium',
    src: './Assets/Images/wide.png',
    style: 'opacity: 0.3; ',
  });
});

test('clearing the style from the image toolbar removes it', async ({
  page,
}) => {
  const attributes = await restyle(page, '1');
  expect(attributes).toEqual({
    alt: 'wide',
    'data-content-width': 'medium',
    src: './Assets/Images/wide.png',
  });
});

for (const size of [
  { width: 1366, height: 768 },
  { width: 390, height: 844 },
]) {
  test(`image style actions stay clear of the save message at ${size.width}px`, async ({
    page,
  }) => {
    await startWithPicture(page);
    // Without the outline, a message says that the course is saved.
    await page.getByRole('button', { name: 'Hide side panel' }).click();
    const saveDialog = await saveFiles(page);
    const notice = page
      .getByRole('alert', { includeHidden: true })
      .filter({ hasText: /^Saved$/ });
    await expect(notice).toBeVisible();
    // Keep the save message on screen while the dialog and list open.
    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1_000);
    await page.clock.runFor(500);
    await expect(saveDialog).toBeHidden();
    await imageBlock(page, 'wide').hover();
    await button(page, 'edit styles').click();
    await page.clock.runFor(500);
    const dialog = page.getByRole('dialog', { name: 'Edit Image Style' });
    await expect(
      dialog.getByRole('spinbutton', { name: 'Opacity' }),
    ).toBeFocused();
    await page.setViewportSize(size);
    const actions = dialog.locator('.MuiDialogActions-root');
    await expect(actions).toBeVisible();
    const row = await actions.boundingBox();
    const message = await notice.boundingBox();
    if (!row || !message)
      throw new Error('Expected a message and an action row.');
    expect(message.y + message.height).toBeLessThan(row.y);
    expect(message.y).toBe(24);
    expect(message.x + message.width).toBe(size.width - 24);
    await dialog.getByRole('combobox').click();
    await expect(page.getByRole('listbox')).toBeVisible();
    expect(await notice.boundingBox()).toEqual(message);
  });
}

test('image styles stay open when the pointer leaves the image at narrow widths', async ({
  page,
}) => {
  await startWithPicture(page);
  await caretAfterHeading(page);
  const edit = button(page, 'edit styles');
  await expect(edit).toBeHidden();
  await imageBlock(page, 'wide').hover();
  await edit.click();
  const dialog = page.getByRole('dialog', { name: 'Edit Image Style' });
  const opacity = dialog.getByRole('spinbutton', { name: 'Opacity' });
  await expect(opacity).toBeFocused();
  await opacity.fill('0.7');
  await page.setViewportSize({ width: 420, height: 700 });
  await page.mouse.move(-1, -1);
  await opacity.blur();
  await expect(opacity).toHaveValue('0.7');
  await opacity.focus();
  await page.keyboard.press('Tab');
  await expect(
    dialog.getByRole('checkbox', { name: 'Flip horizontal' }),
  ).toBeFocused();
  await expect(opacity).toHaveValue('0.7');
  await opacity.focus();
  // Moving to another browsing context blurs the window even in headless Chromium.
  const blurred = await dialog.evaluate((root) => {
    const frame = document.createElement('iframe');
    frame.tabIndex = -1;
    root.append(frame);
    let lostFocus = false;
    window.addEventListener(
      'blur',
      () => {
        lostFocus = true;
      },
      { once: true },
    );
    frame.contentWindow!.focus();
    return lostFocus;
  });
  expect(blurred).toBe(true);
  await expect(opacity).toHaveValue('0.7');
  await opacity.focus();
  await expect(opacity).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(edit).toBeFocused();
});

test('the image chooser leaves room for keyboard focus and lines help up with each input', async ({
  page,
}) => {
  await start(page);
  await caretAfterHeading(page);
  await page.keyboard.press('Enter');
  await chooseInsert(page, 'Image');
  const dialog = page.getByRole('dialog');
  const chooser = dialog.getByRole('button', { name: 'Choose local image' });
  await expect(chooser).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(chooser).toBeFocused();
  const room = await chooser.evaluate((button) => {
    const style = getComputedStyle(button);
    const top =
      button.getBoundingClientRect().top -
      parseFloat(style.outlineOffset) -
      parseFloat(style.outlineWidth);
    for (
      let parent = button.parentElement;
      parent;
      parent = parent.parentElement
    ) {
      if (getComputedStyle(parent).overflowY !== 'visible') {
        return top - parent.getBoundingClientRect().top;
      }
    }
    return top;
  });
  expect(room).toBeGreaterThanOrEqual(0);
  for (const label of [
    'Image',
    'Alt Text',
    'Title',
    'Link URL',
    'Width (px)',
    'Height (px)',
  ]) {
    const help = dialog.getByRole('button', {
      name: 'About ' + label,
      exact: true,
    });
    const role =
      label === 'Image'
        ? 'combobox'
        : label.endsWith('(px)')
          ? 'spinbutton'
          : 'textbox';
    const input = dialog.getByRole(role, { name: label, exact: true });
    const middle = (node: Element) => {
      const { top, height } = node.getBoundingClientRect();
      return top + height / 2;
    };
    expect(
      Math.abs((await help.evaluate(middle)) - (await input.evaluate(middle))),
    ).toBeLessThan(2);
  }
});

test('the video width help action leaves room before the height field', async ({
  page,
}) => {
  await start(page);
  await caretAfterHeading(page);
  await page.keyboard.press('Enter');
  await chooseInsert(page, 'Video');
  const dialog = page.getByRole('dialog');
  const help = await dialog
    .getByRole('button', { name: 'About Width (px)' })
    .boundingBox();
  const height = await dialog
    .getByRole('spinbutton', { name: 'Height (px)' })
    .boundingBox();
  if (!help || !height)
    throw new Error('Both video size controls must be visible.');
  expect(height.x - help.x - help.width).toBeGreaterThanOrEqual(help.width / 4);
});

test('the chosen image name takes the place of the address without moving Insert', async ({
  page,
}) => {
  await start(page);
  await caretAfterHeading(page);
  await page.keyboard.press('Enter');
  await chooseInsert(page, 'Image');
  const dialog = page.getByRole('dialog');
  const insert = dialog.getByRole('button', { name: 'Insert image' });
  await expect(
    dialog.getByRole('button', { name: 'Choose local image' }),
  ).toBeFocused();
  const before = await insert.boundingBox();
  await dialog
    .locator('input[type="file"]')
    .setInputFiles(picture('lake.png', 200, 100));
  await expect(dialog.getByRole('textbox', { name: 'Alt Text' })).toHaveValue(
    'lake',
  );
  expect(await insert.boundingBox()).toEqual(before);
  await expect(dialog.getByRole('combobox', { name: 'Image' })).toHaveValue(
    'lake.png',
  );
});

test('choosing a project picture replaces a local picture with the same name', async ({
  page,
}) => {
  await startWithPicture(page);
  const dialog = await editPicture(page, 'wide');
  await expect(dialog.locator('input[name="image-height"]')).toHaveValue('100');
  await dialog
    .locator('input[type="file"]')
    .setInputFiles(picture('wide.png', 100, 200));
  await expect(page.locator('html')).toHaveAttribute(
    'data-measured100x200',
    '1',
  );
  const before = await measured(page, 200, 100);
  await dialog.getByRole('combobox', { name: 'Image' }).click();
  await page.getByRole('option', { name: 'wide.png', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute(
    'data-measured200x100',
    String(before + 1),
  );
  await applyPicture(page);
  await save(page);
  const [saved] = await savedPictures(page);
  expect(saved.src).toBe('./Assets/Images/wide.png');
  expect(proportion(saved, 0.5)).toBe(0.5);
});
