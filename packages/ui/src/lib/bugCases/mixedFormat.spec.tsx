import type { TextFormatType } from 'lexical';
import {
  EDITABLE,
  edit,
  editor,
  getLexicalEditor,
  setUpEditor,
  withSlide,
} from './editorHarness.spec.helper';

setUpEditor({
  plugins: ['math', 'directives', 'footnote', 'quote', 'thematicBreak'],
  allowedConsoleErrors: [],
});

const RED = '#d32f2f';
const GREEN = '#2e7d32';
const color = (value: string, content: string) =>
  `<span style="color: ${value};">${content}</span>`;

interface Formatting {
  text: string;
  format?: TextFormatType;
  color?: string;
}

/** Selects the text and formats it with the same calls as the toolbar. */
const applyFormatting = (
  element: Element | null,
  { text, format, color }: Formatting,
) =>
  edit(element, () => {
    const node = editor
      .$getRoot()
      .getAllTextNodes()
      .find((candidate) => candidate.getTextContent().includes(text));
    if (!node) throw new Error(`The slide does not show ${text}`);
    const start = node.getTextContent().indexOf(text);
    const selection = node.select(start, start + text.length);
    if (format) {
      getLexicalEditor(element).dispatchCommand(
        editor.FORMAT_TEXT_COMMAND,
        format,
      );
    }
    if (color) editor.$patchStyleText(selection, { color });
  });

/** Returns each piece of the first paragraph with its formats and its style. */
const getPieces = (element: Element | null) =>
  getLexicalEditor(element).read(() => {
    const paragraph = editor.$getRoot().getFirstChild();
    if (!editor.$isElementNode(paragraph)) {
      throw new Error('The slide has no first paragraph');
    }
    const formats = ['bold', 'strikethrough', 'subscript'] as const;
    return paragraph
      .getAllTextNodes()
      .map((node) => [
        node.getTextContent(),
        formats.filter((format) => node.hasFormat(format)).join(' '),
        node.getStyle(),
      ]);
  });

const createSlide = (paragraph: string, lastText = 'Other') =>
  `${paragraph}\n\n${lastText}`;

/** Formats the first paragraph, edits the last one and saves the slide. */
const formatAndSave = (markdown: string, formatting: Formatting[] = []) =>
  withSlide(markdown, async ({ container, getMarkdown }) => {
    const element = container.querySelector(EDITABLE);
    for (const step of formatting) await applyFormatting(element, step);
    const pieces = getPieces(element);
    await edit(element, () => {
      // A click in another paragraph starts without the formats of the last word.
      editor.$setSelection(null);
      editor.$getRoot().selectEnd().insertText('!');
    });
    return { pieces, saved: getMarkdown() };
  });

/** Saves the slide, then reopens it and saves it again. */
async function saveTwice(paragraph: string, formatting?: Formatting[]) {
  const first = await formatAndSave(createSlide(paragraph), formatting);
  const second = await formatAndSave(first.saved);
  return { first: first.saved, second: second.saved };
}

/** Removes the tags and the marks of Markdown that format text. */
const getWords = (markdown: string) => markdown.replace(/<[^>]*>|[*~]/g, '');

