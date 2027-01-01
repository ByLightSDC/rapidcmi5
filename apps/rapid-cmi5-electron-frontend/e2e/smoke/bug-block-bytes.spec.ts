import { lessonPreview, chooseMoreTool, slideNavigation } from '../screens';
import { moveToEnd, openCourse, openSlide } from './support/slides';
import { slideText } from './support/replaceText';
import {
  Browser,
  expect,
  failOnPageError,
  Locator,
  Page,
  test,
  TestInfo,
} from './support/test';
import {
  createFirstCourse,
  openProject,
  readProjectFile,
  saveFiles,
} from './support/project';

type Slide = {
  text: string;
  /** The text that the author edits, which is Intro when nothing is named. */
  edit?: string;
  /** What the author does before the edit. */
  before?: (page: Page) => Promise<void>;
  /**
   * Shows that the editor has finished with a slide whose text it might not
   * offer for an edit.
   */
  settled?: (page: Page) => Locator;
  /** The author opens the slide and leaves it as it is. */
  isOnlyOpened?: boolean;
};

const intro = 'Intro';
const added = ' again';

const around = (block: string) => `${intro}\n\n${block}\n\nOutro`;
const tip = (...blocks: string[]) =>
  `:::tip{title="Tides"}\n${blocks.join('\n\n')}\n:::`;
const windowsLines = (text: string) => text.replace(/\n/g, '\r\n');

const note = '<!-- Check the times. -->';
const inside = `Inside\n\n${note}`;
const list = '* one\n* two';
const code = '```js\nlet a = 1;\n```';
// The editor drops this line break only when it writes the tip again.
const brokenLine = 'Low water\\\nat noon';
const table = '| Bay   | Depth |\n| ----- | :---: |\n| North |   4   |';
const quiz = [
  ':::quiz',
  '```json',
  JSON.stringify({
    title: 'Lake quiz',
    cmi5QuizId: 'lake',
    passingScore: 80,
    completionRequired: 'passed',
    moveOnCriteria: 'completed-and-passed',
    questions: [
      {
        question: 'Which lake is in Italy?',
        type: 'freeResponse',
        cmi5QuestionId: 'q1',
        typeAttributes: { correctAnswer: 'Como', grading: 'exact' },
      },
    ],
  }),
  '```',
  ':::',
];
// The lines of this block end differently from the rest of its slide.
const unknownBlock = ':::mystery\nKeep me.\n:::';

