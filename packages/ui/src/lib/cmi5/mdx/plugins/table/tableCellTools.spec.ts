import {
  edit,
  EDITABLE,
  editor,
  getLexicalEditor,
  leave,
  setUpEditor,
  withSlide,
} from '../../../../bugCases/editorHarness.spec.helper';

setUpEditor({ plugins: ['directives'], replacesSlide: true });

const YELLOW = 'background-color: #fffc66';
/** A table with a cell for a lake, which can have a style and other attributes. */
const table = (
  style = '',
  { lake = 'Garda', attributes = 'class="rc5-table"' } = {},
) =>
  `<table ${attributes}><thead><tr><th>Lake</th><th>Depth</th></tr></thead>` +
  '<tbody><tr><td>Como</td><td>one</td></tr>' +
  `<tr><td${style && ` style="${style}"`}>${lake}</td><td>two</td></tr></tbody></table>`;
const places: [string, (content: string) => string][] = [
  ['on the slide', (content) => `Intro\n\n${content}\n\nOutro`],
  [
    'in a tip',
    (content) =>
      `Intro\n\n:::note{title="Trip"}\nInside\n\n${content}\n:::\n\nOutro`,
  ],
  [
    'in a tip inside a tip',
    (content) =>
      `Intro\n\n::::note{title="Day"}\nOuter\n\n:::note{title="Trip"}\nInside\n\n${content}\n:::\n::::\n\nOutro`,
  ],
];

type Page = { container: HTMLElement; getMarkdown: () => string };

const fieldOf = ({ container }: Page, text: string) => {
  const field = Array.from(container.querySelectorAll(`td ${EDITABLE}`)).find(
    (element) => element.textContent === text,
  );
  if (!(field instanceof HTMLElement)) throw new Error(`No cell with ${text}`);
  return field;
};

/** Puts the cursor into a cell, as a click on its text does. */
const enter = (field: HTMLElement) =>
  editor.act(async () => {
    field.focus();
    field.click();
  });

/** Presses a control with the mouse, which first moves the focus to it. */
const press = async (label: string) => {
  const control = document.querySelector(`[aria-label="${label}"]`);
  if (!(control instanceof HTMLElement)) throw new Error(`No ${label}`);
  await editor.act(async () => {
    const down = new MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true,
    });
    if (control.dispatchEvent(down)) control.focus();
  });
  if (!control.isConnected) throw new Error(`${label} went away when pressed`);
  await editor.act(async () => control.click());
};
const pickYellow = async () => {
  await press('split');
  await press('Pick #fffc66');
};
const clearColor = async () => {
  await press('split');
  await press('No background color (clear)');
};

const type = (field: HTMLElement, text: string) =>
  edit(field, () => {
    editor.$getRoot().selectEnd().insertText(text);
  });
const send = ({ container }: Page, name: 'UNDO_COMMAND' | 'REDO_COMMAND') =>
  editor.act(async () => {
    getLexicalEditor(container.querySelector(EDITABLE)).dispatchCommand(
      editor[name],
      undefined,
    );
  });

const colorOf = (page: Page) =>
  fieldOf(page, 'Garda').closest('td')?.style.backgroundColor;

