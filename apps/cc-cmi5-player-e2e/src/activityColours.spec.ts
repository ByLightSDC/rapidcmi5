import { readFileSync } from 'node:fs';
import path from 'node:path';
import { getContrastRatio } from '@mui/material/styles';
import type { Locator } from '@playwright/test';
import { openConsole } from './support/consoleWindow';
import { expect, test } from './support/test';
import { activity, activityText as text } from './support/activities';

async function checkText(label: Locator, expectedFill?: string) {
  await expect(label).toBeVisible();
  const { ink, fill } = await label.evaluate((el) => {
    let painted = el;
    while (
      painted.parentElement &&
      getComputedStyle(painted).backgroundColor === 'rgba(0, 0, 0, 0)'
    )
      painted = painted.parentElement;
    return {
      ink: getComputedStyle(el).color,
      fill: getComputedStyle(painted).backgroundColor,
    };
  });
  if (expectedFill) expect.soft(fill, String(label)).toBe(expectedFill);
  expect
    .soft(getContrastRatio(ink, fill), String(label))
    .toBeGreaterThanOrEqual(4.5);
}

type Theme = Record<
  'light' | 'dark',
  { activity: { backgroundColor: string } }
>;
const { locations }: { locations: { config: { THEME?: Theme } }[] } =
  JSON.parse(
    readFileSync(
      path.join(__dirname, '../../cc-cmi5-player/src/cfg.json'),
      'utf8',
    ),
  );
const organisation = locations.find(({ config }) => config.THEME?.light)?.config
  .THEME;
if (!organisation) throw new Error('Missing bundled organisation theme');

for (const mode of ['light', 'dark'] as const) {
  test(`the activity fill keeps all four cards readable on a ${mode} page`, async ({
    page,
    openLesson,
  }) => {
    await page.emulateMedia({ colorScheme: mode });
    await openLesson({ text, theme: organisation });
    const backgroundColor = await page.evaluate((fill) => {
      const panel = document.createElement('div');
      panel.style.backgroundColor = fill;
      return panel.style.backgroundColor;
    }, organisation[mode].activity.backgroundColor);
    const slide = page.locator('main');
    for (const label of [
      'Choose one answer.',
      'Double a number',
      'Workstation',
    ]) {
      await checkText(slide.getByText(label, { exact: true }), backgroundColor);
    }
    await checkText(slide.getByText('Question 1 of 1'));
    await checkText(slide.getByRole('tab', { name: 'Consoles' }));
    await checkText(slide.getByRole('tab', { name: /Autograders/ }));
    await checkText(
      slide.locator('label').filter({ hasText: 'Enter the flag.' }),
      backgroundColor,
    );
    await checkText(slide.getByText('0 of 1 checked', { exact: true }));
    await checkText(slide.getByText('0/2', { exact: true }));
    await checkText(slide.getByText('True', { exact: true }));
    const quiz = slide.getByTestId('activity-quiz');
    const option = quiz.getByRole('radio', { name: 'True' });
    const border = await option.evaluate(
      (el) => getComputedStyle(el.closest('label') ?? el).borderColor,
    );
    expect
      .soft(getContrastRatio(border, backgroundColor))
      .toBeGreaterThanOrEqual(4.5);
    await option.check();
    await quiz.getByRole('button', { name: 'Submit' }).click();
    await quiz.getByRole('button', { name: 'Review Answers' }).click();
    await checkText(
      quiz.getByRole('group').getByText('Correct', { exact: true }).first(),
    );
  });
}

for (const [mode, fill, expected] of [
  ['light', '#1d1f20', 'rgb(29, 31, 32)'],
  ['dark', '#ffeecc', 'rgb(255, 238, 204)'],
] as const) {
  test(`a callout stays readable on its fill ${fill} in ${mode} mode`, async ({
    page,
    openLesson,
  }) => {
    await page.emulateMedia({ colorScheme: mode });
    await openLesson({
      text: `:::tip{title="Tides" backgroundColor="${fill}"}\nHigh at noon.\n:::`,
    });
    const slide = page.locator('main');
    await checkText(slide.getByText('Tides', { exact: true }), expected);
    await checkText(
      slide.getByText('High at noon.', { exact: true }),
      expected,
    );
  });
}

test('nested colours use the background behind the text', async ({
  page,
  openLesson,
}) => {
  await openLesson({
    text: [
      ':::::tip{title="Outside" backgroundColor="#10243f"}',
      'Outer text',
      '::::tabs{backgroundColor="rgba(255, 255, 255, 0.5)"}',
      ':::tabContent{title="Example"}',
      'Inner text',
      ':::',
      '::::',
      ':::::',
      '',
      ':::tip{title="Older" backgroundColor="navy"}',
      'Named colour',
      ':::',
      '',
      ':::tip{title="Ordinary" backgroundColor="not-a-colour"}',
      'Fallback text',
      ':::',
    ].join('\n'),
  });
  const label = (text: string) =>
    page.locator('main').getByText(text, { exact: true });
  await checkText(label('Outer text'), 'rgb(16, 36, 63)');
  await checkText(label('Inner text'), 'rgb(136, 146, 159)');
  await checkText(label('Named colour'), 'rgb(0, 0, 128)');
  await checkText(label('Fallback text'));
});

