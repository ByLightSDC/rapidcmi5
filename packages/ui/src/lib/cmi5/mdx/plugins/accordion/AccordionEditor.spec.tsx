import { createTheme, ThemeProvider } from '@mui/material';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { DirectiveEditorProps } from '@mdxeditor/editor';
import { $getRoot, createEditor, DecoratorNode, LexicalEditor } from 'lexical';
import type { ContainerDirective } from 'mdast-util-directive';
import { useEffect, useReducer } from 'react';
import * as conversion from '../../util/conversion';
import { StepContentEditor } from '../steps/StepContentEditor';
import { StepsEditor } from '../steps/StepsEditor';
import { AccordionContentEditor } from './AccordionContentEditor';
import { AccordionEditor } from './AccordionEditor';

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

/** The editor of a section, by the name of the section. */
const mockEditors: Record<string, unknown> = {};

/** What the content of a section shows, by the label of its field. */
const mockContents: Record<string, React.ReactNode> = {};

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
    MockBlock: jest.requireActual('react').createContext(undefined),
    $createDirectiveNode: (node: ContainerDirective) => new DirectiveNode(node),
    $isDirectiveNode: (node: object) => 'getMdastNode' in node,
    NESTED_EDITOR_UPDATED_COMMAND: lexical.createCommand(),
    markdown$: 'markdown',
    rootEditor$: 'root editor',
    useCellValues: () => [mockModes.isPlayback, mockModes.readOnly, []],
    Cell: jest.fn(),
    useMdastNodeUpdater: () => jest.fn(),
    useRealm: () => mockRealm,
  };
});
// The nested editor of a block shows an editor for each of its sections.
jest.mock('../shared/RC5NestedLexicalEditor', () => {
  const { useContext } = jest.requireActual('react');
  const { MockBlock: Block } = jest.requireMock('@mdxeditor/editor');
  return {
    RC5NestedLexicalEditor: ({
      ownsBlock,
      contentEditableProps,
    }: {
      ownsBlock?: boolean;
      contentEditableProps?: { 'aria-label'?: string };
    }) => {
      const block = useContext(Block);
      if (!ownsBlock) {
        return mockContents[contentEditableProps?.['aria-label'] ?? ''] ?? null;
      }
      const nodes = block.children.map(
        (section: ContainerDirective, index: number) => ({
          getKey: () => index,
          getMdastNode: () => section,
          getParent: () => ({
            getChildren: () => nodes,
            getChildrenKeys: () => [...nodes.keys()],
          }),
        }),
      );
      return block.children.map((section: ContainerDirective, key: number) => {
        const Section = mockEditors[section.name] as React.FC<
          Record<string, unknown>
        >;
        return (
          Section && (
            <Section
              key={key}
              mdastNode={section}
              lexicalNode={nodes[key]}
              parentEditor={{
                update: (apply: () => void) => apply(),
                getEditorState: () => ({ read: (get: () => unknown) => get() }),
              }}
            />
          )
        );
      });
    },
  };
});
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

const theme = {
  ...createTheme(),
  breadcrumbs: {},
  button: {},
  form: {},
  input: {},
  nav: {},
};

const load = process.getBuiltinModule('module').createRequire(__filename);
const { fromMarkdown }: typeof import('mdast-util-from-markdown') = load(
  'mdast-util-from-markdown',
);

const syntaxExtensions = [
  load('micromark-extension-directive').directive(),
  load('micromark-extension-highlight-mark').highlightMark(),
  load('micromark-extension-math').math(),
  load('micromark-extension-gfm-footnote').gfmFootnote(),
  load('micromark-extension-gfm-strikethrough').gfmStrikethrough(),
  load('micromark-extension-mdx-jsx').mdxJsx(),
];

/** Writes a block like the slide export, which also supports footnotes. */
const saveBlock = (block: ContainerDirective) =>
  conversion.convertMdastToMarkdown(block, [
    load('mdast-util-gfm-footnote').gfmFootnoteToMarkdown(),
  ]);