describe('colour and bold text', () => {
  it('keeps text that is only coloured or only bold', async () => {
    const { first, second } = await saveTwice('Mind the red and bold signs', [
      { text: 'red', color: RED },
      { text: 'bold', format: 'bold' },
    ]);
    const paragraph = `Mind the ${color(RED, 'red')} and **bold** signs`;
    expect(first).toBe(createSlide(paragraph, 'Other!'));
    expect(second).toBe(createSlide(paragraph, 'Other!!'));
  });

  describe('when the author makes a word bold and red', () => {
    const paragraph = `Mind ${color(RED, '**Danger**')} signs`;
    let second: string;

    beforeAll(async () => {
      const saved = await saveTwice('Mind Danger signs', [
        { text: 'Danger', format: 'bold' },
        { text: 'Danger', color: RED },
      ]);
      expect(saved.first).toBe(createSlide(paragraph, 'Other!'));
      second = saved.second;
      expect(second.replace(/<[^>]*>/g, '')).toBe(
        createSlide('Mind **Danger** signs', 'Other!!'),
      );
    });

    it('keeps the colour after the slide is reopened', () => {
      expect(second).toBe(createSlide(paragraph, 'Other!!'));
    });
  });

  describe('when the source has a red word inside bold marks', () => {
    let first: string;

    beforeAll(async () => {
      const source = createSlide(`Mind **${color(RED, 'Danger')}** signs`);
      first = (await formatAndSave(source)).saved;
      expect(first.replaceAll('**', '')).toBe(
        createSlide(`Mind ${color(RED, 'Danger')} signs`, 'Other!'),
      );
    });

    it('keeps the word bold', () => {
      expect(first).toBe(
        createSlide(`Mind ${color(RED, '**Danger**')} signs`, 'Other!'),
      );
    });
  });

  describe('when two words of a bold text have different colours', () => {
    let first: string;

    beforeAll(async () => {
      const saved = await formatAndSave(createSlide('Stop Go now'), [
        { text: 'Stop Go', format: 'bold' },
        { text: 'Stop', color: RED },
        { text: 'Go', color: GREEN },
      ]);
      expect(saved.pieces).toEqual([
        ['Stop', 'bold', `color: ${RED};`],
        [' ', 'bold', ''],
        ['Go', 'bold', `color: ${GREEN};`],
        [' now', '', ''],
      ]);
      first = saved.saved;
      expect(getWords(first)).toBe(createSlide('Stop Go now', 'Other!'));
    });

    it('saves no visible marks between the words', () => {
      expect(first).toBe(
        createSlide(
          `${color(RED, '**Stop**')} ${color(GREEN, '**Go**')} now`,
          'Other!',
        ),
      );
    });
  });
});

describe('bold key labels', () => {
  const boldLabels = [
    { text: 'Ctrl', bold: 'Ctrl' },
    { text: 'C', bold: 'C' },
  ];
  const getLastParagraph = (markdown: string) => markdown.split('\n\n').at(-1);

  /** Reopens the slide that was saved twice and reads its first paragraph. */
  const saveTwiceAndShow = async (source: string) => {
    const { first, second } = await saveTwice(source);
    expect(getLastParagraph(first)).toBe('Other!');
    expect(getLastParagraph(second)).toBe('Other!!');
    const shown = await withSlide(second, async ({ container }) => {
      const paragraph = container.querySelector(`${EDITABLE} > p`);
      return {
        text: paragraph?.textContent,
        labels: Array.from(
          paragraph?.querySelectorAll('kbd') ?? [],
          (label) => ({
            text: label.textContent,
            bold: label.querySelector('strong')?.textContent,
          }),
        ),
      };
    });
    return { second, shown };
  };

  it('keeps labels with the bold marks inside the keys', async () => {
    const source = 'Press <kbd>**Ctrl**</kbd> <kbd>**C**</kbd> to stop';
    const { second, shown } = await saveTwiceAndShow(source);
    expect(second).toBe(createSlide(source, 'Other!!'));
    expect(shown.text).toBe('Press Ctrl C to stop');
    expect(shown.labels).toEqual(boldLabels);
  });

  describe('with a space between them', () => {
    let shown: Awaited<ReturnType<typeof saveTwiceAndShow>>['shown'];

    beforeAll(async () => {
      ({ shown } = await saveTwiceAndShow(
        'Press **<kbd>Ctrl</kbd> <kbd>C</kbd>** to stop',
      ));
      expect(shown.text?.replace(/\*/g, '')).toBe('Press Ctrl C to stop');
      expect(shown.labels.map(({ text }) => text)).toEqual(['Ctrl', 'C']);
    });

    it('shows no marks between the labels', () => {
      expect(shown.text).toBe('Press Ctrl C to stop');
    });

    it('keeps the labels bold', () => {
      expect(shown.labels).toEqual(boldLabels);
    });
  });
});

