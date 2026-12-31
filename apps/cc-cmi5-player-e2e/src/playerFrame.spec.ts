import type { BrowserContext, Locator, Page } from '@playwright/test';
import type { Consoles } from './support/consoles';
import {
  consoleButton,
  consoleWindow,
  expectConnected,
  openConsole,
  picture,
  press,
  pressKey,
} from './support/consoleWindow';
import { serveLesson } from './support/lesson';
import { expect, test } from './support/test';

const pressedA = [
  [97, true],
  [97, false],
];
const wide = { width: 1440, height: 1000 };
const narrow = { width: 800, height: 900 };

const splitScreen = (page: Page) =>
  page.getByRole('button', { name: 'Split screen' });

/**
 * Types into the picture. It has to arrive once, over the connection that the console
 * was opened with. The numbers count from the first console that was opened.
 */
async function expectSameSession(
  window: Locator,
  consoles: Consoles,
  { index = 0, of: count = 1 } = {},
) {
  await expect(picture(window)).toHaveAttribute('data-first', 'yes');
  const { keys } = consoles.connections[index];
  const typed = keys.length;
  await pressKey(window, 'a');
  await expect.poll(() => keys.slice(typed)).toEqual(pressedA);
  expect(consoles.connections.map(({ isOpen }) => isOpen)).toEqual(
    Array(count).fill(true),
  );
  expect(consoles.logins).toHaveLength(count);
}

async function openMarked(page: Page, machine = 'Workstation') {
  const window = await openConsole(page, machine);
  await picture(window).evaluate((display) => {
    display.dataset.first = 'yes';
  });
  return window;
}

test('a hidden console goes on with its session', async ({
  page,
  consoles,
  openLesson,
}) => {
  await openLesson();
  const window = await openMarked(page);
  await expectSameSession(window, consoles);

  for (let round = 0; round < 3; round += 1) {
    await splitScreen(page).click();
    await expect(window).toHaveCount(0);
    await expect(splitScreen(page)).toHaveAttribute('aria-pressed', 'false');
    await splitScreen(page).click();
    await expectSameSession(window, consoles);
  }

  // The button in the lesson shows a hidden console as well.
  await splitScreen(page).click();
  await expect(window).toHaveCount(0);
  await consoleButton(page, 'Workstation').click();
  await expectSameSession(window, consoles);

  // The exit page and the way back leave the console as it is.
  await splitScreen(page).click();
  const list = page.getByRole('navigation', { name: 'Slides' });
  await list.getByRole('button', { name: 'Lesson summary' }).click();
  await expect(page.getByTestId('player-exit-slide')).toBeVisible();
  await expect(splitScreen(page)).toHaveAttribute('aria-pressed', 'false');
  await list.getByRole('button', { name: /^Slide 1/ }).click();
  await expect(consoleButton(page, 'Workstation')).toBeVisible();
  await expect(window).toHaveCount(0);
  await splitScreen(page).click();
  await expectSameSession(window, consoles);
});

