import { createTheme, ThemeProvider } from '@mui/material';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { DirectiveEditorProps } from '@mdxeditor/editor';
import { $getRoot, createEditor, DecoratorNode, LexicalEditor } from 'lexical';
import type { ContainerDirective } from 'mdast-util-directive';
import { useEffect, useReducer } from 'react';
import { getFieldDrafts, useFieldAttachment } from '../../../../forms/autoSave';
import * as conversion from '../../util/conversion';
import { TabsEditor } from './TabsEditor';

const mockModes = { isPlayback: false, readOnly: false };

/** Stands for the document of the slide, which holds the block. */
const mockSlide: {
  editor?: LexicalEditor;
  text: string;
  readers: Set<(text: string) => void>;
} = { text: '', readers: new Set() };

const mockRealm = {
  getValue: (cell: string) =>
    cell === 'root editor' ? mockSlide.editor : mockSlide.text,
  sub: (_cell: string, reader: (text: string) => void) => {
    mockSlide.readers.add(reader);
    return () => mockSlide.readers.delete(reader);
  },
};

jest.mock('@mdxeditor/editor', () => {
  const lexical: typeof import('lexical') = jest.requireActual('lexical');
  class DirectiveNode extends lexical.DecoratorNode<null> {
    static override getType() {
      return 'directive';
    }
    static override importJSON(): DirectiveNode {
      throw new Error('No case pastes a block');
    }
    static override clone(node: DirectiveNode) {
      return new DirectiveNode(node.mdastNode, node.__key);
    }
    mdastNode: ContainerDirective;
    constructor(node: ContainerDirective, key?: string) {
      super(key);
      this.mdastNode = node;
    }
    getMdastNode() {
      return this.mdastNode;
    }
    setMdastNode(node: ContainerDirective) {
      this.getWritable().mdastNode = node;
    }
    override createDOM() {
      return globalThis.document.createElement('div');
    }
    override updateDOM() {
      return false;
    }
    override decorate() {
      return null;
    }
  }
  return {
    DirectiveNode,
    $createDirectiveNode: (node: ContainerDirective) => new DirectiveNode(node),
    $isDirectiveNode: (node: unknown) => node instanceof DirectiveNode,
    NESTED_EDITOR_UPDATED_COMMAND: lexical.createCommand(),
    markdown$: 'markdown',
    rootEditor$: 'root editor',
    useCellValues: () => [mockModes.isPlayback, mockModes.readOnly, []],
    useRealm: () => mockRealm,
  };
});
jest.mock('../shared/RC5NestedLexicalEditor', () => ({
  RC5NestedLexicalEditor: () => null,
}));
jest.mock('../../../../hooks/useBackgroundColors', () => ({
  useBackgroundColors: () => ({
    backgroundColor: '',
    setOverrideColor: jest.fn(),
  }),
}));
jest.mock('../../contexts/PresentationContext', () => ({
  useCoursePresentation: () => ({}),
}));
jest.mock('../shared/BlockAppearanceForm', () => ({
  BlockAppearanceForm: () => null,
}));
jest.mock('../../../../colors/ColorSelectionPopover', () => ({
  ColorSelectionPopover: () => null,
}));
// The UI test setup stubs the ESM serializers, so load the real ones for round trips.
jest.mock('../../util/conversion', () => {
  const load = process.getBuiltinModule('module').createRequire(__filename);
  for (const name of [
    'mdast-util-directive',
    'mdast-util-from-markdown',
    'mdast-util-frontmatter',
    'mdast-util-gfm-strikethrough',
    'mdast-util-gfm-table',
    'mdast-util-gfm-task-list-item',
    'mdast-util-math',
    'mdast-util-mdx-jsx',
    'mdast-util-to-markdown',
    'micromark-extension-gfm-strikethrough',
  ]) {
    jest.doMock(name, () => load(name));
  }
  return jest.requireActual('../../util/conversion');
});
jest.mock('../../../markdown/MarkDownParser', () => ({
  parseStyleString: () => ({}),
}));

const load = process.getBuiltinModule('module').createRequire(__filename);
const { fromMarkdown }: typeof import('mdast-util-from-markdown') = load(
  'mdast-util-from-markdown',
);