// Except for the one thing that its case is about, each slide is written as
// the editor writes it, so that nothing else in it can change.
const slides = {
  ownSpelling: {
    text: around(
      [
        '## Harbour',
        'A *calm* and **wide** bay.',
        list,
        tip(brokenLine, 'Inside'),
        code,
      ].join('\n\n'),
    ),
  },
  mediaInTip: { text: around(tip('<audio src="clip.mp3" />')) },
  sourceVisit: { text: around(list), before: visitSource },
  unreadable: {
    text: around('::mystery{place="bay"}'),
    settled: (page) => paragraph(page, intro).or(refusal(page)),
  },
  unreadableInTip: {
    text: windowsLines(
      around('::::tip\nInside\n\nUNKNOWN\n::::\n\n:::tip\nHigh water\n:::'),
    ).replace('UNKNOWN', unknownBlock),
    edit: 'Inside',
    // The editor reads the tips in order, so the first one is done by then.
    settled: (page) => paragraph(page, 'High water'),
  },
  spelling: { text: around('A _calm_ bay.') },
  // The editor would write blank lines between the parts of these blocks.
  closeTabs: {
    text: around(
      '::::tabs\n:::tabContent{title="Bay"}\n_Calm_\n:::\n:::tabContent{title="Sea"}\nWide\n:::\n::::',
    ),
  },
  closeAccordion: {
    text: around(
      '::::accordion\n:::accordionContent{title="Bay"}\n_Calm_\n:::\n:::accordionContent{title="Sea"}\nWide\n:::\n::::',
    ),
  },
  closeColumns: {
    text: around(
      '::::gridContainer\n:::grid\n_Calm_\n:::\n:::grid\nWide\n:::\n::::',
    ),
  },
  closeSteps: {
    text: around(
      '::::steps\n:::stepContent{title="Look"}\n_Calm_\n:::\n:::stepContent{title="Go"}\nWide\n:::\n::::',
    ),
  },
  closeLayout: {
    text: around(
      '::::layout{justifyContent="center" alignItems="center"}\n\n_Calm_\n:::tip\nWide\n:::\n::::',
    ),
  },
  closeTip: {
    text: around(':::tip{title="Tides"}\n\n_Calm_ snake_case\n\n:::'),
  },
  equalTips: {
    text: around(
      ':::tip{title="Tides"}\n\n_Calm_\n\n:::\n\n:::tip{title="Tides"}\n*Calm*\n:::',
    ),
  },
  plainBrackets: { text: around(tip('Low water [^1] at noon')) },
  closeQuiz: { text: around([quiz[0], '', ...quiz.slice(1)].join('\n')) },
  comment: { text: around(note) },
  commentEnds: { text: `${note}\n\nIntro\n\nOutro\n\n<!-- Last -->` },
  commentLine: { text: around(`Before ${note} after`) },
  commentList: { text: around(`* one ${note} two`) },
  commentQuote: { text: around(`> one ${note} two`) },
  commentTip: { text: around(tip(inside)), edit: 'Inside' },
  commentTab: {
    text: around(`::::tabs\n:::tabContent{title="Bay"}\n${inside}\n:::\n::::`),
    edit: 'Inside',
  },
  commentStep: {
    text: around(
      `::::steps\n:::stepContent{title="Look"}\n${inside}\n:::\n::::`,
    ),
    edit: 'Inside',
  },
  commentColumn: {
    text: around(
      `::::gridContainer\n:::grid\n${inside}\n:::\n\n:::grid\nCell 2\n:::\n::::`,
    ),
    edit: 'Inside',
  },
  commentLayout: {
    text: around(
      `:::layout{justifyContent="center" alignItems="center"}\n${inside}\n:::`,
    ),
    edit: 'Inside',
  },
  commentTable: { text: around(`| Bay |\n| --- |\n| North ${note} here |`) },
  commentOpen: {
    text: around('<!-- unfinished'),
    settled: (page) =>
      paragraph(page, intro).or(page.getByText(/^Error parsing markdown/)),
  },
  emptyHeading: { text: around('#') },
  emptyHeadingAfterHeading: {
    text: '# Inside\n\n##\n\nOutro',
    edit: 'Inside',
  },
  indentedQuiz: { text: around(quiz.map((line) => `    ${line}`).join('\n')) },
  gap: { text: `${intro}\n\n\n\nOutro` },
  end: { text: `${intro}\n\nOutro\n` },
  footnote: { text: around('See the note.[^1]\n\n[^1]: From the pilot.') },
  media: { text: around('<audio src="clip.mp3" controls="true"></audio>') },
  codeInTip: { text: around(tip(brokenLine, code)) },
  tableInTip: { text: around(tip(table)) },
  visitedTip: { text: around(tip(brokenLine, 'Inside')), before: visitBody },
  visitedTab: {
    text: around(
      `::::tabs\n:::tabContent{title="Visit"}\n${brokenLine}\n\nInside\n:::\n::::`,
    ),
    before: visitBody,
  },
  openedTip: {
    text: around(tip(brokenLine, table, 'Inside')),
    isOnlyOpened: true,
    settled: (page) => paragraph(page, 'North'),
  },
  windowsLines: { text: windowsLines(around(list)) },
  windowsLinesSourceVisit: {
    text: windowsLines(around(list)),
    before: visitSource,
  },
  byteOrderMark: { text: `\ufeff${intro}\n\nOutro` },
  animation: {
    text: [
      '---',
      'animations:',
      '  - id: anim_1',
      '    order: 1',
      '    targetNodeKey: "12"',
      '    directiveId: anim_a',
      '    trigger: onSlideOpen',
      '    duration: 1',
      '    delay: 0',
      '    enabled: true',
      '    entranceEffect: fadeIn',
      '---',
      '',
      around(':::anim{#anim_a}\nMorning visit\n:::'),
    ].join('\n'),
  },
} satisfies Record<string, Slide>;
type Name = keyof typeof slides;

