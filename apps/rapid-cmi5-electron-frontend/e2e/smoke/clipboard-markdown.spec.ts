import { lessonPreview } from '../screens';
import { readProjectFile } from './support/project';
import { expect, type Page } from '@playwright/test';
import {
  button,
  editor,
  openSlide,
  save,
  slidePath,
  startEmptyParagraph,
  test,
} from './support/clearAnimation';

// These cases use the operating system clipboard, which is shared by the browser workers.
test.describe.configure({ mode: 'default' });

async function pasteText(page: Page, text: string) {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.bringToFront();
  await page.evaluate((value) => navigator.clipboard.writeText(value), text);
  await page.keyboard.press('Control+v');
}

test('the clipboard creates a heading and list as one edit', async ({
  page,
}) => {
  await openSlide(page, 'Intro\n\nOutro');
  await startEmptyParagraph(page, 0);
  await pasteText(page, '## Stops\n\n- Pier\n- Bridge');
  await expect(editor(page).getByRole('heading')).toHaveText('Stops');
  await expect(editor(page).getByRole('listitem')).toHaveText([
    'Pier',
    'Bridge',
  ]);
  await page.keyboard.press('Control+z');
  await expect(editor(page)).toHaveText('IntroOutro');
});

test('a clipboard table and picture use the slide writer', async ({ page }) => {
  await openSlide(page, 'Intro\n\nOutro');
  await startEmptyParagraph(page, 0);
  await pasteText(
    page,
    '## Trip\n\n| Name | Stop |\n| --- | --- |\n| A | Pier |\n\n![Map](./Assets/Images/map.png "Route")',
  );
  await expect(editor(page).getByRole('heading')).toHaveText('Trip');
  await expect(editor(page).locator('td').last()).toHaveText('Pier');
  await save(page);
  const slide = await readProjectFile(page, slidePath);
  expect(slide).toContain('<table');
  expect(slide).toContain('<img');
  expect(slide).toContain('alt="Map"');
  expect(slide).toContain('title="Route"');
  expect(slide).toContain('src="./Assets/Images/map.png"');
});

test('a pasted table in a tip in tabs survives the nested editor load', async ({
  page,
}) => {
  await openSlide(page, 'Intro\n\nOutro');
  await startEmptyParagraph(page, 0);
  await pasteText(
    page,
    ':::::tabs\n::::tabContent{title="Trip"}\n:::tip\n| Name | Stop |\n| --- | --- |\n| A | Pier |\n:::\n::::\n:::::',
  );
  await expect(editor(page).locator('td').last()).toHaveText('Pier');
  await save(page);
  const slide = await readProjectFile(page, slidePath);
  expect(slide).toMatch(
    /:tabs[\s\S]+:tabContent[\s\S]+:tip[\s\S]+<table[\s\S]+Pier/,
  );
});

test('a large clipboard falls back to plain text with a notice and one undo', async ({
  page,
}) => {
  await openSlide(page, 'Intro\n\nOutro');
  await startEmptyParagraph(page, 0);
  await pasteText(
    page,
    '## Details\n\n' +
      'A long paragraph. '.repeat(4000) +
      'x'.repeat(128 * 1024),
  );
  await expect(
    page.getByText('Large paste inserted as plain text.'),
  ).toBeVisible();
  await expect(editor(page).getByRole('heading')).toHaveCount(0);
  await expect(editor(page)).toContainText('## Details');
  await page.keyboard.press('Control+z');
  await expect(editor(page)).toHaveText('IntroOutro');
});

test('Windows clipboard line endings stay out of saved Markdown', async ({
  page,
}) => {
  await openSlide(page, 'Intro\n\nOutro');
  await startEmptyParagraph(page, 0);
  await pasteText(page, '## Travel\r\n\r\nOne\r\nTwo');
  await expect(editor(page).getByRole('heading')).toHaveText('Travel');
  await save(page);
  const saved = await readProjectFile(page, slidePath);
  expect(saved).toContain('One\nTwo');
  expect(saved).not.toContain('\r');
});

