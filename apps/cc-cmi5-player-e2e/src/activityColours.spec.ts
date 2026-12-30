import { readFileSync } from 'node:fs';
import path from 'node:path';
import { getContrastRatio } from '@mui/material/styles';
import type { Locator } from '@playwright/test';
import { openConsole } from './support/consoleWindow';
import { expect, test } from './support/test';

function activity(kind: string, data: object) {
  const content = {
    cmi5QuizId: kind,
    completionRequired: 'passed',
    moveOnCriteria: 'passed',
    ...data,
  };
  return `:::${kind}\n\`\`\`json\n${JSON.stringify(content)}\n\`\`\`\n:::`;
}

const text = [
  activity('quiz', {
    title: 'Lakes',
    passingScore: 75,
    questions: [
      {
        cmi5QuestionId: 'lake',
        type: 'trueFalse',
        question: 'Is Como a lake?',
        typeAttributes: { correctAnswer: 'true' },
      },
    ],
  }),
  activity('ctf', {
    title: 'Flags',
    questions: [
      {
        cmi5QuestionId: 'flag',
        type: 'freeResponse',
        question: 'Enter the flag.',
        typeAttributes: { correctAnswer: 'a', grading: 'exact' },
      },
    ],
  }),
  activity('codeRunner', {
    title: 'Double a number',
    student: 'x = 1',
    evaluator: 'print(x)',
    programmingLanguage: 'python',
    languageVersion: '3',
  }),
].join('\n\n');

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
      'Enter the flag.',
      'Double a number',
      'Workstation',
    ]) {
      await checkText(slide.getByText(label, { exact: true }), backgroundColor);
    }
    await checkText(slide.getByText('Question 1 of 1'));
    await checkText(slide.getByRole('tab', { name: 'Consoles' }));
    await checkText(slide.getByRole('tab', { name: /Autograders/ }));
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

for (const contentWidth of ['none', 'small', 'medium', 'large']) {
  for (const alignment of ['left', 'center', 'right']) {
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
