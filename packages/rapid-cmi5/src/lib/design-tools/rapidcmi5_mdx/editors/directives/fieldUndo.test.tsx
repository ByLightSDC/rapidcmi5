import { fireEvent } from '@testing-library/dom';
import type { ContainerDirective } from 'mdast-util-directive';
import type * as Lexical from 'lexical';
import {
  capture,
  close,
  container,
  editor,
  fieldOf,
  focus,
  open,
  press,
  pressUntil,
  ref,
  setUpFieldEditor,
  slide,
  slideEditor,
  typeAndLeave,
  wait,
} from './fieldEditor.test.helper';

setUpFieldEditor({ asServed: true });

const table =
  '<table class="rc5-table"><thead><tr><th>Depth</th></tr></thead></table>';
const callout = (body: string, title = 'North') =>
  `:::tip{title="${title}"}\n${body}\n:::`;

/** Every block that holds other blocks, with the label of the field in it. */
const boxes: [string, (body: string) => string, string][] = [
  [
    'callout',
    (body) => `:::::tip{title="Out"}\n${body}\n:::::`,
    'Admonition Content',
  ],
  [
    'tab',
    (body) =>
      `::::::tabs\n:::::tabContent{title="Visit"}\n${body}\n:::::\n::::::`,
    'Visit tab content',
  ],
  [
    'step',
    (body) =>
      `::::::steps\n:::::stepContent{title="Visit"}\n${body}\n:::::\n::::::`,
    'Visit step content',
  ],
  [
    'accordion',
    (body) =>
      `::::::accordion\n:::::accordionContent{title="Visit"}\n${body}\n:::::\n::::::`,
    'Visit content',
  ],
  [
    'grid',
    (body) => `::::::gridContainer\n:::::grid\n${body}\n:::::\n::::::`,
    'Column 1 content',
  ],
  [
    'quote',
    (body) =>
      `::::::quotes{preset="1"}\n:::::quoteContent{author="Ada"}\n${body}\n:::::\n::::::`,
    'Quote 1, content',
  ],
  [
    'statement',
    (body) =>
      `::::::statements{preset="1"}\n:::::statement\n${body}\n:::::\n::::::`,
    'Statement 1 content',
  ],
  [
    'animation',
    (body) => `:::::anim{#wave}\n${body}\n:::::`,
    'Animation content',
  ],
];

/** The field with the label, also when it takes no text. */
const lockedField = (label: string) => {
  // A step has the label of its field on its panel too, which comes first.
  const [field] = Array.from(
    container.querySelectorAll<HTMLElement>(`[aria-label="${label}"]`),
  ).slice(-1);
  if (!field) throw new Error(`Missing field ${label}`);
  return field;
};
const file = () => ref.current?.getMarkdown() ?? '';
const drafts = () => editor.getFieldDrafts(slideEditor());
const lexicalOf = (field: HTMLElement) => {
  const found = editor.getNearestEditorFromDOMNode(field);
  if (!found) throw new Error('The field is not open');
  return found;
};
const edit = (
  field: HTMLElement,
  change: () => void,
  tag?: string | string[],
) =>
  editor.act(async () => {
    lexicalOf(field).update(change, { discrete: true, tag });
  });
const pressTimes = async (
  command: Lexical.LexicalCommand<void>,
  count: number,
) => {
  for (let done = 0; done < count; done++) await press(command);
};
/** Adds text to the first paragraph of the field, which keeps its cursor. */
const typeIn = (field: HTMLElement, text: string) =>
  edit(field, () => {
    const first = editor.$getRoot().getFirstChild();
    if (!editor.$isElementNode(first)) throw new Error('Missing paragraph');
    first.selectEnd().insertText(text);
  });
/** Splits the text of a field that holds one paragraph into two. */
const refuse = async (field: HTMLElement, first: string, second: string) => {
  await focus(field);
  await edit(field, () => {
    const root = editor.$getRoot();
    root.clear();
    for (const text of [first, second]) {
      root.append(
        editor.$createParagraphNode().append(editor.$createTextNode(text)),
      );
    }
  });
  await focus(slide());
};
/** Clicks the button with the name, which takes the focus as in the browser. */
const click = async (name: string) => {
  const target = Array.from(
    document.querySelectorAll<HTMLElement>('button,[role="menuitem"]'),
  ).find(
    (button) =>
      button.getAttribute('aria-label') === name || button.textContent === name,
  );
  if (!target) throw new Error(`Missing button ${name}`);
  await editor.act(async () => {
    target.focus();
    target.click();
  });
  await wait(100);
};
/** Presses Undo until the field shows the text. */
const undoTo = async (label: string, text: string) => {
  for (let count = 0; count < 6; count++) {
    if (fieldOf(label).textContent === text) return;
    await press(editor.UNDO_COMMAND);
  }
  expect(fieldOf(label).textContent).toBe(text);
};
const nope = '::nope';