test('a shell comment with a command and a lone heading stay literal', async ({
  page,
}) => {
  await openSlide(page, 'Intro\n\nOutro');
  await startEmptyParagraph(page, 0);
  for (const text of [
    '# first\nls\n# second\npwd',
    '# first\nls\n\n# second\npwd',
    '# update the box\nsudo apt update',
    '## just a line',
  ]) {
    await pasteText(page, text);
    await expect(editor(page)).toContainText(text.split('\n')[0]);
    await expect(editor(page).getByRole('heading')).toHaveCount(0);
    await page.keyboard.press('Control+z');
  }
});

test('only supported slide addresses become links and pictures', async ({
  page,
}) => {
  await openSlide(page, 'Intro\n\n[Stored](JaVaScRiPt:sample)\n\nOutro');
  for (const item of [
    '[Address](JaVaScRiPt:sample)',
    '![Picture](custom:sample)',
  ]) {
    await startEmptyParagraph(page, 0);
    await pasteText(page, '## Route\n\n' + item);
    await expect(editor(page)).toContainText(item);
    await expect(editor(page).getByRole('heading')).toHaveCount(0);
    await page.keyboard.press('Control+z');
  }
  await editor(page).getByText('Stored', { exact: true }).click();
  const address = page
    .locator('.paper-form a')
    .filter({ hasText: 'JaVaScRiPt:sample' });
  await expect(address).toBeVisible();
  await expect(address).not.toHaveAttribute('href');
});

test('the visible code agrees with the saved slide after undo and redo', async ({
  page,
}) => {
  await openSlide(page, 'Intro\n\n~~~\none\n~~~\n\nOutro', 'Next\n\nOutro');
  const code = editor(page).locator('.cm-content');
  await code.click();
  await page.keyboard.press('End');
  await page.keyboard.type(' two three four');
  await expect(code).toHaveText('one two three four');
  await editor(page).getByText('Outro', { exact: true }).click();
  await page.keyboard.press('End');
  await pasteText(page, 'Z');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect(code).toHaveText('one two');
  await code.click();
  await page.keyboard.press('Home');
  await save(page);
  expect(await readProjectFile(page, slidePath)).toContain('\none two\n');
  await code.click();
  await button(page, 'Redo').click();
  await expect(code).toHaveText('one two three');
  await code.click();
  await button(page, 'Undo').click();
  await expect(code).toHaveText('one two');
  await button(page, 'Redo').click();
  await save(page);
  expect(await readProjectFile(page, slidePath)).toContain('\none two three\n');
  const tree = page.getByTestId('course-tree');
  await tree.getByText('Slide 2', { exact: true }).click();
  await expect(code).toHaveCount(0);
  await tree.getByText('Slide 1', { exact: true }).click();
  await expect(code).toHaveText('one two three');
});

test('long words and large tables paste promptly as plain text anywhere', async ({
  page,
}) => {
  await openSlide(page, 'Intro\n\nOutro');
  await startEmptyParagraph(page, 0);
  for (const text of [
    'x'.repeat(30000),
    '| Start | End |\n| --- | --- |\n' + '| A | B |\n'.repeat(1000),
  ]) {
    await page.evaluate(() =>
      document.addEventListener(
        'paste',
        () => performance.mark('paste-start'),
        { capture: true, once: true },
      ),
    );
    await pasteText(page, text);
    const elapsed = await page.evaluate(
      () => performance.measure('paste', 'paste-start').duration,
    );
    expect(elapsed).toBeLessThan(2000);
    await expect(editor(page).locator('table')).toHaveCount(0);
    await expect(editor(page)).toContainText(text.slice(0, 20), {
      useInnerText: true,
    });
    await page.keyboard.press('Control+z');
    await expect(editor(page)).toHaveText('IntroOutro');
    await editor(page).getByText('Intro', { exact: true }).click();
    await page.keyboard.press('End');
  }
});

