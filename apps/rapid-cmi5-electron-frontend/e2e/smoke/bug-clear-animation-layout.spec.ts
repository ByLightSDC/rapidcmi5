import { slideNavigation, chooseMoreTool } from '../screens';
import { expect, Page } from '@playwright/test';
import {
  address,
  animated,
  append,
  button,
  clearAnimation,
  clearTwice,
  editor,
  layoutBoxes,
  nextSlidePath,
  openSlide,
  read,
  readable,
  saved,
  saveFiles,
  slide,
  slidePath,
  table,
  tableRow,
  test,
  undoUntil,
  unreadable,
} from './support/clearAnimation';
import { readProjectFile } from './support/project';

const effect = (content: string, type: string) =>
  `Go to :fx[${content}]{type="${type}" color="#ff0000"} now`;

async function chooseEffect(page: Page, name: string) {
  // The effect raises an error for text it cannot show, and the development
  // server covers the page with it.
  await page.addStyleTag({
    content: '#webpack-dev-server-client-overlay { display: none }',
  });
  await editor(page).getByLabel('Text effect content').click();
  await chooseMoreTool(page, 'Text Fx');
  await button(page, name).click();
  await button(page, 'Apply').click();
}

test('a text effect that cannot be read keeps its text', async ({ page }) => {
  const text = 'the [map][one]';
  const body = [address, effect(text, 'box'), 'Outro last'].join('\n\n');
  await openSlide(page, body.replace(' last', ''));
  await append(page, 'Outro', ' last');
  await chooseEffect(page, 'None');
  await expect(
    page.getByText('open the source view with Edit Markdown').first(),
  ).toBeVisible();
  expect((await saved(page)).body).toBe(body);
});

test('a text effect keeps its text when it is changed or removed', async ({
  page,
}) => {
  const body = (text: string) => ['Intro', text, 'Outro'].join('\n\n');
  const box = effect('the **map**', 'box');
  await openSlide(page, body(box));
  await chooseEffect(page, 'Circle');
  expect((await saved(page)).body).toBe(body(effect('the **map**', 'circle')));

  const effects = editor(page).getByLabel('Text effect content');
  await undoUntil(async () => {
    await expect(effects).toHaveCount(1);
    await expect(button(page, 'Save Files')).toBeEnabled({ timeout: 200 });
  }, page);
  expect((await saved(page)).body).toBe(body(box));

  await clearTwice(() => chooseEffect(page, 'None'), effects, ['map']);
  expect((await saved(page)).body).toBe(body('Go to the **map** now'));
});

const layout = (content: string) => `:::layout\n${content}\n:::`;

for (const { name, text, clear } of [
  {
    name: 'a text effect',
    text: ['Intro', effect('the **map**', 'box'), 'Outro'].join('\n\n'),
    clear: (page: Page) => chooseEffect(page, 'None'),
  },
  {
    name: 'an animation',
    text: slide(
      ['a'],
      ['Intro', animated('a', 'Go to the **map** now'), 'Outro'],
    ),
    clear: (page: Page) => clearAnimation(page, 1),
  },
  {
    name: 'an animation with both clicks in one frame',
    text: slide(
      ['a'],
      ['Intro', animated('a', 'Go to the **map** now'), 'Outro'],
    ),
    clear: async (page: Page) => {
      await editor(page)
        .getByTitle(/Order: 1/)
        .click();
      const remove = page
        .locator('#animation-library')
        .getByLabel('Clear Animation (unwrap content)')
        .locator('button');
      await expect(remove).toBeVisible();
      const removeButton = await remove.elementHandle();
      await page
        .getByTestId('course-tree')
        .getByText('Slide 2', { exact: true })
        .evaluate((next, first) => {
          if (first instanceof HTMLElement) first.click();
          if (next instanceof HTMLElement) next.click();
        }, removeButton);
    },
  },
  {
    name: 'a layout box',
    text: ['Intro', layout('Go to the **map** now'), 'Outro'].join('\n\n'),
    clear: async (page: Page) => {
      await layoutBoxes(page).getByText('map').click();
      await button(page, 'clear').click();
    },
  },
]) {
  test(`removing ${name} is saved when the next slide is opened at once`, async ({
    page,
  }) => {
    const nextText = '# Next\n\nHarbour';
    await openSlide(page, text, nextText);
    const next = page
      .getByTestId('course-tree')
      .getByText('Slide 2', { exact: true });
    await expect(next).toBeVisible();
    await clear(page);
    await next.click();
    await expect(slideNavigation(page, 2, 2)).toBeVisible();
    await expect(editor(page)).toHaveText('NextHarbour');
    // A removal that finished late would change the slide that is open now.
    await page.waitForTimeout(1000);
    await saveFiles(page);
    expect(read(await readProjectFile(page, slidePath)).body).toBe(
      'Intro\n\nGo to the **map** now\n\nOutro',
    );
    expect(await readProjectFile(page, nextSlidePath)).toBe(nextText);
  });
}

test('clearing a layout box keeps its content', async ({ page }) => {
  const content = `${readable}\n\n${table}`;
  const slideText = ['Intro', layout(content), 'Outro'].join('\n\n');
  await openSlide(page, slideText);
  await append(page, 'Bridge', ' walk');
  await clearTwice(
    async () => {
      await layoutBoxes(page).getByText('Tower').click();
      await button(page, 'clear').click();
    },
    layoutBoxes(page),
    ['visit', 'Bridge walk', 'Tower'],
    tableRow,
  );
  expect((await saved(page)).body).toBe(
    ['Intro', content, 'Outro'].join('\n\n').replace('Bridge', 'Bridge walk'),
  );

  await undoUntil(
    () => expect(layoutBoxes(page)).toHaveCount(1, { timeout: 200 }),
    page,
  );
  expect((await saved(page)).body).toBe(
    slideText.replace('Bridge', 'Bridge walk'),
  );
});

test('changing the columns of a grid keeps what cannot be read', async ({
  page,
}) => {
  const cell = (content: string) => `:::grid\n${content}\n:::`;
  const body = (...cells: string[]) =>
    [address, `::::gridContainer\n${cells.join('\n\n')}\n::::`, 'Outro'].join(
      '\n\n',
    );
  const cells = [cell(unreadable), cell('See [map][one]')];
  await openSlide(page, body(...cells));
  await page.getByRole('grid', { name: 'Grid layout container' }).hover();
  await button(page, 'Columns settings').click();
  await page.getByRole('menuitem', { name: 'Edit Grid Layout' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByText('Three Columns', { exact: true }).click();
  await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
  expect((await saved(page)).body).toBe(
    body(...cells, cell('Grid Content Goes Here')),
  );

  const gridCells = editor(page).getByText('Grid Content Goes Here');
  await expect(gridCells).toHaveCount(1);
  await undoUntil(
    () => expect(gridCells).toHaveCount(0, { timeout: 200 }),
    page,
  );
  expect((await saved(page)).body).toBe(body(...cells));
});
