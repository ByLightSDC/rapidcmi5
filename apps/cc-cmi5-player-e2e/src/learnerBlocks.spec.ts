import type { Page } from '@playwright/test';
import { expect, test } from './support/test';

const slide = (text: string) => ({ labs: [], isSetUp: false, text });

test('short tabs shrink to fit and columns stack on phones', async ({
  page,
  openLesson,
}) => {
  await openLesson(
    slide(`::::tabs
:::tabContent{title="Day"}
Hawks.
:::

:::tabContent{title="Night"}
Owls.
:::
::::

::::gridContainer
:::grid
Left column.
:::

:::grid
Right column.
:::
::::`),
  );
  const tabs = page.getByRole('tabpanel');
  await expect(tabs).toContainText('Hawks.');
  const column = await page.getByRole('main').boundingBox();
  expect((await tabs.getByText('Hawks.').boundingBox())?.x).toBeCloseTo(
    column?.x ?? NaN,
    0,
  );
  expect((await tabs.boundingBox())?.height).toBeLessThan(100);
  await page.getByRole('tab', { name: 'Night' }).press('Enter');
  await expect(tabs).toContainText('Owls.');
  const cells = page.getByRole('cell');
  const top = async (index: number) =>
    (await cells.nth(index).boundingBox())?.y;
  expect(await top(0)).toBe(await top(1));
  await page.setViewportSize({ width: 390, height: 780 });
  await expect.poll(() => top(1)).toBeGreaterThan((await top(0)) ?? 0);
});
test('the cards preset uses warm bordered columns and compact text', async ({
  page,
  openLesson,
}) => {
  await openLesson(
    slide(`::::gridContainer{preset="cards"}
:::grid
### Broad

Understand the task.
:::

:::grid
### Specific

Write a note.
:::
::::`),
  );
  const card = page.getByRole('cell').first();
  await expect(card).toBeVisible();
  await expect(card).toHaveCSS('border-top-width', '1px');
  await expect(card.locator('p')).toHaveCSS('font-size', '14.5px');
  await expect(
    page
      .getByTestId('directive-grid')
      .locator(':scope > [data-lexical-editor]'),
  ).toHaveCSS('column-gap', '12px');
  await expect(card).toHaveCSS('background-color', 'rgb(248, 246, 243)');
});