test('pasted tables keep default left and explicit right alignment', async ({
  page,
}) => {
  await openSlide(page, 'Intro\n\nOutro');
  await startEmptyParagraph(page, 0);
  await pasteText(page, '| Place | Distance |\n| :--- | ---: |\n| Pier | 5 |');
  await expect(editor(page).locator('td').last()).toHaveText('5');
  await save(page);
  const slide = await readProjectFile(page, slidePath);
  expect(slide).toContain('<table');
  expect(slide).toMatch(/text-align:\s*right/);
});

for (const command of [
  'tabs',
  'columns',
  'walkthrough',
  'accordion',
  'code',
  'table',
]) {
  test(
    'Undo removes a fresh /' + command + ' from inside the block',
    async ({ page }) => {
      await openSlide(page, 'Intro\n\nOutro');
      await startEmptyParagraph(page, 0);
      await page.keyboard.press('/');
      await expect(
        page.getByRole('combobox', { name: 'Search blocks' }),
      ).toBeFocused();
      await pasteText(page, command);
      await page.keyboard.press('Enter');
      const block = editor(page)
        .first()
        .locator(':scope > [data-lexical-decorator]');
      await expect(block.locator('[contenteditable=true]:focus')).toHaveCount(
        1,
      );
      await page.keyboard.press('Control+z');
      await expect(block).toHaveCount(0, { timeout: 3500 });
      await expect(editor(page)).toHaveText('IntroOutro');
    },
  );
}

test('inside a new tab Undo takes back the text before the block', async ({
  page,
}) => {
  await openSlide(page, 'Intro\n\nOutro');
  await startEmptyParagraph(page, 0);
  await page.keyboard.press('/');
  await expect(
    page.getByRole('combobox', { name: 'Search blocks' }),
  ).toBeFocused();
  await page.keyboard.type('tabs');
  await page.keyboard.press('Enter');
  const block = editor(page)
    .first()
    .locator(':scope > [data-lexical-decorator]');
  const field = block.locator('[contenteditable=true]:focus');
  await expect(field).toHaveCount(1);
  const before = await field.textContent();
  await pasteText(page, 'Map');
  await expect(field).toContainText('Map');
  await page.keyboard.press('Control+z');
  await expect(field).toHaveText(before ?? '');
  await expect(block).toBeVisible();
});

test('narrowing the slide keeps typing in the text until contents is requested', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openSlide(page, 'Intro\n\n## Heading\n\nOutro');
  const toggle = button(page, 'On this slide');
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await toggle.click();
  await toggle.click();
  await editor(page).getByText('Intro', { exact: true }).click();
  await page.keyboard.press('End');
  await page.setViewportSize({ width: 1024, height: 900 });
  const drawer = page.getByRole('dialog', { name: 'On this slide' });
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(drawer).toHaveCount(0);
  await expect(editor(page)).toBeFocused();
  await pasteText(page, ' text');
  await page.keyboard.type('.');
  await expect(editor(page)).toContainText('Intro text.');
  await toggle.click();
  await expect(drawer).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await page.setViewportSize({ width: 1440, height: 900 });
});

test('clipboard lists preserve blank lines and the starting number through save and reopen', async ({
  page,
}) => {
  await openSlide(page, 'Intro\n\nOutro', 'Next\n\nOutro');
  await startEmptyParagraph(page, 0);
  await pasteText(page, '- Pier\n\n- Bridge\n\n4. River\n5. Forest');
  await expect(editor(page).getByRole('listitem')).toHaveText([
    'Pier',
    'Bridge',
    'River',
    'Forest',
  ]);
  const list = editor(page).locator('ol');
  await expect(list).toHaveAttribute('start', '4');
  await save(page);
  const slide = await readProjectFile(page, slidePath);
  expect(slide).toMatch(/[-*+] Pier\n\n[-*+] Bridge/);
  expect(slide).toContain('4. River\n5. Forest');
  const tree = page.getByTestId('course-tree');
  await tree.getByText('Slide 2', { exact: true }).click();
  await expect(list).toHaveCount(0);
  await tree.getByText('Slide 1', { exact: true }).click();
  await expect(list).toHaveAttribute('start', '4');
});

