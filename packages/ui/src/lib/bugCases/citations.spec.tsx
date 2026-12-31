import type { ElementNode } from 'lexical';
import {
  EDITABLE,
  edit,
  editor,
  leave,
  openSlide,
  setUpEditor,
} from './editorHarness.spec.helper';

setUpEditor({ plugins: ['footnote'], replacesSlide: true });

let close: () => Promise<void> = async () => undefined;
afterEach(() => close());

/** Opens the slide and returns the ways an author edits it. */
async function open(markdown: string) {
  const { container, errors, getMarkdown, ...slide } =
    await openSlide(markdown);
  close = slide.close;

  const getField = (selector = EDITABLE) => {
    const field = container.querySelector(selector);
    if (!field) throw new Error(`Missing field ${selector}`);
    return field;
  };
  const updateParagraph = (
    field: Element,
    start: string,
    change: (paragraph: ElementNode) => void,
  ) =>
    edit(field, () => {
      const paragraph = editor
        .$getRoot()
        .getChildren()
        .find((node) => node.getTextContent().startsWith(start));
      if (!editor.$isElementNode(paragraph)) {
        throw new Error(`Missing paragraph ${start}`);
      }
      change(paragraph);
    });
  const press = (key: KeyboardEventInit) =>
    editor.act(async () => {
      getField().dispatchEvent(
        new KeyboardEvent('keydown', {
          bubbles: true,
          cancelable: true,
          ...key,
        }),
      );
    });

  return {
    /** Shows each paragraph below the table, with a star for a citation. */
    paragraphs: () =>
      Array.from(getField().children).flatMap((element) => {
        const copy = element.cloneNode(true) as Element;
        copy.querySelectorAll('sup').forEach((sup) => sup.replaceWith('*'));
        const isText = copy.matches('p') && !copy.querySelector('table');
        return isText && copy.textContent ? [copy.textContent] : [];
      }),
    /** Returns the identifier of each citation shown in a table cell. */
    cellCitations: () =>
      Array.from(getField().querySelectorAll('td sup'), (sup) => sup.id),
    /**
     * Selects a citation in the paragraph and deletes it with the keyboard. The
     * first citation follows the first text, so it is child 1 of the paragraph.
     */
    async removeCitation(start: string, index = 1) {
      await updateParagraph(getField(), start, (paragraph) => {
        paragraph.select(index, index + 1);
      });
      await press({ key: 'Backspace' });
    },
    undo: () => press({ key: 'z', ctrlKey: true }),
    /** Types a mark at the end of the paragraph and leaves the field. */
    async type(start: string, selector?: string) {
      const field = getField(selector);
      await updateParagraph(field, start, (paragraph) => {
        paragraph.selectEnd().insertText('!');
      });
      await leave(field);
    },
    save: getMarkdown,
    /** Returns the errors so far and leaves none for the check on closing. */
    takeErrors: () => errors.splice(0),
  };
}

const note = '[^depth]: Measured in May';
const savedNotes = (saved: string) =>
  saved.split('\n').filter((line) => line.startsWith('[^depth]:'));

const table = (cell: string) =>
  `<table class="rc5-table"><thead><tr><th>Lake</th></tr></thead><tbody><tr><td>${cell}</td></tr></tbody></table>`;
const cited = `North[^depth] shore\n\nSouth[^depth] shore\n\n${note}`;

describe('undoing the removal of a citation', () => {
  let slide: Awaited<ReturnType<typeof open>>;
  beforeEach(async () => {
    slide = await open(cited);
    expect(slide.paragraphs()).toEqual(['North* shore', 'South* shore']);
    await slide.removeCitation('North');
    expect(slide.paragraphs()).toEqual(['North shore', 'South* shore']);
    await slide.undo();
    expect(slide.paragraphs()).toEqual(['North* shore', 'South* shore']);
  });

  it('keeps the note when the same citation is removed again', async () => {
    await slide.removeCitation('North');
    expect(slide.paragraphs()).toEqual(['North shore', 'South* shore']);
    expect(savedNotes(slide.save())).toEqual([note]);
  });

  describe('and removing the other one', () => {
    let saved: string;
    beforeEach(async () => {
      await slide.removeCitation('South');
      expect(slide.paragraphs()).toEqual(['North* shore', 'South shore']);
      saved = slide.save();
      expect(saved).toContain('North[^depth] shore\n');
    });
    // The restored citation points to a note that is gone from the slide.
    it.failing('keeps the note of the restored citation', () => {
      expect(savedNotes(saved)).toEqual([note]);
    });
  });
});