describe('a subscript inside formatted text', () => {
  it('keeps the subscript of a bold formula', async () => {
    const { first, second } = await saveTwice('Use H2O here', [
      { text: 'H2O', format: 'bold' },
      { text: '2', format: 'subscript' },
    ]);
    expect(first).toBe(createSlide('Use **H<sub>2</sub>O** here', 'Other!'));
    expect(second).toBe(createSlide('Use **H<sub>2</sub>O** here', 'Other!!'));
  });

  describe('when the formula is struck through', () => {
    let first: string;

    beforeAll(async () => {
      const saved = await formatAndSave(createSlide('Use H2O here'), [
        { text: 'H2O', format: 'strikethrough' },
        { text: '2', format: 'subscript' },
      ]);
      expect(saved.pieces).toEqual([
        ['Use ', '', ''],
        ['H', 'strikethrough', ''],
        ['2', 'strikethrough subscript', ''],
        ['O', 'strikethrough', ''],
        [' here', '', ''],
      ]);
      first = saved.saved;
      expect(getWords(first)).toBe(createSlide('Use H2O here', 'Other!'));
    });

    it('saves no visible marks around the subscript', () => {
      expect(first).toBe(createSlide('Use ~~H<sub>2</sub>O~~ here', 'Other!'));
    });
  });
});

it.each([
  '<span style="background-color: yellow;"><u>Dry</u></span>',
  '<u><span style="background-color: yellow;">Dry</span></u>',
])('retains both formats of %s across edits', async (word) => {
  const { second } = await saveTwice('Observe ' + word);
  expect(second).toContain(
    '<span style="background-color: yellow;"><u>Dry</u></span>',
  );
});

it.each([
  ['**~~Dry~~**', '**~~Dry~~**'],
  ['*`Dry`*', '*`Dry`*'],
  [
    '<u>:fx[<span style="color: red;">Dry</span>]{type="circle"}</u>',
    ':fx[<span style="color: red;"><u>Dry</u></span>]{type="circle"}',
  ],
])('keeps the marks of %s on reopening', async (source, expected) => {
  const { first, second } = await saveTwice('Observe ' + source + ' now');
  expect(first).toContain(expected);
  expect(second).toContain(expected);
});

it.each(['**bold *it* more**', '**bold `code` x**', '**(note)**'])(
  'keeps readable Markdown for %s',
  async (source) => {
    const { first, second } = await saveTwice('Observe ' + source + ' now');
    expect(first).toContain(source);
    expect(second).toContain(source);
  },
);
it('keeps a background outside a language span with a foreground', async () => {
  const source =
    '<span style="background-color: yellow"><span lang="fr" style="color: red">Sec</span></span>';
  const { first, second } = await saveTwice('Observe ' + source + ' now');
  for (const saved of [first, second]) {
    expect(saved).toContain('background-color: yellow');
    expect(saved).toContain('lang="fr"');
    expect(saved).toContain('color: red');
  }
  expect(second.split('\n')[0]).toBe(first.split('\n')[0]);
});

it('keeps text and formats with every pair of neighbours', async () => {
  const neighbours = [
    'word',
    ' ',
    '(a)',
    '`cmd`',
    '[link](https://example.com)',
    '*Note*',
    '',
  ];
  const runs = ['<strong>*Run*`ls`</strong>', '<strong>(max)</strong>'];
  const cases = runs.flatMap((run) =>
    neighbours.flatMap((left) =>
      neighbours.map(
        (right) =>
          (left === ' ' ? 'before ' : left) +
          run +
          (right === ' ' ? ' after' : right),
      ),
    ),
  );
  const inspect = (source: string) =>
    withSlide(source, async ({ container, getMarkdown }) => {
      const element = container.querySelector(EDITABLE);
      const paragraphs = getLexicalEditor(element).read(() =>
        editor
          .$getRoot()
          .getChildren()
          .slice(0, -1)
          .map((block) => {
            if (!editor.$isElementNode(block))
              throw new Error('Missing paragraph');
            return block
              .getAllTextNodes()
              .map((node) => [
                node.getTextContent(),
                node.getFormat(),
                node.getParent()?.getType(),
              ]);
          }),
      );
      await edit(element, () => {
        editor.$getRoot().selectEnd().insertText('!');
      });
      return { paragraphs, saved: getMarkdown() };
    });
  const initial = await inspect(createSlide(cases.join('\n\n')));
  const reopened = await inspect(initial.saved);
  expect(initial.paragraphs).toHaveLength(cases.length);
  cases.forEach((source, i) => {
    expect({ source, text: reopened.paragraphs[i] }).toEqual({
      source,
      text: initial.paragraphs[i],
    });
  });
});

it('keeps readable nested emphasis at the start of a run', async () => {
  const source = '***a** b*';
  const { first, second } = await saveTwice(source);
  expect(first).toContain(source);
  expect(second).toContain(source);
});