test('a pasted mail link keeps the audio and captions already on the slide', async ({
  page,
}) => {
  const audio =
    '<audio src="./Assets/Audio/talk.mp3" controls="true" data-audio-id="talk" data-caption-src="./Assets/Audio/talk.vtt"></audio>';
  await openSlide(page, 'Intro\n\n' + audio + '\n\nOutro', 'Next\n\nOutro');
  await startEmptyParagraph(page, 0);
  await pasteText(page, '## Questions\n\n[Write](mailto:author@example.com)');
  const link = editor(page).getByRole('link', { name: 'Write' });
  await expect(link).toHaveAttribute('href', 'mailto:author@example.com');
  await save(page);
  const stored = await readProjectFile(page, slidePath);
  expect(stored).toContain('src="./Assets/Audio/talk.mp3"');
  expect(stored).toContain('data-caption-src="./Assets/Audio/talk.vtt"');
  const tree = page.getByTestId('course-tree');
  await tree.getByText('Slide 2', { exact: true }).click();
  await expect(link).toHaveCount(0);
  await tree.getByText('Slide 1', { exact: true }).click();
  await expect(link).toHaveAttribute('href', 'mailto:author@example.com');
});

test('a word from the clipboard replaces the selected word', async ({
  page,
}) => {
  await openSlide(page, 'Intro hello there\n\nOutro');
  await editor(page).getByText('Intro hello there').click();
  await page.keyboard.press('End');
  await page.keyboard.press('Control+Shift+ArrowLeft');
  await pasteText(page, 'world');
  await expect(editor(page)).toHaveText('Intro hello worldOutro');
  await expect(editor(page).getByRole('link')).toHaveCount(0);
  await save(page);
  expect(await readProjectFile(page, slidePath)).toContain('Intro hello world');
});

for (const undo of ['toolbar', 'paragraph']) {
  test(
    'code restored by ' + undo + ' Undo stays restored on the next key press',
    async ({ page }) => {
      await openSlide(page, 'Intro\n\n~~~\none two\n~~~\n\nOutro');
      const code = editor(page).locator('.cm-content');
      await code.click();
      await page.keyboard.press('End');
      if (undo === 'toolbar') {
        await page.keyboard.press('Control+Backspace');
        await expect(code).toHaveText('one');
        await button(page, 'Undo').click();
      } else {
        for (let index = 0; index < 4; index++)
          await page.keyboard.press('Backspace');
        await expect(code).toHaveText('one');
        await editor(page).getByText('Outro', { exact: true }).click();
        await page.keyboard.press('Control+z');
      }
      await expect(code).toHaveText('one two');
      await code.click();
      await page.keyboard.press('Control+z');
      await expect(code).toHaveText('one two');
      await page.keyboard.press('Control+y');
      await expect(code).toHaveText('one');
      await page.keyboard.press('Control+z');
      await expect(code).toHaveText('one two');
      await editor(page).getByText('Outro', { exact: true }).click();
      await page.keyboard.press('End');
      await pasteText(page, '!');
      await save(page);
      expect(await readProjectFile(page, slidePath)).toContain('\none two\n');
    },
  );
}

test('code history keys leave edits in a different paragraph alone', async ({
  page,
}) => {
  await openSlide(page, 'Intro\n\n~~~\none\n~~~\n\nOutro');
  const last = editor(page).locator(':scope > p').last();
  const code = editor(page).locator('.cm-content');
  await last.click();
  await page.keyboard.press('End');
  await pasteText(page, ' my long sentence');
  await code.click();
  await page.keyboard.press('Control+z');
  await expect(last).toHaveText('Outro my long sentence');
  await last.click();
  await page.keyboard.press('Control+z');
  await expect(last).toHaveText('Outro');
  await code.click();
  for (const key of ['Control+y', 'Control+Shift+z']) {
    await page.keyboard.press(key);
    await expect(last).toHaveText('Outro');
  }
  await last.click();
  await page.keyboard.press('Control+y');
  await expect(last).toHaveText('Outro my long sentence');
});

