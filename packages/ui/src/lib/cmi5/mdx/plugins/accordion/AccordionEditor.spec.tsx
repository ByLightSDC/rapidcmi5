import { createTheme, ThemeProvider } from '@mui/material';
import { fireEvent, render, screen } from '@testing-library/react';
import type { DirectiveEditorProps, DirectiveNode } from '@mdxeditor/editor';
import { createEditor } from 'lexical';
import type { ContainerDirective } from 'mdast-util-directive';
import * as conversion from '../../util/conversion';
import { StepsEditor } from '../steps/StepsEditor';
import { TabsEditor } from '../tabs/TabsEditor';
import { AccordionEditor } from './AccordionEditor';

jest.mock('@mdxeditor/editor', () => ({
  $createDirectiveNode: (node: ContainerDirective) => ({
    getMdastNode: () => node,
  }),
  NESTED_EDITOR_UPDATED_COMMAND: 'nested editor updated',
  useCellValues: () => [false, false, []],
}));
jest.mock('../shared/RC5NestedLexicalEditor', () => ({
  RC5NestedLexicalEditor: () => null,
}));
jest.mock('../../../../colors/BackgroundColorTrigger', () => ({
  BackgroundColorTrigger: () => null,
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

const theme = {
  ...createTheme(),
  breadcrumbs: {},
  button: {},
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

describe.each([
  {
    name: 'accordion',
    section: 'accordionContent',
    Editor: AccordionEditor,
    edit: 'Edit Sections',
    add: 'Add Section',
  },
  {
    name: 'tabs',
    section: 'tabContent',
    Editor: TabsEditor,
    edit: 'Edit Tabs Settings',
    add: 'Add Tab',
  },
  {
    name: 'steps',
    section: 'stepContent',
    Editor: StepsEditor,
    edit: 'Edit Steps Settings',
    add: 'Add Step',
  },
])('$name dialog', ({ name, section, Editor, edit, add }) => {
  function editBlock(body: string, attributes = '{style="color: red"}') {
    const mdastNode = openBlock(
      `::::${name}${attributes}\n:::${section}{title="Original"}\n${body}\n:::\n::::`,
    );
    const slide = { block: mdastNode, revisions: 0 };
    const saveRequests: unknown[] = [];
    const before = structuredClone(slide);
    const parentEditor = createEditor();
    jest.spyOn(parentEditor, 'update').mockImplementation((apply) => {
      apply();
      slide.revisions++;
    });
    jest
      .spyOn(parentEditor, 'dispatchCommand')
      .mockImplementation((command) => {
        saveRequests.push([command, slide.revisions]);
        return true;
      });
    const props = {
      mdastNode,
      lexicalNode: {
        replace(node: DirectiveNode) {
          const block = node.getMdastNode();
          if (block.type !== 'containerDirective')
            throw new Error('Expected a block');
          slide.block = block;
          return node;
        },
      },
      parentEditor,
    } as DirectiveEditorProps<ContainerDirective>;
    const BlockEditor = Editor as React.FC<
      DirectiveEditorProps<ContainerDirective>
    >;
    render(
      <ThemeProvider theme={theme}>
        <BlockEditor {...props} />
      </ThemeProvider>,
    );
    fireEvent.click(screen.getByLabelText(edit));
    fireEvent.change(screen.getByDisplayValue('Original'), {
      target: { value: 'Renamed' },
    });
    fireEvent.click(screen.getByText(add));
    return { slide, before, saveRequests };
  }

  it('applies once and preserves the edited block through two saves', () => {
    const body =
      'Plain ==marked== $x^2$ ~~gone~~ <span style="color: red">colored</span>[^n]\n\n$$\ny^2\n$$\n\n[^n]: Note';
    const { slide } = editBlock(body);
    const apply = screen.getByText('Apply');
    fireEvent.click(apply);
    fireEvent.click(apply);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(slide.revisions).toBe(1);
    const saved = saveBlock(slide.block);
    const reopened = openBlock(saved);
    expect(reopened.name).toBe(name);
    expect(reopened.attributes?.['style']).toBe('color: red');
    expect(reopened.children).toHaveLength(2);
    expect(reopened.children[0]).toMatchObject({
      name: section,
      attributes: { title: 'Renamed' },
    });
    expect(saved).toContain(body);
    expect(saveBlock(reopened)).toBe(saved);
  });

  it.each([
    '{#plan .wide.tall contentWidth="medium" note="a & b" style="color: red" marked}',
    '{color="blue"}',
    '',
  ])('keeps the attributes %s of the block', (attributes) => {
    const { slide } = editBlock('Original body', attributes);
    const opening = `::::${name}${attributes}`;
    expect(saveBlock(slide.block).split('\n')[0]).toBe(opening);
    fireEvent.click(screen.getByText('Apply'));
    const saved = saveBlock(slide.block);
    expect(saved.split('\n')[0]).toBe(opening);
    expect(saved).toContain('title="Renamed"');
  });

  it('asks a surrounding container to save after the block is replaced', () => {
    const { saveRequests } = editBlock('Original body');
    expect(saveRequests).toEqual([]);
    fireEvent.click(screen.getByText('Apply'));
    expect(saveRequests).toEqual([['nested editor updated', 1]]);
  });

  it('keeps the draft and slide intact on conversion failure and allows retry', () => {
    const { slide, before } = editBlock('Original body');
    const convert = jest
      .spyOn(conversion, 'convertMdastToMarkdown')
      .mockImplementationOnce(() => {
        throw new Error('Unsupported content');
      });
    fireEvent.click(screen.getByText('Apply'));
    convert.mockRestore();
    expect(screen.getByRole('alert').textContent).toMatch(
      /could not apply.*Unsupported content/i,
    );
    expect(screen.getByDisplayValue('Renamed')).toBeTruthy();
    expect(screen.getAllByRole('textbox')).toHaveLength(2);
    expect(slide).toEqual(before);
    fireEvent.click(screen.getByText('Apply'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(slide.block.children).toHaveLength(2);
    expect(slide.block.children[0]).toMatchObject({
      attributes: { title: 'Renamed' },
    });
  });

  it('leaves the node unchanged when a title edit is cancelled', () => {
    const { slide, before } = editBlock('Original body');
    expect(screen.getByDisplayValue('Renamed')).toBeTruthy();
    fireEvent.click(screen.getByText('Cancel'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(slide).toEqual(before);
  });
});