// Each slide ends in its own name, so that no two files are equal. Git stores
// equal files as one object, and a save that stages them together might write
// that object twice at the same time.
const outro = (name: string) => `Outro of ${name}`;
const named = (name: string, text: string) =>
  text.replace('Outro', outro(name));

const entries: [string, Slide][] = Object.entries(slides);
const slideFile = (index: number) => `slide-${index + 1}.md`;

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true });
}

function editor(page: Page) {
  return page.getByRole('textbox', { name: 'editable markdown' }).first();
}

function paragraph(page: Page, text: string) {
  return editor(page).getByText(text, { exact: true });
}

function refusal(page: Page) {
  return page.getByText(/^Parsing of the following markdown structure failed/);
}

/** Opens the source view and returns to rich text without a change. */
async function visitSource(page: Page) {
  await chooseMoreTool(page, 'Edit Markdown');
  await expect(page.locator('.cm-content').first()).toBeVisible();
  await button(page, 'Back to editor').click();
}

/** Puts the caret in the body of the block without a change. */
async function visitBody(page: Page) {
  const line = paragraph(page, 'Inside');
  await line.click();
  await expect
    .poll(() =>
      line.evaluate((node) =>
        node.contains(getSelection()?.anchorNode ?? null),
      ),
    )
    .toBe(true);
}

// Opens a page with the project's browser options for the capture that the
// cases share.
async function newPage(browser: Browser, testInfo: TestInfo) {
  const { baseURL, viewport } = testInfo.project.use;
  const page = await browser.newPage({ baseURL, viewport });
  failOnPageError(page.context());
  return page;
}

function writeLessonFiles(page: Page, files: [string, string][]) {
  return page.evaluate(async (files) => {
    let folder = await navigator.storage.getDirectory();
    for (const name of ['local-project', 'first', 'introduction']) {
      folder = await folder.getDirectoryHandle(name);
    }
    for (const [name, text] of files) {
      const file = await folder.getFileHandle(name, { create: true });
      const writer = await file.createWritable();
      await writer.write(text);
      await writer.close();
    }
  }, files);
}

// Lists the slides in the course file, as another tool would.
function writeCourseFile(page: Page, text: string) {
  return page.evaluate(async (text) => {
    let folder = await navigator.storage.getDirectory();
    for (const name of ['local-project', 'first']) {
      folder = await folder.getDirectoryHandle(name);
    }
    const file = await folder.getFileHandle('RC5.yaml');
    const writer = await file.createWritable();
    await writer.write(text);
    await writer.close();
  }, text);
}

// Reads the exact text of a slide, with the byte order mark that a plain
// read leaves out.
function readSlide(page: Page, name: string) {
  return page.evaluate(async (name) => {
    let folder = await navigator.storage.getDirectory();
    for (const part of ['local-project', 'first', 'introduction']) {
      folder = await folder.getDirectoryHandle(part);
    }
    const file = await (await folder.getFileHandle(name)).getFile();
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
      await file.arrayBuffer(),
    );
  }, name);
}