test('undoing a new code block takes back the word then the block', async ({
  page,
}) => {
  await openSlide(page, 'Intro\n\nOutro');
  await startEmptyParagraph(page, 0);
  await page.keyboard.press('/');
  await expect(
    page.getByRole('combobox', { name: 'Search blocks' }),
  ).toBeFocused();
  await pasteText(page, 'code');
  await page.keyboard.press('Enter');
  const code = editor(page).locator('.cm-content');
  await expect(code).toBeFocused();
  await page.keyboard.type('abc');
  await page.keyboard.press('Control+z');
  await expect(code).toHaveText('');
  await expect(code).toBeFocused();
  await page.keyboard.press('Control+Shift+z');
  await expect(code).toHaveText('abc');
  await page.keyboard.press('Control+z');
  await expect(code).toHaveText('');
  await page.keyboard.press('Control+z');
  await expect(code).toHaveCount(0);
  await expect(editor(page)).toHaveText('IntroOutro');
});

for (const [name, block] of [
  ['slide', '~~~\none end\n~~~'],
  [
    'tab',
    '::::tabs\n:::tabContent{title="Pier"}\n~~~\none end\n~~~\n:::\n::::',
  ],
  ['callout', ':::tip{title="Pier" collapse="open"}\n~~~\none end\n~~~\n:::'],
]) {
  test(
    'code in a ' + name + ' follows undo and redo at the caret',
    async ({ page }) => {
      await openSlide(page, 'Intro\n\n' + block + '\n\nOutro');
      const code = editor(page).first().locator('.cm-content');
      await code.click();
      await page.keyboard.press('Home');
      for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
      // One step of Undo, however slow the computer is.
      await page.keyboard.insertText(' two');
      await expect(code).toHaveText('one two end');
      await page.keyboard.press('Control+z');
      await expect(code).toHaveText('one end');
      await expect(code).toBeFocused();
      await page.keyboard.press('Control+Shift+z');
      await expect(code).toHaveText('one two end');
      await pasteText(page, '!');
      await expect(code).toHaveText('one two! end');
      await save(page);
      expect(await readProjectFile(page, slidePath)).toContain('one two! end');
    },
  );
}

test('a pause starts a separate code edit', async ({ page }) => {
  await openSlide(page, 'Intro\n\n~~~\none\n~~~\n\nOutro');
  const code = editor(page).locator('.cm-content');
  await code.click();
  await page.keyboard.press('End');
  await page.keyboard.type('ab');
  // The pause is longer than the typing group interval.
  await page.waitForTimeout(850);
  await page.keyboard.type('cd');
  await page.keyboard.press('Control+z');
  await expect(code).toHaveText('oneab');
  await pasteText(page, '!');
  await expect(code).toHaveText('oneab!');
});

test('the editor and Preview keep stored frame and text attributes out of the page', async ({
  page,
}) => {
  const frame =
    '<iframe src="custom:sample" title="Map" onload="sample"></iframe>';
  const text = '<span lang="fr" onmouseover="sample">Bonjour</span>';
  await openSlide(page, 'Intro\n\n' + frame + '\n\n' + text + '\n\nOutro');
  async function checkPage(root = editor(page).first()) {
    const map = root.locator('iframe[title="Map"]');
    await expect(map).toHaveCount(1);
    await expect(map).not.toHaveAttribute('src');
    await expect(map).not.toHaveAttribute('onload');
    const words = root.locator('span[lang="fr"]');
    await expect(words).toHaveText('Bonjour');
    await expect(words).not.toHaveAttribute('onmouseover');
  }
  await checkPage();
  await editor(page).getByText('Intro', { exact: true }).click();
  await page.keyboard.press('End');
  await pasteText(page, ' text');
  await save(page);
  const stored = await readProjectFile(page, slidePath);
  expect(stored).toContain('src="custom:sample"');
  expect(stored).toContain('onload="sample"');
  expect(stored).toContain('onmouseover="sample"');
  await button(page, 'Preview').click();
  await checkPage(lessonPreview(page).getByRole('main'));
});