function readBlock(markdown: string) {
  const [block] = fromMarkdown(markdown, {
    extensions: [
      load('micromark-extension-directive').directive(),
      load('micromark-extension-highlight-mark').highlightMark(),
      load('micromark-extension-math').math(),
      load('micromark-extension-gfm-footnote').gfmFootnote(),
      load('micromark-extension-gfm-strikethrough').gfmStrikethrough(),
      load('micromark-extension-mdx-jsx').mdxJsx(),
    ],
    mdastExtensions: [
      load('mdast-util-directive').directiveFromMarkdown(),
      load('mdast-util-highlight-mark').highlightMarkFromMarkdown,
      load('mdast-util-math').mathFromMarkdown(),
      load('mdast-util-gfm-footnote').gfmFootnoteFromMarkdown(),
      load('mdast-util-gfm-strikethrough').gfmStrikethroughFromMarkdown(),
      load('mdast-util-mdx-jsx').mdxJsxFromMarkdown(),
    ],
  }).children;
  if (block.type !== 'containerDirective') throw new Error('Expected a block');
  return block;
}

const { DirectiveNode } = jest.requireMock('@mdxeditor/editor');
type BlockNode = DecoratorNode<unknown> & {
  getMdastNode: () => ContainerDirective;
  setMdastNode: (node: ContainerDirective) => void;
};
const Editor = TabsEditor as unknown as React.FC<
  DirectiveEditorProps<ContainerDirective>
>;
const theme = {
  ...createTheme(),
  breadcrumbs: {},
  button: {},
  input: {},
  nav: {},
};

/** Shows the first block of the editor, as the slide does. */
function Slide({ editor }: { editor: LexicalEditor }) {
  const [, redraw] = useReducer((count: number) => count + 1, 0);
  useEffect(() => editor.registerUpdateListener(redraw), [editor]);
  const node = blockNode(editor);
  if (!node) return null;
  return (
    <Editor
      key={node.getKey()}
      {...({
        mdastNode: node.getMdastNode(),
        lexicalNode: node,
        parentEditor: editor,
      } as unknown as DirectiveEditorProps<ContainerDirective>)}
    />
  );
}

const blockNode = (editor: LexicalEditor) =>
  editor
    .getEditorState()
    .read(() => $getRoot().getFirstChild<BlockNode>() ?? undefined);

let editor: LexicalEditor;

/** The Markdown of the block, as a save writes it. */
function written() {
  const node = blockNode(editor);
  if (!node) throw new Error('The slide has no block');
  return conversion
    .convertMdastToMarkdown(node.getMdastNode(), [
      load('mdast-util-gfm-footnote').gfmFootnoteToMarkdown(),
    ])
    .trimEnd();
}

/** Changes the slide as another part of the editor would. */
const changeBlock = (change: (node: BlockNode) => void) =>
  act(async () => {
    editor.update(
      () => {
        const node = $getRoot().getFirstChild<BlockNode>();
        if (node) change(node);
      },
      { discrete: true },
    );
  });

function open(markdown: string) {
  editor = createEditor({
    nodes: [DirectiveNode],
    onError: (error) => {
      throw error;
    },
  });
  const page = document.createElement('div');
  editor.setRootElement(page);
  editor.update(
    () => {
      $getRoot()
        .clear()
        .append(new DirectiveNode(readBlock(markdown)));
    },
    { discrete: true },
  );
  mockSlide.editor = editor;
  mockSlide.text = markdown;
  // The slide writes its text after each change of its nodes.
  editor.registerUpdateListener(() => {
    if (!blockNode(editor)) return;
    mockSlide.text = written();
    mockSlide.readers.forEach((reader) => reader(mockSlide.text));
  });
  return render(
    <ThemeProvider theme={theme}>
      <Slide editor={editor} />
    </ThemeProvider>,
  );
}

const tab = (title: string, body: string) =>
  `:::tabContent{title="${title}"}\n${body}\n:::`;