/** Makes a course whose only lesson has all the slides, and opens it. */
async function openSlides(page: Page) {
  await createFirstCourse(page);
  const course = await readProjectFile(page, 'first/RC5.yaml');
  const listed = (index: number) =>
    `          - slideTitle: Slide ${index + 1}\n` +
    `            filepath: first/introduction/${slideFile(index)}\n`;
  if (!course?.includes(listed(0))) {
    throw new Error('The course file does not list its first slide.');
  }
  const all = entries.map((_, index) => listed(index)).join('');
  await writeCourseFile(page, course.replace(listed(0), all));
  await writeLessonFiles(
    page,
    entries.map(([name, { text }], index) => [
      slideFile(index),
      named(name, text),
    ]),
  );
  await openProject(page);
  await expect(button(page, 'Save Files')).toBeVisible({ timeout: 30_000 });
}

/**
 * Adds a word on each slide, after what its author does first, and gives the
 * slides whose text the editor does not offer for an edit.
 */
async function editSlides(page: Page) {
  const closed = new Set<string>();
  for (const [index, [name, slide]] of entries.entries()) {
    const { edit = intro, before, settled, isOnlyOpened } = slide;
    await page
      .getByTestId('course-tree')
      .getByText(`Slide ${index + 1}`, { exact: true })
      .click();
    await expect(
      slideNavigation(page, index + 1, entries.length),
    ).toBeVisible();
    const target = paragraph(page, edit);
    if (settled) {
      await expect(settled(page)).toBeVisible();
      if (isOnlyOpened) continue;
      if (!(await target.isVisible())) {
        closed.add(name);
        continue;
      }
    }
    await expect(target).toBeVisible();
    await before?.(page);
    await target.click();
    await page.keyboard.press('End');
    await page.keyboard.type(added);
    await expect(paragraph(page, edit + added)).toBeVisible();
  }
  return closed;
}

async function save(page: Page) {
  const dialog = await saveFiles(page);
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await expect(button(page, 'Save Files')).toBeDisabled();
}

const original = (name: Name) => named(name, slides[name].text);

/** The slide with only the edit of the author in it. */
const edited = (name: Name) => {
  const { edit = intro }: Slide = slides[name];
  return original(name).replace(edit, edit + added);
};