/** Changes the block on the slide as a dialog of the block does. */
const changeBlock = (
  index: number,
  change: (block: ContainerDirective) => ContainerDirective,
) =>
  edit(
    slide(),
    () => {
      const node = editor.$getRoot().getChildAtIndex(index);
      if (!editor.$isDirectiveNode(node)) throw new Error('Missing block');
      node.setMdastNode(change(node.getMdastNode() as ContainerDirective));
    },
    'history-push',
  );

describe.each(boxes)('the field of a %s', (name, box, label) => {
  it('shows what Undo and Redo leave in the file', async () => {
    await open(`Intro\n\n${box('Lake')}`);
    const before = file();
    await typeAndLeave(label, ' shore');
    const typed = file();

    expect(await pressUntil(editor.UNDO_COMMAND, before)).toBeLessThan(5);
    expect(fieldOf(label).textContent).toBe('Lake');
    expect(await pressUntil(editor.REDO_COMMAND, typed)).toBeLessThan(5);
    expect(fieldOf(label).textContent).toBe('Lake shore');
    await capture();
    expect(file()).toBe(typed);
  });

  it('writes nothing when Undo brings back content that it cannot show', async () => {
    const start = box('Hill');
    await open(start);
    const setBody = (...texts: string[]) =>
      changeBlock(0, (block) => {
        const children = texts.map((text) =>
          text === nope
            ? { type: 'leafDirective', name: 'nope', children: [] }
            : { type: 'paragraph', children: [{ type: 'text', value: text }] },
        ) as ContainerDirective['children'];
        const [section] = block.children;
        return section.type === 'containerDirective'
          ? { ...block, children: [{ ...section, children }] }
          : { ...block, children };
      });
    await setBody('Lake', nope);
    const unread = file();
    expect(unread).toContain(nope);
    await setBody('Lake');
    const read = file();

    await press(editor.UNDO_COMMAND);
    expect(file()).toBe(unread);
    await capture();
    expect(file()).toBe(unread);
    // The list of sections locks a section that it cannot read, also for a visit.
    if (!['callout', 'animation'].includes(name)) {
      await focus(lockedField(label));
      await focus(slide());
      await capture();
      expect(file()).toBe(unread);
      await press(editor.REDO_COMMAND);
      expect(file()).toBe(read);
      expect(fieldOf(label).textContent).toBe('Lake');
      await typeAndLeave(label, ' clear');
      expect(file()).toContain('Lake clear');
    }
  });

  if (name !== 'callout') return;

  it('shows the text again with Redo right after Undo', async () => {
    await open(`Intro\n\n${box('Lake')}`);
    await typeAndLeave(label, ' shore');
    const typed = file();
    await undoTo(label, 'Lake');
    for (let count = 0; count < 5; count++) {
      if (fieldOf(label).textContent !== 'Lake shore') {
        await press(editor.REDO_COMMAND);
      }
    }
    expect(fieldOf(label).textContent).toBe('Lake shore');
    await capture();
    expect(file()).toBe(typed);
  });

  it('shows what a save writes after typing in it and below it is undone', async () => {
    await open(`${box('Lake')}\n\nOutro`);
    const before = file();
    await typeAndLeave(label, ' shore');
    await edit(slide(), () => {
      const last = editor.$getRoot().getLastChild();
      if (!editor.$isElementNode(last)) throw new Error('Missing paragraph');
      last.selectEnd().insertText(' now');
    });
    await pressTimes(editor.UNDO_COMMAND, 8);
    expect(fieldOf(label).textContent).toBe('Lake');
    // The author looks into the block and saves.
    await focus(fieldOf(label));
    await focus(slide());
    await capture();
    expect(file()).toBe(before);
  });

  it('keeps text that waits while the slide goes back and forth', async () => {
    await open(`Intro\n\n${box('Lake')}`);
    const before = file();
    await typeIn(slide(), ' text');
    await focus(fieldOf(label));
    await typeIn(fieldOf(label), ' shore');
    await press(editor.UNDO_COMMAND);
    await press(editor.REDO_COMMAND);

    await capture();
    expect(fieldOf(label).textContent).toBe('Lake shore');
    expect(file()).toBe(
      before.replace('Intro', 'Intro text').replace('Lake', 'Lake shore'),
    );
  });

  it('saves what it shows after each Undo', async () => {
    for (let count = 1; count < 7; count++) {
      await open(box('Go to :fx[Lake]{type="box"} now'));
      await typeAndLeave('Text effect content', ' shore');
      await pressTimes(editor.UNDO_COMMAND, count);
      const shown = fieldOf('Text effect content').textContent;
      await capture();
      expect([count, file()]).toEqual([
        count,
        expect.stringContaining(`:fx[${shown}]`),
      ]);
      await close();
    }
  });

  it('keeps a title inside it that its callout refused', async () => {
    await open(`Intro\n\n${box(callout('Low'))}`);
    const title = () => fieldOf('Admonition Title');
    await refuse(title(), 'North ', 'East');

    for (const count of [1, 6]) {
      await pressTimes(editor.UNDO_COMMAND, count);
      await pressTimes(editor.REDO_COMMAND, count);
      expect(title().textContent).toBe('North East');
      expect(JSON.stringify(drafts())).toMatch(/North .*East/);
      await expect(capture()).rejects.toThrow('This field holds one paragraph');
    }
  });

  it('draws a table again that Undo brings back', async () => {
    await open(`Intro\n\n${box(`Lake\n\n${table}`)}`);
    const field = () => fieldOf(label);
    await focus(field());
    await edit(field(), () => editor.$getRoot().getLastChild()?.remove());
    await focus(slide());
    expect(file()).not.toContain('Depth');

    const isBack = () =>
      file().includes('Depth') && field().querySelector('table') !== null;
    for (let count = 0; count < 5 && !isBack(); count++) {
      await press(editor.UNDO_COMMAND);
    }
    expect(isBack()).toBe(true);
    // The field still takes text, and the table stays with it.
    await focus(field());
    await typeIn(field(), ' shore');
    await capture();
    expect(file()).toMatch(/Lake shore[^]*Depth/);
    expect(field().querySelector('table')).not.toBeNull();
  });
});

