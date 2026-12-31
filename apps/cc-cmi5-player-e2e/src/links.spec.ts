import type { BrowserContext, Page } from '@playwright/test';
import { expect, test } from './support/test';

const site = 'https://other.example.com';
const picture =
  '<img alt="Map" src="./Assets/Images/map.svg" width="300" height="150" />';
const cell = (text: string) =>
  `<table class="rc5-table"><tbody><tr><td>See ${text} here.</td></tr></tbody></table>`;
const quiz = (question: string) =>
  `:::quiz\n\`\`\`json\n${JSON.stringify({
    cmi5QuizId: 'quiz',
    title: 'Lakes',
    completionRequired: 'attempted',
    moveOnCriteria: 'completed',
    passingScore: 60,
    questions: [
      {
        cmi5QuestionId: 'q1',
        type: 'trueFalse',
        question,
        typeAttributes: { correctAnswer: 'true' },
      },
    ],
  })}\n\`\`\`\n:::`;
const diagram = (address: string) =>
  `\`\`\`mermaid\nflowchart LR\n  A[Guide] --> B\n  click A "${address}"\n\`\`\``;

/** Serves the linked pages and lists what they were told about the lesson. */
async function servePages(context: BrowserContext) {
  const referrers: (string | undefined)[] = [];
  await context.route('**/map.svg', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="300"><rect width="600" height="300" fill="gray"/></svg>',
    }),
  );
  for (const address of ['**/guide.html', `${site}/**`]) {
    await context.route(address, (route) => {
      referrers.push(route.request().headers()['referer']);
      return route.fulfill({
        contentType: 'text/html',
        body: '<h1>Guide page</h1>',
      });
    });
  }
  return referrers;
}

const slide = (text: string) => ({
  labs: [],
  isSetUp: false,
  text: `Before\n\n${text}\n\nAfter`,
});

const guide = (page: Page) => page.getByText('Guide', { exact: true }).first();
const map = (page: Page) => page.locator('[id^="image-labels"]').first();

/** Marks the lesson, because a page that loads again loses the mark. */
const mark = (page: Page) =>
  page.evaluate(() => document.body.setAttribute('data-mark', ''));

async function expectLesson(page: Page) {
  await expect(page.locator('body[data-mark]')).toBeVisible();
  await expect(page.getByText('Before', { exact: true })).toBeAttached();
}

for (const [name, text, find] of [
  ['a Markdown link', '[Guide](./guide.html)', guide],
  ['an element', 'See <a href="./guide.html">Guide</a>', guide],
  [
    'the target _self',
    'See <a href="./guide.html" target="_self">Guide</a>',
    guide,
  ],
  [
    'a window name',
    'See <a href="./guide.html" target="docs">Guide</a>',
    guide,
  ],
  [
    'a download from another site',
    `See <a href="${site}/guide.pdf" download="guide.pdf">Guide</a>`,
    guide,
  ],
  ['a titled picture', `[${picture}](./guide.html "Map page")`, map],
  ['a tip', ':::note[Tip]\nSee [Guide](./guide.html) here.\n:::', guide],
  ['a table cell', cell('<a href="./guide.html" id="n">Guide</a>'), guide],
  ['a picture in a cell', cell(`<a href="./guide.html">${picture}</a>`), map],
  ['a quiz question', quiz('See [Guide](./guide.html)'), guide],
  ['a quiz button', quiz('<button href="./guide.html">Guide</button>'), guide],
  ['a diagram', diagram('./guide.html'), guide],
] as const) {
  test(`${name} opens a new window and keeps the lesson`, async ({
    page,
    context,
    openLesson,
  }) => {
    const referrers = await servePages(context);
    await openLesson(slide(text));
    await expect(find(page)).toBeVisible();
    await mark(page);
    const [opened] = await Promise.all([
      context.waitForEvent('page'),
      find(page).click(),
    ]);
    await expect(opened.getByRole('heading')).toHaveText('Guide page');
    expect(await opened.evaluate(() => window.opener)).toBeNull();
    expect(referrers).toEqual([undefined]);
    await expectLesson(page);
    expect(context.pages()).toHaveLength(2);
  });
}