test('a floating console that is docked again shows the hidden place', async ({
  page,
  consoles,
  openLesson,
}) => {
  await openLesson();
  const first = await openMarked(page);
  const second = await openMarked(page, 'Database');
  await press(second, 'Float console');
  await expect(first).toBeVisible();
  // The floating console can lie over the button, but the keyboard reaches it.
  await splitScreen(page).press('Enter');
  await expect(first).toHaveCount(0);

  await press(second, 'Dock console');
  await expect(splitScreen(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(
    second.getByRole('button', { name: 'Float console' }),
  ).toBeFocused();
  await expectConnected(second);
  await expectSameSession(second, consoles, { index: 1, of: 2 });
  await consoleButton(page, 'Workstation').click();
  await expectSameSession(first, consoles, { index: 0, of: 2 });
});

test('a hidden console keeps its session over slides and window sizes', async ({
  page,
  consoles,
  openLesson,
}) => {
  await openLesson();
  const window = await openMarked(page);
  await splitScreen(page).click();
  await page.getByRole('button', { name: 'Next Slide' }).click();
  await expect(
    page.getByRole('heading', { name: 'Second slide' }),
  ).toBeVisible();
  await splitScreen(page).click();
  await expectSameSession(window, consoles);

  await splitScreen(page).click();
  await expect(window).toHaveCount(0);
  // It stays hidden in every window size until the learner shows it again.
  for (const size of [narrow, wide]) {
    await page.setViewportSize(size);
    await expect(splitScreen(page)).toHaveAttribute('aria-pressed', 'false');
    await expect(window).toHaveCount(0);
  }
  await splitScreen(page).click();
  await expectSameSession(window, consoles);
});

/** Replaces the slides. Only the end of a slide counts, not the time on it. */
async function serveSlides(
  context: BrowserContext,
  contents: string[],
  theme?: object,
  title?: string,
) {
  await serveLesson(context, { theme });
  await context.route('**/au/config.json', (route) =>
    route.fulfill({
      json: {
        auName: 'lesson',
        dirPath: 'course/lesson',
        title: 'Lesson',
        slideDwellSeconds: 3600,
        moveOn: 'CompletedOrPassed',
        rangeosScenarioName: 'Practice lab',
        rangeosScenarioUUID: 'Practice lab',
        slides: contents.map((content, index) => ({
          slideTitle: title ?? `Slide ${index + 1}`,
          type: 'markdown',
          filepath: `course/lesson/${index + 1}.md`,
          content,
        })),
      },
    }),
  );
}

const labBlock =
  ':::scenario\n```json\n{"name":"Practice lab","uuid":"Practice lab"}\n```\n:::';
const longText = Array.from(
  { length: 60 },
  (_, index) => `Paragraph ${index + 1} of the slide, with a few words.`,
).join('\n\n');

/**
 * Scrolls until the end of the slide is this far from counting. It counts at the scroll
 * position at which a slide as high as the window would show it.
 */
function putEnd(page: Page, below: number) {
  return page.getByTestId('slide-end-sentinel').evaluate((end, distance) => {
    let scroller = end.parentElement;
    while (scroller && getComputedStyle(scroller).overflowY !== 'auto') {
      scroller = scroller.parentElement;
    }
    if (!scroller) throw new Error('Nothing scrolls the slide.');
    scroller.scrollTop +=
      end.getBoundingClientRect().top -
      scroller.getBoundingClientRect().top -
      window.innerHeight -
      distance;
  }, below);
}

/** The progress above the slide list, which a narrow window has in a dialog. */
const progress = async (page: Page) => {
  const bar = page.getByTestId('player-progress-bar').first();
  if ((await bar.count()) > 0) return bar.getAttribute('data-progress');
  await page.getByRole('button', { name: 'Course navigation' }).click();
  const value = await bar.getAttribute('data-progress');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  return value;
};

for (const { width, hasDock } of [
  { width: 390, hasDock: false },
  { width: 919, hasDock: false },
  { width: 920, hasDock: false },
  { width: 1280, hasDock: false },
  { width: 920, hasDock: true },
  { width: 1280, hasDock: true },
]) {
  test(`a slide counts once its end is reached at ${width} px${
    hasDock ? ' beside a console' : ''
  }`, async ({ page, context, lms }) => {
    await page.setViewportSize({ width, height: 720 });
    // The slide with the lab counts by its tasks, so the text is the next one.
    await serveSlides(context, [
      `# Labs\n\n${labBlock}`,
      `# Text\n\n${longText}`,
    ]);
    await page.goto(`index.html?${lms.launch}`);
    await expect(consoleButton(page, 'Workstation')).toBeVisible();
    if (hasDock) await openConsole(page, 'Workstation');
    await page.getByRole('button', { name: 'Next Slide' }).click();
    await expect(page.getByText('Paragraph 60 of')).toBeAttached();

    await putEnd(page, 5);
    await page.waitForTimeout(2500);
    expect(await progress(page)).toBe('0');
    await putEnd(page, -1);
    await page.waitForTimeout(1500);
    // The task of the lab is the third part of the progress.
    await expect.poll(() => progress(page)).toBe('33');
  });
}

for (const width of [320, 390]) {
  test(`a slide counts under a failure message only with its last line in view at ${width} px`, async ({
    page,
    context,
    lms,
  }) => {
    await page.setViewportSize({ width, height: 720 });
    await serveSlides(context, [
      `# Labs\n\n${labBlock}`,
      `# Text\n\n${longText}`,
    ]);
    await page.goto(`index.html?${lms.launch}`);
    await expect(consoleButton(page, 'Workstation')).toBeVisible();
    lms.refusesWrites = true;
    await page.getByRole('button', { name: 'Next Slide' }).click();
    await expect(page.getByRole('status')).toHaveText(
      'Progress not confirmed. You may have to repeat your last steps.',
    );

    // The lower edge of the last line lies just behind the bar.
    const lastLine = page.getByText('Paragraph 60 of');
    await lastLine.evaluate((line) => {
      const slide = document.querySelector(
        '[data-testid="player-slide-content"]',
      );
      if (!slide) throw new Error('The slide is missing.');
      slide.scrollTop +=
        line.getBoundingClientRect().bottom -
        slide.getBoundingClientRect().bottom -
        3;
    });
    await page.waitForTimeout(2500);
    expect(await progress(page)).toBe('0');

    await page
      .getByTestId('player-slide-content')
      .evaluate((slide) => slide.scrollTo(0, slide.scrollHeight));
    await page.waitForTimeout(1500);
    await expect.poll(() => progress(page)).toBe('33');
  });
}

/** The contrast of an element to what is filled behind it. */
const contrast = (element: Locator) =>
  element.evaluate((start) => {
    const parts = (color: string) => (color.match(/[\d.]+/g) ?? []).map(Number);
    let behind: Element | null = start;
    let fill = [0, 0, 0, 0];
    // A fill can let the one behind it through, so they add up until one is solid.
    while (behind && fill[3] < 1) {
      const [r, g, b, a = 1] = parts(getComputedStyle(behind).backgroundColor);
      const share = a * (1 - fill[3]);
      fill = [r, g, b]
        .map((part, at) => fill[at] + part * share)
        .concat(fill[3] + share);
      behind = behind.parentElement;
    }
    const [r, g, b, a = 1] = parts(getComputedStyle(start).color);
    const drawn = [r, g, b].map((part, at) => part * a + fill[at] * (1 - a));
    const light = (color: number[]) => {
      const [red, green, blue] = color.map((part) =>
        part <= 10.31 ? part / 3294.6 : ((part / 255 + 0.055) / 1.055) ** 2.4,
      );
      return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    };
    const [low, high] = [light(drawn), light(fill)].sort((x, y) => x - y);
    return (high + 0.05) / (low + 0.05);
  });

for (const width of [390, 1280]) {
  test(`a dark slide list on a light page can be read at ${width} px`, async ({
    page,
    context,
    lms,
  }) => {
    await page.setViewportSize({ width, height: 720 });
    await serveSlides(context, ['# Text', '# More text'], {
      light: {
        palette: { text: { secondary: '#323232D9' } },
        button: { iconColor: '#443C40' },
        nav: { tabPanel: '#0A0A0A', deselectedTabText: '#FFFFFF' },
      },
    });
    await page.goto(`index.html?${lms.launch}`);
    const list = page.getByRole('navigation', { name: 'Slides' });
    const texts = [
      list.getByRole('heading'),
      list.getByText('Lesson progress'),
      list.getByText('Slide 2'),
    ];
    if (width < 920) {
      await page.getByRole('button', { name: 'Course navigation' }).click();
      const dialog = page.getByRole('dialog');
      texts.push(dialog.getByText('Course navigation', { exact: true }));
    }
    await expect(list).toHaveCSS('background-color', 'rgb(10, 10, 10)');
    for (const text of texts) {
      expect.soft(await contrast(text), `${text}`).toBeGreaterThanOrEqual(4.5);
    }
    // The same buttons stand on the page in a wide window and on the list in a phone.
    const icons = ['Student Information', 'About RapidCMI5'];
    if (width < 920) icons.push('Close panel');
    for (const name of icons) {
      const icon = page.getByRole('button', { name }).locator('svg');
      expect.soft(await contrast(icon), name).toBeGreaterThanOrEqual(3);
    }
  });
}

const testNotice =
  'This is a test. Nothing is saved, and a reload starts from the beginning.';

/** The address of a lesson that is opened as a test. */
const testLaunch = (launch: URLSearchParams) => {
  const query = new URLSearchParams(launch);
  query.set('fetch', 'test');
  return `index.html?${query}`;
};

/** Whether each line of the text can be seen, and nothing lies over it. */
const isWhole = (element: Locator) =>
  element.evaluate((text) => {
    const range = document.createRange();
    range.selectNodeContents(text);
    return Array.from(range.getClientRects()).every((line) =>
      [line.left + 1, line.right - 1].every((x) => {
        const hit = document.elementFromPoint(x, line.top + line.height / 2);
        return hit !== null && text.contains(hit);
      }),
    );
  });

/** Each part has to start where the one above it ends. */
async function expectStacked(parts: Locator[]) {
  const boxes = await Promise.all(parts.map((part) => part.boundingBox()));
  boxes.slice(1).forEach((box, index) => {
    const above = boxes[index];
    expect(box?.y).toBeCloseTo((above?.y ?? NaN) + (above?.height ?? NaN), 0);
  });
}

const darkList = {
  nav: { tabPanel: '#0A0A0A', deselectedTabText: '#FFFFFF' },
};

for (const { name, theme } of [
  { name: 'the usual colours', theme: undefined },
  { name: 'a dark slide list', theme: { light: darkList } },
]) {
  for (const width of [320, 390, 1280]) {
    test(`a test says below the header that nothing is saved at ${width} px with ${name}`, async ({
      page,
      context,
      lms,
    }, testInfo) => {
      await serveSlides(context, [`# Text\n\n${longText}`, '# More'], theme);
      await page.goto(testLaunch(lms.launch));
      const notice = page.getByRole('note').filter({ hasText: testNotice });
      for (const mode of ['light', 'dark']) {
        // The shortcut for appearance is in the wide header.
        await page.setViewportSize({ width: 1280, height: 720 });
        await expect(
          page.getByRole('button', { name: /^(Light|Dark) theme$/ }),
        ).toBeVisible();
        const toggle = page.getByRole('button', {
          name: mode === 'dark' ? 'Dark theme' : 'Light theme',
        });
        if (await toggle.isVisible()) await toggle.click();
        await expect(
          page.getByRole('button', {
            name: mode === 'dark' ? 'Light theme' : 'Dark theme',
          }),
        ).toBeVisible();
        await page.setViewportSize({ width, height: 720 });

        await expect(notice).toHaveCount(1);
        await expect.poll(() => isWhole(notice), mode).toBe(true);
        expect(await contrast(notice), mode).toBeGreaterThanOrEqual(4.5);
        await expectStacked([
          page.getByRole('banner'),
          notice,
          page.getByTestId('player-slide-content'),
        ]);
        await testInfo.attach(`${mode}-${width}`, {
          body: await page.screenshot(),
          contentType: 'image/png',
        });
      }
      // The line is no live region. The one for the save status stays empty.
      await expect(page.getByRole('status')).toHaveCount(1);
      await expect(page.getByRole('status')).toHaveText('');
      await expect(page.locator('[aria-live]')).toHaveCount(0);

      await page.getByRole('button', { name: 'Next Slide' }).click();
      await expect(page.getByRole('heading', { name: 'More' })).toBeVisible();
      await expect(notice).toBeVisible();
      expect(lms.requests).toEqual([]);
    });
  }
}

test('the line of a test is in view in a tall LMS frame', async ({
  page,
  context,
  lms,
  playerOrigin,
  baseURL,
}) => {
  await page.setViewportSize({ width: 390, height: 720 });
  await serveSlides(context, [`# Text\n\n${longText}`]);
  await context.route(`${playerOrigin}/lms-page`, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<body style="margin: 0"><iframe style="display: block; border: 0; width: 100%; height: 1400px"></iframe>',
    }),
  );
  await page.goto(`${playerOrigin}/lms-page`);
  const address = new URL(testLaunch(lms.launch), baseURL).href;
  await page
    .locator('iframe')
    .evaluate((frame, url) => frame.setAttribute('src', url), address);
  const notice = page.frameLocator('iframe').getByText(testNotice);
  await expect(notice).toBeInViewport({ ratio: 1 });
  await expect(notice).toHaveCount(1);
  expect(lms.requests).toEqual([]);
});