describe('every text of a callout', () => {
  /** Writes a burst of typing, which is one step of the author. */
  const burst = async (label: string, index: number, text: string) => {
    const field = Array.from(
      container.querySelectorAll<HTMLElement>(`[aria-label="${label}"]`),
    )[index];
    if (field !== document.activeElement) await focus(field);
    await edit(
      field,
      () => {
        editor.$getRoot().getFirstDescendant()?.selectEnd().insertText(text);
      },
      'history-push',
    );
  };
  /** Presses until nothing changes, in the field that has the cursor. */
  const pressAll = async (command: Lexical.LexicalCommand<void>) => {
    const seen = [text()];
    for (let same = 0; same < 2; ) {
      const field = document.activeElement;
      await press(command, field instanceof HTMLElement ? field : slide());
      same = text() === seen.at(-1) ? same + 1 : 0;
      if (same === 0) seen.push(text());
    }
    return seen;
  };
  const labels = ['Admonition Title', 'Admonition Content'];
  const text = () =>
    Array.from(container.querySelectorAll('[contenteditable=true][aria-label]'))
      .filter((field) =>
        labels.includes(field.getAttribute('aria-label') ?? ''),
      )
      .map((field) => field.textContent)
      .join(' / ');
  const [title, content] = labels;

  it.each<[string, [string, number, string][]]>([
    [
      'two bursts',
      [
        [content, 0, ' one'],
        [content, 0, ' two'],
      ],
    ],
    [
      'two callouts',
      [
        [content, 0, ' one'],
        [content, 1, ' two'],
      ],
    ],
    [
      'the title and the content',
      [
        [title, 0, ' one'],
        [content, 0, ' two'],
      ],
    ],
    [
      'a callout that is visited again',
      [
        [content, 0, ' one'],
        [content, 1, ' two'],
        [content, 0, ' three'],
      ],
    ],
  ])('comes back with Redo after %s', async (_, steps) => {
    for (const isLeft of [false, true]) {
      await open(`Intro\n\n${callout('Low')}\n\n${callout('High', 'Hill')}`);
      const before = [file(), text()];
      for (const step of steps) await burst(...step);
      if (isLeft) await focus(slide());
      const typed = text();

      const undone = await pressAll(editor.UNDO_COMMAND);
      expect([file(), text()]).toEqual(before);
      const redone = await pressAll(editor.REDO_COMMAND);
      expect(text()).toBe(typed);
      // Each way shows the same texts, so none appears that the author never had.
      expect(redone).toEqual([...undone].reverse());
      await capture();
      for (const [, , word] of steps) expect(file()).toContain(word);
      await close();
    }
  });

  it('comes back with Redo after an Undo in the field that was left', async () => {
    await open(`Intro\n\n${callout('Low')}`);
    await burst(content, 0, ' one');
    await burst(content, 0, ' two');
    await press(editor.UNDO_COMMAND, fieldOf(content));
    expect(fieldOf(content).textContent).toBe('Low one');
    await focus(slide());
    expect(file()).toContain('Low one\n');

    await press(editor.REDO_COMMAND);
    expect(fieldOf(content).textContent).toBe('Low one two');
    expect(file()).toContain('Low one two\n');
  });
});

