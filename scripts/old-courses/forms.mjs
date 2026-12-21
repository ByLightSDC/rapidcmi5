import { admonitions } from './slides.mjs';

/**
 * Slides that are built through the toolbar, the block library and the forms
 * of the old editors. Each step starts on a slide with one line of text and
 * the cursor at the end of it.
 */

const select = async (editor, text) => {
  await editor.rich.getByText(text, { exact: true }).click({ clickCount: 3 });
};

const apply = async (editor, name = 'Apply') => {
  await editor.dialog.getByRole('button', { name, exact: true }).click();
  // A dialog with an upload stays open until the file is stored, which can
  // take several seconds.
  await editor.dialog.waitFor({ state: 'detached', timeout: 15_000 });
  await editor.page.waitForTimeout(300);
};

const type = async (editor, field, text) => {
  await field.click();
  await editor.page.keyboard.press('Control+A');
  await editor.page.keyboard.type(text);
};

/** Picks a content width for the block that was inserted last. */
const width = async (editor, size) => {
  // The oldest release has no such setting for an activity.
  if (!(await editor.button('Block Appearance').isVisible())) return;
  await editor.button('Block Appearance').click();
  await editor.dialog.getByRole('button', { name: size, exact: true }).click();
  await apply(editor);
};

const upload = async (editor, button, files, name = 'insert') => {
  await editor.button(button).click();
  for (const [index, file] of files.entries()) {
    await editor.dialog
      .locator('input[type=file]')
      .nth(index)
      .setInputFiles(`/work/media/${file}`);
  }
  await editor.page.waitForTimeout(500);
  return () => apply(editor, name);
};

const input = (editor, name) => editor.dialog.locator(`input[name="${name}"]`);

/** Inserts a block that needs no dialog, then puts the drawer away. */
const insert = async (editor, group, name) => {
  await editor.insertFromLibrary(group, name);
  await editor.closeDrawers();
};

/**
 * The forms of the activities write to the slide after a delay, which is three
 * seconds in the oldest release. Leaving the slide earlier loses the text.
 */
const formDelay = 3500;

const marks = ['Bold', 'Italic', 'Underline', 'Inline Code Format'];

const moreMarks = ['Strikethrough', 'Superscript', 'Subscript'];

/** Types one line of text for each name below the first line. */
const typeLines = async (editor, names) => {
  for (const name of names) {
    await editor.page.keyboard.press('Enter');
    await editor.page.keyboard.type(`Line for ${name}`);
  }
};