const block = (...tabs: string[]) => `::::tabs\n${tabs.join('\n\n')}\n::::`;
const visit = tab('Visit', 'Lake');
const stay = tab('Stay', 'Hill');
const eat = tab('Eat', 'Bread');

const button = (name: string) => screen.getByRole('button', { name });
const names = () => screen.getAllByRole('tab').map((item) => item.textContent);
/** The change waits for the fields of the slide, so it ends a moment later. */
const press = async (name: string, detail = 1) => {
  const move = name.startsWith('Move tab');
  if (move) fireEvent.click(button('Tabs settings'));
  await act(async () => {
    fireEvent.click(
      move ? screen.getByRole('menuitem', { name }) : button(name),
      { detail },
    );
  });
};
const choose = (name: string) =>
  fireEvent.click(screen.getByRole('tab', { name }));

const nameField = () =>
  screen.getByRole('textbox', { name: 'Name of the tab' });

async function rename(name: string) {
  await press('Rename tab');
  const field = nameField();
  fireEvent.change(field, { target: { value: name } });
  await act(async () => {
    fireEvent.keyDown(field, { key: 'Enter' });
  });
}

beforeEach(() => {
  mockModes.isPlayback = false;
  mockModes.readOnly = false;
  mockSlide.readers.clear();
});

async function addTab() {
  await press('Add tab');
  await act(async () => {
    fireEvent.keyDown(nameField(), { key: 'Enter' });
  });
}

const changes: [string, () => Promise<void>, string[]][] = [
  ['Rename', () => rename('Go'), ['Visit', 'Go', 'Eat']],
  ['Move left', () => press('Move tab left'), ['Stay', 'Visit', 'Eat']],
  ['Move right', () => press('Move tab right'), ['Visit', 'Eat', 'Stay']],
  ['Add', addTab, ['Visit', 'Stay', 'New Tab', 'Eat']],
  ['Remove', () => press('Remove tab'), ['Visit', 'Eat']],
];

it.each(changes)(
  '%s keeps the id, classes and other attributes',
  async (_name, change, titles) => {
    const opening = '::::tabs{#plan .wide.tall contentWidth="medium" note="a"}';
    const marked = (title: string, body: string) =>
      `:::tabContent{#${title.toLowerCase()} .side title="${title}" textAlign="center" kind="walk"}\n${body}\n:::`;
    open(
      `${opening}\n${[
        marked('Visit', 'Lake'),
        marked('Stay', 'Hill'),
        marked('Eat', 'Bread'),
      ].join('\n\n')}\n::::`,
    );
    choose('Stay');
    await change();
    expect(names()).toEqual(titles);

    const text = written();
    expect(text.split('\n')[0]).toBe(opening);
    for (const [name, body] of [
      ['Visit', 'Lake'],
      ['Stay', 'Hill'],
      ['Eat', 'Bread'],
    ]) {
      if (name === 'Stay' && !titles.includes('Stay')) continue;
      expect(text).toContain(marked(name, body));
    }
    if (titles.includes('Go')) {
      expect(text).toContain(marked('Stay', 'Hill').replace('"Stay"', '"Go"'));
    }
  },
);

it('keeps marks, math, footnotes and HTML in the tabs', async () => {
  const body =
    'Plain ==marked== $x^2$ ~~gone~~ <span style="color: red">colored</span>[^n]\n\n$$\ny^2\n$$\n\n[^n]: Note';
  open(block(tab('Visit', body), stay));
  await rename('Go');
  await press('Move tab right');
  await press('Remove tab');
  await press('Undo');
  expect(written()).toBe(block(stay, tab('Go', body)));
});

it('writes special characters of a name so that they come back', async () => {
  const name = 'Tea & "cake" <hot> {now}';
  open(block(visit, stay));
  await rename(name);
  expect(names()).toEqual([name, 'Stay']);
  expect(written()).toBe(
    `::::tabs\n:::tabContent{title="Tea & &#x22;cake&#x22; <hot> {now}"}\nLake\n:::\n\n${stay}\n::::`,
  );
  expect(readBlock(written()).children[0]).toMatchObject({
    attributes: { title: name },
  });
});