test.describe('a slide with one edited paragraph', () => {
  let page: Page;
  const saved: Record<string, string> = {};
  let closed: Set<string>;

  // Every action and read of these cases happens here, so a failed capture
  // fails the cases instead of counting as their expected failure.
  test.beforeAll(async ({ browser }, testInfo) => {
    page = await newPage(browser, testInfo);
    await openSlides(page);
    closed = await editSlides(page);
    await save(page);
    for (const [index, [name, slide]] of entries.entries()) {
      const { edit = intro, isOnlyOpened } = slide;
      saved[name] = await readSlide(page, slideFile(index));
      expect(saved[name], name).toContain(outro(name));
      if (!closed.has(name) && !isOnlyOpened) {
        expect(saved[name], name).toContain(edit + added);
      }
    }
  });

  test.afterAll(async () => {
    await page?.context().close();
  });

  test('keeps blocks in the spelling of the editor', () => {
    expect(saved.ownSpelling).toBe(edited('ownSpelling'));
  });

  test('keeps media in a tip that nobody opens', () => {
    expect(saved.mediaInTip).toBe(edited('mediaInTip'));
  });

  test('keeps its text after a visit to the source view', () => {
    expect(saved.sourceVisit).toBe(edited('sourceVisit'));
  });

  test('takes the edit beside a block the editor cannot read', () => {
    // The author cannot edit any text of the slide in rich text.
    test.fail(true, 'One unreadable block keeps the whole slide closed.');
    expect([...closed]).not.toContain('unreadable');
  });

  test('keeps a block the editor cannot read', () => {
    expect(saved.unreadable).toBe(
      closed.has('unreadable') ? original('unreadable') : edited('unreadable'),
    );
  });

  test('takes an edit in a tip that holds a block the editor cannot read', () => {
    // The author sees an empty tip and cannot edit any of its text.
    test.fail(true, 'One unreadable block keeps the whole tip closed.');
    expect([...closed]).not.toContain('unreadableInTip');
  });

  test('keeps a block in a tip the editor cannot read', () => {
    // An edited tip may get another spelling, but not the block inside it.
    expect(saved.unreadableInTip).toContain(unknownBlock);
  });

  test('keeps the spelling of an untouched paragraph', () => {
    // The author finds changes in paragraphs that nobody edited.
    test.fail(true, 'An untouched paragraph is written in another spelling.');
    expect(saved.spelling).toBe(edited('spelling'));
  });

  for (const name of [
    'closeTabs',
    'closeAccordion',
    'closeColumns',
    'closeSteps',
    'closeLayout',
    'closeTip',
    'closeQuiz',
  ] as const) {
    test(`keeps the spelling of the untouched block in ${name}`, () => {
      expect(saved[name]).toBe(edited(name));
    });
  }

  test('gives two equal blocks one spelling when theirs differ', () => {
    expect(saved.equalTips).toBe(
      edited('equalTips').replace('\n\n_Calm_\n\n', '\n*Calm*\n'),
    );
  });

  test('writes brackets in a tip so that they stay text', () => {
    expect(saved.plainBrackets).toBe(
      edited('plainBrackets').replace('[^1]', '\\[^1]'),
    );
  });

  test('keeps a comment between two paragraphs', () => {
    expect(saved.comment).toBe(edited('comment'));
  });

  for (const name of [
    'commentEnds',
    'commentLine',
    'commentList',
    'commentQuote',
    'commentTip',
    'commentTab',
    'commentStep',
    'commentLayout',
    'commentColumn',
  ] as const) {
    test(`keeps the comment in ${name}`, () => {
      expect(saved[name]).toBe(edited(name));
    });
  }

  test('keeps the comment in a table cell written as HTML', () => {
    expect(saved.commentTable).toContain(`North ${note} here`);
  });

  test('leaves an unfinished comment in Markdown', () => {
    expect(closed.has('commentOpen')).toBe(true);
    expect(saved.commentOpen).toBe(original('commentOpen'));
  });

  test('keeps an empty heading', () => {
    expect(saved.emptyHeading).toBe(edited('emptyHeading'));
  });

  test('keeps an empty heading below an edited heading', () => {
    expect(saved.emptyHeadingAfterHeading).toBe(
      edited('emptyHeadingAfterHeading'),
    );
  });

  test('keeps the indentation of a quiz', () => {
    // The author finds every line of an untouched quiz changed.
    test.fail(true, 'The indentation of the quiz is dropped.');
    expect(saved.indentedQuiz).toBe(edited('indentedQuiz'));
  });

  test('keeps the blank lines between two paragraphs', () => {
    // The author finds the spacing of the source changed.
    test.fail(true, 'Several blank lines become one.');
    expect(saved.gap).toBe(edited('gap'));
  });

  test('keeps the line end at the end of the file', () => {
    // The author finds the last line of each edited slide changed.
    test.fail(true, 'The final line end is dropped.');
    expect(saved.end).toBe(edited('end'));
  });

  test('keeps a footnote in its place', () => {
    // The author finds the note away from the text it belongs to.
    test.fail(true, 'The footnote moves to the end of the slide.');
    expect(saved.footnote).toBe(edited('footnote'));
  });

  test('keeps untouched media without an ID as it is', () => {
    // The author finds a new random ID on media that nobody edited.
    test.fail(true, 'Untouched media gets an ID.');
    expect(saved.media).toBe(edited('media'));
  });

  test('keeps an untouched tip that holds a code block', () => {
    // The author loses a line break in a tip that nobody opened.
    expect(saved.codeInTip).toBe(edited('codeInTip'));
  });

  test('keeps an untouched tip that holds a table', () => {
    // The author loses the alignment of a column that nobody edited.
    test.fail(true, 'The table writes the untouched tip again.');
    expect(saved.tableInTip).toBe(edited('tableInTip'));
  });

  test('keeps a tip that is entered and left without a change', () => {
    // The author loses a line break by a click into the tip.
    expect(saved.visitedTip).toBe(edited('visitedTip'));
  });

  test('keeps a tab that is entered and left without a change', () => {
    expect(saved.visitedTab).toBe(edited('visitedTab'));
  });

  test('keeps a slide that the author only opens', () => {
    expect(saved.openedTip).toBe(original('openedTip'));
  });

  test('keeps Windows line ends', () => {
    // The author finds every line of the slide changed.
    test.fail(true, 'Windows line ends are replaced.');
    expect(saved.windowsLines).toBe(edited('windowsLines'));
  });

  test('keeps Windows line ends after a visit to the source view', () => {
    // The author finds every line of the slide changed after a look at its source.
    test.fail(true, 'Windows line ends are replaced after the visit.');
    expect(saved.windowsLinesSourceVisit).toBe(
      edited('windowsLinesSourceVisit'),
    );
  });

  test('keeps a byte order mark', () => {
    // The author finds the start of the file changed.
    test.fail(true, 'The byte order mark is dropped.');
    expect(saved.byteOrderMark).toBe(edited('byteOrderMark'));
  });

  test('keeps the animations that nobody changed', () => {
    // The author finds a new target key in an animation that nobody edited.
    test.fail(true, 'An untouched animation gets another target key.');
    expect(saved.animation).toBe(edited('animation'));
  });
});