export const forms = {
  async toolbar(editor) {
    await typeLines(editor, [...marks, ...moreMarks]);
    const more = editor.button('More Text Tools...');
    if (await more.isVisible()) await more.click();
    for (const name of [...marks, ...moreMarks]) {
      await select(editor, `Line for ${name}`);
      // Some of these are toggles and some are plain buttons.
      await editor.page.locator(`button[aria-label="${name}"]`).click();
    }
  },

  async language(editor) {
    await typeLines(editor, ['language']);
    const more = editor.button('More Text Tools...');
    if (await more.isVisible()) await more.click();
    await select(editor, 'Line for language');
    await editor.button('Select Language').click();
    await editor.page.getByText('French').first().click();
    await editor.page
      .getByRole('button', { name: 'Apply', exact: true })
      .click();
  },

  async blockTypes(editor) {
    const { page } = editor;
    for (const name of ['Heading 2', 'Heading 4', 'Quote', 'Paragraph']) {
      await page.keyboard.press('Enter');
      await page.keyboard.type(`A ${name} line`);
      await page.getByRole('combobox', { name: 'Block type' }).click();
      await page.getByRole('option', { name, exact: true }).click();
      await editor.rich.getByText(`A ${name} line`).click();
      await page.keyboard.press('End');
    }
    for (const name of ['Bulleted List', 'Numbered List', 'Check List']) {
      await page.keyboard.press('Enter');
      await editor.button(name).click();
      await page.keyboard.type(`${name} item`);
      await page.keyboard.press('Enter');
      await page.keyboard.press('Enter');
    }
    await editor.button('Insert Thematic Break').click();
  },

  async colours(editor) {
    const names = ['Text Color', 'Text Background Color'];
    await typeLines(editor, names);
    for (const name of names) {
      await select(editor, `Line for ${name}`);
      await editor.button(`Select ${name}`).click();
      await editor.page.getByRole('button', { name: 'Pick #ff9302' }).click();
      await editor.page.keyboard.press('Escape');
    }
  },

  async textEffects(editor) {
    const names = ['underline', 'bracket'];
    await typeLines(editor, names);
    for (const name of names) {
      await select(editor, `Line for ${name}`);
      await editor.button('Select Text Fx Color').click();
      await editor.page.locator(`button[value="${name}"]`).click();
      await editor.page
        .getByRole('button', { name: 'Pick border #aa0000' })
        .click();
      await editor.page
        .getByRole('button', { name: 'Apply', exact: true })
        .click();
    }
  },

  async link(editor) {
    await editor.button('Insert Hyperlink').click();
    const box = (name) => editor.dialog.getByRole('textbox', { name });
    await box('Link URL').fill('https://example.com/form?a=1&b=2');
    // The oldest release has one box for the text and none for the tip.
    const text = box(/^(Display Text|Title)$/);
    await text.fill('Link from the form');
    const tip = box('Tooltip Text');
    if (await tip.isVisible()) await tip.fill('A "quoted" tip');
    await apply(editor);
  },

  async code(editor) {
    await editor.button('Insert Code Block').click();
    await editor.rich.locator('.cm-content').last().click();
    await editor.page.keyboard.type('const wings = 2;');
  },

  async table(editor) {
    const { page } = editor;
    await editor.button('Insert Table').click();
    for (const [index, text] of ['Bird', 'Wings', 'Song', 'Wren'].entries()) {
      await editor.rich
        .locator('table [contenteditable=true]')
        .nth(index)
        .click();
      await page.keyboard.type(text);
    }
    const styles = editor.button('Edit Table Styles');
    if (!(await styles.isVisible())) return;
    await styles.click();
    await editor.dialog.getByRole('checkbox').check();
    await editor.dialog.getByRole('spinbutton').nth(0).fill('2');
    await editor.dialog.getByRole('spinbutton').nth(1).fill('4');
    await editor.dialog.getByRole('button', { name: 'M', exact: true }).click();
    await apply(editor);
  },

  async accordion(editor) {
    await editor.button('Insert Accordion').click();
    await editor.button('Edit Sections').click();
    await editor.dialog.getByRole('button', { name: 'Add Section' }).click();
    await editor.dialog.getByRole('textbox').first().fill('Wing & tail');
    await editor.dialog.getByRole('textbox').last().fill('A "new" part');
    await apply(editor);
    await width(editor, 'M');
  },

  async tabs(editor) {
    await editor.button('Insert Tabs').click();
    await editor.button('Edit Tabs Settings').click();
    await editor.dialog.getByRole('button', { name: 'Add Tab' }).click();
    await editor.dialog.getByRole('textbox').first().fill('Day');
    await apply(editor);
    await width(editor, 'L');
  },

  async steps(editor) {
    await editor.button('Insert Steps').click();
    await editor.button('Edit Steps Settings').click();
    await editor.dialog.getByRole('button', { name: 'Add Step' }).click();
    await editor.dialog.getByRole('textbox').first().fill('Look');
    await apply(editor);
    await width(editor, 'S');
  },

  async grid(editor) {
    await editor.button('Insert Layout Grid').click();
    await editor.button('Edit Grid Layout').click();
    await editor.dialog.getByText('Three Columns', { exact: true }).click();
    await apply(editor);
  },

  async layoutBox(editor) {
    await editor.button('Layout Box').click();
    await editor.rich.getByRole('button', { name: 'center' }).click();
  },

  async admonitions(editor) {
    const [last, ...others] = [...admonitions].reverse();
    await editor.insertFromLibrary('Admonitions', last);
    for (const name of others) {
      await editor.toFirstLine();
      await editor.button(name).click();
      await editor.page.waitForTimeout(200);
    }
    await editor.closeDrawers();
  },

  async admonitionOptions(editor) {
    await insert(editor, 'Admonitions', 'note');
    await type(
      editor,
      editor.rich.getByRole('textbox', { name: 'Admonition Title' }),
      'Typed title',
    );
    // The buttons of the oldest release lie partly under the title, so the
    // event goes to the button itself.
    await editor.rich
      .getByRole('button', { name: /^(Edit Settings|configure)$/ })
      .first()
      .dispatchEvent('click');
    // The oldest release shows the choice on the slide, without a name.
    const choice = editor.page
      .getByRole('combobox', { name: 'Collapse' })
      .or(editor.rich.getByRole('combobox').getByText(/^(No )?Collapse/));
    await choice.first().click();
    await editor.page
      .getByText(/^(Collapse )?Start Open$/)
      .last()
      .click();
    await editor.page.keyboard.press('Escape');
    await width(editor, 'S');
  },

  async quotes(editor) {
    await editor.button('Insert Quotes').click();
    await editor.dialog.getByText('Horizontal', { exact: true }).click();
    await editor.dialog
      .locator('input[type=file]')
      .setInputFiles('/work/media/portrait.png');
    await editor.page.waitForTimeout(400);
    await apply(editor);
    const boxes = editor.rich.getByRole('textbox', { name: /Quote 1|Author/ });
    await type(editor, boxes.last(), 'A keeper');
    await type(editor, boxes.first(), 'Watch first, then write.');
  },

  async statements(editor) {
    await editor.button('Insert Statements').click();
    await editor.dialog
      .getByText('Left Aligned & Emphasis', { exact: true })
      .click();
    await apply(editor);
    await type(
      editor,
      editor.rich.getByRole('textbox', { name: 'Statement 1 content' }),
      'Every bird has one good hour.',
    );
  },

  async image(editor) {
    const done = await upload(editor, 'Insert Image', ['pattern.png']);
    await input(editor, 'image-title').fill('A "title"');
    await editor.dialog
      .locator('input[type=url]')
      .fill('https://example.com/image');
    await input(editor, 'image-width').fill('160');
    await done();
  },

  async imageLabels(editor) {
    const done = await upload(editor, 'Insert Image', ['name with spaces.png']);
    await done();
    const picture = editor.rich.locator('img').last();
    // A layer for the labels covers the picture and takes the click.
    const click = async (x, y) => {
      await picture.click({ force: true, position: { x, y } });
      await editor.page.waitForTimeout(400);
    };
    for (const [name, x] of Object.entries({
      'Add Label': 140,
      'Add Text': 40,
    })) {
      await click(90, 20);
      await editor.button(name).click();
      await editor.page.waitForTimeout(400);
      // The button only picks the tool. This click places the label.
      await click(x, 75);
      await editor.page.waitForTimeout(600);
    }
  },

  async video(editor) {
    const done = await upload(editor, 'Insert Video', ['clip.webm']);
    const more = editor.dialog.getByText('Accessibility...');
    if (await more.isVisible()) {
      await more.click();
      await editor.dialog
        .locator('input[type=file][accept=".vtt"]')
        .setInputFiles('/work/media/captions.vtt');
      await editor.page.waitForTimeout(400);
    }
    await editor.dialog.getByRole('checkbox').check();
    await input(editor, 'video-width').fill('160');
    await done();
  },

  async audio(editor) {
    const done = await upload(editor, 'Insert Audio', ['tone.wav']);
    const captions = editor.dialog.locator('input[type=file][accept*=".vtt"]');
    if (await captions.count()) {
      await captions.setInputFiles('/work/media/captions.vtt');
      await editor.page.waitForTimeout(400);
    }
    await done();
  },

  async youtube(editor) {
    await editor.insertFromLibrary('Media', 'insert-youtube');
    await editor.dialog
      .getByRole('textbox')
      .fill('https://www.youtube.com/watch?v=aaaaaaaaaaa');
    await apply(editor, 'Insert');
    await editor.closeDrawers();
  },

  async download(editor) {
    await editor.button('Insert File').click();
    for (const file of ['handout.pdf', 'worksheet.txt']) {
      await editor.page
        .locator('input[type=file][accept="*"]')
        .last()
        .setInputFiles(`/work/media/${file}`);
      await editor.page.waitForTimeout(formDelay);
    }
  },

  async scenario(editor) {
    await insert(editor, 'Activities', 'Scenario');
    // The cards replaced a checkbox that asks for a class.
    const card = editor.button('Select Class Deployment');
    if (await card.isVisible()) await card.click();
    await editor.field('name').fill('Invented class scenario');
    await editor.field('uuid').fill('00000000-0000-4000-8000-000000000004');
    await editor.page.waitForTimeout(formDelay);
  },

  async teamExercise(editor) {
    await editor.insertFromLibrary('Activities', 'Scenario');
    const card = editor.button('Select Team Exercise');
    await card.or(editor.field('name')).first().waitFor();
    if (await card.isVisible()) {
      await editor.closeDrawers();
      await card.click();
    } else {
      // The oldest release has a block of its own for this.
      await editor.button('Undo').click();
      await editor.button('Team Exercise').click();
      await editor.closeDrawers();
    }
    await editor.field('name').fill('Invented team exercise');
    await editor.field('uuid').fill('00000000-0000-4000-8000-000000000005');
    await editor.page.waitForTimeout(formDelay);
  },

  async quiz(editor) {
    await insert(editor, 'Activities', 'Quiz');
    // The width comes first, because the old editors put the quiz back to its
    // defaults when the width changes after the form was filled in.
    await width(editor, 'L');
    await editor.field('cmi5QuizId').fill('form-quiz');
    await editor.field('passingScore').fill('70');
    await editor.field('title').fill('Quiz from the form');
    await editor.choose('moveOnCriteria', 'Passed');
    const kinds = [
      'Free Response',
      'Number',
      'Multiple Choice',
      'Select All',
      'True False',
      'Matching',
    ];
    for (const [index, kind] of kinds.entries()) {
      const at = `questions[${index}]`;
      const rows = async (name, fields) => {
        for (const [row, values] of fields.entries()) {
          await editor.rich
            .getByRole('button', { name: 'Add', exact: true })
            .last()
            .click();
          for (const [key, value] of Object.entries(values)) {
            const field = editor.field(
              `${at}.typeAttributes.${name}[${row}].${key}`,
            );
            await (value === true
              ? field.locator('input').check()
              : field.fill(value));
          }
        }
      };
      await editor.rich
        .getByRole('button', { name: 'Add', exact: true })
        .first()
        .click();
      if (kind !== 'Free Response') await editor.choose(`${at}.type`, kind);
      await editor.field(`${at}.question`).fill(`A ${kind} question?`);
      if (index < 2) {
        await editor
          .field(`${at}.typeAttributes.correctAnswer`)
          .fill(index ? '2' : 'Wren');
      }
      if (index === 2 || index === 3) {
        await editor
          .field(`${at}.typeAttributes.shuffleAnswers`)
          .locator('input')
          .check();
        await rows('options', [
          { text: 'Rook', correct: true },
          { text: 'Bat' },
        ]);
      }
      if (index === 5) {
        await rows('matching', [
          { option: 'Owl', response: 'Night' },
          { option: 'Hawk', response: 'Day' },
        ]);
      }
    }
    await editor.page.waitForTimeout(formDelay);
  },

  async captureTheFlag(editor) {
    await insert(editor, 'Activities', 'Capture The Flag');
    await editor.rich.getByRole('button', { name: 'Add', exact: true }).click();
    await editor.field('questions[0].question').fill('What is the flag?');
    await editor
      .field('questions[0].typeAttributes.correctAnswer')
      .fill('FLAG{feather}');
    await editor.page.waitForTimeout(formDelay);
  },

  async codeRunner(editor) {
    await insert(editor, 'Activities', 'Code Runner');
    await editor.field('title').fill('Count wings');
    await editor.field('description').fill('Write `wings(n)`.');
    await editor.page.waitForTimeout(formDelay);
  },

  async mermaid(editor) {
    await insert(editor, 'Media', 'insert-mermaid-diagram');
  },

  async animation(editor) {
    const { page } = editor;
    await select(editor, 'Start here.');
    await editor.button('Animation Library').click();
    await editor.button('Add Animation').click();
    const pick = async (current, option) => {
      await page
        .getByRole('combobox')
        .getByText(current, { exact: true })
        .last()
        .click();
      // Animations of earlier slides may be listed too, and the open list
      // comes last in the page.
      await page.getByText(option, { exact: true }).last().click();
    };
    await pick('none', 'flyOut');
    await pick('onSlideOpen', 'afterDelay');
    await page.getByRole('spinbutton', { name: 'Delay (s)' }).fill('1.5');
    await editor.closeDrawers();
  },
};

