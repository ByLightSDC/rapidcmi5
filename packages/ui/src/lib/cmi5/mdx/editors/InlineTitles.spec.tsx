import type { DirectiveEditorProps } from '@mdxeditor/editor';
import { act, fireEvent, render } from '@testing-library/react';
import type { ElementNode } from 'lexical';
import type { Paragraph, RootContent } from 'mdast';
import type { ContainerDirective } from 'mdast-util-directive';
import * as conversion from '../util/conversion';
import { AdmonitionEditor } from './AdmonitionEditor';
import { ImageLabelEditor } from '../plugins/image-label/ImageLabelEditor';
import { QuoteContentEditor } from '../plugins/quotes/QuoteContentEditor';
import { QuotesContext } from '../plugins/quotes/QuotesContext';
import { RC5NestedLexicalEditor } from '../plugins/shared/RC5NestedLexicalEditor';

jest.mock('@mdxeditor/editor', () => ({
  syntaxExtensions$: 'mockSyntax',
  useCellValues: (...cells: string[]) =>
    cells.map((cell) => (cell === 'mockSyntax' ? mockSyntax : false)),
  useLexicalNodeRemove: jest.fn(),
  useMdastNodeUpdater: jest.fn(),
  useRealm: jest.fn(),
}));
jest.mock('../plugins/shared/RC5NestedLexicalEditor', () => ({
  RC5NestedLexicalEditor: jest.fn(),
}));
jest.mock('../../hooks/useLessonThemeStyles', () => ({
  useLessonThemeStyles: () => ({}),
}));
jest.mock('@lexical/react/LexicalComposerContext', () => ({
  useLexicalComposerContext: () => [{}],
}));
jest.mock('react-redux', () => ({ useSelector: jest.fn() }));
jest.mock('../../../utility/buttons', () => ({ ButtonIcon: () => null }));
jest.mock('../contexts/PresentationContext', () => ({
  useCoursePresentation: () => ({}),
}));
// Use the real Markdown modules in place of the UI test stubs.
jest.mock('../util/conversion', () => {
  const load = process.getBuiltinModule('module').createRequire(__filename);
  for (const name of [
    'mdast-util-directive',
    'mdast-util-frontmatter',
    'mdast-util-gfm-strikethrough',
    'mdast-util-gfm-table',
    'mdast-util-gfm-task-list-item',
    'mdast-util-highlight-mark',
    'mdast-util-math',
    'mdast-util-mdx-jsx',
    'mdast-util-to-markdown',
    'micromark-extension-gfm-strikethrough',
  ]) {
    jest.doMock(name, () => load(name));
  }
  // Jest maps both modules to the same stub.
  jest.doMock('mdast-util-from-markdown', () => ({
    ...load('mdast-util-from-markdown'),
    ...load('mdast-util-gfm-footnote'),
  }));
  return jest.requireActual('../util/conversion');
});
jest.mock('../plugins/quotes/QuotesContext', () => ({
  QuotesContext: jest.requireActual('react').createContext({ preset: '1' }),
}));
jest.mock('../plugins/shared/useGutterRight', () => ({
  useGutterRight: () => ({}),
}));
jest.mock('../plugins/shared/BlockAppearanceForm', () => ({
  BlockAppearanceForm: () => null,
}));
jest.mock('../../../colors/ColorSelectionPopover', () => ({
  ColorSelectionPopover: () => null,
}));
jest.mock('../../../inputs/selectors/selectors', () => ({
  SelectorMainUi: () => null,
}));
const load = process.getBuiltinModule('module').createRequire(__filename);
const mockSyntax = [
  load('micromark-extension-directive').directive(),
  load('micromark-extension-highlight-mark').highlightMark(),
  load('micromark-extension-gfm-strikethrough').gfmStrikethrough(),
  load('micromark-extension-mdx-jsx').mdxJsx(),
];

function openBlock(markdown: string) {
  const [block] = conversion.convertMarkdownToMdast(
    markdown,
    mockSyntax,
  ).children;
  if (block.type !== 'containerDirective') throw new Error('Expected a block');
  return block;
}

const formattedName: Paragraph = {
  type: 'paragraph',
  children: [
    { type: 'text', value: 'Jane ' },
    { type: 'strong', children: [{ type: 'text', value: 'Doe' }] },
  ],
};
const nestedEditor = jest.mocked(RC5NestedLexicalEditor);