it('shows a tab without a name as Untitled and leaves its name alone', async () => {
  const unnamed = ':::tabContent\nLake\n:::';
  open(block(unnamed, stay));
  expect(names()).toEqual(['Untitled', 'Stay']);
  await press('Rename tab');
  const field = nameField();
  expect(field).toHaveProperty('value', '');
  await act(async () => {
    fireEvent.keyDown(field, { key: 'Enter' });
  });
  expect(written()).toBe(block(unnamed, stay));

  choose('Stay');
  await rename('');
  expect(names()).toEqual(['Untitled', 'Untitled']);
  expect(readBlock(written()).children[1]).toMatchObject({
    attributes: { title: '' },
  });
});

it('asks a surrounding container to save after each change', async () => {
  open(block(visit, stay));
  const { NESTED_EDITOR_UPDATED_COMMAND } =
    jest.requireMock('@mdxeditor/editor');
  const saves: string[] = [];
  editor.registerCommand(
    NESTED_EDITOR_UPDATED_COMMAND,
    () => {
      saves.push(written());
      return true;
    },
    0,
  );
  await press('Move tab right');
  await press('Remove tab');
  await press('Undo');
  expect(saves).toEqual([block(stay, visit), block(stay), block(stay, visit)]);
});

/** A field on the slide whose text still has to be saved. */
function WaitingField({ settle }: { settle: () => Promise<void> }) {
  const field = useFieldAttachment(editor, 'waiting', () => undefined);
  useEffect(() => {
    const connection = field?.connect(settle);
    connection?.change('typed');
    return connection?.disconnect;
  }, [field, settle]);
  return null;
}

/** Opens a slide with a waiting field, and gives what ends the wait. */
function openWaiting(markdown: string) {
  let end: (reason?: string) => void = () => undefined;
  const settled = new Promise<void>((resolve, reject) => {
    end = (reason) => (reason ? reject(new Error(reason)) : resolve());
  });
  const settle = () => settled;
  const view = open(markdown);
  const show = ({ hasBlock = true, hasField = true }) =>
    view.rerender(
      <ThemeProvider theme={theme}>
        {hasBlock && <Slide editor={editor} />}
        {hasField && <WaitingField settle={settle} />}
      </ThemeProvider>,
    );
  show({});
  return {
    leave: () => show({ hasBlock: false }),
    close: () => show({ hasField: false }),
    end: (reason?: string) => act(async () => end(reason)),
  };
}

it('changes nothing and says why when a field cannot be saved', async () => {
  const { end } = openWaiting(block(visit, stay));
  await press('Remove tab');
  await end('This field holds one line.');
  expect(screen.getByRole('alert').textContent).toContain(
    'Nothing was changed. A field on this slide could not be saved. This field holds one line.',
  );
  expect(written()).toBe(block(visit, stay));
  fireEvent.click(button('Close'));
  expect(screen.queryByRole('alert')).toBeNull();
});

it('changes the tabs after a field closed with text it could not save', async () => {
  const { close } = openWaiting(block(visit, stay));
  close();
  await press('Move tab right');
  expect(written()).toBe(block(stay, visit));
  // The text stays on record, so that it can still be saved elsewhere.
  expect(getFieldDrafts(editor)).toMatchObject([{ values: 'typed' }]);
});

it('takes a second press as part of the change that still waits', async () => {
  const { end } = openWaiting(block(visit, stay, eat));
  await press('Remove tab');
  await press('Remove tab');
  await press('Move tab right');
  expect(written()).toBe(block(visit, stay, eat));
  await end();
  expect(written()).toBe(block(stay, eat));
});

it('changes nothing when the tabs changed while a field was saved', async () => {
  const { end } = openWaiting(block(visit, stay));
  await press('Remove tab');
  const other = block(eat, visit, stay);
  await changeBlock((node) => node.setMdastNode(readBlock(other)));
  await end();
  expect(screen.getByRole('alert').textContent).toContain(
    'The block changed in the meantime.',
  );
  expect(written()).toBe(other);
});

it('changes nothing when the slide was left while a field was saved', async () => {
  const { leave, end } = openWaiting(block(visit, stay));
  await press('Remove tab');
  leave();
  await end();
  expect(written()).toBe(block(visit, stay));
});

