import {
  chooseInsert,
  chooseMoreTool,
  lessonPreview,
  previewButton,
} from '../screens';
import { openProject, readProjectFile } from './support/project';
import { openCourse, openSlide, richText, writeFiles } from './support/slides';
import { expect, type Locator, type Page, test } from './support/test';

const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true });

async function insertChoices(page: Page) {
  const menu = page.getByRole('dialog', { name: 'Search blocks' });
  const names = () =>
    menu
      .getByRole('option')
      .evaluateAll((rows) =>
        rows.map((row) => row.getAttribute('aria-label') ?? ''),
      );
  await button(page, 'Insert').click();
  await expect(menu).toBeVisible();
  const choices = (await names()).filter(
    (name) => !['Callouts', 'Block Library'].includes(name),
  );
  await menu.getByRole('option', { name: 'Callouts', exact: true }).click();
  await expect(
    menu.getByRole('option', { name: 'Tip', exact: true }),
  ).toBeVisible();
  const callouts = await names();
  await page.keyboard.press('Escape');
  if (await menu.isVisible()) await page.keyboard.press('Escape');
  return { choices, callouts };
}

async function confirmInsert(page: Page, name: string) {
  const dialog = page.getByRole('dialog');
  const choose = (name: string) =>
    dialog.getByRole('button', { name, exact: true }).click();
  if (name === 'Statement' || name === 'Attributed quote') {
    await choose(name === 'Statement' ? 'Left Aligned' : 'Horizontal');
    await choose('Apply');
  } else if (name === 'YouTube') {
    await dialog.getByRole('textbox').fill('abcdefghijk');
    await choose('Insert');
  } else if (['Image', 'Audio', 'Video'].includes(name)) {
    const [file, mimeType] =
      name === 'Image'
        ? ['picture.svg', 'image/svg+xml']
        : name === 'Video'
          ? ['clip.webm', 'video/webm']
          : ['music.mp3', 'audio/mpeg'];
    await dialog
      .locator('input[type="file"]')
      .first()
      .setInputFiles({
        name: file,
        mimeType,
        buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
      });
    await choose('Insert ' + name.toLowerCase());
  }
}

for (const padding of ['none', 'small'])
  test(`boxes keep the distance of block padding ${padding}`, async ({
    page,
  }) => {
    const activity = (name: string, content: object) =>
      `:::${name}\n\`\`\`json\n${JSON.stringify(content)}\n\`\`\`\n:::`;
    const steps = '::::steps\n:::stepContent{title="One"}\nRow\n:::\n::::';
    await openCourse(page, [
      'First',
      [
        '---\ntitle: Lakes\n---\nLake',
        'Shore',
        activity('quiz', {
          cmi5QuizId: 'lakes',
          questions: [
            {
              cmi5QuestionId: 'deepest',
              question: 'Which lake?',
              type: 'freeResponse',
              typeAttributes: { grading: 'none' },
            },
          ],
        }),
        'After the quiz',
        activity('scenario', { name: '', uuid: '' }),
        'After the lab',
        steps,
        steps,
        'After the steps',
      ].join('\n\n'),
      'Last',
    ]);
    const course = await readProjectFile(page, 'first/RC5.yaml');
    expect(course).toContain('blockPadding: none');
    await writeFiles(page, {
      'first/RC5.yaml': (course ?? '').replace(
        'blockPadding: none',
        `blockPadding: ${padding}`,
      ),
    });
    await openProject(page);
    const start = (text: string) =>
      richText(page)
        .getByText(text, { exact: true })
        .evaluate((line) => line.getBoundingClientRect().top);
    const withoutHeader = await start('First');
    await openSlide(page, 2);
    if (padding === 'none')
      await expect.poll(() => start('Lake')).toBe(withoutHeader);
    const distances = (within: Locator) =>
      within.getByText('Lake', { exact: true }).evaluate((text) => {
        const slide = text.closest('p')?.parentElement;
        const shown = Array.from(slide?.children ?? []).filter(
          (block) => block.getBoundingClientRect().height,
        );
        const below = (isBox: boolean) =>
          shown.slice(0, -1).flatMap((block, index) => {
            if (block.matches('[data-lexical-decorator]') !== isBox) return [];
            const { bottom } = block.getBoundingClientRect();
            return shown[index + 1].getBoundingClientRect().top - bottom;
          });
        return { paragraphs: below(false), boxes: below(true) };
      });
    const areEven = async (within: Locator) => {
      await expect(async () => {
        const { paragraphs, boxes } = await distances(within);
        const [normal] = paragraphs;
        const [box] = boxes;
        expect(paragraphs).toEqual([normal, normal, normal, normal]);
        expect(boxes).toEqual([box, box, box, box]);
        expect(box).toBeGreaterThan(0);
        if (padding === 'none') expect(box).toBe(normal);
        else expect(box).toBeLessThan(normal);
      }).toPass();
    };
    await areEven(richText(page));
    await previewButton(page).click();
    await areEven(lessonPreview(page).getByRole('main'));
  });

