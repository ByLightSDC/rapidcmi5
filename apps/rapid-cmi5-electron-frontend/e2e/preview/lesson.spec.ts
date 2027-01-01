import { load } from 'js-yaml';
import { expect, test, type Locator, type Page } from '../smoke/support/test';
import {
  openCourse,
  writeFiles,
  slidePath,
  otherSlidePath,
  richText,
  typeAfter,
  saveButton,
} from '../smoke/support/slides';
import { readProjectFile } from '../smoke/support/project';
import { previewButton, lessonPreview, backToEditor } from '../screens';
import { activityText } from '../../../cc-cmi5-player-e2e/src/support/activities';
import { Lms } from '../../../cc-cmi5-player-e2e/src/support/lms';
import { SignOn } from '../../../cc-cmi5-player-e2e/src/support/signOn';

const picture =
  '<svg xmlns="http://www.w3.org/2000/svg" width="144" height="48"><rect width="144" height="48" fill="teal"/></svg>';
const text = [
  'A walk along the lake.',
  '![Lake](./lake.svg)',
  '| Lake | Area |\n| --- | --- |\n| Como | 146 km² |',
  // The editor writes a table this way after an edit of its slide.
  '<table class="rc5-table"><thead><tr><th>Bay</th><th>Depth</th></tr></thead><tbody><tr><td>Lenno</td><td>40 m</td></tr><tr><td style="background-color: #1b2a49">Navy <a href="https://example.com">map</a></td><td style="background-color: #ffeb3b">Yellow <a href="https://example.com">map</a></td></tr></tbody></table>',
  '::::tabs\n:::tabContent{title="North"}\nAlps\n:::\n\n:::tabContent{title="South"}\nComo\n:::\n::::',
  '<div title="Sized" style="padding:10px;border:5px solid red;width:200px">Box</div>',
  '<img alt="Port" id="photo" src="./lake.svg" width="180" height="90" />',
  ':::imageLabel{title="Harbour" imageId="photo" x="20" y="50"}\nBoats\n:::',
  ':::imageText{imageId="photo" x="10" y="10"}\nLake view\n:::',
  activityText,
  ':::scenario\n```json\n{"name":"Map practice","uuid":"map"}\n```\n:::',
].join('\n\n');
const pages = ['Lakes', text];

async function playerLesson(
  page: Page,
  origin: string,
  unexpected: string[],
  course: unknown,
) {
  const context = page.context();
  const lms = new Lms(unexpected);
  await lms.serve(context);
  await new SignOn(unexpected, origin).serve(context);
  // Both applications have the code service turned off.
  await context.route('**/cfg.json', (route) =>
    route.fulfill({
      json: { locations: [{ name: 'default', url: '*', config: {} }] },
    }),
  );
  await context.route('**/lake.svg', (route) =>
    route.fulfill({ contentType: 'image/svg+xml', body: picture }),
  );
  const slides = pages.map((content, index) => ({
    content,
    type: 'markdown',
    filepath: slidePath(index + 1),
    slideTitle: 'Slide ' + (index + 1),
  }));
  const au = { slides, auName: 'Introduction', dirPath: 'first/introduction' };
  await context.route('**/config.json', (route) =>
    route.fulfill({
      json: { ...au, title: au.auName, moveOn: 'CompletedOrPassed' },
    }),
  );
  await context.route('**/RC5.yaml', (route) =>
    route.fulfill({ json: course }),
  );
  await page.goto(origin + '/course/blocks/name/au/index.html?' + lms.launch);
  await page.getByRole('button', { name: 'Next Slide' }).click();
}

async function measure(main: Locator) {
  await expect(main.getByRole('heading', { name: 'Slide 2' })).toBeVisible();
  await expect(main.getByText('A walk along the lake.')).toBeVisible();
  await expect(main.getByRole('tab', { name: 'North' })).toBeVisible();
  await expect(main.getByRole('table')).toHaveCount(2);
  await expect(
    main.getByText('Is Como a lake?', { exact: false }).first(),
  ).toBeVisible();
  await expect(main.locator('[data-activity-type=codeRunner]')).toBeVisible();
  await expect(main.getByText('Lake view')).toBeVisible();
  await expect(
    main.getByRole('button', { name: 'Show label content' }),
  ).toBeVisible();
  await expect(
    main.getByRole('heading', { name: 'Map practice' }),
  ).toBeVisible();
  await expect
    .poll(() =>
      main
        .locator('img[alt="Lake"]')
        .first()
        .evaluate((img) => img instanceof HTMLImageElement && img.naturalWidth),
    )
    .toBe(144);
  return main.evaluate(async (root) => {
    await document.fonts.ready;
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    );
    const box = root.getBoundingClientRect();
    const nodes = root.querySelectorAll(
      'h1,h2,h3,p,img,table,th,td,[role=tablist],[role=tab],[role=tabpanel],[data-testid=directive-activity],[data-testid=directive-image-label],[data-testid=directive-image-text],[title=Sized],.cm-content',
    );
    // The lab body explains how to launch it in this host. Compare the card and its shared header above that body.
    return Array.from(nodes)
      .filter((node) => node.getClientRects().length)
      .flatMap((node) => {
        // A program runs only in the player, so the two bodies differ. Compare the place of the card.
        const program = node.closest('[data-activity-type=codeRunner]');
        if (program && program !== node) return [];
        if (
          node.closest('[data-activity-type=scenario]') &&
          node.tagName === 'P'
        )
          return [];
        if (node.matches('[data-activity-type=scenario]')) {
          const header = node.querySelector('h2')?.parentElement;
          if (!header) throw new Error('Missing lab header');
          node = header;
        }
        const bounds = node.getBoundingClientRect();
        return {
          tag: node.tagName,
          role: node.getAttribute('role'),
          width: Math.round(bounds.width),
          left: Math.round(bounds.left - box.left),
          height: program ? 0 : Math.round(bounds.height),
          border: getComputedStyle(node).borderWidth,
        };
      });
  });
}