it('changes nothing when Undo is pressed on a slide just opened', async () => {
  await open(`Intro\n\n${callout('Low')}\n\n${boxes[1][1]('Lake')}`);
  const before = file();
  const fields = ['Admonition Content', 'Visit tab content'];
  await pressTimes(editor.UNDO_COMMAND, 6);
  for (const label of fields) {
    for (let count = 0; count < 6; count++) {
      await press(editor.UNDO_COMMAND, fieldOf(label));
    }
    await focus(fieldOf(label));
    await focus(slide());
  }
  expect(fields.map((label) => fieldOf(label).textContent)).toEqual([
    'Low',
    'Lake',
  ]);
  expect(file()).toBe(before);
});

it('takes a setting back that changed after a click into the field', async () => {
  const before = `Intro\n\n${callout('Low')}`;
  await open(before);
  await focus(fieldOf('Admonition Content'));
  await changeBlock(1, (block) => ({
    ...block,
    attributes: { ...block.attributes, backgroundColor: '#123456' },
  }));
  expect(await pressUntil(editor.UNDO_COMMAND, before)).toBeLessThan(4);
});

it('takes back only the setting that changed after a visit', async () => {
  await open(`Intro\n\n${callout('Low')}`);
  await focus(slide());
  await typeIn(slide(), ' now');
  const typed = file();
  await focus(fieldOf('Admonition Content'));
  // The dialog of the block takes the focus.
  await editor.act(async () => fieldOf('Admonition Content').blur());
  expect(file()).toBe(typed);
  await changeBlock(1, (block) => ({
    ...block,
    attributes: { ...block.attributes, backgroundColor: '#123456' },
  }));
  await press(editor.UNDO_COMMAND);
  expect(file()).toBe(typed);
});

it('brings a cleared text effect back after an Undo and a save', async () => {
  await open('Go to :fx[map]{type="box" color="#ff0000"} now');
  const before = file();
  await focus(slide());
  await typeIn(slide(), ' again');
  for (let count = 0; count < 8; count++) await press(editor.UNDO_COMMAND);
  expect(file()).toBe(before);
  await capture();

  await focus(fieldOf('Text effect content'));
  await editor.act(async () => fieldOf('Text effect content').blur());
  const effect = [...slideEditor().getEditorState()._nodeMap.values()].find(
    (node) => editor.$isDirectiveNode(node),
  );
  if (!effect) throw new Error('Missing text effect');
  await editor.act(async () => {
    slideEditor().dispatchCommand(editor.CHANGE_TEXT_FX, {
      attributes: { type: 'none', color: '#ff0000' },
      id: effect.getKey(),
    });
  });
  expect(file()).toBe('Go to map now');
  await press(editor.UNDO_COMMAND);
  expect(file()).toBe(before);
  expect(fieldOf('Text effect content').textContent).toBe('map');
});

it('brings typed text back when everything is undone and redone', async () => {
  await open(`Intro\n\n${boxes[1][1](`Lake\n\n${table}`)}`);
  await focus(fieldOf('Visit tab content'));
  await typeIn(fieldOf('Visit tab content'), ' shore');
  await focus(slide());
  await pressTimes(editor.UNDO_COMMAND, 8);
  expect(file()).not.toContain('shore');
  await pressTimes(editor.REDO_COMMAND, 8);
  expect(file()).toContain('Lake shore');
  expect(fieldOf('Visit tab content').textContent).toContain('Lake shore');
});

it('brings a cleared layout box in a callout back with its text', async () => {
  await open(`Intro\n\n${boxes[0][1](':::layout\nLake\n:::')}`);
  await typeAndLeave('Lake', ' shore');
  const edited = file();
  expect(edited).toContain('Lake shore');
  // The second round clears the box that Undo brought back.
  for (let round = 0; round < 2; round++) {
    await focus(fieldOf('Lake shore'));
    await click('clear');
    expect(file()).toContain('Lake shore');
    expect(file()).not.toContain(':::layout');
    expect(await pressUntil(editor.UNDO_COMMAND, edited)).toBeLessThan(5);
    expect(fieldOf('Lake shore').textContent).toBe('Lake shore');
  }
});

it.each([
  ['a removed callout', ['tab', 'step', 'accordion'], callout('Low'), false],
  ['a table', ['tab'], table, true],
])(
  'brings typed text back with Redo in a field with %s',
  async (_, names, inner, isUndoneFirst) => {
    for (const [name, box, label] of boxes) {
      if (!names.includes(name)) continue;
      await open(`Intro\n\n${box(`Lake\n\n${inner}`)}`);
      if (isUndoneFirst) {
        await press(editor.UNDO_COMMAND);
      } else {
        await focus(fieldOf(label));
        await edit(fieldOf(label), () =>
          editor.$getRoot().getLastChild()?.remove(),
        );
        await focus(slide());
      }
      await focus(fieldOf(label));
      await typeIn(fieldOf(label), ' shore');
      await focus(slide());
      let presses = 0;
      const isBack = () =>
        !file().includes('shore') && file().includes('North');
      do await press(editor.UNDO_COMMAND);
      while (presses++ < 5 && (isUndoneFirst ? presses < 3 : !isBack()));
      expect(file()).not.toContain('shore');
      await pressTimes(editor.REDO_COMMAND, 8);
      expect(file()).toContain('Lake shore');
      await close();
    }
  },
);

