import { chooseMoreTool } from '../screens';
import { expect, type Page } from './support/test';
import {
  editor,
  focusParagraphEnd,
  openSlide,
  saved,
  startEmptyParagraph,
  test,
} from './support/clearAnimation';

async function startLine(page: Page) {
  await openSlide(page, 'Intro\n\nOutro');
  await startEmptyParagraph(page, 0);
}

async function paste(page: Page, text: string, html?: string) {
  await page.evaluate(
    ({ text, html }) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', text);
      if (html) clipboardData.setData('text/html', html);
      document.activeElement?.dispatchEvent(
        new ClipboardEvent('paste', {
          bubbles: true,
          cancelable: true,
          clipboardData,
        }),
      );
    },
    { text, html },
  );
}

// A block marker must start a line. Inline strong text or a link needs more than one paragraph.
test('a heading and list paste in place as one undoable edit even if the list marker changes', async ({
  page,
}) => {
  await startLine(page);
  await paste(page, '## Places\n\n- River\n- Forest');
  await expect(editor(page).getByRole('heading')).toHaveText('Places');
  await expect(editor(page).getByRole('listitem')).toHaveText([
    'River',
    'Forest',
  ]);
  await page.keyboard.press('Control+z');
  await expect(editor(page)).toHaveText('IntroOutro');
  await page.keyboard.type('Middle');
  await expect(editor(page)).toHaveText('IntroMiddleOutro');
});

test('strong text over two paragraphs is recognized but ordinary and ambiguous text stays literal', async ({
  page,
}) => {
  await startLine(page);
  await paste(page, 'The **first** stop\n\nThe next stop');
  await expect(editor(page).locator('strong')).toHaveText('first');
  await page.keyboard.press('Control+z');
  for (const text of [
    'Count # 5 or *',
    '**one**',
    '## Visit\n\n::unknown',
    '## Visit\n\n:::anim{#stored}\nExample\n:::',
  ]) {
    await paste(page, text);
    await expect(editor(page)).toContainText(text, { useInnerText: true });
    await expect(editor(page).getByRole('heading')).toHaveCount(0);
    await page.keyboard.press('Control+z');
  }
});

test('a block paste leaves a rich clipboard and a sentence on their existing paths', async ({
  page,
}) => {
  await startLine(page);
  await paste(page, '## Title\n\nBody');
  await expect(editor(page).getByRole('heading')).toHaveText('Title');
  await page.keyboard.press('Control+z');
  await paste(page, '## Rich', '<p><strong>Rich</strong></p>');
  await expect(editor(page).locator('strong')).toHaveText('Rich');
  await focusParagraphEnd(
    page,
    editor(page)
      .locator(':scope > p')
      .filter({ hasText: /^Outro$/ }),
  );
  await paste(page, '## literal');
  await expect(editor(page)).toContainText('Outro## literal');
});

test('the line after the final callout accepts typing, plain paste and a formatted paste', async ({
  page,
}) => {
  await openSlide(
    page,
    'Intro\n\nOutro\n\n:::note{title="Note"}\nCallout\n:::',
  );
  const slide = editor(page).first();
  const last = slide.locator(':scope > p').last();
  await expect(last).toBeEmpty();
  await last.click();
  await page.keyboard.type('After');
  await expect(last).toHaveText('After');
  await page.keyboard.press('Enter');
  await slide.dispatchEvent('keydown', {
    key: 'V',
    shiftKey: true,
    ctrlKey: true,
  });
  await paste(page, '## Plain');
  await slide.dispatchEvent('keyup', { key: 'V' });
  await expect(last).toHaveText('## Plain');
  await page.keyboard.press('Enter');
  await paste(page, '## Formatted\n\nBody');
  await expect(slide.getByRole('heading', { name: 'Formatted' })).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect(slide).toContainText('After');
  await expect(slide).not.toContainText('Formatted');
});