for (const [name, block] of [
  [
    'statements',
    '::::statements{preset="5"}\n:::statement\n### Next step\n\nWrite a note.\n:::\n::::',
  ],
  [
    'quotes',
    '::::quotes{preset="4"}\n:::quoteContent{author="Sam"}\nWrite a note.\n:::\n::::',
  ],
]) {
  test(`the new ${name} card stays inside the reading column`, async ({
    page,
    openLesson,
  }) => {
    await openLesson(slide(block));
    const card = page
      .getByTestId(`directive-${name}`)
      .locator(':scope > div')
      .first();
    await expect(card).toContainText('Write a note.');
    for (const width of [1440, 768, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await expect
        .poll(async () => {
          const bounds = await page
            .getByRole('main')
            .evaluate((node) => node.getBoundingClientRect().toJSON());
          const box = await card.evaluate((node) =>
            node.getBoundingClientRect().toJSON(),
          );
          return Math.max(
            Math.abs(box.x - bounds.x),
            Math.abs(box.width - bounds.width),
          );
        })
        .toBeCloseTo(0, 0);
    }
  });
}

test('the default quote photo loads beside the player scripts', async ({
  page,
  openLesson,
}) => {
  await openLesson(
    slide(
      '::::quotes{preset="3"}\n:::quoteContent{author="Sam" avatar="./assets/images/quoteAuthorPlaceholder.png"}\nHello\n:::\n::::',
    ),
  );
  const script = await page
    .locator('script[src*="main."]')
    .first()
    .evaluate((node: HTMLScriptElement) => node.src);
  const headshot = page.getByRole('img', { name: 'Author Headshot' });
  await expect(headshot).toHaveAttribute(
    'src',
    new URL('./assets/images/quoteAuthorPlaceholder.png', script).href,
  );
  await expect
    .poll(() => headshot.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
});

test('short layout 3 quotes stay centred with and without a photo', async ({
  page,
  openLesson,
}) => {
  const avatar =
    'data:image/svg+xml;base64,' +
    btoa(
      '<svg xmlns="http://www.w3.org/2000/svg" width="50" height="50"></svg>',
    );
  const quote = (photo: string) =>
    '::::quotes{preset="3"}\n:::quoteContent{author="Sam"' +
    photo +
    '}\nHello\n:::\n::::';
  await openLesson(
    slide(quote('') + '\n\n' + quote(' avatar="' + avatar + '"')),
  );
  await expect(
    page.getByRole('img', { name: 'Author Headshot' }),
  ).toBeVisible();
  const quotes = page.locator('.quote-text');
  await expect(quotes).toHaveText(['Hello', 'Hello']);
  for (const text of await quotes.all()) {
    const gaps = await text.evaluate((element) => {
      const frame = element.closest('[role="quote"]');
      if (!frame) throw new Error('Missing quote.');
      const box = frame.getBoundingClientRect();
      const start = frame.querySelector('img') ?? element;
      return {
        left: start.getBoundingClientRect().left - box.left,
        right: box.right - element.getBoundingClientRect().right,
        width: box.width,
      };
    });
    expect(gaps.left).toBeGreaterThan(gaps.width * 0.25);
    expect(gaps.left).toBeCloseTo(gaps.right, 0);
  }
});

test('steps show progress and keep direct jumps and replay', async ({
  page,
  openLesson,
}) => {
  await openLesson(
    slide(
      '::::steps\n:::stepContent{title="Look"}\nLook here.\n:::\n:::stepContent{title="Write"}\nWrite now.\n:::\n::::',
    ),
  );
  const progress = page.getByRole('progressbar', { name: 'Step progress' });
  await expect(progress).toHaveAttribute('aria-valuenow', '50');
  await page.getByRole('button', { name: 'Next step' }).press('Enter');
  await expect(page.getByText('Write now.')).toBeVisible();
  await expect(progress).toHaveAttribute('aria-valuenow', '100');
  await page.getByRole('button', { name: 'Start again' }).press('Enter');
  await expect(page.getByText('Look here.')).toBeVisible();
  await page
    .getByRole('button', { name: 'Step 2', exact: true })
    .press('Enter');
  await expect(page.getByText('Write now.')).toBeVisible();
});
test('an image can be enlarged by its named button and returns focus', async ({
  page,
  openLesson,
}) => {
  const drawing =
    "<svg xmlns='http://www.w3.org/2000/svg' width='1200' height='600'><rect width='1200' height='600' fill='teal'/></svg>";
  await openLesson(slide(`![Map](data:image/svg+xml;base64,${btoa(drawing)})`));
  const enlarge = page.getByRole('button', { name: 'Enlarge image' });
  await expect(enlarge).toBeVisible();
  await enlarge.press('Enter');
  await expect(
    page.getByRole('dialog', { name: /Full screen image/ }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(enlarge).toBeFocused();
});
// Only Chromium grants permission to read back the system clipboard.
async function clipboardText(page: Page, browser: string) {
  if (browser === 'chromium') {
    await page
      .context()
      .grantPermissions(['clipboard-write', 'clipboard-read']);
    return () => page.evaluate(() => navigator.clipboard.readText());
  }
  await page.evaluate(() => {
    const clipboard = navigator.clipboard;
    const write = clipboard.writeText.bind(clipboard);
    clipboard.writeText = async (text) => {
      await write(text);
      document.body.dataset['copied'] = text;
    };
  });
  return () => page.locator('body').getAttribute('data-copied');
}

test('the code header copies the unmodified source', async ({
  page,
  openLesson,
  browserName,
}) => {
  const source = 'const answer = 42;';
  await openLesson(slide('```js\n' + source + '\n```'));
  await expect(page.getByText('js', { exact: true })).toBeVisible();
  const copied = await clipboardText(page, browserName);
  await page.getByRole('button', { name: 'Copy code' }).press('Enter');
  await expect.poll(copied).toBe(source);
});
test('tip text lines up with the heading and keeps the course accent', async ({
  page,
  openLesson,
}) => {
  await openLesson({
    ...slide(':::tip{title="Try this"}\nA shortcut.\n:::'),
    courseTheme: { dark: { palette: { info: { main: '#5484ab' } } } },
  });
  const header = page.locator('.admonition-header');
  const title = header.getByText('Try this');
  const content = page.getByText('A shortcut.');
  await expect(header.locator('.lucide-lightbulb')).toBeVisible();
  await expect(title).toHaveCSS('font-size', '15px');
  const left = async () => (await title.boundingBox())?.x;
  expect((await content.boundingBox())?.x).toBeCloseTo(
    (await left()) ?? NaN,
    0,
  );
  const card = page.locator('.MuiAccordion-root').filter({ has: header });
  await expect(card).toHaveCSS('background-color', 'rgb(233, 248, 246)');
  await page.getByRole('button', { name: 'Dark theme' }).click();
  await expect(card).toHaveCSS('border-left-color', 'rgb(84, 132, 171)');
});

test('only a scaled down standalone image offers the enlarge action', async ({
  page,
  openLesson,
}) => {
  const map = `data:image/svg+xml;base64,${btoa("<svg xmlns='http://www.w3.org/2000/svg' width='500' height='300'></svg>")}`;
  await page.setViewportSize({ width: 1440, height: 850 });
  await openLesson(
    slide(`![Map](${map})

A key <img alt="Key" src="${map}" width="24" /> in a sentence.

| Symbol |
| --- |
| ![Table](${map}) |`),
  );
  const enlarge = page.getByRole('button', { name: 'Enlarge image' });
  for (const alt of ['Map', 'Key', 'Table'])
    await expect(page.locator(`img[alt="${alt}"]`)).toBeVisible();
  await expect(enlarge).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 850 });
  await expect(enlarge).toHaveCount(1);
  await page.setViewportSize({ width: 1440, height: 850 });
  await expect(enlarge).toHaveCount(0);
});

test('Escape closes the enlarged picture before the open heading list', async ({
  page,
  openLesson,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const drawing =
    "<svg xmlns='http://www.w3.org/2000/svg' width='1400' height='600'></svg>";
  await openLesson(
    slide(`## Map\n\n![Map](data:image/svg+xml;base64,${btoa(drawing)})`),
  );
  await page.getByRole('button', { name: 'On this page' }).click();
  const list = page.getByRole('navigation', { name: 'Table of Contents' });
  await expect(list).toBeVisible();
  const enlarge = page.getByRole('button', { name: 'Enlarge image' });
  await enlarge.press('Enter');
  const dialog = page.getByRole('dialog', { name: /Full screen image/ });
  await expect(dialog).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(enlarge).toBeFocused();
  await expect(list).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(list).toBeHidden();
});

test('local media starts muted in playback and respects Pause and reduced motion', async ({
  page,
  openLesson,
}) => {
  const folder =
    'test/old-courses/v0.28.0/projects/fixtures/media/media/Assets/';
  await page.route('**/Assets/Audio/tone.wav', (route) =>
    route.fulfill({ path: folder + 'Audio/tone.wav' }),
  );
  await page.route('**/Assets/Videos/clip.webm', (route) =>
    route.fulfill({ path: folder + 'Videos/clip.webm' }),
  );
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.addInitScript(() => {
    document.addEventListener(
      'playing',
      (event) => {
        const media = event.target;
        if (media instanceof HTMLMediaElement && !media.dataset.started) {
          media.dataset.started = String(media.muted);
          media.pause();
        }
      },
      true,
    );
  });
  await openLesson(
    slide(
      '<audio src="./Assets/Audio/tone.wav" data-audio-id="tone" controls="true" autoplay="true" muted="true"></audio>\n\n<video src="./Assets/Videos/clip.webm" data-video-id="clip" controls="true" autoplay="true" muted="true"></video>',
    ),
  );
  const media = page.locator('main audio, main video');
  await expect(media).toHaveCount(2);
  await expect(
    page.locator('main [autoplay][data-started="true"]'),
  ).toHaveCount(2);
  await page.getByRole('button', { name: /theme$/i }).click();
  await expect
    .poll(() =>
      media.evaluateAll((els) =>
        els.map((el) => el instanceof HTMLMediaElement && el.paused),
      ),
    )
    .toEqual([true, true]);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload();
  await expect(media).toHaveCount(2);
  await expect(
    page.locator('main [autoplay], main [data-started]'),
  ).toHaveCount(0);
});

test('hidden media waits for its first opening on each slide visit', async ({
  page,
  openLesson,
}) => {
  await page.route('**/Assets/Audio/tone.wav', (route) =>
    route.fulfill({
      path: 'test/old-courses/v0.28.0/projects/fixtures/media/media/Assets/Audio/tone.wav',
    }),
  );
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.addInitScript(() => {
    document.addEventListener(
      'playing',
      (event) => {
        const media = event.target;
        if (media instanceof HTMLMediaElement) {
          media.dataset.plays = String(Number(media.dataset.plays ?? 0) + 1);
          media.pause();
        }
      },
      true,
    );
  });
  const tone = (id: string) =>
    `<audio src="./Assets/Audio/tone.wav" data-audio-id="${id}" controls="true" autoplay="true" muted="true"></audio>`;
  await openLesson(
    slide(`::::tabs
:::tabContent{title="Day"}
Hawks.
:::
:::tabContent{title="Night"}
${tone('tab')}
:::
::::

::::accordion
:::accordionContent{title="More"}
${tone('section')}
:::
::::

::::steps
:::stepContent{title="Look"}
Look here.
:::
:::stepContent{title="Listen"}
${tone('step')}
:::
::::`),
  );
  const media = page.locator('main audio');
  const night = page.getByRole('tab', { name: 'Night' });
  const more = page.getByRole('button', { name: 'More', exact: true });
  const next = page.getByRole('button', { name: 'Next step' });
  const start = async () => {
    await expect(media).toHaveCount(3);
    await expect(
      page.locator('main audio[autoplay], main audio[data-plays]'),
    ).toHaveCount(0);
    await night.click();
    await expect(media.nth(0)).toHaveAttribute('data-plays', '1');
    await more.click();
    await expect(media.nth(1)).toHaveAttribute('data-plays', '1');
    await next.click();
    await expect(media.nth(2)).toHaveAttribute('data-plays', '1');
  };
  await start();
  await page.getByRole('tab', { name: 'Day' }).click();
  await more.click();
  await page.getByRole('button', { name: 'Start again' }).click();
  await night.click();
  await more.click();
  await next.click();
  await expect(page.locator('main audio[data-plays="1"]')).toHaveCount(3);
  await page.getByTestId('player-slide-tab-1').click();
  await page.getByTestId('player-slide-tab-0').click();
  await start();
});