it.each([
  ['tab', 'Rename tab', 'Visit tab content', 'After tab content'],
  ['step', 'Rename step', 'Visit step content', 'After step content'],
  ['accordion', 'Rename section', 'Visit content', 'After content'],
])(
  'keeps what the %s shows after Undo when it gets a name',
  async (name, button, label, newLabel) => {
    const box = boxes.find(([box]) => box === name)?.[1];
    for (const [undos, redos] of [
      [2, 0],
      [3, 2],
    ]) {
      await open(`Intro\n\n${box?.('Lake')}`);
      await typeAndLeave(label, ' shore');
      await pressTimes(editor.UNDO_COMMAND, undos);
      await pressTimes(editor.REDO_COMMAND, redos);
      const shown = fieldOf(label).textContent;
      expect(shown).toBe(redos ? 'Lake shore' : 'Lake');
      await click(button);
      const input = Array.from(document.querySelectorAll('input')).find(
        (one) => one.value === 'Visit',
      );
      if (!input) throw new Error('Missing name');
      await editor.act(async () => {
        fireEvent.change(input, { target: { value: 'After' } });
      });
      await editor.act(async () => {
        fireEvent.keyDown(input, { key: 'Enter' });
      });
      await wait(300);
      expect(fieldOf(newLabel).textContent).toBe(shown);
      await capture();
      expect(file()).toContain(`\n${shown}\n`);
      expect(file()).toContain('title="After"');
      await close();
    }
  },
);

it.each([
  ['grid', 'Edit columns'],
  ['statement', 'Edit Statement Layout'],
  ['quote', 'Edit Quotes Layout'],
])(
  'keeps what the %s shows after Undo when its layout changes',
  async (name, button) => {
    const [, box, label] = boxes.find(([box]) => box === name) ?? boxes[0];
    for (const redos of [0, 2]) {
      await open(`Intro\n\n${box('Lake')}`);
      await typeAndLeave(label, ' shore');
      await undoTo(label, 'Lake');
      if (redos) await press(editor.UNDO_COMMAND);
      await pressTimes(editor.REDO_COMMAND, redos);
      const shown = fieldOf(label).textContent;
      if (name === 'grid') await click('Columns settings');
      await click(button);
      const photo = document.querySelector('input[type=file]');
      if (photo) {
        await editor.act(async () => {
          fireEvent.change(photo, {
            target: { files: [new File(['photo'], 'new.png')] },
          });
        });
      }
      await click('Apply');
      await wait(600);
      await capture();
      expect(file()).toContain(`\n${shown}\n`);
      expect(file().includes('avatar="./new.png"')).toBe(name === 'quote');
      await close();
    }
  },
);

it('keeps the photo of a quote away that Undo took back', async () => {
  await open(`Intro\n\n${boxes[5][1]('Lake')}`);
  const before = file();
  await changeBlock(1, (block) => ({
    ...block,
    children: block.children.map((child) => ({
      ...child,
      attributes: { author: 'Ada', avatar: './bay.png' },
    })) as ContainerDirective['children'],
  }));
  await press(editor.UNDO_COMMAND);
  expect(file()).toBe(before);
  await focus(fieldOf('Author Name'));
  await focus(slide());
  await capture();
  expect(file()).toBe(before);
});

it.each([
  ['tab', 'tabs', 'tabContent', '[role=tab]'],
  ['step', 'steps', 'stepContent', '[role="button"][aria-label^="Step "]'],
])(
  'shows the controls of the sections in a tip that Undo leaves in a %s',
  async (noun, box, part, control) => {
    const start = `Intro\n\n:::::tip{title="Out"}\n::::${box}\n:::${part}{title="Visit"}\nLake\n:::\n::::\n:::::`;
    const count = () => container.querySelectorAll(control).length;
    const sections = () => file().split(`:::${part}`).length - 1;
    for (const [undos, redos, left] of [
      [2, 0, 1],
      [6, 0, 1],
      [6, 6, 2],
    ]) {
      await open(start);
      await click(`Add ${noun}`);
      await focus(slide());
      expect([count(), sections()]).toEqual([2, 2]);
      await pressTimes(editor.UNDO_COMMAND, undos);
      await pressTimes(editor.REDO_COMMAND, redos);
      expect([undos, redos, count()]).toEqual([undos, redos, left]);
      // The tip hands its text to the slide with the save at the latest.
      await capture();
      expect([count(), sections()]).toEqual([left, left]);
      await close();
    }
  },
);

/** Reports the cursor of the slide, which can come after a click in a field. */
const reportSlideCursor = () =>
  edit(slide(), () => editor.$getRoot().selectStart(), 'skip-dom-selection');