beforeEach(() => {
  nestedEditor.mockReset().mockReturnValue(<div />);
});

describe.each([
  {
    Editor: QuoteContentEditor,
    name: 'quoteContent',
    field: 'author',
    label: 'Author Name',
    attributes: { author: 'Jane' },
    changes: { preset: '2' },
  },
  {
    Editor: AdmonitionEditor,
    name: 'note',
    field: 'title',
    label: 'Admonition Title',
    attributes: { title: 'Jane', collapse: 'open', backgroundColor: '#ffffff' },
    changes: { collapse: 'closed', backgroundColor: '#eeeeee' },
  },
  {
    Editor: ImageLabelEditor,
    name: 'imageLabel',
    field: 'title',
    label: 'Image label title',
    attributes: { title: 'Jane', imageId: 'diagram', x: '1', y: '2' },
    changes: { x: '3', y: '4' },
  },
])('$label', ({ Editor, name, field, label, attributes, changes }) => {
  const original = conversion.convertMdastToMarkdown({
    type: 'containerDirective',
    name,
    attributes,
    children: [
      { type: 'paragraph', children: [{ type: 'text', value: 'Body' }] },
    ],
  });

  async function open(markdown: string, edits = {}) {
    nestedEditor.mockClear();
    const mdastNode = openBlock(markdown);
    const props = {
      mdastNode,
      parentEditor: { update: (apply: () => void) => apply() },
      lexicalNode: {
        getKey: () => 'label',
        getParent: (): ElementNode | null => null,
      },
    } as DirectiveEditorProps<ContainerDirective>;
    const TitleEditor = Editor as React.FC<
      DirectiveEditorProps<ContainerDirective>
    >;
    const view = render(
      <>
        <div id="image-labels-diagram" />
        <TitleEditor {...props} />
      </>,
    );
    if (name === 'imageLabel') {
      await view.findByTestId('directive-image-label');
    }

    const editor = nestedEditor.mock.calls
      .map(([props]) => props)
      .find((props) => props.contentEditableProps?.['aria-label'] === label);
    if (!editor) throw new Error('Missing inline editor');
    const { getUpdatedMdastNode } = editor;
    const content = editor.getContent(mdastNode);
    const current = {
      ...mdastNode,
      attributes: { ...mdastNode.attributes, ...edits },
    };
    function save(children: RootContent[]) {
      let updated: ContainerDirective = current;
      act(() => {
        const next = getUpdatedMdastNode(current, children, jest.fn());
        if (next.type !== 'containerDirective')
          throw new Error('Expected a block');
        expect(next.attributes).toMatchObject({
          ...current.attributes,
          ...(field in current.attributes
            ? { [field]: expect.any(String) }
            : {}),
        });
        updated = next;
      });
      return conversion.convertMdastToMarkdown(updated);
    }
    return { content, save, view };
  }

  async function roundTrip(children: Paragraph['children']) {
    const first = await open(original, changes);
    const saved = first.save(children);
    first.view.unmount();
    const reopened = await open(saved);
    expect(reopened.content).toMatchObject(children);
    expect(reopened.save(reopened.content)).toBe(saved);
    expect(openBlock(saved).children).toMatchObject([
      { children: [{ value: 'Body' }] },
    ]);
    return openBlock(saved);
  }

  it('saves an empty field and reopens the block after clearing', async () => {
    const saved = await roundTrip([]);
    expect(saved.attributes?.[field]).toBe('');
  });

  it('leaves a missing field absent when untouched', async () => {
    const block = openBlock(original);
    delete block.attributes?.[field];
    const source = conversion.convertMdastToMarkdown(block);
    const first = await open(source);
    expect(first.save(first.content)).toBe(source);
  });

  it.each<Paragraph['children'][number]>([
    {
      type: 'mdxJsxTextElement',
      name: 'span',
      attributes: [
        { type: 'mdxJsxAttribute', name: 'style', value: 'color: red' },
      ],
      children: [{ type: 'text', value: 'Doe' }],
    },
    { type: 'delete', children: [{ type: 'text', value: 'Doe' }] },
    { type: 'highlight', children: [{ type: 'text', value: 'Doe' }] },
    formattedName.children[1],
  ])('saves $type formatting and preserves other attributes', async (word) => {
    await roundTrip([{ type: 'text', value: 'Jane ' }, word]);
  });

  it.each(['Note: read this', 'a*b', '50% [draft]'])(
    'round trips literal %s',
    async (value) => {
      await roundTrip([{ type: 'text', value }]);
    },
  );

  it('keeps the draft visible and reports a failed save until retry', async () => {
    const block = openBlock(original);
    let slide: RootContent = block;
    nestedEditor.mockImplementation(
      ({ contentEditableProps, getUpdatedMdastNode }) => (
        <input
          aria-label={contentEditableProps?.['aria-label']}
          defaultValue="Jane"
          onBlur={(event) => {
            slide = getUpdatedMdastNode(
              block,
              [{ type: 'text', value: event.target.value }],
              jest.fn(),
            );
          }}
        />
      ),
    );
    const { view } = await open(original);
    const input = view.getByLabelText(label);
    fireEvent.change(input, { target: { value: 'Jane Doe' } });
    const convert = jest
      .spyOn(conversion, 'convertMdastToMarkdown')
      .mockImplementationOnce(() => {
        throw new Error('Unsupported content');
      });
    fireEvent.blur(input);
    convert.mockRestore();
    expect(view.getByRole('alert').textContent).toMatch(
      /could not save.*Unsupported content/i,
    );
    expect(view.getByDisplayValue('Jane Doe')).toBe(input);
    expect(conversion.convertMdastToMarkdown(slide)).toBe(original);
    fireEvent.blur(input);
    expect(view.queryByRole('alert')).toBeNull();
    expect(slide).toMatchObject({ attributes: { [field]: 'Jane Doe' } });
  });

  it('leaves unescaped text unchanged on blur', async () => {
    const source = original.replace('Jane', 'Note: read this');
    const first = await open(source);
    expect(first.save(first.content)).toBe(source);
  });

  it('keeps unparseable text editable without changing the saved block', async () => {
    const value = 'Jane <span>';
    const source = original.replace('Jane', value);
    const first = await open(source);
    expect(first.view.getByRole('alert').textContent).toMatch(
      /could not read/i,
    );
    expect(first.content).toEqual([{ type: 'text', value }]);
    expect(first.save(first.content)).toBe(source);
    const saved = first.save([{ type: 'text', value: 'Jane Doe' }]);
    first.view.unmount();
    const reopened = await open(saved);
    expect(reopened.view.queryByRole('alert')).toBeNull();
    expect(reopened.content).toMatchObject([
      { type: 'text', value: 'Jane Doe' },
    ]);
    expect(reopened.save(reopened.content)).toBe(saved);
  });
});

