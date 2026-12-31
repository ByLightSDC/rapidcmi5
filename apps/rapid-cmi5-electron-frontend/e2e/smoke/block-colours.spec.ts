import { getContrastRatio } from '@mui/material/styles';
import { chooseMoreTool } from '../screens';
import { openCourse, richText } from './support/slides';
import { expect, test } from './support/test';

const layouts = [
  ['accordion', 'accordionContent'],
  ['tabs', 'tabContent'],
  ['steps', 'stepContent'],
  ['statements', 'statement', 'preset="5"'],
  ['quotes', 'quoteContent', 'preset="4"'],
  ['gridContainer', 'grid'],
];

for (const [mode, colour, expected] of [
  ['light', '#10243f', 'rgb(16, 36, 63)'],
  ['dark', '#fff3ce', 'rgb(255, 243, 206)'],
  ['dark', '#818181', 'rgb(129, 129, 129)'],
]) {
  test(`block colours stay inside the column and readable on ${colour} in ${mode} mode`, async ({
    page,
  }) => {
    await openCourse(page, ['Ready']);
    if (mode === 'dark')
      await page.getByRole('button', { name: 'Use dark theme' }).click();
    const fill = 'backgroundColor="' + colour + '"';
    const body = (name: string) =>
      'Read [about ' + name + '](https://example.com).';
    await chooseMoreTool(page, 'Edit Markdown');
    await page
      .locator('.cm-content')
      .first()
      .fill(
        [
          'Reading width',
          ...layouts.map(
            ([kind, child, preset = '']) =>
              `::::${kind}{${fill} ${preset}}\n:::${child}{title="First"}\n${body(kind)}\n:::\n::::`,
          ),
          `:::tip{title="Read" collapse="open" ${fill}}\n${body('tip')}\n:::`,
          `<table><thead><tr><th>Title</th></tr></thead><tbody><tr><td style="background-color: ${colour};">Cell</td></tr></tbody></table>`,
          'End',
        ].join('\n\n'),
      );
    await page
      .getByRole('button', { name: 'Back to editor', exact: true })
      .click();
    const editor = richText(page);
    await expect(editor.getByText('End', { exact: true })).toBeVisible();
    const reference = await editor
      .locator(':scope > p')
      .first()
      .evaluate((el) => el.getBoundingClientRect().width);
    for (const name of [...layouts.map(([kind]) => kind), 'tip', 'Cell']) {
      const label = editor.getByText(name === 'Cell' ? name : 'about ' + name, {
        exact: true,
      });
      const actual = await label.evaluate((el) => {
        let painted = el;
        while (
          painted.parentElement &&
          getComputedStyle(painted).backgroundColor === 'rgba(0, 0, 0, 0)'
        )
          painted = painted.parentElement;
        const block = el.closest('[aria-label="editable markdown"] > *');
        return {
          fill: getComputedStyle(painted).backgroundColor,
          ink: getComputedStyle(el).color,
          text: getComputedStyle(el.parentElement ?? el).color,
          width: block?.getBoundingClientRect().width,
        };
      });
      expect.soft(actual.fill, name).toBe(expected);
      expect
        .soft(getContrastRatio(actual.ink, expected), name)
        .toBeGreaterThanOrEqual(4.5);
      expect
        .soft(getContrastRatio(actual.text, expected), name)
        .toBeGreaterThanOrEqual(4.5);
      if (name !== 'Cell')
        expect
          .soft(Math.abs((actual.width ?? 0) - reference), name)
          .toBeLessThanOrEqual(2);
    }
  });
}