describe.each(places)('the tools of a table cell %s', (_, place) => {
  const open = (content: string, run: (page: Page) => Promise<void>) =>
    withSlide(place(content), run);

  it.each([
    ['an alignment', () => press('Align Center'), 'text-align: center'],
    ['a color', pickYellow, YELLOW],
  ])('save %s at once', async (_, choose, style) => {
    await open(table(), async (page) => {
      await enter(fieldOf(page, 'Garda'));
      await choose();
      expect(page.getMarkdown()).toBe(place(table(style)));
    });
  });

  it.each([
    ['an alignment', () => press('Align Center'), 'text-align: center'],
    ['a color', pickYellow, YELLOW],
  ])('save %s with the text typed around it', async (_, choose, style) => {
    await open(table(), async (page) => {
      const field = fieldOf(page, 'Garda');
      await enter(field);
      await type(field, ' lake');
      await choose();
      await type(field, ' now');
      await leave(field);
      const lake = 'Garda lake now';
      expect(page.getMarkdown()).toBe(place(table(style, { lake })));
    });
  });

  it('change only the color of a cell and keep its other styles', async () => {
    const styles = 'width: 30%; background: url(lake.png); color: navy';
    await open(table(styles), async (page) => {
      await enter(fieldOf(page, 'Garda'));
      await pickYellow();
      expect(page.getMarkdown()).toBe(place(table(`${styles}; ${YELLOW}`)));
      await enter(fieldOf(page, 'Garda'));
      await clearColor();
      expect(page.getMarkdown()).toBe(place(table(styles)));
    });
  });

  it('replace a color wherever it is in the style', async () => {
    const before = 'width: 30%; background-color: red; color: navy';
    await open(table(before), async (page) => {
      await enter(fieldOf(page, 'Garda'));
      await pickYellow();
      expect(page.getMarkdown()).toBe(
        place(table(`width: 30%; color: navy; ${YELLOW}`)),
      );
    });
  });

  it('remove a color', async () => {
    await open(table(YELLOW), async (page) => {
      await enter(fieldOf(page, 'Garda'));
      await clearColor();
      expect(page.getMarkdown()).toBe(place(table()));
      expect(colorOf(page)).toBe('transparent');
    });
  });

  it('show the stripe again where a cell has no color', async () => {
    const attributes =
      'data-striped="true" data-stripe-odd="#d6e4f7" data-stripe-even="#ffffff" ' +
      'style="--stripe-odd: #d6e4f7; --stripe-even: #ffffff;" class="rc5-table"';
    await open(table('', { attributes }), async (page) => {
      const stripe = colorOf(page);
      expect(stripe).toBe('rgb(255, 255, 255)');
      const before = page.getMarkdown();
      await enter(fieldOf(page, 'Garda'));
      await clearColor();
      expect(colorOf(page)).toBe(stripe);
      await enter(fieldOf(page, 'Garda'));
      await pickYellow();
      expect(colorOf(page)).toBe('rgb(255, 252, 102)');
      expect(page.getMarkdown()).toBe(
        before.replace('<td>Garda', `<td style="${YELLOW}">Garda`),
      );
    });
  });

  it.each([
    ['an alignment', () => press('Align Center'), 'text-align: center'],
    ['a color', pickYellow, YELLOW],
  ])('let Undo and Redo change %s', async (_, choose, style) => {
    await open(table(), async (page) => {
      await enter(fieldOf(page, 'Garda'));
      await choose();
      const changed = place(table(style));
      expect(page.getMarkdown()).toBe(changed);
      const pressUntil = async (
        name: 'UNDO_COMMAND' | 'REDO_COMMAND',
        text: string,
      ) => {
        for (let count = 0; count < 5; count += 1) {
          if (page.getMarkdown() === text) return;
          await send(page, name);
        }
        expect(page.getMarkdown()).toBe(text);
      };
      await pressUntil('UNDO_COMMAND', place(table()));
      expect(colorOf(page)).toBe('transparent');
      await pressUntil('REDO_COMMAND', changed);
    });
  });

  /** Presses a key for Undo or Redo with the cursor in the cell. */
  const sendIn = (
    field: HTMLElement,
    name: 'UNDO_COMMAND' | 'REDO_COMMAND',
    presses = 1,
  ) =>
    editor.act(async () => {
      for (let press = 0; press < presses; press += 1) {
        getLexicalEditor(field).dispatchCommand(editor[name], undefined);
      }
    });
  /** The history of a cell starts with the text that it shows first. */
  const start = async (field: HTMLElement) => {
    await enter(field);
    await edit(field, () => {
      editor.$getRoot().selectEnd();
    });
  };

  it('let Undo in the cell take back its text and leave the alignment', async () => {
    await open(table(), async (page) => {
      const field = fieldOf(page, 'Garda');
      await start(field);
      await press('Align Center');
      await type(field, ' lake');
      const aligned = (lake: string) =>
        place(table('text-align: center', { lake }));
      for (let press = 0; press < 3; press += 1) {
        await sendIn(field, 'UNDO_COMMAND');
        expect(field.textContent).toBe('Garda');
        expect(page.getMarkdown()).toBe(aligned('Garda'));
      }
      await sendIn(field, 'REDO_COMMAND');
      expect(field.textContent).toBe('Garda lake');
      await leave(field);
      expect(page.getMarkdown()).toBe(aligned('Garda lake'));
    });
  });

  it.each([
    ['after the cell was left', ''],
    ['before an alignment', 'text-align: center'],
  ])('let Redo in the cell bring back text typed %s', async (_, style) => {
    await open(table(), async (page) => {
      const field = fieldOf(page, 'Garda');
      await start(field);
      await type(field, ' lake');
      if (style) await press('Align Center');
      else await leave(field);
      await enter(field);
      await sendIn(field, 'UNDO_COMMAND', 2);
      expect(field.textContent).toBe('Garda');
      await sendIn(field, 'REDO_COMMAND', 2);
      await leave(field);
      expect(fieldOf(page, 'Garda lake').isConnected).toBe(true);
      expect(page.getMarkdown()).toBe(
        place(table(style, { lake: 'Garda lake' })),
      );
    });
  });

  it.each([
    ['alignment', '', () => press('Align Center'), 'text-align: center'],
    ['color', '', pickYellow, YELLOW],
    ['alignment', 'text-align: center', () => press('Align Left'), ''],
    ['color', YELLOW, clearColor, ''],
  ])(
    'let Undo take back the %s of a cell with "%s" that is chosen twice',
    async (_, before, choose, after) => {
      await open(table(before), async (page) => {
        await enter(fieldOf(page, 'Garda'));
        await choose();
        await enter(fieldOf(page, 'Garda'));
        await choose();
        expect(page.getMarkdown()).toBe(place(table(after)));
        await undoIn(page, 'Garda');
        expect(page.getMarkdown()).toBe(place(table(before)));
      });
    },
  );

  /** Presses Undo with the cursor in a cell. */
  const undoIn = async (page: Page, text: string) => {
    const field = fieldOf(page, text);
    await enter(field);
    await sendIn(field, 'UNDO_COMMAND');
  };

  it('let Undo in another cell take back a change of the same table', async () => {
    await open(table(), async (page) => {
      await enter(fieldOf(page, 'Garda'));
      await press('Align Center');
      await undoIn(page, 'Como');
      expect(page.getMarkdown()).toBe(place(table()));
    });
  });

  it('let Undo in a cell leave text elsewhere on the slide', async () => {
    await open(table(), async (page) => {
      await edit(page.container.querySelector(EDITABLE), () => {
        editor.$getRoot().selectEnd().insertText(' end');
      });
      const typed = `${place(table())} end`;
      expect(page.getMarkdown()).toBe(typed);
      await undoIn(page, 'Garda');
      expect(page.getMarkdown()).toBe(typed);
    });
  });

  it('let Undo in a cell leave the alignment in another table', async () => {
    const other = table('', { lake: 'Iseo' });
    await open(`${table()}\n\n${other}`, async (page) => {
      await enter(fieldOf(page, 'Garda'));
      await press('Align Center');
      const aligned = place(`${table('text-align: center')}\n\n${other}`);
      expect(page.getMarkdown()).toBe(aligned);
      await undoIn(page, 'Iseo');
      expect(page.getMarkdown()).toBe(aligned);
    });
  });
});