test('copies, cuts and deletes a comment on its own slide', async ({
  page,
}) => {
  await openCourse(page, ['First', note, 'Last']);
  await openSlide(page, 2);
  const marker = editor(page).getByRole('note', {
    name: 'Comment Check the times.',
  });
  await expect(marker).toBeVisible();
  await marker.click();
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Delete');
  await expect(marker).toHaveCount(0);
  await page.keyboard.press('Control+v');
  await expect(marker).toBeVisible();
  await marker.click();
  await page.keyboard.press('Control+x');
  await expect(marker).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(marker).toBeVisible();
  await page.keyboard.press('Control+y');
  await expect(marker).toHaveCount(0);
  await page.keyboard.press('Control+v');
  await expect(marker).toBeVisible();
  await expect.poll(() => slideText(page)).toBe(note);
});

test('shows the words of a comment only in rich text', async ({ page }) => {
  const text = [
    '## Morning <!-- Check the heading. -->',
    'Intro',
    '<!-- <b id="times">Check the times.</b> -->',
    '##',
    '### Afternoon',
    'Outro',
  ].join('\n\n');
  await openCourse(page, ['First', text, 'Last']);
  await openSlide(page, 2);
  const marker = editor(page).getByRole('note');
  await expect(marker).toHaveText([
    'Check the heading.',
    '<b id="times">Check the times.</b>',
  ]);
  await paragraph(page, 'Intro').click();
  await moveToEnd(editor(page));
  await page.keyboard.press('Delete');
  await expect(marker).toHaveCount(1);
  await page.keyboard.press('Control+z');
  await expect(marker).toHaveCount(2);
  await expect(page.locator('#times')).toHaveCount(0);
  await button(page, 'Preview').click();
  const reading = lessonPreview(page);
  await expect(reading.getByText('Outro')).toBeVisible();
  await expect(reading.getByRole('note')).toHaveCount(0);
  await expect(reading.getByRole('main').locator('h2')).toHaveCount(1);
  await button(page, 'On this page').click();
  const toc = reading.getByRole('navigation', { name: 'Table of Contents' });
  await expect(toc.getByRole('link')).toHaveText(['Morning', 'Afternoon']);
  await expect(reading.getByText(/Check the (times|heading)/)).toHaveCount(0);
  await expect(reading.locator('#times')).toHaveCount(0);
  await button(page, 'Back to editor').click();
  await expect(marker).toHaveCount(2);
  expect(await slideText(page)).toBe(text);
});