function openBlock(markdown: string) {
  const [block] = fromMarkdown(markdown, {
    extensions: syntaxExtensions,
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

it.each(['==marked==', '$x^2$', '$$\ny^2\n$$', 'Text[^n]\n\n[^n]: Note'])(
  'round trips %s in a section',
  (body) => {
    const block = openBlock(
      `::::accordion\n:::accordionContent\n${body}\n:::\n::::`,
    );
    const saved = saveBlock(block);
    expect(saved).toContain(body);
    expect(saveBlock(openBlock(saved))).toBe(saved);
  },
);

// Layout boxes, grids, text effects and animations write content and parse it again.
it.each(['See ==this== word', 'The area is $x^2$ today', '$$\ny^2\n$$'])(
  'keeps %s when content is written and parsed again',
  (markdown) => {
    const tree = conversion.convertMarkdownToMdast(markdown, syntaxExtensions);
    const written = conversion.convertMdastToMarkdown(tree).trimEnd();
    expect(written).toBe(markdown);
  },
);

it('refuses a footnote instead of turning it into text', () => {
  const block = openBlock(
    '::::accordion\n:::accordionContent\nText[^n]\n\n[^n]: Note\n:::\n::::',
  );
  expect(() => conversion.convertMdastToMarkdown(block)).toThrow(/footnote/);
});

Object.assign(mockEditors, {
  accordionContent: AccordionContentEditor,
  stepContent: StepContentEditor,
});

const { DirectiveNode, MockBlock } = jest.requireMock('@mdxeditor/editor');
type BlockNode = DecoratorNode<unknown> & {
  getMdastNode: () => ContainerDirective;
  setMdastNode: (node: ContainerDirective) => void;
};
const blockEditors: Record<string, unknown> = {
  accordion: AccordionEditor,
  steps: StepsEditor,
};

let editor: LexicalEditor;

const blockNode = () =>
  editor.getEditorState().read(() => $getRoot().getFirstChild<BlockNode>());

/** Shows the only block of the slide. */
function Slide() {
  const [, redraw] = useReducer((count: number) => count + 1, 0);
  useEffect(() => editor.registerUpdateListener(redraw), []);
  const node = blockNode();
  if (!node) return null;
  const mdastNode = node.getMdastNode();
  const Editor = blockEditors[mdastNode.name] as React.FC<
    Pick<DirectiveEditorProps, 'parentEditor'> & Record<string, unknown>
  >;
  return (
    <MockBlock.Provider value={mdastNode}>
      <Editor
        key={node.getKey()}
        mdastNode={mdastNode}
        lexicalNode={node}
        parentEditor={editor}
      />
    </MockBlock.Provider>
  );
}

/** The Markdown of the block, as a save writes it. */
function written() {
  const node = blockNode();
  if (!node) throw new Error('The slide has no block');
  return saveBlock(node.getMdastNode()).trimEnd();
}

function open(markdown: string) {
  editor = createEditor({
    nodes: [DirectiveNode],
    onError: (error) => {
      throw error;
    },
  });
  editor.setRootElement(document.createElement('div'));
  editor.update(
    () => {
      $getRoot()
        .clear()
        .append(new DirectiveNode(openBlock(markdown)));
    },
    { discrete: true },
  );
  mockSlide.editor = editor;
  mockSlide.text = markdown;
  // The slide writes its text after each change of its nodes.
  editor.registerUpdateListener(() => {
    mockSlide.text = written();
    mockSlide.readers.forEach((reader) => reader(mockSlide.text));
  });
  render(
    <ThemeProvider theme={theme}>
      <Slide />
    </ThemeProvider>,
  );
}

beforeEach(() => {
  mockModes.isPlayback = false;
  mockModes.readOnly = false;
  mockSlide.readers.clear();
});

/** A button by its label. In an accordion several sections can have the same one. */
const button = (name: string, at = 0) => {
  if (name.startsWith('Move section ')) {
    fireEvent.click(
      screen.getAllByRole('button', { name: 'More section actions' })[at],
    );
    return screen.getByRole('menuitem', { name });
  }
  if (name.startsWith('Move step ')) {
    fireEvent.click(
      screen.getByRole('button', { name: 'Guided steps settings' }),
    );
    return screen.getByRole('menuitem', { name });
  }
  return screen.getAllByRole('button', { name })[at];
};
/** The change waits for the fields of the slide, so it ends a moment later. */
const press = (element: HTMLElement, detail = 1) =>
  act(async () => {
    fireEvent.click(element, { detail });
  });

async function giveName(label: string, name?: string) {
  const field = screen.getByRole('textbox', { name: label });
  if (name !== undefined) fireEvent.change(field, { target: { value: name } });
  await act(async () => {
    fireEvent.keyDown(field, { key: 'Enter' });
  });
}

const headers = () =>
  screen
    .getAllByRole('button')
    .filter(
      (item) =>
        item.hasAttribute('aria-expanded') &&
        item.getAttribute('aria-haspopup') !== 'menu',
    );
/** The headers of an accordion, with a mark at the open ones. */
const accordion = () =>
  headers().map(
    (item) =>
      item.textContent +
      (item.getAttribute('aria-expanded') === 'true' ? '*' : ''),
  );
const heading = () =>
  (screen.queryByRole('heading', { level: 3 }) ?? screen.getByRole('heading'))
    .textContent;
const openNumber = () => {
  const [current] = Array.from(
    document.querySelectorAll('[aria-current="step"]'),
  );
  return current.textContent;
};

const kinds = [
  {
    name: 'accordion',
    section: 'accordionContent',
    noun: 'section',
    added: 'New Accordion',
    show: async (title: string) => {
      for (const item of headers()) {
        if (
          item.getAttribute('aria-expanded') === 'true' &&
          item.textContent !== title
        )
          await press(item);
      }
      if (button(title).getAttribute('aria-expanded') !== 'true')
        await press(button(title));
    },
  },
  {
    name: 'steps',
    section: 'stepContent',
    noun: 'step',
    added: 'New Step',
    show: (title: string) =>
      press(button(`Step ${['Visit', 'Stay', 'Eat'].indexOf(title) + 1}`)),
  },
];

const part = (section: string, title: string, body: string) =>
  `:::${section}{title="${title}"}\n${body}\n:::`;
const wrap = (name: string, parts: string[], attributes = '') =>
  `::::${name}${attributes}\n${parts.join('\n\n')}\n::::`;

describe.each(kinds)('$name in the slide', (kind) => {
  const { name, section, noun, added, show } = kind;
  const visit = part(section, 'Visit', 'Lake');
  const stay = part(section, 'Stay', 'Hill');
  const eat = part(section, 'Eat', 'Bread');
  const block = (...parts: string[]) => wrap(name, parts);

  const changes: [string, () => Promise<void>, string[]][] = [
    [
      'Rename',
      async () => {
        await press(button(`Rename ${noun}`));
        await giveName(`Name of the ${noun}`, 'Go');
      },
      [visit, part(section, 'Go', 'Hill'), eat],
    ],
    ['Move up', () => press(button(`Move ${noun} up`)), [stay, visit, eat]],
    ['Move down', () => press(button(`Move ${noun} down`)), [visit, eat, stay]],
    [
      'Add',
      async () => {
        await press(button(`Add ${noun}`));
        await giveName(`Name of the ${noun}`);
      },
      [visit, stay, part(section, added, `${added} Content`), eat],
    ],
    [
      'Remove',
      () => press(button(`Remove ${noun}`, name === 'accordion' ? 1 : 0)),
      [visit, eat],
    ],
  ];

  it.each(changes)('%s changes only that', async (_name, change, parts) => {
    const attributes =
      '{#plan .wide.tall contentWidth="medium" note="a & b" style="color: red" marked}';
    // A section keeps its own attributes as well.
    const marked = (text: string) =>
      text.replace('{title="Stay"}', '{#s .side title="Stay" kind="walk"}');
    const expected = (text: string) =>
      marked(text).replace('{title="Go"}', '{#s .side title="Go" kind="walk"}');
    open(wrap(name, [visit, marked(stay), eat], attributes));
    await show('Stay');
    await change();
    expect(written()).toBe(wrap(name, parts.map(expected), attributes));
  });

  it('keeps marks, math, footnotes and HTML through each change', async () => {
    const body =
      'Plain ==marked== $x^2$ ~~gone~~ <span style="color: red">colored</span>[^n]\n\n$$\ny^2\n$$\n\n[^n]: Note';
    open(block(part(section, 'Visit', body), stay));
    if (name === 'accordion') await show('Visit');
    await press(button(`Move ${noun} down`));
    await press(button(`Remove ${noun}`, name === 'accordion' ? 1 : 0));
    await press(button('Undo'));
    expect(written()).toBe(block(stay, part(section, 'Visit', body)));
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
    if (name === 'accordion') await show('Visit');
    await press(button(`Move ${noun} down`));
    await press(button(`Remove ${noun}`, name === 'accordion' ? 1 : 0));
    expect(saves).toEqual([block(stay, visit), block(stay)]);
  });

  it('changes nothing when the block cannot be written', async () => {
    open(block(visit, stay));
    if (name === 'accordion') await show('Visit');
    const convert = jest
      .spyOn(conversion, 'convertMdastToMarkdown')
      .mockImplementationOnce(() => {
        throw new Error('Unsupported content');
      });
    await press(button(`Remove ${noun}`));
    convert.mockRestore();
    expect(screen.getByRole('alert').textContent).toContain(
      'Nothing was changed. Unsupported content',
    );
    expect(written()).toBe(block(visit, stay));
  });

  it('does not offer to remove the last one', async () => {
    open(block(visit, stay));
    if (name === 'accordion') await show('Visit');
    await press(button(`Remove ${noun}`));
    expect(written()).toBe(block(stay));
    expect(button(`Rename ${noun}`)).toBeTruthy();
    expect(screen.queryByRole('button', { name: `Remove ${noun}` })).toBeNull();
  });

  it('shows a missing name as Untitled only to the author', async () => {
    const unnamed = `:::${section}\nLake\n:::`;
    open(block(unnamed, stay));
    expect(screen.getAllByText('Untitled')).toHaveLength(1);
    await press(button(`Rename ${noun}`));
    await giveName(`Name of the ${noun}`);
    expect(written()).toBe(block(unnamed, stay));
  });

  it.each([
    ['a read only slide', { isPlayback: false, readOnly: true }],
    ['playback', { isPlayback: true, readOnly: false }],
  ])('has no buttons in %s', async (_name, modes) => {
    Object.assign(mockModes, modes);
    open(block(visit, stay));
    await show('Stay');
    expect(screen.queryByRole('button', { name: /^Rename/ })).toBeNull();
    if (name === 'accordion') expect(accordion()).toEqual(['Visit', 'Stay*']);
    else expect(heading()).toBe('Stay');
  });

  it('shows a missing name to a learner as it is stored', () => {
    mockModes.isPlayback = true;
    open(block(`:::${section}\nLake\n:::`, stay));
    expect(screen.queryByText('Untitled')).toBeNull();
  });

  it('has no buttons when loose text is between the sections', async () => {
    open(block(visit, 'Loose', stay));
    if (name === 'accordion') await show('Visit');
    expect(screen.queryByRole('button', { name: /^Rename/ })).toBeNull();
  });
});

describe('an accordion with several open sections', () => {
  const [visit, stay, eat] = [
    ['Visit', 'Lake'],
    ['Stay', 'Hill'],
    ['Eat', 'Bread'],
  ].map(([title, body]) => part('accordionContent', title, body));
  const block = (...parts: string[]) => wrap('accordion', parts);

  it('opens the first section for editing without writing the slide', async () => {
    const original = block(visit, stay);
    open(original);
    expect(accordion()).toEqual(['Visit*', 'Stay']);
    expect(
      screen.getAllByRole('button', { name: 'Remove section' }),
    ).toHaveLength(2);
    await press(button('Visit'));
    expect(accordion()).toEqual(['Visit', 'Stay']);
    expect(written()).toBe(original);
  });

  it('renames only open sections, each for its own', async () => {
    open(block(visit, stay, eat));
    await press(button('Eat'));
    expect(
      screen.getAllByRole('button', { name: 'Rename section' }),
    ).toHaveLength(2);
    await press(button('Rename section', 1));
    await giveName('Name of the section', 'Cook');
    expect(accordion()).toEqual(['Visit*', 'Stay', 'Cook*']);
  });

  it('leaves the others open when their numbers change', async () => {
    open(block(visit, stay, eat));
    await press(button('Eat'));
    await press(button('Add section'));
    await giveName('Name of the section', 'Swim');
    expect(accordion()).toEqual(['Visit*', 'Swim*', 'Stay', 'Eat*']);
    const lastMove = button('Move section down', 2);
    expect(lastMove.getAttribute('aria-disabled')).toBe('true');
    await press(lastMove);
    fireEvent.keyDown(lastMove, { key: 'Escape' });
    await screen.findByRole('button', { name: 'Visit' });
    expect(accordion()).toEqual(['Visit*', 'Swim*', 'Stay', 'Eat*']);
    await press(button('Move section up', 2));
    expect(accordion()).toEqual(['Visit*', 'Swim*', 'Eat*', 'Stay']);
    await press(button('Remove section'));
    expect(accordion()).toEqual(['Swim*', 'Eat*', 'Stay']);
  });

  it('opens the neighbour of a removed section, which offers it back', async () => {
    open(block(visit, stay, eat));
    await press(button('Visit'));
    await press(button('Stay'));
    await press(button('Eat'));
    await press(button('Remove section', 1));
    expect(accordion()).toEqual(['Visit*', 'Eat*']);
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(document.activeElement).toBe(
      screen.getByRole('group', { name: 'Visit section' }),
    );
    await press(button('Undo'));
    expect(written()).toBe(block(visit, stay, eat));
    expect(accordion()).toEqual(['Visit', 'Stay*', 'Eat*']);
    expect(document.activeElement).toBe(
      screen.getByRole('group', { name: 'Stay section' }),
    );
  });

  it('has no part in a section that stands inside one of its own', async () => {
    const Section = mockEditors['accordionContent'] as React.FC<
      Record<string, unknown>
    >;
    // The inner section is the first in its field, as Visit is in the block.
    mockContents['Stay content'] = (
      <Section
        mdastNode={openBlock(part('accordionContent', 'Inner', 'Oar'))}
        lexicalNode={{
          getKey: () => 0,
          getParent: () => ({ getChildrenKeys: () => [0] }),
        }}
        parentEditor={{
          getEditorState: () => ({ read: (get: () => unknown) => get() }),
        }}
      />
    );
    try {
      open(block(visit, stay, eat));
      await press(button('Stay'));
      expect(accordion()).toEqual(['Visit*', 'Stay*', 'Inner', 'Eat']);
      await press(button('Inner'));
      expect(accordion()).toEqual(['Visit*', 'Stay*', 'Inner*', 'Eat']);
      expect(screen.queryByRole('group', { name: 'Inner section' })).toBeNull();
    } finally {
      delete mockContents['Stay content'];
    }
  });

  it('refuses to put a section back over a change', async () => {
    open(block(visit, stay, eat));
    await press(button('Visit'));
    await press(button('Stay'));
    await press(button('Remove section', 1));
    const other = block(visit, part('accordionContent', 'Eat', 'Soup'));
    // A slide that cannot be written does not tell about its changes.
    mockSlide.readers.clear();
    await act(async () =>
      editor.update(
        () =>
          $getRoot().getFirstChild<BlockNode>()?.setMdastNode(openBlock(other)),
        { discrete: true },
      ),
    );
    await press(button('Undo'));
    expect(screen.getByRole('alert').textContent).toContain(
      'The block changed after the section was removed.',
    );
    expect(written()).toBe(other);
  });

  it.each(['Move section down', 'Remove section'])(
    'takes a double click on %s as one press',
    async (label) => {
      open(block(visit, stay, eat));
      await press(button(label));
      const [once, shown] = [written(), accordion()];
      // The content moved, so the second click is on another section.
      for (const element of [
        button(label.startsWith('Move') ? 'More section actions' : label),
        headers()[1],
      ]) {
        fireEvent.mouseDown(element, { detail: 2 });
        await press(element, 2);
      }
      expect(written()).toBe(once);
      expect(accordion()).toEqual(shown);
      await press(headers()[1]);
      expect(accordion()).not.toEqual(shown);
    },
  );
});

describe('the numbers of the steps', () => {
  const steps = wrap('steps', [
    part('stepContent', 'Visit', 'Lake'),
    part('stepContent', 'Stay', 'Hill'),
    part('stepContent', 'Eat', 'Bread'),
  ]);

  it('follow a move, an addition and a removal', async () => {
    open(steps);
    await press(button('Move step down'));
    await press(button('Move step down'));
    expect([heading(), openNumber()]).toEqual(['Visit', '3']);
    await press(button('Move step up'));
    expect([heading(), openNumber()]).toEqual(['Visit', '2']);
    await press(button('Add step'));
    await giveName('Name of the step', 'Swim');
    expect([heading(), openNumber()]).toEqual(['Swim', '3']);
    expect(button('Step 4')).toBeTruthy();
    await press(button('Remove step'));
    expect([heading(), openNumber()]).toEqual(['Visit', '2']);
    expect(document.activeElement).toBe(
      screen.getByRole('heading', { level: 3 }),
    );
    expect(screen.queryByRole('button', { name: 'Step 4' })).toBeNull();
    expect(screen.getByRole('tabpanel').getAttribute('aria-labelledby')).toBe(
      button('Step 2').id,
    );
    await press(button('Undo'));
    expect([heading(), openNumber()]).toEqual(['Swim', '3']);
    expect(document.activeElement).toBe(
      screen.getByRole('heading', { level: 3 }),
    );
  });

  it('stay in the block when its last step is deleted elsewhere', async () => {
    open(steps);
    await press(button('Step 3'));
    const shorter = steps.replace(
      /\n\n:::stepContent\{title="Eat"\}[^]*/,
      '\n::::',
    );
    await act(async () =>
      editor.update(
        () =>
          $getRoot()
            .getFirstChild<BlockNode>()
            ?.setMdastNode(openBlock(shorter)),
        { discrete: true },
      ),
    );
    expect([heading(), openNumber()]).toEqual(['Stay', '2']);
  });

  it('move two places when the command is chosen twice', async () => {
    open(steps);
    await press(button('Move step down'));
    await press(button('Move step down'), 2);
    expect([heading(), openNumber()]).toEqual(['Visit', '3']);
  });
});

it('puts Add step beside Guided steps settings', () => {
  open(
    wrap('steps', [
      part('stepContent', 'Visit', 'Lake'),
      part('stepContent', 'Eat', 'Bread'),
    ]),
  );
  const header = button('Guided steps settings').closest(
    '[data-rc-block-header]',
  );
  expect(header?.contains(button('Add step'))).toBe(true);
  expect(
    screen.queryByRole('button', { name: 'More block actions' }),
  ).toBeNull();
});

it('puts Add section beside Accordion settings even when every section is closed', async () => {
  open(
    wrap('accordion', [
      part('accordionContent', 'Visit', 'Lake'),
      part('accordionContent', 'Eat', 'Bread'),
    ]),
  );
  await press(button('Visit'));
  const header = button('Accordion settings').closest('[data-rc-block-header]');
  expect(header?.contains(button('Add section'))).toBe(true);
  expect(
    screen.queryByRole('button', { name: 'More block actions' }),
  ).toBeNull();
  await press(button('Add section'));
  await giveName('Name of the section', 'Rest');
  expect(accordion()).toEqual(['Visit', 'Eat', 'Rest*']);
});