for (const kind of ['audio', 'video']) {
  test(
    'changing the ' +
      kind +
      ' title keeps the stored media and caption addresses',
    async ({ page }) => {
      const tag =
        '<' +
        kind +
        ' src="custom:sample" title="Old" controls="true" data-' +
        kind +
        '-id="talk" data-caption-src="data:text/plain,Words"></' +
        kind +
        '>';
      await openSlide(page, 'Intro\n\n' + tag + '\n\nOutro');
      const media = editor(page).locator(kind);
      await expect(media).not.toHaveAttribute('src', 'custom:sample');
      if (kind === 'audio')
        await media.locator('xpath=..').click({ position: { x: 3, y: 3 } });
      else await media.click({ position: { x: 20, y: 10 } });
      await button(
        page,
        kind === 'audio' ? 'Edit Audio Settings' : 'Edit Video Settings',
      ).click();
      const dialog = page.getByRole('dialog');
      const title = dialog.locator('input[name="' + kind + '-title"]');
      await title.click();
      await page.keyboard.press('Control+a');
      await pasteText(page, 'New title');
      await dialog.getByRole('button', { name: 'apply' }).click();
      await expect(dialog).toBeHidden();
      await save(page);
      const stored = await readProjectFile(page, slidePath);
      expect(stored).toContain('New title');
      expect(stored).toContain('src="custom:sample"');
      expect(stored).toContain('data-caption-src="data:text/plain,Words"');
    },
  );
}

test('editing a slide preserves text message links and their attributes', async ({
  page,
}) => {
  await openSlide(
    page,
    'Intro\n\n<a href="sms:123" class="message" target="_blank">Text us</a>\n\nOutro',
  );
  await startEmptyParagraph(page, 0);
  await pasteText(page, '## Help\n\n[Write](sms:456)');
  await expect(
    editor(page).getByRole('link', { name: 'Write' }),
  ).toHaveAttribute('href', 'sms:456');
  await save(page);
  const stored = await readProjectFile(page, slidePath);
  expect(stored).toContain('href="sms:123"');
  expect(stored).toContain('class="message"');
  expect(stored).toContain('target="_blank"');
});

test('embedded audio keeps its source across a text edit', async ({ page }) => {
  const src = 'data:application/ogg;base64,AA==';
  await openSlide(
    page,
    'Intro\n\n<audio src="' +
      src +
      '" controls="true" data-audio-id="sound"></audio>\n\nOutro',
  );
  await expect(editor(page).locator('audio')).toHaveAttribute('src', src);
  await editor(page).getByText('Intro', { exact: true }).click();
  await page.keyboard.press('End');
  await pasteText(page, ' text');
  await save(page);
  expect(await readProjectFile(page, slidePath)).toContain(src);
});

test('a nested list keeps the blank line after its parent item', async ({
  page,
}) => {
  await openSlide(page, 'Intro\n\nOutro');
  await startEmptyParagraph(page, 0);
  await pasteText(page, '- City\n\n  - Pier\n  - Bridge\n- Lake');
  await expect(editor(page).locator('ul ul li')).toHaveText(['Pier', 'Bridge']);
  await save(page);
  expect(await readProjectFile(page, slidePath)).toMatch(
    /[-*+] City\n\n +[-*+] Pier\n +[-*+] Bridge/,
  );
});