/** Presses the keys before the field reports its cursor again. */
const pressAtOnce = (
  field: HTMLElement,
  command: Lexical.LexicalCommand<void>,
) =>
  editor.act(async () => {
    lexicalOf(field).dispatchCommand(command, undefined);
  });

it.each([
  ['callout', callout('Lake'), 'Admonition Content'],
  ['footnote', 'Word[^1]\n\n[^1]: Lake', 'Footnote 1 definition'],
])(
  'takes back typing in a %s after the slide reports its cursor late',
  async (_, block, label) => {
    await open(`Intro\n\n${block}`);
    const field = fieldOf(label);
    await focus(field);
    await reportSlideCursor();
    await typeIn(field, ' shore');
    expect(field.textContent).toBe('Lake shore');

    await pressAtOnce(field, editor.UNDO_COMMAND);
    expect(field.textContent).toBe('Lake');
    expect(document.activeElement).toBe(field);
    await pressAtOnce(field, editor.REDO_COMMAND);
    expect(field.textContent).toBe('Lake shore');
  },
);

it.each([
  ['with nothing to take back', ''],
  ['past the typing before', ' two'],
])(
  'takes typing in a quote with a table back after an Undo %s',
  async (_, earlier) => {
    await open(`Intro\n\n${boxes[5][1](`Lake\n\n${table}`)}`);
    const before = file();
    const field = fieldOf('Quote 1, content');
    const text = () => field.querySelector('p')?.textContent;
    await focus(field);
    if (earlier) await typeIn(field, earlier);
    await pressAtOnce(field, editor.UNDO_COMMAND);
    await pressAtOnce(field, editor.UNDO_COMMAND);
    expect(text()).toBe('Lake');

    await typeIn(field, ' shore');
    expect(text()).toBe('Lake shore');
    await pressAtOnce(field, editor.UNDO_COMMAND);
    expect(text()).toBe('Lake');
    await focus(slide());
    await capture();
    expect(file()).toBe(before);
  },
);

it('brings typing back with Redo when the slide reports its cursor after it', async () => {
  await open(`Intro\n\n${callout('Lake')}`);
  const field = fieldOf('Admonition Content');
  await focus(field);
  await typeIn(field, ' shore');
  await reportSlideCursor();
  await pressAtOnce(field, editor.UNDO_COMMAND);
  expect(field.textContent).toBe('Lake');
  await pressAtOnce(field, editor.REDO_COMMAND);
  expect(field.textContent).toBe('Lake shore');
});

it('keeps the steps of the slide while a field has the cursor', async () => {
  await open(`Intro\n\n${callout('Lake')}`);
  const before = file();
  await focus(fieldOf('Admonition Content'));
  await changeBlock(1, (block) => ({ ...block, name: 'warning' }));
  const changed = file();
  expect(changed).not.toBe(before);
  await press(editor.UNDO_COMMAND, fieldOf('Admonition Content'));
  await press(editor.REDO_COMMAND, slide());
  expect(file()).toBe(changed);
});

it('shows the title of a callout that Redo brings back', async () => {
  await open(`Intro\n\n${callout('Low')}`);
  await changeBlock(1, (block) => ({
    ...block,
    attributes: { ...block.attributes, title: 'South' },
  }));
  const changed = file();
  await press(editor.UNDO_COMMAND);
  expect(fieldOf('Admonition Title').textContent).toBe('North');
  await press(editor.REDO_COMMAND);
  expect(fieldOf('Admonition Title').textContent).toBe('South');
  await capture();
  expect(file()).toBe(changed);
});

const quotesOf = (...names: string[]) =>
  `::::quotes{preset="1"}\n${names
    .map((name) => `:::quoteContent{author="${name}"}\nLake\n:::`)
    .join('\n')}\n::::`;
const quote = quotesOf('Ada');
const authors = () =>
  Array.from(
    container.querySelectorAll<HTMLElement>('[aria-label="Author Name"]'),
  );
const authorTexts = () => authors().map((field) => field.textContent);
type Section = ContainerDirective['children'][number];
const withAuthor = (section: Section, author: string): Section =>
  section.type === 'containerDirective'
    ? { ...section, attributes: { ...section.attributes, author } }
    : section;

it.each([
  ['adds one between them', ['Ada', 'Bea', 'Bob']],
  ['adds one after them', ['Ada', 'Bob', 'Bea']],
  ['puts two in place of the last one', ['Ada', 'Bea', 'Cee']],
  ['takes the first one away', ['Bob']],
])('keeps the quotes that stay when Redo %s', async (_, names) => {
  await open(`Intro\n\n${quotesOf('Ada', 'Bob')}`);
  const before = authors();
  await changeBlock(1, (block) => ({
    ...block,
    children: names.map((name) => withAuthor(block.children[0], name)),
  }));
  const changed = file();
  await press(editor.UNDO_COMMAND);
  await press(editor.REDO_COMMAND);
  expect(file()).toBe(changed);
  expect(authorTexts()).toEqual(names);
  for (const [index, name] of ['Ada', 'Bob'].entries()) {
    if (names.includes(name)) {
      expect(authors()[names.indexOf(name)]).toBe(before[index]);
    }
  }
  await focus(authors()[0]);
  await focus(slide());
  await capture();
  expect(file()).toBe(changed);
});