test('keeps comments before tabs, columns and quizzes in Markdown and previews their contents', async ({
  page,
}) => {
  const text = [
    `::::tabs\n${note}\n\n:::tabContent{title="Bay"}\nFirst tab\n:::\n::::`,
    `::::gridContainer\n:::grid\nNorth\n:::\n\n${note}\n\n:::grid\nSouth\n:::\n::::`,
    [quiz[0], note, '', ...quiz.slice(1)].join('\n'),
  ].join('\n\n');
  await openCourse(page, ['First', text, 'Last']);
  await openSlide(page, 2);
  const warning = page
    .getByRole('alert')
    .filter({ hasText: /cannot keep a comment/ });
  await expect(warning).toBeVisible();
  await expect.poll(() => slideText(page)).toBe(text);
  await button(page, 'Preview').click();
  await expect(
    lessonPreview(page).getByText('First tab', { exact: true }),
  ).toBeVisible();
  await expect(
    lessonPreview(page).getByText('North', { exact: true }),
  ).toBeVisible();
  await expect(
    lessonPreview(page).getByText('South', { exact: true }),
  ).toBeVisible();
  await expect(
    lessonPreview(page).getByText('Which lake is in Italy?', { exact: false }),
  ).toBeVisible();
  await expect(lessonPreview(page).getByText(/Check the times/)).toHaveCount(0);
  await button(page, 'Back to editor').click();
  await expect(warning).toBeVisible();
  await expect.poll(() => slideText(page)).toBe(text);
});

for (const [name, block] of [
  ['tip', tip('Inside')],
  ['tab', '::::tabs\n:::tabContent{title="Bay"}\nInside\n:::\n::::'],
  ['cell', '| Bay |\n| --- |\n| Inside |'],
]) {
  test(`pastes a comment from the slide into a ${name}`, async ({ page }) => {
    const text = around(`${note}\n\n${block}`);
    await openCourse(page, ['First', text, 'Last']);
    await openSlide(page, 2);
    const markers = editor(page).getByRole('note', {
      name: 'Comment Check the times.',
    });
    await markers.click();
    await page.keyboard.press('Control+c');
    await paragraph(page, 'Inside').click();
    if (name === 'cell') {
      await moveToEnd(editor(page).locator('td [contenteditable=true]'));
    }
    await page.keyboard.press('Control+v');
    await expect(markers).toHaveCount(2);
    await paragraph(page, 'Outro').click();
    const saved = await slideText(page);
    expect(saved?.split(note)).toHaveLength(3);
    if (name === 'cell') expect(saved).toContain(`<td>Inside${note}</td>`);
    await visitSource(page);
    await expect(markers).toHaveCount(2);
    expect(await slideText(page)).toBe(saved);
  });
}

for (const [name, slide, warning] of [
  [
    'cell',
    '<!-- Check\nthe times. -->\n\n| Bay |\n| --- |\n| Inside |',
    'A comment in a table cell must fit on one line.',
  ],
  [
    'tip',
    `<!-- Check\n:::\nthe times. -->\n\n${tip('Inside')}`,
    'Rich text cannot paste this comment here.',
  ],
]) {
  test(`refuses a multiline comment pasted into a ${name} when unsafe`, async ({
    page,
  }) => {
    const text = around(slide);
    await openCourse(page, ['First', text, 'Last']);
    await openSlide(page, 2);
    await editor(page).getByRole('note').click();
    await page.keyboard.press('Control+c');
    await paragraph(page, 'Inside').click();
    await page.keyboard.press('End');
    await page.keyboard.press('Control+v');
    await expect(page.getByText(warning)).toBeVisible();
    await paragraph(page, 'Outro').click();
    expect(await slideText(page)).toBe(text);
  });
}