test('dismissing narrow contents preserves the open docked list', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openSlide(page, 'Intro\n\n## Heading\n\nOutro');
  const toggle = button(page, 'On this slide');
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await editor(page).getByText('Intro', { exact: true }).click();
  await page.keyboard.press('End');
  await pasteText(page, ' text');
  await page.setViewportSize({ width: 1024, height: 900 });
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await toggle.click();
  await expect(
    page.getByRole('dialog', { name: 'On this slide' }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(
    page.getByRole('navigation', { name: 'On this slide' }),
  ).toBeVisible();
  await expect(editor(page)).toContainText('Intro text');
});

test('cut and paste keeps frame and text attributes byte for byte', async ({
  page,
}) => {
  const frame =
    '<iframe title="Map" srcdoc="Map key" onload="sample"></iframe>';
  const text = '<span lang="fr" onmouseover="sample">Bonjour</span>';
  await openSlide(page, 'Intro\n\n' + frame + '\n\n' + text + '\n\nOutro');
  const root = editor(page);
  await root.getByText('Intro', { exact: true }).click();
  await page.keyboard.press('End');
  await pasteText(page, ' text');
  await save(page);
  const before = await readProjectFile(page, slidePath);
  expect(before).toContain('srcdoc="Map key"');
  expect(before).toContain('onmouseover="sample"');

  await root.getByText('Intro text', { exact: true }).click();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+x');
  await expect(root).toHaveText('');
  await page.keyboard.press('Control+v');
  await expect(root.getByText('Bonjour')).toBeVisible();
  const map = root.locator('iframe[title="Map"]');
  await expect(map).toHaveCount(1);
  await expect(map).not.toHaveAttribute('srcdoc');
  await expect(map).not.toHaveAttribute('onload');
  await expect(root.locator('span[lang="fr"]')).not.toHaveAttribute(
    'onmouseover',
  );
  await save(page);
  expect(await readProjectFile(page, slidePath)).toBe(before);
});

test('code history scrolls to the restored line on Undo and Redo', async ({
  page,
}) => {
  const lines = Array.from({ length: 160 }, (_, i) => 'Row ' + i).join('\n');
  await openSlide(page, 'Intro\n\n~~~\n' + lines + '\n~~~\n\nOutro');
  const code = editor(page).locator('.cm-content');
  await code.click();
  await page.keyboard.press('Control+End');
  await pasteText(page, ' end');
  const bottom = code.getByText('Row 159 end', { exact: true });
  await expect(bottom).toBeInViewport();
  await page.keyboard.press('Control+Home');
  await expect(code.getByText('Row 0', { exact: true })).toBeInViewport();
  await page.keyboard.press('Control+z');
  await expect(code.getByText('Row 159', { exact: true })).toBeInViewport();
  await page.keyboard.press('Control+Home');
  await expect(code.getByText('Row 0', { exact: true })).toBeInViewport();
  await page.keyboard.press('Control+y');
  await expect(bottom).toBeInViewport();
});

test('code history takes back one input method composition at a time', async ({
  page,
}) => {
  await openSlide(page, 'Intro\n\n~~~\none\n~~~\n\nOutro');
  const code = editor(page).locator('.cm-content');
  await code.click();
  await page.keyboard.press('End');
  const input = await page.context().newCDPSession(page);
  for (const steps of [
    ['n', 'ni', '你'],
    ['h', 'hao', '好'],
  ]) {
    for (const text of steps) {
      await input.send('Input.imeSetComposition', {
        text,
        selectionStart: text.length,
        selectionEnd: text.length,
      });
    }
    await input.send('Input.insertText', { text: steps[2] });
  }
  await input.detach();
  await expect(code).toHaveText('one你好');
  await page.keyboard.press('Control+z');
  await expect(code).toHaveText('one你');
  await page.keyboard.press('Control+z');
  await expect(code).toHaveText('one');
  await page.keyboard.press('Control+y');
  await expect(code).toHaveText('one你');
  await page.keyboard.press('Control+y');
  await expect(code).toHaveText('one你好');
});

test('script text stays in the file and outside the editor and Preview page', async ({
  page,
}) => {
  const source = '<script>42</script>';
  await openSlide(page, 'Intro\n\n' + source + '\n\nOutro');
  const root = editor(page).first();
  await expect(root.locator('script')).toHaveCount(0);
  await root.getByText('Intro', { exact: true }).click();
  await page.keyboard.press('End');
  await pasteText(page, ' text');
  await save(page);
  expect(await readProjectFile(page, slidePath)).toContain(source);
  await button(page, 'Preview').click();
  await expect(lessonPreview(page).getByRole('main')).toBeVisible();
  await expect(
    lessonPreview(page).getByText('Outro', { exact: true }),
  ).toBeVisible();
  await expect(lessonPreview(page).locator('script')).toHaveCount(0);
});
