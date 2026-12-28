import { expect } from '@playwright/test';
import {
  animated,
  animations,
  append,
  clearAnimation,
  editor,
  expectContent,
  openSlide,
  read,
  save,
  saved,
  saveFiles,
  slide,
  slidePath,
  table,
  tableRow,
  test,
  undoUntil,
} from './support/clearAnimation';
import { readProjectFile } from './support/project';

for (const [name, rest] of [
  ['', ''],
  [' with a table', `\n\n${table}`],
]) {
  test(`Undo returns an animation${name} and the words typed in it to a layout box`, async ({
    page,
  }) => {
    const box = (content: string) => `::::layout\nLake\n\n${content}\n::::`;
    const slideText = (text: string) =>
      slide(['a'], ['Intro', box(animated('a', text + rest)), 'Outro']);
    // The fields inside the box appear again, which adds a step to the history.
    const undoClear = () =>
      undoUntil(
        () => expect(animations(page)).toHaveCount(1, { timeout: 200 }),
        page,
      );
    await openSlide(page, slideText('Harbour'));
    await append(page, 'Harbour', ' walk');
    await clearAnimation(page, 1);
    await expect(animations(page)).toHaveCount(0);
    await undoClear();
    await expectContent(
      animations(page),
      ['Harbour walk'],
      rest ? tableRow : undefined,
    );
    await clearAnimation(page, 1);
    await expect(animations(page)).toHaveCount(0);
    expect(await saved(page)).toEqual({
      fields: { title: 'Trip' },
      body: ['Intro', box(`Harbour walk${rest}`), 'Outro']
        .join('\n\n')
        .replace(/::::/g, ':::'),
    });

    await undoClear();
    expect(await saved(page)).toEqual(read(slideText('Harbour walk')));
  });
}

const indent = (text: string, prefix: string) =>
  text.replace(/\n(?=.)/g, `\n${prefix}`);
const twoParagraphs = 'Harbour\n\nPier';

for (const { place, blocks, end = [], endAfter = end } of [
  {
    place: 'a list, a quote and a tip',
    blocks: [
      {
        before: `* Lake\n  ${indent(animated('a', twoParagraphs), '  ')}\n* Hill`,
        after: '* Lake\n\n  Harbour\n\n  Pier\n* Hill',
      },
      {
        before: `> Lake\n>\n> ${animated('b', twoParagraphs).replace(/\n/g, '\n> ').replace(/ $/gm, '')}`,
        after: '> Lake\n>\n> Harbour\n>\n> Pier',
      },
      {
        before: '::::tip\nLake\n\n:::anim{#anim_c}\nHarbour\n:::\n::::',
        after: ':::tip\nLake\n\nHarbour\n:::',
      },
    ],
  },
  {
    place: 'a block with a footnote',
    blocks: [{ before: animated('a', 'Harbour[^1]'), after: 'Harbour[^1]' }],
    end: ['[^1]: Pier'],
    // Every save of a slide with a footnote in its own text adds this space.
    endAfter: ['', '', '[^1]: Pier'],
  },
]) {
  test(`clearing an animation in ${place} keeps its content there`, async ({
    page,
  }) => {
    const names = ['a', 'b', 'c'].slice(0, blocks.length);
    const before = blocks.map((block) => block.before);
    const slideText = slide(names, ['Intro', ...before, 'Outro', ...end]);
    await openSlide(page, slideText);
    // The animations that are left take the numbers of the cleared ones.
    for (let left = blocks.length; left > 0; left--) {
      await clearAnimation(page, 1);
      await expect(animations(page)).toHaveCount(left - 1);
    }
    expect(await saved(page)).toEqual({
      fields: { title: 'Trip' },
      body: [
        'Intro',
        ...blocks.map((block) => block.after),
        'Outro',
        ...endAfter,
      ].join('\n\n'),
    });

    await undoUntil(
      () =>
        expect(animations(page)).toHaveCount(blocks.length, { timeout: 200 }),
      page,
    );
    expect(await saved(page)).toEqual(read(slideText));
  });
}

test('Undo returns an animation and its footnote after a save', async ({
  page,
}) => {
  const definitions = ['[^1]: West', '[^2]: East'];
  const [lake, bay] = [animated('a', 'Lake[^1]'), animated('b', 'Bay[^2]')];
  const slideText = slide(
    ['a', 'b'],
    ['Intro', lake, bay, 'Outro', ...definitions],
    [2, 1],
  );
  await openSlide(page, slideText);
  for (const { order, kept, blocks } of [
    { order: 2, kept: 'b', blocks: ['Lake[^1]', bay] },
    { order: 1, kept: 'a', blocks: [lake, 'Bay[^2]'] },
  ]) {
    await clearAnimation(page, order);
    await expect(animations(page)).toHaveCount(1);
    // The save loads the slide into the editor again. The definition that then
    // moves to the end is a new change, so Save Files does not become disabled.
    const outro = await editor(page)
      .getByText('Outro', { exact: true })
      .elementHandle();
    await saveFiles(page);
    await outro?.waitForElementState('hidden');
    const { fields, body } = read(await readProjectFile(page, slidePath));
    expect(fields).toEqual(read(slide([kept], [])).fields);
    // The save can put the definitions in another order.
    const lines = (body ?? '').split('\n').filter(Boolean);
    const isDefinition = (line: string) => line.startsWith('[^');
    expect(lines.filter((line) => !isDefinition(line))).toEqual(
      ['Intro', ...blocks, 'Outro'].join('\n').split('\n'),
    );
    expect(lines.filter(isDefinition).sort()).toEqual(definitions);

    await undoUntil(
      () => expect(animations(page)).toHaveCount(2, { timeout: 200 }),
      page,
    );
    expect(await saved(page)).toEqual(read(slideText));
  }
});