it.each([
  ['grid', boxes[4][1], 'Column 1 content', 'Column 2 content'],
  ['statement', boxes[6][1], 'Statement 1 content', 'Statement 2 content'],
])(
  'keeps the text of each %s when Redo changes their order',
  async (_, box, first, second) => {
    const [head, start, , end, foot] = box('').split('\n');
    await open([head, start, 'Lake', end, start, 'Hill', end, foot].join('\n'));
    await changeBlock(0, (block) => ({
      ...block,
      children: [...block.children].reverse(),
    }));
    const changed = file();
    const texts = () => [first, second].map((at) => fieldOf(at).textContent);
    await press(editor.UNDO_COMMAND);
    expect(texts()).toEqual(['Lake', 'Hill']);
    await press(editor.REDO_COMMAND);
    expect(texts()).toEqual(['Hill', 'Lake']);

    await focus(fieldOf(first));
    await typeIn(fieldOf(first), ' top');
    for (let count = 0; count < 5; count++) {
      await press(editor.UNDO_COMMAND, fieldOf(first));
    }
    expect(texts()).toEqual(['Hill', 'Lake']);
    await capture();
    expect(file()).toBe(changed);

    // Text that waits goes along with its section.
    await typeIn(fieldOf(first), ' top');
    await pressTimes(editor.UNDO_COMMAND, 5);
    expect(texts()).toEqual(['Lake', 'Hill top']);
  },
);

describe('while an author waits that its quote refused', () => {
  it('keeps it when Undo changes the author on the slide', async () => {
    await open(`Intro\n\n${quote}`);
    const before = file();
    await changeBlock(1, (block) => ({
      ...block,
      children: block.children.map((section) => withAuthor(section, 'Bea')),
    }));
    await press(editor.UNDO_COMMAND);
    await press(editor.REDO_COMMAND);
    expect(authorTexts()).toEqual(['Bea']);
    await refuse(authors()[0], 'Bea ', 'Cee');

    expect(await pressUntil(editor.UNDO_COMMAND, before)).toBeDefined();
    expect(authorTexts()).toEqual(['Bea Cee']);
    await expect(capture()).rejects.toThrow('This field holds one paragraph');
  });

  it.each([
    ['the slide', (first: string, second: string) => quotesOf(first, second)],
    [
      'grid cells',
      (first: string, second: string) =>
        `::::::gridContainer\n${[first, second]
          .map((author) => `:::::grid\n${quotesOf(author)}\n:::::`)
          .join('\n')}\n::::::`,
    ],
  ])('keeps it when Undo changes the order in %s', async (_, box) => {
    await open(`Intro\n\n${box('Ada', 'Bob')}`);
    await changeBlock(1, (block) => ({
      ...block,
      children: [...block.children].reverse(),
    }));
    const swapped = file();
    await refuse(authors()[0], 'Ada ', 'Cee');

    expect(await pressUntil(editor.UNDO_COMMAND, swapped)).toBeDefined();
    expect(authorTexts()).toEqual(['Ada Cee', 'Bob']);
    await expect(capture()).rejects.toThrow('This field holds one paragraph');
  });

  it('shows another quote that Redo brings back', async () => {
    await open(`Intro\n\n${quote}`);
    await refuse(authors()[0], 'Ada ', 'Cee');
    await changeBlock(1, (block) => ({
      ...block,
      children: [block.children[0], withAuthor(block.children[0], 'Bob')],
    }));
    await press(editor.UNDO_COMMAND);
    expect(authorTexts()).toEqual(['Ada Cee']);
    await press(editor.REDO_COMMAND);
    expect(authorTexts()).toEqual(['Ada Cee', 'Bob']);
    await expect(capture()).rejects.toThrow('This field holds one paragraph');
  });

  it('takes away another quote that Undo removes', async () => {
    await open(`Intro\n\n${quote}`);
    const before = file();
    await changeBlock(1, (block) => ({
      ...block,
      children: [block.children[0], withAuthor(block.children[0], 'Bob')],
    }));
    await press(editor.UNDO_COMMAND);
    await press(editor.REDO_COMMAND);
    expect(authorTexts()).toEqual(['Ada', 'Bob']);
    await refuse(authors()[0], 'Ada ', 'Cee');

    expect(await pressUntil(editor.UNDO_COMMAND, before)).toBeDefined();
    expect(authorTexts()).toEqual(['Ada Cee']);
    await expect(capture()).rejects.toThrow('This field holds one paragraph');
  });
});