/**
 * Text that must be in the stored slide after each form. A form that did not
 * reach the file would otherwise go unnoticed.
 */
export const formResults = {
  toolbar: ['**Line for Bold**', '~~Line for Strikethrough~~', '<sub>'],
  blockTypes: ['#### A Heading 4 line', '> A Quote line', '* [ ] Check', '***'],
  colours: ['color: #ff9302', 'background-color: #ff9302'],
  language: ['<span lang="fr">'],
  textEffects: ['type="underline" color="#aa0000"', 'type="bracket"'],
  link: ['[Link from the form](https://example.com/form'],
  code: ['const wings = 2;'],
  mermaid: ['```mermaid'],
  table: ['Bird</th>', 'Wren</td>'],
  accordion: ['title="Wing & tail"', 'New Accordion Content'],
  tabs: ['title="Day"', 'New Tab Content'],
  steps: ['title="Look"', 'New Step Content'],
  grid: ['::::gridContainer', ':::grid'],
  layoutBox: ['justifyContent="center"'],
  admonitions: admonitions.map((name) => `:::${name}{`),
  admonitionOptions: ['collapse="open"', 'title="Typed title'],
  quotes: ['preset="3"', 'author="A keeper', 'Watch first, then write.'],
  statements: ['preset="4"', 'Every bird has one good hour.'],
  image: ['width="160"', 'A &quot;title&quot;', 'https://example.com/image'],
  imageLabels: [':::imageLabel', ':::imageText'],
  video: ['width="160"', 'autoplay="true"'],
  audio: ['<audio src="./Assets/Audio/tone.wav"'],
  youtube: ['::youtube{#aaaaaaaaaaa}'],
  download: ['handout.pdf', 'worksheet.txt'],
  scenario: ['Invented class scenario', '-000000000004'],
  teamExercise: [':::consoles', 'Invented team exercise', '-000000000005'],
  quiz: ['form-quiz', 'selectAll', '"Hawk"', '"shuffleAnswers": true'],
  captureTheFlag: ['FLAG{feather}'],
  codeRunner: ['Count wings', 'Write `wings(n)`.'],
  animation: ['exitEffect: flyOut', 'delay: 1.5', ':::anim{#anim_'],
};

