import { expect, test } from './support/test';

const reading = {
  labs: [],
  isSetUp: false,
  text: 'First paragraph.\n\n## More\n\nRead on.',
};

test('a video and an inserted table fit the reading column on a phone', async ({
  page,
  openLesson,
}) => {
  await page.route('https://www.youtube.com/**', (route) =>
    route.fulfill({ body: '' }),
  );
  await openLesson({
    ...reading,
    courseTheme: { contentWidth: 'medium' },
    text: [
      'Read on.',
      '::youtube{#abcdefghijk}',
      '<table class="rc5-table"><thead><tr><th>Lake</th></tr></thead><tbody><tr><td>Garda</td></tr></tbody></table>',
    ].join('\n\n'),
  });
  const frame = page.getByTitle('YouTube video player');
  const column = page.locator('p').filter({ hasText: 'Read on.' });
  const table = page.getByRole('table');
  await expect(frame).toBeVisible();
  await expect(table).toBeVisible();
  const width = async (part: typeof column) =>
    part.evaluate((element) => element.getBoundingClientRect().width);
  expect.soft(await width(table)).toBeCloseTo(await width(column), 0);
  expect.soft(await width(frame)).toBeLessThanOrEqual(640);
  await page.setViewportSize({ width: 390, height: 844 });
  expect.soft(await width(column)).toBeGreaterThan(280);
  expect.soft(await width(frame)).toBeCloseTo(await width(column), 0);
  expect((await frame.boundingBox())?.height).toBeCloseTo(
    (await width(frame)) * 0.75,
    0,
  );
});

test('the lesson introduces the centered slide and its heading occurs once', async ({
  page,
  openLesson,
}) => {
  await openLesson(reading);
  const slide = page.getByRole('main');
  const title = slide.getByRole('heading', { level: 1 });
  await expect(title).toHaveText('Labs');
  await expect(slide.getByText('lesson', { exact: true })).toBeVisible();
  await expect(slide.getByText('First paragraph.')).toHaveCSS(
    'font-size',
    '18.445px',
  );
  await expect(slide.getByText('Read on.')).toHaveCSS('font-size', '17px');
  await expect(title).toHaveCSS('font-size', '40px');
  const box = await title.boundingBox();
  const pane = await page.getByTestId('player-slide-content').boundingBox();
  expect(box?.width).toBeCloseTo(796, 0);
  expect(box?.x).toBeCloseTo(
    (pane?.x ?? 0) + ((pane?.width ?? 0) - 796) / 2,
    0,
  );
  await page.setViewportSize({ width: 390, height: 740 });
  await expect(title).toHaveCSS('font-size', '28px');
  await expect(page.getByTestId('player-slide-content')).toHaveCSS(
    'scrollbar-gutter',
    'stable both-edges',
  );
  const scroller = page.getByTestId('player-slide-content');
  await expect(scroller).toHaveCSS('scrollbar-width', 'thin');
  await expect(scroller).toHaveCSS('scrollbar-color', /rgba\(0, 0, 0, 0\)$/);
  await expect(slide.getByRole('heading', { name: 'More' })).toHaveCSS(
    'font-size',
    '21.76px',
  );
});
test('the slide controls keep the status between the actions and show the last destination', async ({
  page,
  openLesson,
}) => {
  await openLesson({ ...reading, text: 'Read on.\n\n'.repeat(100) });
  const bar = page.getByRole('toolbar', { name: 'Slide controls' });
  await expect(bar.getByText('Next', { exact: true })).toBeVisible();
  const previous = bar.getByRole('button', { name: 'Previous slide' });
  await expect(previous).toBeDisabled();
  await expect.soft(previous).toHaveCSS('opacity', '0.46');
  const next = bar.getByRole('button', { name: 'Next Slide' });
  await next.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(next).toBeFocused();
  await expect(next).toHaveCSS('outline-width', '2px');
  await expect(page.getByText('1 of 3')).toBeVisible();
  await expect(page.getByText('Reading', { exact: true })).toBeVisible();
  await page.getByTestId('player-slide-tab-2').click();
  await expect(previous).toBeEnabled();
  await expect(previous).toHaveCSS('opacity', '1');
  await expect(bar.getByText('Summary', { exact: true })).toBeVisible();
  await bar.getByText('Summary', { exact: true }).click();
  await expect(page.getByTestId('player-exit-slide')).toBeVisible();
});