it('keeps a callout in a tab open while Undo goes back and forth', async () => {
  await open(`Intro\n\n${boxes[1][1](`Lake\n\n${callout('Low')}`)}`);
  const before = file();
  await typeAndLeave('Admonition Content', ' tide');
  await focus(fieldOf('Visit tab content'));
  await typeIn(fieldOf('Visit tab content'), ' shore');
  await focus(slide());
  const typed = file();
  const field = fieldOf('Admonition Content');

  expect(await pressUntil(editor.UNDO_COMMAND, before)).toBeDefined();
  expect(fieldOf('Admonition Content')).toBe(field);
  expect(field.textContent).toBe('Low');
  expect(await pressUntil(editor.REDO_COMMAND, typed)).toBeDefined();
  expect(fieldOf('Admonition Content')).toBe(field);
  expect(field.textContent).toBe('Low tide');
});

it('brings text back on the slide that Undo took back in its tab', async () => {
  await open(`Intro\n\n${boxes[1][1]('Lake')}`);
  const label = 'Visit tab content';
  await typeAndLeave(label, ' shore');
  const typed = file();
  await focus(fieldOf(label));
  for (let count = 0; count < 5; count++) {
    if (fieldOf(label).textContent === 'Lake') break;
    await press(editor.UNDO_COMMAND, fieldOf(label));
  }
  expect(fieldOf(label).textContent).toBe('Lake');
  await focus(slide());
  expect(file()).not.toContain('shore');
  expect(await pressUntil(editor.UNDO_COMMAND, typed)).toBeDefined();
  expect(fieldOf(label).textContent).toBe('Lake shore');
});

it('leaves the cursor in a callout while Undo changes the tabs', async () => {
  await open(`${callout('Low')}\n\n${boxes[1][1]('Lake')}`);
  await typeAndLeave('Visit tab content', ' shore');
  await click('Add tab');
  await editor.act(async () => {
    fireEvent.keyDown(document.activeElement ?? document.body, {
      key: 'Escape',
    });
  });
  await wait(300);
  const field = fieldOf('Admonition Content');
  await focus(field);
  const focused = [];
  for (let count = 0; count < 12; count++) {
    await press(editor.UNDO_COMMAND, field);
    focused.push(document.activeElement?.getAttribute('aria-label'));
  }
  expect(fieldOf('Visit tab content').textContent).toBe('Lake');
  expect(container.querySelectorAll('[role=tab]')).toHaveLength(1);
  expect(focused).toEqual(focused.map(() => 'Admonition Content'));
});

it('keeps a line break beside a table when Redo brings it back', async () => {
  await open(`Intro\n\n${boxes[1][1](`Lake\n\n${table}`)}`);
  const before = file();
  await changeBlock(1, (block) => ({
    ...block,
    children: block.children.map((section) =>
      section.type === 'containerDirective'
        ? {
            ...section,
            children: [
              {
                type: 'paragraph',
                children: [
                  { type: 'text', value: 'Low water' },
                  { type: 'break' },
                  { type: 'text', value: 'at noon' },
                ],
              },
              ...section.children.slice(1),
            ],
          }
        : section,
    ),
  }));
  const changed = file();
  expect(changed).toContain('Low water\\\nat noon');
  await press(editor.UNDO_COMMAND);
  expect(file()).toBe(before);
  await press(editor.REDO_COMMAND);
  expect(file()).toBe(changed);
  expect(fieldOf('Visit tab content').textContent).toContain('at noon');
});

it.each([
  ['a setting', false],
  ['a setting and a report of its cursor', true],
])(
  'brings %s of the slide back while a field has the cursor',
  async (_, isReported) => {
    await open(`Intro\n\n${callout('Lake')}`);
    const before = file();
    const field = fieldOf('Admonition Content');
    await focus(field);
    await edit(
      slide(),
      () => {
        const node = editor.$getRoot().getChildAtIndex(1);
        if (!editor.$isDirectiveNode(node)) throw new Error('Missing block');
        node.setMdastNode({
          ...(node.getMdastNode() as ContainerDirective),
          name: 'warning',
        });
      },
      ['history-push', 'skip-dom-selection'],
    );
    const changed = file();
    if (isReported) {
      await edit(slide(), () => editor.$getRoot().selectStart(), [
        'historic',
        'skip-dom-selection',
      ]);
    }
    expect(document.activeElement).toBe(field);
    for (const [command, wanted] of [
      [editor.UNDO_COMMAND, before],
      [editor.REDO_COMMAND, changed],
    ] as const) {
      for (let count = 0; count < 4 && file() !== wanted; count++) {
        await pressAtOnce(field, command);
      }
      expect(file()).toBe(wanted);
    }
  },
);