it('changes nothing when the block cannot be written', async () => {
  open(block(visit, stay));
  const convert = jest
    .spyOn(conversion, 'convertMdastToMarkdown')
    .mockImplementationOnce(() => {
      throw new Error('Unsupported content');
    });
  await press('Remove tab');
  convert.mockRestore();
  expect(screen.getByRole('alert').textContent).toContain(
    'Nothing was changed. Unsupported content',
  );
  expect(written()).toBe(block(visit, stay));
  await press('Remove tab');
  expect(written()).toBe(block(stay));
});

it('removes one tab for a double click', async () => {
  open(block(visit, stay, eat));
  await press('Remove tab', 1);
  await press('Remove tab', 2);
  expect(written()).toBe(block(stay, eat));
});

it('does not offer to remove the last tab', async () => {
  open(block(visit, stay));
  await press('Remove tab');
  expect(names()).toEqual(['Stay']);
  expect(screen.queryByRole('button', { name: 'Remove tab' })).toBeNull();
});

it('puts a removed tab back and opens it', async () => {
  open(block(visit, stay, eat));
  choose('Eat');
  await press('Remove tab');
  expect(screen.getByRole('status').textContent).toContain('Section removed');
  await press('Undo');
  expect(written()).toBe(block(visit, stay, eat));
  expect(screen.getByRole('tab', { selected: true }).textContent).toBe('Eat');
  expect(screen.queryByRole('status')).toBeNull();
});

it('ends the offer to put a tab back once the slide changes', async () => {
  open(block(visit, stay, eat));
  await press('Remove tab');
  await changeBlock((node) =>
    node.setMdastNode(readBlock(block(stay, tab('Eat', 'Soup')))),
  );
  expect(screen.queryByRole('status')).toBeNull();
  expect(written()).toBe(block(stay, tab('Eat', 'Soup')));
});

it('puts nothing back over tabs that changed without a word from the slide', async () => {
  open(block(visit, stay, eat));
  await press('Remove tab');
  // A slide that cannot be written does not tell about its changes.
  mockSlide.readers.clear();
  await changeBlock((node) =>
    node.setMdastNode(readBlock(block(stay, tab('Eat', 'Soup')))),
  );
  await press('Undo');
  expect(screen.queryByRole('status')).toBeNull();
  expect(screen.getByRole('alert').textContent).toContain(
    'The block changed after the section was removed.',
  );
  expect(written()).toBe(block(stay, tab('Eat', 'Soup')));
});

it.each([
  ['a read only slide', { isPlayback: false, readOnly: true }],
  ['playback', { isPlayback: true, readOnly: false }],
])('shows only the tabs in %s', (_name, modes) => {
  Object.assign(mockModes, modes);
  open(block(visit, stay));
  expect(names()).toEqual(['Visit', 'Stay']);
  for (const name of [/^Rename/, /^Move/, /^Add/, /^Remove/]) {
    expect(screen.queryByRole('button', { name })).toBeNull();
  }
});

it('shows a tab without a name to a learner as it is stored', () => {
  mockModes.isPlayback = true;
  open(block(':::tabContent\nLake\n:::', stay));
  expect(names()).toEqual(['', 'Stay']);
});

it.each([
  ['no tabs', '::::tabs\n::::'],
  ['loose text', '::::tabs\nLoose\n::::'],
  ['loose text between tabs', block(visit, 'Loose', stay)],
])('leaves out the buttons for %s', (_name, markdown) => {
  open(markdown);
  expect(screen.queryByRole('button', { name: 'Add tab' })).toBeNull();
});

it('keeps Add tab after the list and before Remove tab', () => {
  open(block(tab('Visit', 'Start'), stay));
  const add = screen.getByRole('button', { name: 'Add tab' });
  const list = screen.getByRole('tablist');
  const remove = screen.getByRole('button', { name: 'Remove tab' });
  expect(add.textContent).toBe('Add tab');
  expect(remove.textContent).toBe('Remove tab');
  expect(
    list.compareDocumentPosition(add) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(
    add.compareDocumentPosition(remove) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
});