test('the tab shows the lesson and course names and the player supplies its wordmark', async ({
  page,
  openLesson,
}) => {
  await openLesson(reading);
  const header = page.getByRole('banner');
  await expect(header.getByText('Course', { exact: true })).toBeVisible();
  await expect(page).toHaveTitle('lesson, Course');
  await expect(header.getByRole('img', { name: 'RapidCMI5' })).toHaveJSProperty(
    'complete',
    true,
  );
});
test('a lesson can fold without changing the active slide or the course title', async ({
  page,
  openLesson,
}) => {
  await openLesson(reading);
  await expect(
    page.getByRole('banner').getByText('Course', { exact: true }),
  ).toBeVisible();
  const slides = page.getByRole('navigation', { name: 'Slides' });
  const toggle = slides.getByRole('button', { name: 'lesson', exact: true });
  await toggle.press('Enter');
  await expect(slides.getByText('Slide 2')).toBeHidden();
  await toggle.press('Space');
  await expect(page.getByTestId('player-slide-tab-0')).toHaveAttribute(
    'aria-current',
    'page',
  );
});

for (const width of [1440, 390]) {
  test(`On this page focuses headings at ${width} px and hides on a title alone`, async ({
    page,
    openLesson,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await openLesson(reading);
    const trigger = page.getByRole('button', {
      name: 'On this page',
      exact: true,
    });
    await trigger.press('Enter');
    const list = page.getByRole('navigation', { name: 'Table of Contents' });
    const more = list.getByRole('link', { name: 'More' });
    await more.press('Enter');
    await expect(page.getByRole('heading', { name: 'More' })).toBeFocused();
    if (width === 1440)
      await page.getByRole('button', { name: 'Close On this page' }).click();
    await expect(list).toBeHidden();
    await page.getByRole('button', { name: 'Next Slide' }).click();
    await expect(
      page.getByRole('heading', { name: 'Second slide' }),
    ).toBeVisible();
    await expect(trigger).toHaveCount(0);
  });
}

test('summary links reopen a slide and keep the exit action separate', async ({
  page,
  openLesson,
}) => {
  await openLesson(reading);
  const nav = page.getByRole('navigation', { name: 'Slides' });
  await expect(nav.getByRole('button', { name: 'Exit lesson' })).toBeVisible();
  await nav.getByRole('button', { name: 'Lesson summary' }).click();
  const summary = page.getByRole('main');
  await expect(summary).toBeFocused();
  await expect(
    summary.getByRole('heading', { name: 'Lesson summary' }),
  ).toBeVisible();
  await expect(
    summary.getByRole('button', { name: 'Exit lesson' }),
  ).toBeVisible();
  await expect(
    summary.getByRole('button', { name: 'Exit lesson' }),
  ).toHaveClass(/MuiButton-outlined/);
  await expect(summary.getByRole('heading')).toHaveCSS('font-size', '40px');
  const row = summary.getByRole('button', { name: /Slide 2/ });
  await expect(row).toHaveCSS('font-family', /^"?Inter/);
  await row.press('Enter');
  await expect(
    summary.getByRole('heading', { name: 'Second slide' }),
  ).toBeVisible();
  await nav.getByRole('button', { name: 'Exit lesson' }).click();
  await expect(
    summary.getByRole('button', { name: 'Exit lesson' }),
  ).toBeFocused();
});

test('reading choices stay on this device', async ({ page, openLesson }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await openLesson(reading);
  const options = page.getByRole('button', { name: 'Reading settings' });
  await expect(page.getByRole('button', { name: 'Light theme' })).toBeVisible();
  await options.click();
  const dialog = page.getByRole('dialog', { name: 'Reading settings' });
  await expect(dialog.getByRole('button', { name: 'Device' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await dialog.getByRole('button', { name: 'Large' }).press('Enter');
  await dialog.getByRole('button', { name: 'Light' }).press('Enter');
  await page.keyboard.press('Escape');
  await expect(options).toBeFocused();
  await expect(page.getByText('Read on.')).toHaveCSS('font-size', '20px');
  // A saved visit may resume on the next unfinished slide.
  await page.reload();
  const resumed = page
    .getByRole('main')
    .locator('.mdxeditor-root-contenteditable');
  await expect(resumed).toHaveCSS('font-size', '20px');
  await expect(page.getByRole('button', { name: 'Dark theme' })).toBeVisible();
  await page.setViewportSize({ width: 320, height: 740 });
  await options.click();
  await dialog.getByRole('button', { name: 'Small' }).click();
  await dialog.getByRole('button', { name: 'Device' }).click();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(resumed).toHaveCSS('font-size', '15px');
});

test('focus mode restores a visible or hidden slide list', async ({
  page,
  openLesson,
}) => {
  await openLesson(reading);
  // A slide takes the focus once when it opens, which would end the key press below.
  await expect(page.getByRole('main')).toBeFocused();
  const nav = page.getByRole('navigation', { name: 'Slides' });
  await page
    .getByRole('button', { name: 'Focus mode', exact: true })
    .press('Enter');
  await expect(nav).toHaveCount(0);
  await page.getByRole('button', { name: 'Leave focus mode' }).press('Enter');
  await expect(nav).toBeVisible();
  await page.getByRole('button', { name: 'Hide navigation' }).click();
  await page.getByRole('button', { name: 'Focus mode', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(
    page.getByRole('button', { name: 'Focus mode', exact: true }),
  ).toBeVisible();
  await expect(nav).toHaveCount(0);
});
test('course and student details open as named dialogs and restore focus', async ({
  page,
  openLesson,
}) => {
  await openLesson(reading);
  await expect(page.getByRole('main')).toBeFocused();
  for (const name of ['About RapidCMI5', 'Student Information']) {
    const action = page.getByRole('button', { name });
    await action.press('Enter');
    const dialog = page.getByRole('dialog', { name });
    await expect(dialog).toBeVisible();
    if (name === 'Student Information')
      await expect(dialog.getByText(/Registration Id/)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(action).toBeFocused();
  }
});

test('on phones both ways to dismiss the heading list return focus to its button', async ({
  page,
  openLesson,
}) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await openLesson(reading);
  // A slide takes the focus once when it opens, which would end the key press below.
  await expect(page.getByRole('main')).toBeFocused();
  const button = page.getByRole('button', {
    name: 'On this page',
    exact: true,
  });
  const close = page.getByRole('button', { name: 'Close On this page' });
  for (const dismiss of [
    () => page.keyboard.press('Escape'),
    () => close.click(),
  ]) {
    await button.press('Enter');
    await expect(close).toBeVisible();
    await dismiss();
    await expect(close).toBeHidden();
    await expect(button).toBeFocused();
  }
});

for (const problem of ['blocked', 'malformed']) {
  test(`reading settings stay usable when saved preferences are ${problem}`, async ({
    page,
    openLesson,
  }) => {
    await page.addInitScript((blocked) => {
      const key = 'rapidcmi5.player.appearance';
      if (!blocked) {
        if (localStorage.getItem(key) === null)
          localStorage.setItem(key, '{broken');
        return;
      }
      const read = Storage.prototype.getItem;
      const write = Storage.prototype.setItem;
      Storage.prototype.getItem = function (name) {
        if (name === key) throw new DOMException('Blocked', 'SecurityError');
        return read.call(this, name);
      };
      Storage.prototype.setItem = function (name, value) {
        if (name === key) throw new DOMException('Blocked', 'SecurityError');
        write.call(this, name, value);
      };
    }, problem === 'blocked');
    await openLesson(reading);
    const button = page.getByRole('button', { name: 'Reading settings' });
    await button.click();
    const dialog = page.getByRole('dialog', { name: 'Reading settings' });
    for (const name of ['Default', 'Device'])
      await expect(dialog.getByRole('button', { name })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
    await dialog.getByRole('button', { name: 'Large' }).click();
    await page.keyboard.press('Escape');
    await expect(page.getByText('Read on.')).toHaveCSS('font-size', '20px');
    await page.reload();
    // The lesson can resume on an unfinished slide without the first paragraph.
    const resumed = page
      .getByRole('main')
      .locator('.mdxeditor-root-contenteditable');
    await expect(resumed).toHaveCSS(
      'font-size',
      problem === 'blocked' ? '17px' : '20px',
    );
  });
}

test('a custom course tab title takes precedence over the organisation title', async ({
  page,
  openLesson,
}) => {
  await openLesson({
    ...reading,
    theme: { playerTitle: 'Library' },
    courseTheme: { playerTitle: 'Rivers' },
  });
  await expect(page).toHaveTitle('Rivers');
});

test('at four times zoom the exit actions leave the focused summary link in view', async ({
  page,
  openLesson,
}) => {
  await page.setViewportSize({ width: 320, height: 240 });
  await openLesson(reading);
  await page.getByRole('button', { name: 'Course navigation' }).click();
  await page.getByRole('button', { name: 'Lesson summary' }).click();
  const summary = page.getByTestId('player-exit-slide');
  await expect(page.getByRole('main')).toBeFocused();
  const last = summary.getByRole('list').getByRole('button').last();
  await summary
    .getByRole('button', { name: 'Continue lesson' })
    .press('Shift+Tab');
  await expect(last).toBeFocused();
  await expect
    .poll(() =>
      last.evaluate((element) => {
        const box = element.getBoundingClientRect();
        return element.contains(
          document.elementFromPoint(
            box.x + box.width / 2,
            box.y + box.height / 2,
          ),
        );
      }),
    )
    .toBe(true);
});

test('a wide table scrolls inside the reading column at both text sizes', async ({
  page,
  openLesson,
}) => {
  const columns = Array.from(
    { length: 12 },
    (_, i) => 'Observation ' + (i + 1),
  );
  const row = (values: string[]) => '| ' + values.join(' | ') + ' |';
  await page.setViewportSize({ width: 390, height: 844 });
  await openLesson({
    ...reading,
    text: [
      row(columns),
      row(columns.map(() => '---')),
      row(columns.map(() => 'Downstream')),
    ].join('\n'),
  });
  const table = page.getByRole('table');
  await expect(table.getByRole('columnheader')).toHaveCount(12);
  const area = page.getByRole('region', { name: 'Scrollable table' });
  await expect(area).toBeVisible();
  await page.getByRole('main').focus();
  await page.keyboard.press('Tab');
  await expect(area).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect
    .poll(() => area.evaluate((element) => element.scrollLeft))
    .toBeGreaterThan(0);
  const checkWidth = async (width: number) => {
    await page.evaluate(() => document.fonts.ready);
    await page.setViewportSize({ width, height: 844 });
    const bounds = await table.evaluate((element) => {
      const wrapper = element.parentElement;
      if (!wrapper) throw new Error('The table needs a scroll area.');
      wrapper.scrollLeft = wrapper.scrollWidth;
      const value = element.querySelector('td p')?.firstChild;
      if (!value) throw new Error('The data row is missing.');
      const range = document.createRange();
      range.selectNodeContents(value);
      return {
        lines: new Set(
          Array.from(range.getClientRects(), (rect) => Math.round(rect.top)),
        ).size,
        scroll: wrapper.scrollLeft,
        narrowest: Math.min(
          ...Array.from(
            element.querySelectorAll('th,td'),
            (cell) => cell.clientWidth,
          ),
        ),
        documentWidth: document.documentElement.scrollWidth,
      };
    });
    expect(bounds.scroll).toBeGreaterThan(0);
    expect(bounds.narrowest).toBeGreaterThan(75);
    expect(bounds.lines).toBe(1);
    expect(bounds.documentWidth).toBeLessThanOrEqual(width);
  };
  await checkWidth(1440);
  await checkWidth(390);
  await page.getByRole('button', { name: 'Reading settings' }).click();
  await page.getByRole('button', { name: 'Large' }).click();
  await page.keyboard.press('Escape');
  await checkWidth(390);
  await checkWidth(1440);
});