test('the exit page of a test is whole on a phone on its side', async ({
  page,
  context,
  lms,
}) => {
  await page.setViewportSize({ width: 667, height: 320 });
  await serveSlides(context, ['# Text']);
  await page.goto(testLaunch(lms.launch));
  await page.getByRole('button', { name: 'Course navigation' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Lesson summary' })
    .click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  const exit = page.getByRole('button', { name: 'Exit lesson' });
  await expect(exit).toBeInViewport({ ratio: 1 });
  await expect(page.getByText(testNotice)).toHaveCount(1);
  await expect(page.getByRole('note')).toHaveText(testNotice);
  expect(lms.requests).toEqual([]);
});

test('a visit that is saved shows no line about a test', async ({
  page,
  openLesson,
}) => {
  await openLesson();
  await expect(consoleButton(page, 'Workstation')).toBeVisible();
  await expect(page.getByRole('note')).toHaveCount(0);
  await expect(page.getByText('This is a test')).toHaveCount(0);
});

test('the keyboard goes from the slide to its controls before the console', async ({
  page,
  openLesson,
}) => {
  await openLesson();
  await openConsole(page, 'Workstation');
  await consoleButton(page, 'Database').focus();
  const stops: string[] = [];
  for (let step = 0; step < 12; step += 1) {
    await page.keyboard.press('Tab');
    stops.push(
      await page.evaluate(() => {
        const at = document.activeElement;
        if (at?.closest('[role="toolbar"]')) return 'controls';
        if (at?.closest('[aria-label="Workstation console"]')) return 'console';
        return at?.getAttribute('role') === 'separator' ? 'divider' : 'slide';
      }),
    );
    if (stops.includes('console')) break;
  }
  const order = stops.filter((one, at) => one !== stops[at - 1]);
  expect(order.slice(-3)).toEqual(['controls', 'divider', 'console']);
});

for (const kind of ['individual', 'team'] as const) {
  test(`the header opens the autograders of a lab for ${kind} work`, async ({
    page,
    openLesson,
  }) => {
    await openLesson({ kind });
    await page
      .getByRole('group', { name: 'Lesson options' })
      .getByRole('button', { name: 'Autograders' })
      .click();
    await expect(page.getByRole('dialog')).toContainText('Close the port');
  });
}

for (const width of [320, 390]) {
  test(`a phone shows the whole failure message at ${width} px`, async ({
    page,
    lms,
    openLesson,
  }) => {
    await page.setViewportSize({ width, height: 720 });
    await openLesson();
    await expect(consoleButton(page, 'Workstation')).toBeVisible();
    lms.refusesWrites = true;
    await page.getByRole('button', { name: 'Next Slide' }).click();
    const notice = page.getByRole('status').filter({
      hasText:
        /^Progress not confirmed\. You may have to repeat your last steps\.$/,
    });
    await expect(notice).toBeVisible();
    // Neither the text nor anything around it is cut off, and nothing lies over it.
    await expect.poll(() => isWhole(notice)).toBe(true);
    await expect(
      page.getByRole('button', { name: 'Previous Slide' }),
    ).toBeInViewport({ ratio: 1 });
  });
}

test('the focus goes to a slide chosen in the dialog of a phone', async ({
  page,
  openLesson,
}) => {
  await page.setViewportSize({ width: 390, height: 720 });
  for (const reducedMotion of ['no-preference', 'reduce'] as const) {
    await page.emulateMedia({ reducedMotion });
    await openLesson();
    for (const name of ['Slide 2', 'Lesson summary']) {
      await page.getByRole('button', { name: 'Course navigation' }).click();
      await page.getByRole('dialog').getByRole('button', { name }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(page.locator('#main-content')).toBeFocused();
      // The dialog gives the focus back at its end, which must not win.
      await page.waitForTimeout(600);
      await expect(page.locator('#main-content')).toBeFocused();
    }
  }
});

test('a console in full screen stays there while the width of the page changes', async ({
  page,
  browserName,
  consoles,
  openLesson,
}) => {
  await openLesson();
  const window = await openMarked(page);
  // Firefox ends full screen when a test sets the size of the page, but there full
  // screen itself makes a narrow page wide. The other two keep the size of the page.
  const isWidened = browserName === 'firefox';
  if (isWidened) await page.setViewportSize(narrow);
  await press(window, 'Console options');
  await press(window, 'Full screen');
  const isFull = () => page.evaluate(() => document.fullscreenElement !== null);
  await expect.poll(isFull).toBe(true);
  if (!isWidened) await page.setViewportSize(narrow);
  const isNarrow = () =>
    page.evaluate(() => matchMedia('(max-width: 919px)').matches);
  await expect.poll(isNarrow).toBe(!isWidened);
  await page.waitForTimeout(500);
  expect(await isFull()).toBe(true);
  await page.evaluate(() => document.exitFullscreen());
  await expect(
    consoleWindow(page, 'Workstation').getByRole('button', {
      name: 'Back to the lesson',
    }),
  ).toBeVisible();
  await expectSameSession(window, consoles);
});

test('a tab that stays open after the exit says that the lesson has ended', async ({
  page,
  context,
  playerOrigin,
  openLesson,
}) => {
  // A browser closes no tab that the learner has used for another page before.
  await context.route(`${playerOrigin}/lms-page`, (route) =>
    route.fulfill({ contentType: 'text/html', body: '<title>LMS</title>' }),
  );
  const ends: string[] = [];
  const laterStatements: string[] = [];
  page.on('request', (request) => {
    if (
      ends.length &&
      request.url().includes('/lrs/statements') &&
      request.postData()
    ) {
      laterStatements.push(request.url());
    }
    if (request.postData()?.includes('verbs/terminated')) {
      ends.push(request.url());
    }
  });
  await page.goto(`${playerOrigin}/lms-page`);
  await openLesson();
  const list = page.getByRole('navigation', { name: 'Slides' });
  await list.getByRole('button', { name: 'Lesson summary' }).click();
  const exit = page.getByTestId('player-exit-slide');
  await exit.getByRole('button', { name: 'Exit lesson' }).click();

  await expect(exit.getByRole('status')).toHaveText(
    'This lesson has ended. You can close this tab.',
  );
  await expect(exit.getByRole('button')).toHaveCount(0);
  expect(page.isClosed()).toBe(false);

  // A tab that stays open cannot send any further slide statements.
  const firstSlide = list.getByRole('button', { name: /^Slide 1/ });
  await expect(firstSlide).toBeDisabled();
  await firstSlide.evaluate((button: HTMLButtonElement) => button.click());
  await expect(exit).toBeVisible();
  await list.getByRole('button', { name: 'Lesson summary' }).click();
  await expect(exit.getByRole('status')).toHaveText(
    'This lesson has ended. You can close this tab.',
  );
  await expect(exit.getByRole('button')).toHaveCount(0);
  expect(ends).toHaveLength(1);
  expect(laterStatements).toEqual([]);
});

test('a late confirmation of termination keeps the summary closed to navigation', async ({
  page,
  openLesson,
}) => {
  let accept: () => void = () => undefined;
  const waiting = new Promise<void>((resolve) => {
    accept = resolve;
  });
  await page.route('**/lrs/statements*', async (route) => {
    if (route.request().postData()?.includes('verbs/terminated')) await waiting;
    await route.fallback();
  });
  await openLesson({ labs: [], isSetUp: false });
  await page.getByRole('button', { name: 'Lesson summary' }).click();
  const exit = page.getByTestId('player-exit-slide');
  const resume = exit.getByRole('button', { name: 'Continue lesson' });
  const slide = exit.getByRole('button', { name: /^Slide 2/ });
  await expect(resume).toBeVisible();
  await expect(slide).toBeEnabled();
  await exit.getByRole('button', { name: 'Exit lesson' }).click();
  try {
    await expect(exit.getByRole('button', { name: 'Exit Anyway' })).toBeVisible(
      { timeout: 12000 },
    );
  } finally {
    accept();
  }
  await expect(exit.getByRole('button', { name: 'Exit lesson' })).toBeEnabled();
  await expect(resume).toBeHidden();
  await expect(slide).toBeDisabled();
  await expect(page.getByTestId('player-slide-tab-1')).toBeDisabled();
});
for (const [where, content] of [
  ['callout', ':::tip\n# Inside\n:::'],
  ['grid', '::::gridContainer\n:::grid\n# Inside\n:::\n::::'],
  ['animation', ':::anim\n# Inside\n:::'],
]) {
  test(`a heading inside ${where} replaces the outline title`, async ({
    page,
    context,
    lms,
  }) => {
    await serveSlides(context, [content, 'Another slide']);
    await page.goto(`index.html?${lms.launch}`);
    const main = page.getByRole('main');
    await expect(
      main.getByRole('heading', { level: 1, name: 'Inside' }),
    ).toBeVisible();
    await expect(main.getByRole('heading', { level: 1 })).toHaveCount(1);
  });
}

test('the frame uses course colours over organisation colours and a contrasting wordmark', async ({
  page,
  openLesson,
}) => {
  await openLesson({
    text: ':::tip{title="Try it"}\n# Check the address\n\nRead the next hop.\n:::',
    theme: {
      light: {
        button: { iconColor: '#1c1c1c' },
        palette: { background: { paper: '#263344', default: '#222d39' } },
      },
    },
    courseTheme: {
      light: {
        button: { iconColor: '#ffffff' },
        palette: {
          text: { primary: '#ffffff', secondary: '#dedede' },
          background: { default: '#172238' },
        },
      },
    },
  });
  const header = page.getByRole('banner');
  await expect(header).toHaveCSS('background-color', 'rgb(23, 34, 56)');
  await expect(header.getByRole('img')).toHaveAttribute(
    'src',
    /Wordmark_Dark\.svg$/,
  );
  await expect(
    header.getByRole('button', { name: 'Reading settings' }),
  ).toHaveCSS('color', 'rgb(255, 255, 255)');
  const tasks = header.getByRole('button', { name: 'Autograders' });
  await expect(tasks).toBeVisible();
  expect(await contrast(tasks)).toBeGreaterThanOrEqual(4.5);
  await tasks.hover();
  await expect(tasks).toHaveCSS('color', 'rgb(255, 255, 255)');
  expect(await contrast(tasks)).toBeGreaterThanOrEqual(4.5);
  const tip = page.getByText('Read the next hop.', { exact: true });
  await expect(tip).toBeVisible();
  expect(await contrast(tip)).toBeGreaterThanOrEqual(4.5);
  expect(
    await contrast(page.getByText('Try it', { exact: true })),
  ).toBeGreaterThanOrEqual(4.5);
  await page.getByRole('button', { name: 'Next Slide' }).click();
  const previous = page.getByRole('button', { name: 'Previous Slide' });
  await expect(previous).toBeEnabled();
  await expect(previous).toHaveCSS('color', 'rgb(255, 255, 255)');
  expect(await contrast(previous)).toBeGreaterThanOrEqual(4.5);
});

test('the title and byline share the width and alignment of the lesson text', async ({
  page,
  context,
  lms,
}) => {
  await serveSlides(context, ['First paragraph.', 'More'], {
    contentWidth: 'small',
    defaultAlignment: 'center',
  });
  await page.goto(`index.html?${lms.launch}`);
  const main = page.getByRole('main');
  const title = main.getByRole('heading', { level: 1 });
  await expect(title).toHaveAttribute('dir', 'auto');
  const text = main.getByText('First paragraph.');
  await expect(text).toHaveCSS('text-align', 'center');
  const column = await text.locator('..').boundingBox();
  expect(column?.width).toBeCloseTo(
    ((await main.boundingBox())?.width ?? NaN) * 0.55,
    0,
  );
  for (const row of [title, main.getByText('lesson', { exact: true })]) {
    await expect(row).toHaveCSS('text-align', 'center');
    const box = await row.boundingBox();
    expect(box?.x).toBeCloseTo(column?.x ?? NaN, 0);
    expect(box?.width).toBeCloseTo(column?.width ?? NaN, 0);
  }
});

test('an unbroken title fits the reading column at 320 px', async ({
  page,
  context,
  lms,
}) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await serveSlides(
    context,
    ['First paragraph.', 'More'],
    undefined,
    'LongTitle'.repeat(12),
  );
  await page.goto(`index.html?${lms.launch}`);
  const heading = page.getByRole('main').getByRole('heading', { level: 1 });
  await expect(heading).toBeVisible();
  expect(
    await heading.evaluate((node) => node.scrollWidth <= node.clientWidth),
  ).toBe(true);
});
test('page headings use a drawer beside a docked console and a panel after it closes', async ({
  page,
  openLesson,
  consoles,
}) => {
  await page.setViewportSize(wide);
  await openLesson({ text: '## Instructions\n\nRead first.' });
  const window = await openMarked(page);
  const trigger = page.getByRole('button', {
    name: 'On this page',
    exact: true,
  });
  const pane = page.getByTestId('player-slide-content');
  const before = await pane.boundingBox();
  await trigger.click();
  const drawer = page.getByRole('dialog', { name: 'On this page' });
  await expect(drawer).toBeVisible();
  expect((await pane.boundingBox())?.width).toBeCloseTo(
    before?.width ?? NaN,
    0,
  );
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await expectSameSession(window, consoles);
  await splitScreen(page).click();
  await trigger.click();
  await expect(
    page.getByRole('navigation', { name: 'Table of Contents' }),
  ).toBeVisible();
  await expect(drawer).toHaveCount(0);
});

for (const [kind, content, trigger, back = trigger] of [
  [
    'callout',
    ':::tip{title="Details" collapse="closed"}\n# Inside\n:::',
    'Details',
  ],
  [
    'tab',
    '::::tabs\n:::tabContent{title="First"}\nWelcome\n:::\n:::tabContent{title="Second"}\n# Inside\n:::\n::::',
    'Second',
    'First',
  ],
]) {
  test(`a hidden heading in a ${kind} leaves the slide title visible`, async ({
    page,
    context,
    lms,
  }) => {
    await serveSlides(context, [content, 'Next']);
    await page.goto(`index.html?${lms.launch}`);
    const main = page.getByRole('main');
    const outline = main.getByRole('heading', { name: 'Slide 1' });
    const inside = main.getByRole('heading', { name: 'Inside' });
    await expect(
      main.locator('h1').filter({ hasText: 'Inside' }),
    ).toBeAttached();
    await expect(inside).toBeHidden();
    await expect(outline).toBeVisible();
    await main.getByText(trigger, { exact: true }).first().click();
    await expect(inside).toBeVisible();
    await expect(outline).toBeHidden();
    await main.getByText(back, { exact: true }).first().click();
    await expect(inside).toBeHidden();
    await expect(outline).toBeVisible();
  });
}

test('narrowing the slide closes the heading panel without taking divider focus', async ({
  page,
  openLesson,
}) => {
  await page.setViewportSize({ width: 1800, height: 940 });
  await openLesson({ text: '## Instructions\n\nRead first.' });
  await openConsole(page, 'Workstation');
  const trigger = page.getByRole('button', {
    name: 'On this page',
    exact: true,
  });
  await trigger.click();
  const panel = page.getByRole('navigation', { name: 'Table of Contents' });
  await expect(panel).toBeVisible();
  const divider = page.getByRole('separator', { name: /Resize Lab/ });
  await divider.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(panel).toBeHidden();
  await expect(page.getByRole('dialog', { name: 'On this page' })).toHaveCount(
    0,
  );
  await expect(divider).toBeFocused();
});

test('a course bar without an icon colour keeps readable labels', async ({
  page,
  openLesson,
}) => {
  await openLesson({
    isSetUp: false,
    labs: [],
    courseTheme: { light: { palette: { background: { default: '#172238' } } } },
  });
  const settings = page.getByRole('button', { name: 'Reading settings' });
  await expect(settings).toBeVisible();
  expect(await contrast(settings)).toBeGreaterThanOrEqual(4.5);
  await page.getByRole('button', { name: 'Next Slide' }).click();
  const previous = page.getByRole('button', { name: 'Previous Slide' });
  await expect(previous).toBeEnabled();
  expect(await contrast(previous)).toBeGreaterThanOrEqual(4.5);
});

test('an embedded lesson returns the learner to the platform', async ({
  page,
  context,
  lms,
  baseURL,
  playerOrigin,
}) => {
  await serveSlides(context, ['# First slide']);
  await page.route('**/platform', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<iframe width="1200" height="900"></iframe>',
    }),
  );
  await page.goto(`${playerOrigin}/platform`);
  const address = new URL(`index.html?${lms.launch}`, baseURL).href;
  await page
    .locator('iframe')
    .evaluate((frame, url) => frame.setAttribute('src', url), address);
  const frame = page.frameLocator('iframe');
  await frame
    .getByRole('navigation', { name: 'Slides' })
    .getByRole('button', { name: 'Lesson summary' })
    .click();
  const exit = frame.getByTestId('player-exit-slide');
  await exit.getByRole('button', { name: 'Exit lesson' }).click();
  await expect(exit.getByRole('status')).toHaveText(
    'This lesson has ended. Return to your learning platform.',
  );
});
