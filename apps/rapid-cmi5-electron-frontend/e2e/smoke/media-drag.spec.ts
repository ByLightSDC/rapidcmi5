import { expect, Page } from '@playwright/test';
import {
  append,
  button,
  editor,
  openSlide,
  save,
  slidePath,
  test,
} from './support/clearAnimation';
import { confirmSaveFiles, readProjectFile } from './support/project';

const drawing =
  'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%22120%22 height=%2260%22%3E%3C/svg%3E';
// A picture with an opacity lies in front of the layer for its labels, so the
// mouse can drag it. The markup is what the editor writes.
const picture = `<img width="120" height="60" alt="Harbour" id="harbour" style="opacity: 0.9" data-note="kept" src="${drawing}" />`;
const video =
  '<video src="./Assets/Videos/first.webm" controls="true" data-video-id="tour" height="100" width="200" preload="none" data-caption-src="./Assets/a.vtt">Words inside</video>';

const grid =
  '::::gridContainer\n:::grid\nLeft\n:::\n\n:::grid\nRight\n:::\n::::';
const tabs = '::::tabs\n:::tabContent{title="One"}\nInner\n:::\n::::';
const slideWith = (...blocks: string[]) => [...blocks, 'Outro'].join('\n\n');
const readSlide = (page: Page) => readProjectFile(page, slidePath);

/**
 * Selects the media as a whole. The click is beside the buttons that the editor
 * shows on a picture, and above the controls of a video.
 */
async function select(page: Page, tag: string, y: number) {
  const block = editor(page).locator(tag);
  await expect(async () => {
    await block.click({ position: { x: 72, y }, force: true });
    expect(
      await editor(page).evaluate((element) => {
        const { _editorState: state } = Reflect.get(element, '__lexicalEditor');
        return state._selection?._nodes?.size;
      }),
    ).toBe(1);
  }).toPass({ timeout: 15_000 });
  return block;
}

/** Gives the place right before the words. */
async function before(page: Page, words: string) {
  const box = await editor(page)
    .getByText(words, { exact: true })
    .boundingBox();
  if (!box) throw new Error(`${words} is not on the page.`);
  return { x: box.x + 1, y: box.y + box.height / 2 };
}

/** Drags the picture with the mouse and lets it go right before the words. */
async function dragPicture(page: Page, words: string) {
  const block = await select(page, 'img#harbour', 48);
  await expect(block.locator('xpath=..')).toHaveAttribute('draggable', 'true');
  await page.evaluate(() => {
    window.addEventListener('drop', () =>
      document.body.setAttribute('data-dropped', ''),
    );
  });
  const from = await block.boundingBox();
  if (!from) throw new Error('The picture is not on the page.');
  const start = { x: from.x + 72, y: from.y + 48 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 12, start.y + 4, { steps: 4 });
  const to = await before(page, words);
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator('body')).toHaveAttribute('data-dropped', '');
}

/** The first click only ends the selection of the media, so the second sets the caret. */
async function editOutro(page: Page) {
  await editor(page).getByText('Outro', { exact: true }).click();
  await append(page, 'Outro', '!');
}

test.afterEach(({ page }) =>
  page.evaluate(() => document.body.removeAttribute('data-dropped')),
);

const undo = async (page: Page) => {
  await button(page, 'Undo').click();
  await expect(button(page, 'Save Files')).toBeEnabled();
  await save(page);
};

const own = [
  ['no link', picture],
  ['a link', `[${picture}](https://example.com/map "Map")`],
  [
    'a link with attributes',
    `<a href="https://example.com/map" data-note="route" target="_blank">${picture}</a>`,
  ],
];

for (const [name, block] of own) {
  test(`a drag moves a picture with ${name} and Undo puts it back`, async ({
    page,
  }) => {
    const slide = slideWith('Intro', 'Middle', `${block}Boats`);
    await openSlide(page, slide);
    await dragPicture(page, 'Middle');
    await save(page);
    expect(await readSlide(page)).toBe(
      slideWith('Intro', `${block}Middle`, 'Boats'),
    );
    await undo(page);
    expect(await readSlide(page)).toBe(slide);
  });
}