test('a pasted web heading keeps the following link and nested list', async ({
  page,
}) => {
  await startLine(page);
  await paste(
    page,
    'Places\nLake\nTrees\nPine',
    '<h2>Places</h2><p><a href="https://example.com/">Lake</a></p><ul><li>Trees<ul><li>Pine</li></ul></li></ul>',
  );
  await expect(editor(page).getByRole('heading', { level: 2 })).toHaveText(
    'Places',
  );
  await expect(
    editor(page).getByRole('link', { name: 'Lake' }),
  ).toHaveAttribute('href', 'https://example.com/');
  await expect(editor(page).locator('ul ul')).toHaveText('Pine');
  await page.keyboard.press('Control+z');
  await expect(editor(page)).toHaveText('IntroOutro');
});

test('pasted headings keep their levels alongside other web content', async ({
  page,
}) => {
  await startLine(page);
  await page.route('https://example.com/**', (route) => route.abort());
  const levels = [1, 2, 3, 4, 5, 6];
  const headings = levels
    .map((n) => `<h${n} onclick="doSomething()">Level ${n}</h${n}>`)
    .join('');
  await paste(
    page,
    'Levels',
    headings +
      [
        '<script>ignored()</script><aside>Extra</aside>',
        '<table><tr><th>River</th></tr><tr><td>Shore</td></tr></table>',
        '<img src="https://example.com/lake.png" alt="Lake" onload="doSomething()">',
        '<img src="javascript:ignored()" alt="Other">',
        '<blockquote>Words</blockquote><hr><pre><code class="language-python">print(5)</code></pre>',
        '<p><a href="javascript:ignored()">Caption</a></p>',
      ].join(''),
  );
  const slide = editor(page);
  await expect(slide.getByRole('heading')).toHaveCount(6);
  for (const level of levels)
    await expect(slide.getByRole('heading', { level })).toHaveText(
      `Level ${level}`,
    );
  await expect(slide).toContainText('Extra');
  await expect(slide).toContainText('Words');
  await expect(slide).toContainText('print(5)');
  await expect(slide).toContainText('Caption');
  await expect(slide.getByRole('separator')).toBeVisible();
  await expect(
    slide.locator('script,[onclick],[onload],[href^="javascript:"]'),
  ).toHaveCount(0);
  await chooseMoreTool(page, 'Edit Markdown');
  const source = page.locator('.cm-content:visible').last();
  await expect(source).toContainText('Shore');
  await expect(source).toContainText('```python');
  await expect(source).toContainText('https://example.com/lake.png');
  await expect(source).not.toContainText(/ignored|doSomething|javascript:/);
});

for (const [name, block] of [
  ['tab', '::::tabs\n:::tabContent{title="Bay"}\nInside\n:::\n::::'],
  [
    'column',
    '::::gridContainer\n:::grid\nInside\n:::\n\n:::grid\nEast\n:::\n::::',
  ],
  ['callout', ':::tip\nInside\n:::'],
  ['table cell', '| Place |\n| --- |\n| Inside |'],
]) {
  test(`a web heading pasted in a ${name} stays in that field`, async ({
    page,
  }) => {
    await openSlide(page, `Intro\n\n${block}\n\nOutro`);
    const field = page.getByText('Inside', { exact: true });
    const target = field.locator(
      'xpath=ancestor::*[@contenteditable="true"][1]',
    );
    await field.click();
    await expect(target).toBeFocused();
    await page.keyboard.press('End');
    // The browser reports a moved caret a moment after the key.
    await page.evaluate(
      () =>
        new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(done)),
        ),
    );
    if (name !== 'table cell') await page.keyboard.press('Enter');
    await paste(page, 'Mountain', '<h3>Mountain</h3>');
    if (name === 'table cell')
      await expect(
        page.getByRole('cell').filter({ hasText: 'Inside' }),
      ).toContainText('InsideMountain');
    else
      await expect(target.getByRole('heading', { level: 3 })).toHaveText(
        'Mountain',
      );
    await page.keyboard.press('Control+z');
    await expect(editor(page).first()).not.toContainText('Mountain');
  });
}