test('task lists and fields in a dark quiz question follow the card', async ({
  page,
  openLesson,
}) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await openLesson({
    text: activity('quiz', {
      title: 'Checklist',
      questions: [
        {
          cmi5QuestionId: 'checks',
          type: 'trueFalse',
          question: [
            '- [ ] First task\n- [x] Second task',
            '<input type="range" title="Distance"> <input type="date" title="Date">',
            '<input title="City"> <input type="text" title="Region"> <input type="number" title="Height">',
            '<span>Visit</span> <select title="Lake"><option>Como</option></select> <span>today.</span>',
          ].join('\n\n'),
          typeAttributes: { correctAnswer: 'true' },
        },
      ],
    }),
  });
  const tasks = page.getByRole('checkbox');
  await expect(tasks).toHaveCount(2);
  await expect(tasks.first()).toBeDisabled();
  await expect(tasks.last()).toBeChecked();
  await expect(tasks.last()).toHaveCSS('appearance', 'none');
  await expect(page.getByTitle('Distance')).toHaveCSS('color-scheme', 'dark');
  const lake = page.getByTitle('Lake');
  const inSentence = await lake.evaluate((select) => {
    const box = select.getBoundingClientRect();
    return [select.previousElementSibling, select.nextElementSibling].every(
      (word) => {
        if (!word) return false;
        const bounds = word.getBoundingClientRect();
        return bounds.bottom > box.top && bounds.top < box.bottom;
      },
    );
  });
  expect.soft(inSentence).toBe(true);
  for (const title of ['Date', 'Lake', 'Height', 'City', 'Region']) {
    await expect(page.getByTitle(title)).toHaveCSS('color-scheme', 'dark');
    await expect(page.getByTitle(title)).toHaveCSS('border-radius', '7px');
  }
});

test('a checked answer keeps its fill when printing without backgrounds', async ({
  page,
  openLesson,
}) => {
  await openLesson({
    text: activity('quiz', {
      title: 'Lakes',
      questions: [
        {
          cmi5QuestionId: 'lakes',
          type: 'selectAll',
          question: 'Which are lakes?',
          typeAttributes: {
            options: [
              { text: 'Como', correct: true },
              { text: 'Rhine', correct: false },
            ],
          },
        },
      ],
    }),
  });
  const answer = page.getByRole('checkbox', { name: 'Como' });
  await answer.check();
  await page.emulateMedia({ media: 'print' });
  await expect(answer).toBeChecked();
  await expect(answer).toHaveCSS('print-color-adjust', 'exact');
});

test('an answer that is not chosen has an empty mark on a dark page', async ({
  page,
  openLesson,
}) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await openLesson({ text });
  const mark = page
    .getByTestId('activity-quiz')
    .getByRole('radio', { name: 'True' });
  const picture = (await mark.screenshot()).toString('base64');
  const { centre, corner, diameter } = await page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No canvas');
    context.drawImage(image, 0, 0);
    const colourAt = (x: number, y: number) => {
      const [red, green, blue] = context.getImageData(x, y, 1, 1).data;
      return `rgb(${red}, ${green}, ${blue})`;
    };
    const middle = image.height / 2;
    return {
      centre: colourAt(image.width / 2, middle),
      corner: colourAt(0, 0),
      diameter: Array.from({ length: image.width }, (_, x) =>
        colourAt(x, middle),
      ),
    };
  }, picture);
  expect(centre).toBe(corner);
  const contrast = diameter.map((colour) => getContrastRatio(colour, centre));
  expect(Math.max(...contrast)).toBeGreaterThanOrEqual(3);
  expect(getContrastRatio(centre, 'rgb(255, 255, 255)')).toBeGreaterThan(7);
});