for (const [name, block] of own) {
  test(`Undo of a drag keeps the edit before it for a picture alone with ${name}`, async ({
    page,
  }) => {
    const slide = slideWith('Intro', 'Middle', block);
    await openSlide(page, slide);
    await editOutro(page);
    await save(page);
    await dragPicture(page, 'Middle');
    await save(page);
    expect(await readSlide(page)).toContain(`${block}Middle`);
    await undo(page);
    expect(await readSlide(page)).toBe(`${slide}!`);
    await undo(page);
    expect(await readSlide(page)).toBe(slide);
  });
}

test('a drag leaves the words of a shared link in the link', async ({
  page,
}) => {
  const link = (content: string) =>
    `[${content}](https://example.com/map "Map")`;
  const slide = slideWith('Intro', 'Middle', link(`${picture}Boats`));
  await openSlide(page, slide);
  await dragPicture(page, 'Middle');
  await save(page);
  expect(await readSlide(page)).toBe(
    slideWith('Intro', `${link(picture)}Middle`, link('Boats')),
  );
  await undo(page);
  expect(await readSlide(page)).toBe(slide);
});

for (const [name, box, words] of [
  ['grid', grid, 'Right'],
  ['tab', tabs, 'Inner'],
]) {
  test(`a picture stays in its place when it is dropped in a ${name}`, async ({
    page,
  }) => {
    const slide = slideWith('Intro', picture, box);
    await openSlide(page, slide);
    await dragPicture(page, words);
    await editOutro(page);
    await save(page);
    expect(await readSlide(page)).toBe(`${slide}!`);
  });

  // The mouse cannot start this drag, so the page gets its events.
  test(`a video stays in its place when it is dropped in a ${name}`, async ({
    page,
  }) => {
    const slide = slideWith('Intro', video, box);
    await openSlide(page, slide);
    const block = await select(page, 'video', 20);
    const { x, y } = await before(page, words);
    await block.evaluate(
      (element, { x, y }) => {
        const dataTransfer = new DataTransfer();
        const target = document.elementFromPoint(x, y);
        for (const [place, type] of [
          [element.parentElement, 'dragstart'],
          [target, 'dragover'],
          [target, 'drop'],
        ] as const) {
          place?.dispatchEvent(
            new DragEvent(type, {
              bubbles: true,
              cancelable: true,
              dataTransfer,
              clientX: x,
              clientY: y,
            }),
          );
        }
      },
      { x, y },
    );
    await editOutro(page);
    await save(page);
    expect(await readSlide(page)).toBe(`${slide}!`);
  });
}

for (const [block, tag, y] of [
  [picture, 'img#harbour', 48],
  [video, 'video', 10],
] as const) {
  test(`typing after saving a selected ${tag} stays off the first line`, async ({
    page,
  }) => {
    await openSlide(page, slideWith('Intro', block));
    await append(page, 'Intro', '!');
    const selected = await select(page, tag, y);
    await page.keyboard.press('ControlOrMeta+s');
    await expect(await confirmSaveFiles(page)).toBeHidden();
    await expect(tag === 'video' ? selected : editor(page)).toBeFocused();
    await page.keyboard.type('z');
    await expect(selected).toBeVisible();
    await expect(
      editor(page).getByText('Intro!', { exact: true }),
    ).toBeVisible();
  });
}

for (const action of ['End', 'Find', 'type']) {
  test(`after selecting a picture, ${action} respects the page selection`, async ({
    page,
  }) => {
    await openSlide(page, slideWith('Intro words', picture));
    await select(page, 'img#harbour', 48);
    if (action === 'End') await page.keyboard.press('End');
    if (action === 'Find')
      await page.evaluate(() => {
        const browser = window as typeof window & {
          find: (
            text: string,
            matchCase: boolean,
            backwards: boolean,
            wrap: boolean,
          ) => boolean;
        };
        browser.find('words', true, false, true);
      });
    await page.keyboard.type('ZZ');
    const text =
      action === 'End'
        ? 'Intro wordsZZ'
        : action === 'Find'
          ? 'Intro ZZ'
          : 'Intro words';
    await expect(editor(page).getByText(text, { exact: true })).toBeVisible();
    await expect(editor(page).locator('img#harbour')).toBeVisible();
  });
}

test('Arrow Down from a selected picture goes to the line below it', async ({
  page,
}) => {
  await openSlide(
    page,
    slideWith('First', 'Second', 'Third', picture, 'Below'),
  );
  await select(page, 'img#harbour', 48);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.type('Z');
  await expect(editor(page)).toContainText('ZBelow');
});