test('headings in linked cards and large inline words keep their text boundaries', async ({
  page,
}) => {
  await startLine(page);
  await paste(
    page,
    'Card title\nCard text\nBody with big word\nOne big',
    [
      '<a href="https://example.com/"><h3>Card title</h3><p>Card text</p></a>',
      '<p>Body with <span style="font-size:26.0pt">big</span> word</p>',
      '<ul><li>One <span style="font-size:26pt">big</span></li></ul>',
      '<p><span style="font-size:26pt">Whole title</span></p>',
      '<div>North<h3>Middle</h3>South</div>',
      '<blockquote><h3>Lake</h3><p>Shore</p></blockquote>',
      '<ul><li><h3>Hill</h3><p>Forest</p></li></ul>',
      '<table><tr><th>Map</th></tr><tr><td>Cove <span style="font-size:26pt">Beach</span></td></tr></table>',
    ].join(''),
  );
  await chooseMoreTool(page, 'Edit Markdown');
  const text = await page.locator('.cm-content:visible').last().innerText();
  expect(text).toContain('# Whole title');
  expect(text).toContain('Body with big word');
  expect(text).toContain('One big');
  expect(text).toContain('[Card title\nCard text](https://example.com/)');
  expect.soft(text).toContain('### Middle');
  expect.soft(text).toContain('> ### Lake');
  expect.soft(text).toMatch(/[*+-] ### Hill/);
  for (const [first, second] of [
    ['Card title', 'Card text'],
    ['North', 'Middle'],
    ['Middle', 'South'],
    ['Lake', 'Shore'],
    ['Hill', 'Forest'],
    ['Cove', 'Beach'],
  ]) {
    expect(text).toContain(first);
    expect(text).toContain(second);
    expect(text).not.toContain(first + second);
  }
});

test('pasted media uses a source child or a lazy image address', async ({
  page,
}) => {
  await startLine(page);
  await page.route('https://example.com/**', (route) => route.abort());
  await paste(
    page,
    'Video\nPhoto',
    [
      '<video><source src="https://example.com/lake.mp4"><source src="https://example.com/other.mp4"></video>',
      '<audio><source src="https://example.com/song.mp3"></audio>',
      '<img alt="Water" data-src="https://example.com/lake.jpg">',
      '<video><source src="javascript:bad()"><a href="https://example.com/movie">Movie</a></video>',
      '<a href="https://example.com/photo"><img alt="Shore" data-src="javascript:bad()"></a>',
      '<img alt="Grass">',
    ].join(''),
  );
  await chooseMoreTool(page, 'Edit Markdown');
  const text = await page.locator('.cm-content:visible').last().innerText();
  for (const path of ['lake.mp4', 'song.mp3', 'lake.jpg', 'movie', 'photo'])
    expect(text).toContain('https://example.com/' + path);
  expect(text).toContain('[Movie](https://example.com/movie)');
  expect(text).toContain('[Shore](https://example.com/photo)');
  expect(text).toContain('\nGrass');
  expect(text).not.toContain('javascript:');
  expect(text).not.toContain('other.mp4');
  expect(text).not.toContain('src=""');
});

test('linked blocks keep their breaks through wrappers and adjacent paragraphs', async ({
  page,
}) => {
  await startLine(page);
  await paste(
    page,
    'Card title\nCard text\nT\nOne\nTwo',
    [
      '<a href="https://example.com/"><div><h3>Card title</h3></div><div>Card text</div></a>',
      '<a href="https://example.com/card"><h3>T</h3><p>One</p><p>Two</p></a>',
      '<a href="https://example.com/post"><p><strong>Start</strong></p><p>End</p></a>',
    ].join(''),
  );
  await chooseMoreTool(page, 'Edit Markdown');
  const text = await page.locator('.cm-content:visible').last().innerText();
  expect.soft(text).toContain('[Card title\nCard text](https://example.com/)');
  expect.soft(text).toContain('[T\nOne\nTwo](https://example.com/card)');
  expect.soft(text).toContain('[**Start**\nEnd](https://example.com/post)');
});

test('image descriptions in headings stay separate from the title', async ({
  page,
}) => {
  await startLine(page);
  await paste(
    page,
    'Logo Title',
    '<h2><img alt="Logo">Title</h2><a href="https://example.com/"><h3><img alt="Icon">Link</h3></a>',
  );
  await chooseMoreTool(page, 'Edit Markdown');
  const text = await page.locator('.cm-content:visible').last().innerText();
  expect.soft(text).toContain('## Logo Title');
  expect.soft(text).toContain('[Icon Link](https://example.com/)');
});

test('a spacer without a source or description leaves no text', async ({
  page,
}) => {
  await startLine(page);
  await paste(page, 'Start End', '<p>Start<img alt=""> End</p>');
  await chooseMoreTool(page, 'Edit Markdown');
  const text = await page.locator('.cm-content:visible').last().innerText();
  expect(text).toContain('Start End');
  expect(text).not.toContain('Image');
});

test('real headings before loose text and links keep their level', async ({
  page,
}) => {
  await startLine(page);
  await paste(
    page,
    'Head\nLoose text\nMore\nRead more',
    '<div><h2>Head</h2>Loose text</div><h2>More</h2><a href="https://example.com/">Read more</a>',
  );
  await chooseMoreTool(page, 'Edit Markdown');
  const text = await page.locator('.cm-content:visible').last().innerText();
  expect.soft(text).toContain('## Head');
  expect.soft(text).toContain('Loose text');
  expect.soft(text).toContain('## More');
  expect.soft(text).toContain('[Read more](https://example.com/)');
});

test('a Word bookmark keeps its heading without an empty link', async ({
  page,
}) => {
  await startLine(page);
  await paste(
    page,
    'Heading\nRead this first.',
    '<h1><a name="_Toc9">Heading</a></h1><p>Read <a href=""><strong>this</strong></a> <a href="  ">first</a>.</p>',
  );
  const { body: text } = await saved(page);
  expect.soft(text).toContain('# Heading');
  expect.soft(text).toContain('Read **this** first.');
});

test('neighbouring card links keep separate paragraphs and ordinary links stay inline', async ({
  page,
}) => {
  await startLine(page);
  await paste(
    page,
    'A\none\nB\ntwo\nSee A and B.',
    [
      '<a href="https://example.com/1"><h3>A</h3><p>one</p></a>',
      '<a href="https://example.com/2"><h3>B</h3><p>two</p></a>',
      '<p>See <a href="https://example.com/1">A</a> and <a href="https://example.com/2">B</a>.</p>',
    ].join(''),
  );
  const { body: text } = await saved(page);
  expect(text).toContain(
    '[A\none](https://example.com/1)\n\n[B\ntwo](https://example.com/2)\n\nSee [A](https://example.com/1) and [B](https://example.com/2).',
  );
});

test('Word list levels keep their markers and text', async ({ page }) => {
  await startLine(page);
  const item = (level: number, marker: string, text: string) =>
    `<p class="MsoListParagraph" style="mso-list:l0 level${level} lfo1"><!--[if !supportLists]--><span style="mso-list:Ignore">${marker}<span>&nbsp; </span></span><!--[endif]-->${text}</p>`;
  await paste(
    page,
    '1. Lakes\n· Como\n2. Rivers',
    item(1, '1.', 'Lakes') +
      item(2, '·', '<b>Como</b>') +
      item(1, '2.', 'Rivers'),
  );
  await expect(editor(page).locator('ol ul')).toHaveText('Como');
  const { body } = await saved(page);
  expect(body).toMatch(/1\. Lakes\n\s+[*+-] \*\*Como\*\*\n2\. Rivers/);
});