describe('undoing the removal of the second citation in a paragraph', () => {
  let result: { notes: string[]; errors: string[] };
  beforeEach(async () => {
    const slide = await open(
      `North[^depth] and South[^depth] shore\n\n${note}`,
    );
    expect(slide.paragraphs()).toEqual(['North* and South* shore']);
    await slide.removeCitation('North', 3);
    expect(slide.paragraphs()).toEqual(['North* and South shore']);
    await slide.undo();
    expect(slide.paragraphs()).toEqual(['North* and South* shore']);
    expect(savedNotes(slide.save())).toEqual([note]);
    expect(slide.takeErrors()).toEqual([]);

    await slide.removeCitation('North');
    expect(slide.paragraphs()).toEqual(['North and South* shore']);
    const saved = slide.save();
    expect(saved).toContain('North and South[^depth] shore');
    const errors = slide.takeErrors();
    // Only the error of the lost note may reach the marked case.
    errors.forEach((error) =>
      expect(error).toContain('Lexical node does not exist in active editor'),
    );
    result = { notes: savedNotes(saved), errors };
  });
  // The note stays in the slide, but its text is gone.
  it.failing('keeps the text of the note when the first is removed', () => {
    expect(result).toEqual({ notes: [note], errors: [] });
  });
});

/** Types below the table, then reopens the slide and types in the cell. */
async function saveTwice(markdown: string) {
  let slide = await open(markdown);
  await slide.type('North');
  const first = slide.save();
  expect(first).toContain(' shore!\n');
  await close();

  slide = await open(first.replace('!', ''));
  await slide.type('Deep', `td ${EDITABLE}`);
  const second = slide.save();
  // Without the image plugin, words typed at the end of a link belong to it.
  expect(second).toMatch(/!(<\/a>)?<\/td>/);
  return [first, second].map((saved) => {
    const [tableLine, , paragraph] = saved.replace('!', '').split('\n');
    expect(paragraph).toBe('North[^depth] shore');
    expect(savedNotes(saved)).toEqual([note]);
    return tableLine;
  });
}

it('keeps a table above a citation through two edits', async () => {
  const plain = table('Deep');
  const saves = await saveTwice(`${plain}\n\nNorth[^depth] shore\n\n${note}`);
  expect(saves).toEqual([plain, plain]);
});

describe('a citation in a cell', () => {
  const live = table('Deep[^depth]');
  let saves: string[];
  beforeEach(async () => {
    saves = await saveTwice(`${live}\n\nNorth[^depth] shore\n\n${note}`);
  });
  // The citation becomes a fixed number that no longer follows its note.
  it.failing('stays live through two edits', () => {
    expect(saves).toEqual([live, live]);
  });
});

describe('a note that is cited in a cell and below the table', () => {
  let slide: Awaited<ReturnType<typeof open>>;
  beforeEach(async () => {
    slide = await open(`${table('Deep[^depth]')}\n\n${cited}`);
    expect(slide.cellCitations()).toEqual(['fnref:depth']);
    await slide.removeCitation('North');
    expect(slide.paragraphs()).toEqual(['North shore', 'South* shore']);
  });

  it('stays while it is cited below the table', () => {
    expect(savedNotes(slide.save())).toEqual([note]);
  });

  describe('after its last citation below the table is removed', () => {
    let saved: string;
    beforeEach(async () => {
      await slide.removeCitation('South');
      expect(slide.paragraphs()).toEqual(['North shore', 'South shore']);
      expect(slide.cellCitations()).toEqual(['fnref:depth']);
      saved = slide.save();
      expect(saved).toContain('<td>Deep');
    });
    // The learner sees a citation in the table and no note for it.
    it.failing('stays for the cell', () => {
      expect(savedNotes(saved)).toEqual([note]);
    });
  });
});

it.each(['**b** x[^1]', '# **b** x[^1]', '**b** x[^1] and y[^2] again[^1]'])(
  'keeps the Markdown beside citations in %s after an unrelated edit',
  async (block) => {
    const definitions = block.includes('[^2]')
      ? '[^1]: North\n\n[^2]: South'
      : '[^1]: North';
    const slide = await open(block + '\n\nOther\n\n' + definitions);
    await slide.type('Other');
    const [first, edited, ...notes] = slide.save().split('\n').filter(Boolean);
    expect([first, edited]).toEqual([block, 'Other!']);
    expect(notes.sort()).toEqual(definitions.split('\n\n'));
  },
);