test('every block in Insert follows both edges of the text column', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1831, height: 1311 });
  await page.route(/youtube\.com/, (route) => route.fulfill({ body: 'Video' }));
  await openCourse(page, ['Opening']);
  const { choices, callouts } = await insertChoices(page);
  const names = [...choices, ...callouts];
  const editor = richText(page);
  await chooseMoreTool(page, 'Edit Markdown');
  const markers = names.map((_, i) => 'Line ' + i);
  await page
    .locator('.cm-content')
    .first()
    .fill(['Opening', ...markers, 'Closing'].join('\n\n'));
  await button(page, 'Back to editor').click();
  for (const [i, name] of names.entries()) {
    await test.step(name, async () => {
      const line = editor.getByText(markers[i], { exact: true });
      await line.click();
      await page.keyboard.press('End');
      await chooseInsert(page, callouts.includes(name) ? 'Callouts' : name);
      if (callouts.includes(name))
        await page.getByRole('option', { name, exact: true }).click();
      await confirmInsert(page, name);
      const lineBlock = editor
        .locator(':scope > *')
        .filter({ has: page.getByText(markers[i], { exact: true }) });
      if (name === 'Layout Box') {
        // The box wraps the current paragraph and takes focus after mounting.
        await expect(
          lineBlock
            .locator('[contenteditable="true"]')
            .filter({ hasText: markers[i] }),
        ).toBeFocused();
      } else if (['Image', 'Video', 'Audio'].includes(name)) {
        await expect(
          lineBlock.locator('[data-lexical-decorator]'),
        ).toBeAttached();
      } else if (
        ![
          'Text',
          'Heading',
          'Bulleted list',
          'Numbered list',
          'Block quote',
        ].includes(name)
      ) {
        await expect(
          lineBlock.locator('xpath=following-sibling::*[1]'),
        ).not.toHaveText(markers[i + 1] ?? 'Closing');
      }
    });
  }

  // The insert list also includes changes of paragraph type and inline media.
  // Measure their containing blocks along with every standalone decorator.
  const mismatches = () =>
    editor.evaluate((root) => {
      const text = root.firstElementChild?.getBoundingClientRect();
      if (!text) throw new Error('Missing text column');
      return Array.from(root.children).flatMap((el, i) => {
        const box = el.getBoundingClientRect();
        if (
          Math.abs(box.left - text.left) <= 2 &&
          Math.abs(box.right - text.right) <= 2
        )
          return [];
        return [
          {
            index: i,
            block: el.textContent?.slice(0, 35),
            left: box.left,
            right: box.right,
          },
        ];
      });
    });
  await expect.poll(mismatches).toEqual([]);
  await button(page, 'Focus').click();
  await expect(button(page, 'Exit focus')).toBeVisible();
  await expect.poll(mismatches).toEqual([]);
});