/**
 * The options that each form step really chooses. Every other option of a
 * form is left at its default, and only typed slides hold the other values.
 */
export const formOptions = {
  toolbar:
    'bold, italic, underline, inline code, strikethrough, superscript, subscript',
  language: 'one span in French',
  blockTypes:
    'heading 2 and 4, quote, paragraph, three list kinds, thematic break',
  colours: 'one text colour and one background colour',
  textEffects: 'two of the effects (underline, bracket) with one border colour',
  link: 'address with a query, display text, and a tip where the release has one',
  code: 'one block in the default language',
  mermaid: 'the default diagram',
  table:
    'four cells; where the release has table styles: stripes, two spacing values and width M',
  accordion: 'one added section, renamed, width M',
  tabs: 'one added tab, renamed, width L',
  steps: 'one added step, renamed, width S',
  grid: 'three columns only',
  layoutBox: 'centre alignment only',
  admonitions: 'all twelve types with default settings',
  admonitionOptions: 'a typed title, start open and width S on one note',
  quotes:
    'layout Horizontal (preset 3) with an avatar, one author and one quote',
  statements: 'layout Left Aligned & Emphasis (preset 4) with one statement',
  image: 'title, link address and width',
  imageLabels:
    'one label and one text, where the release also adds a second label',
  video: 'autoplay and width, and captions where the release can attach them',
  audio: 'one file, and captions where the release can attach them',
  youtube: 'one address',
  download: 'two files',
  scenario:
    'class deployment where the release has the cards, a name and an id',
  teamExercise: 'a name and an id',
  quiz: 'id, pass mark, title, move on passed, width L, one question of each of six types',
  captureTheFlag: 'one question with its flag',
  codeRunner: 'title and description',
  animation: 'one animation: exit flyOut, trigger afterDelay, delay 1.5',
};