test('a link opens a new window with the keyboard', async ({
  page,
  context,
  openLesson,
}) => {
  await servePages(context);
  await openLesson(slide('See <a href="./guide.html">Guide</a>'));
  await mark(page);
  // A slide that opens takes the focus once, a moment after it is shown.
  await expect(page.locator('#main-content')).toBeFocused();
  await page.getByRole('link', { name: 'Guide' }).focus();
  const [opened] = await Promise.all([
    context.waitForEvent('page'),
    page.keyboard.press('Enter'),
  ]);
  await expect(opened.getByRole('heading')).toHaveText('Guide page');
  await expectLesson(page);
});

const place = `${'Filler\n\n'.repeat(60)}<span id="place" class="end">The place</span>`;
for (const [name, text, find] of [
  ['a Markdown link', 'See [Guide](#place)', guide],
  ['an element', 'See <a href="#place" target="_blank">Guide</a>', guide],
  ['a picture', `[${picture}](#place)`, map],
  ['a table cell', cell('<a href="#place" id="n">Guide</a>'), guide],
  ['a quiz question', quiz('See [Guide](#place)'), guide],
  ['a quiz animation', quiz('<animate>[Guide](#place)</animate>'), guide],
] as const) {
  test(`${name} goes to a place on the slide`, async ({
    page,
    context,
    openLesson,
  }) => {
    await servePages(context);
    await openLesson(slide(`${text}\n\n${place}`));
    await expect(find(page)).toBeVisible();
    await mark(page);
    await expect(page.locator('#place')).not.toBeInViewport();
    await find(page).click();
    await expect(page.locator('#place')).toBeInViewport();
    await expectLesson(page);
    expect(context.pages()).toHaveLength(1);
  });
}

for (const [name, address] of [
  ['the same site', './guide.html'],
  ['the link itself', 'data:text/plain,Guide'],
]) {
  test(`a file of ${name} downloads and keeps the lesson`, async ({
    page,
    context,
    openLesson,
  }) => {
    await servePages(context);
    await openLesson(
      slide(`See <a href="${address}" download="guide.txt">Guide</a>`),
    );
    await expect(guide(page)).toBeVisible();
    await mark(page);
    const [file] = await Promise.all([
      page.waitForEvent('download'),
      guide(page).click(),
    ]);
    expect(file.suggestedFilename()).toBe('guide.txt');
    await expectLesson(page);
    expect(context.pages()).toHaveLength(1);
  });
}

test('a link opens in the frame of the slide that it names', async ({
  page,
  context,
  openLesson,
}) => {
  await servePages(context);
  await context.route('**/start.html', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<h1>Start page</h1>' }),
  );
  await openLesson(
    slide(
      'See <a href="./guide.html" target="map">Guide</a>\n\n<iframe name="map" src="./start.html" width="300" height="100"></iframe>',
    ),
  );
  const heading = page.frameLocator('iframe[name="map"]').getByRole('heading');
  await expect(heading).toHaveText('Start page');
  await mark(page);
  await guide(page).click();
  await expect(heading).toHaveText('Guide page');
  await expectLesson(page);
  expect(context.pages()).toHaveLength(1);
});

const script = "javascript:document.body.setAttribute('data-ran','')";
for (const [name, text, find] of [
  ['a Markdown link', `See [Guide](${script})`, guide],
  ['an element', `See <a href="${script}">Guide</a>`, guide],
  [
    'an element with spaces',
    `See <a href=" JAVA${script.slice(4)}">Guide</a>`,
    guide,
  ],
  ['a picture', `[${picture}](${script})`, map],
  ['a table cell', cell(`<a href="${script}" id="n">Guide</a>`), guide],
  ['a quiz question', quiz(`See [Guide](${script})`), guide],
  ['a diagram', diagram(script.replace(/'/g, '`')), guide],
  ['a page in the address', 'See <a href="data:text/html,x">Guide</a>', guide],
  ['an unfinished address', '[Guide](https://)', guide],
  ['an unknown port', '[Guide](https://example.com:99999/)', guide],
] as const) {
  test(`${name} without a page does nothing`, async ({
    page,
    context,
    openLesson,
  }) => {
    await servePages(context);
    await openLesson(slide(text));
    await expect(find(page)).toBeVisible();
    await mark(page);
    await find(page).click();
    // A page or a window would have come by now.
    await page.waitForTimeout(1_000);
    await expect(page.locator('body[data-ran]')).toHaveCount(0);
    await expectLesson(page);
    expect(context.pages()).toHaveLength(1);
  });
}