for (const [contentWidth, alignment] of [
  ['none', 'left'],
  ['small', 'right'],
  ['medium', 'center'],
  ['large', 'left'],
]) {
  test(`activity titles stay within their cards at ${contentWidth} width aligned ${alignment}`, async ({
    page,
    openLesson,
  }) => {
    await page.setViewportSize({ width: 1440, height: 940 });
    await openLesson({
      text: [
        text,
        activity('consoles', { name: 'Team lab', uuid: 'Team lab' }),
      ].join('\n\n'),
      courseTheme: { contentWidth, defaultActivityAlignment: alignment },
    });
    const blocks = page.getByTestId('directive-activity');
    await expect(blocks).toHaveCount(5);
    const quiz = page.getByTestId('activity-quiz');
    const title = quiz.getByRole('heading', { name: 'Lakes' });
    await expect(title).toBeVisible();
    const checkTitles = async () => {
      for (const kind of [
        'quiz',
        'ctf',
        'codeRunner',
        'scenario',
        'consoles',
      ]) {
        const block = page.locator(`[data-activity-type="${kind}"]`);
        const heading = block.getByRole('heading').first();
        await expect(heading).toBeVisible();
        const card = block.locator(':scope > div > div').first();
        await expect
          .poll(
            async () => {
              const [label, panel] = await Promise.all([
                heading.boundingBox(),
                card.boundingBox(),
              ]);
              if (!label || !panel) return false;
              return (
                label.x >= panel.x - 1 &&
                label.x + label.width <= panel.x + panel.width + 1 &&
                (kind !== 'quiz' || Math.abs(label.x - panel.x) < 1)
              );
            },
            { message: kind },
          )
          .toBe(true);
      }
    };
    await checkTitles();
    await openConsole(page, 'Workstation');
    await checkTitles();
  });
}

for (const mode of ['light', 'dark'] as const) {
  for (const [paper, heading] of [
    ['rgb(23, 34, 56)', 'rgb(246, 245, 247)'],
    ['rgb(247, 243, 237)', 'rgb(36, 14, 41)'],
  ]) {
    test(`reading on course paper ${paper} in ${mode} mode`, async ({
      page,
      openLesson,
    }) => {
      await page.emulateMedia({ colorScheme: mode });
      await openLesson({
        labs: [],
        isSetUp: false,
        text:
          'Read the route.\n\n## Next hop\n\n[Route details](https://example.com)\n\n' +
          text,
        courseTheme: { [mode]: { palette: { background: { paper } } } },
      });
      const slide = page.getByRole('main');
      await expect(slide.getByRole('heading', { name: 'Labs' })).toHaveCSS(
        'color',
        heading,
      );
      for (const element of [
        slide.getByRole('heading', { name: 'Labs' }),
        slide.getByRole('heading', { name: 'Next hop' }),
        slide.getByRole('heading', { name: 'Lakes' }),
        slide.getByText('Read the route.', { exact: true }),
        slide.getByRole('link', { name: 'Route details' }),
        slide.locator('.lesson-byline').getByText('lesson', { exact: true }),
      ])
        await checkText(element, paper);
      await checkText(slide.getByText('Choose one answer.', { exact: true }));
    });
  }
}

test('course text colours win on the custom reading surface', async ({
  page,
  openLesson,
}) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await openLesson({
    labs: [],
    isSetUp: false,
    text: 'Follow the packet.',
    courseTheme: {
      light: {
        palette: {
          background: { default: '#172238', paper: '#263344' },
          text: { primary: '#ffffff', secondary: '#ddddea' },
        },
      },
    },
  });
  const slide = page.getByRole('main');
  await expect(
    slide.getByText('Follow the packet.', { exact: true }),
  ).toHaveCSS('color', 'rgb(255, 255, 255)');
  await expect(
    slide.locator('.lesson-byline').getByText('lesson', { exact: true }),
  ).toHaveCSS('color', 'rgb(221, 221, 234)');
  await checkText(slide.getByRole('heading', { name: 'Labs' }));
});

test('table headers, stripes and individual cells use their own reading colours', async ({
  page,
  openLesson,
}) => {
  await openLesson({
    text: [
      '<table class="rc5-table" data-striped="true" style="--stripe-odd: #10243f; --stripe-even: #fff3ce;">',
      '<thead><tr><th style="background-color: #818181">Stop</th></tr></thead>',
      '<tbody><tr><td>Station</td></tr><tr><td>Quay</td></tr>',
      '<tr><td style="background-color: navy"><a href="https://example.com">Route</a></td></tr></tbody></table>',
    ].join(''),
  });
  const table = page.getByRole('table');
  await checkText(table.getByText('Stop'), 'rgb(129, 129, 129)');
  await checkText(table.getByText('Station'), 'rgb(16, 36, 63)');
  await checkText(table.getByText('Quay'), 'rgb(255, 243, 206)');
  await checkText(table.getByText('Route'), 'rgb(0, 0, 128)');
});

test('dark tab labels stay readable on hover and selection with a custom fill', async ({
  page,
  openLesson,
}) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await openLesson({
    labs: [],
    text: '::::tabs{backgroundColor="#d5bdf3"}\n:::tabContent{title="Preparation"}\nPrepare.\n:::\n\n:::tabContent{title="Practice"}\nPractise.\n:::\n::::',
  });
  const tab = page.getByRole('tab', { name: 'Practice' });
  await checkText(tab);
  await tab.hover();
  await tab.evaluate((el) =>
    Promise.all(el.getAnimations().map((a) => a.finished)),
  );
  await checkText(tab);
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
  await tab.evaluate((el) =>
    Promise.all(el.getAnimations().map((a) => a.finished)),
  );
  await checkText(tab);
});