it.each([
  {
    key: 'first',
    avatar: 'new.png',
    author: 'Jane **Doe**',
    expected: 'new.png',
  },
  { key: 'second', avatar: 'new.png', author: 'Jane', expected: 'old.png' },
  { key: 'first', avatar: undefined, author: 'Jane', expected: 'old.png' },
])(
  'keeps $expected on $key quote author blur with $avatar selected',
  ({ key, avatar, author, expected }) => {
    const node: ContainerDirective = {
      type: 'containerDirective',
      name: 'quoteContent',
      attributes: { author, avatar: 'old.png' },
      children: [],
    };
    const props = {
      mdastNode: node,
      parentEditor: { update: (fn: () => void) => fn() },
      lexicalNode: {
        getKey: () => key,
        getParent: () => ({ getChildrenKeys: () => ['first', 'second'] }),
      },
    } as unknown as React.ComponentProps<typeof QuoteContentEditor>;
    const quote = (selected?: string) => (
      <QuotesContext.Provider
        value={{ preset: '1', carouselIndex: 0, avatar: selected }}
      >
        <QuoteContentEditor {...props} />
      </QuotesContext.Provider>
    );
    const save = jest.fn();
    nestedEditor.mockImplementation(
      ({ contentEditableProps, getUpdatedMdastNode }) => (
        <input
          aria-label={contentEditableProps?.['aria-label']}
          onBlur={() =>
            save(getUpdatedMdastNode(node, formattedName.children, jest.fn()))
          }
        />
      ),
    );
    const view = render(quote('old.png'));
    view.rerender(quote(avatar));
    fireEvent.blur(view.getByRole('textbox', { name: 'Author Name' }));
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({
        attributes: { author: 'Jane **Doe**', avatar: expected },
      }),
    );
  },
);