/** The colors of each table cell and its link. */
const cellColors = (main: Locator) =>
  main.locator(':is(th, td), :is(th, td) a').evaluateAll((nodes) =>
    nodes.map((node) => {
      const { color, backgroundColor, borderBottomColor } =
        getComputedStyle(node);
      return [node.textContent, color, backgroundColor, borderBottomColor];
    }),
  );

/** The color of the line around an open label. */
const labelLine = (main: Locator) =>
  main.getByText('Boats', { exact: true }).evaluate((text) => {
    let box: Element | null = text;
    while (box && getComputedStyle(box).borderTopStyle !== 'solid')
      box = box.parentElement;
    return box && getComputedStyle(box).borderTopColor;
  });

for (const colorScheme of ['light', 'dark'] as const)
  test(`Preview and the player lay out the same lesson on a laptop and phone in ${colorScheme} colors`, async ({
    page,
    browser,
  }, info) => {
    await page.emulateMedia({ colorScheme });
    const player = await browser.newPage({
      colorScheme,
      serviceWorkers: 'block',
    });
    const unexpected: string[] = [];
    const origin = info.config.metadata.player;
    try {
      await openCourse(page, pages, 'Another lesson');
      await writeFiles(page, { 'first/introduction/lake.svg': picture });
      const paths = [
        'first/RC5.yaml',
        slidePath(1),
        slidePath(2),
        otherSlidePath,
        'first/introduction/lake.svg',
      ];
      const readFiles = () =>
        Promise.all(paths.map((path) => readProjectFile(page, path)));
      const before = await readFiles();
      await typeAfter(page, 'Lakes', ' in Italy');
      const requests: string[] = [];
      page.on('request', (request) => {
        if (
          request.method() !== 'GET' ||
          /\/(?:statements|scenarios|labs|sessions)\b/.test(request.url())
        )
          requests.push(request.method() + ' ' + request.url());
      });
      await previewButton(page).click();
      const preview = lessonPreview(page);
      await expect(preview.getByRole('main')).toContainText('Lakes in Italy');
      await expect(saveButton(page)).toHaveCount(0);
      await preview.getByRole('button', { name: 'Next Slide' }).click();
      await expect(preview.getByText('Labs start in the LMS.')).toBeVisible();
      await playerLesson(player, origin, unexpected, load(before[0] ?? ''));
      for (const width of [1366, 390]) {
        const size = { width, height: width === 390 ? 844 : 768 };
        await page.setViewportSize(size);
        const height = await preview
          .getByRole('group', { name: 'Preview controls' })
          .evaluate((node) => node.getBoundingClientRect().height);
        await player.setViewportSize({
          ...size,
          height: size.height - Math.round(height),
        });
        const actual = await measure(preview.getByRole('main'));
        const reference = await measure(player.getByRole('main'));
        expect(actual).toEqual(reference);
      }
      expect(await cellColors(preview.getByRole('main'))).toEqual(
        await cellColors(player.getByRole('main')),
      );
      await player.getByRole('button', { name: 'Show label content' }).click();
      await preview.getByRole('button', { name: 'Show label content' }).click();
      await expect(preview.getByText('Boats', { exact: true })).toBeVisible();
      expect(await labelLine(preview.getByRole('main'))).toBe(
        await labelLine(player.getByRole('main')),
      );
      await page.keyboard.press('Escape');
      await expect(preview.getByText('Boats', { exact: true })).toBeHidden();
      await expect(preview).toBeVisible();
      await preview.getByRole('button', { name: 'Course navigation' }).click();
      const drawer = page.getByRole('dialog', { name: 'Course navigation' });
      await drawer
        .getByRole('button', { name: 'Close panel' })
        .click({ trial: true, timeout: 5000 });
      await page.keyboard.press('Escape');
      await expect(drawer).toBeHidden();
      await expect(preview).toBeVisible();
      await preview
        .getByRole('combobox', { name: 'Preview lesson' })
        .selectOption({ label: 'Second' });
      await expect(preview.getByRole('main')).toContainText('Another lesson');
      await backToEditor(page).click();
      await expect(richText(page)).toHaveText('Another lesson');
      await expect(previewButton(page)).toBeFocused();
      await expect(saveButton(page)).toBeEnabled();
      expect(await readFiles()).toEqual(before);
      expect(requests).toEqual([]);
      expect(unexpected).toEqual([]);
    } finally {
      await player.close();
    }
  });
