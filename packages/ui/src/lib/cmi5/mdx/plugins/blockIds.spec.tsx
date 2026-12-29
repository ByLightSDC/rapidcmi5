import { createTheme, ThemeProvider } from '@mui/material';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { DirectiveEditorProps } from '@mdxeditor/editor';
import type { ContainerDirective } from 'mdast-util-directive';
import { AccordionContentEditor } from './accordion/AccordionContentEditor';
import { AccordionEditor } from './accordion/AccordionEditor';
import { StepContentEditor } from './steps/StepContentEditor';
import { StepsEditor } from './steps/StepsEditor';
import { TabContentEditor } from './tabs/TabContentEditor';
import { TabsEditor } from './tabs/TabsEditor';

type Editor = React.FC<DirectiveEditorProps<ContainerDirective>>;

const mockEditors: Record<string, unknown> = {};

const mockEditorProps = (
  mdastNode: ContainerDirective,
  index = 0,
  sections: ContainerDirective[] = [],
) =>
  ({
    mdastNode,
    lexicalNode: {
      getKey: () => index,
      getParent: () => ({
        getChildren: () =>
          sections.map((section, key) => ({
            getKey: () => key,
            getMdastNode: () => section,
          })),
        getChildrenKeys: () => [0, 1],
      }),
    },
    parentEditor: {
      update: (apply: () => void) => apply(),
      getEditorState: () => ({ read: (get: () => unknown) => get() }),
    },
  }) as unknown as DirectiveEditorProps<ContainerDirective>;

jest.mock('@mdxeditor/editor', () => ({
  MockBlock: jest.requireActual('react').createContext(undefined),
  $isDirectiveNode: (node: object) => 'getMdastNode' in node,
  useCellValues: () => [false, false, []],
  useMdastNodeUpdater: () => jest.fn(),
}));
// The nested editor of a block shows an editor for each of its sections.
jest.mock('./shared/RC5NestedLexicalEditor', () => {
  const { useContext } = jest.requireActual('react');
  const { MockBlock: Block } = jest.requireMock('@mdxeditor/editor');
  return {
    RC5NestedLexicalEditor: ({ ownsBlock }: { ownsBlock?: boolean }) => {
      const block = useContext(Block);
      if (!ownsBlock) return null;
      return block?.children.map(
        (section: ContainerDirective, index: number) => {
          const SectionEditor = mockEditors[section.name] as Editor;
          return (
            <SectionEditor
              key={index}
              {...mockEditorProps(section, index, block.children)}
            />
          );
        },
      );
    },
  };
});
jest.mock('../../../colors/BackgroundColorTrigger', () => ({
  BackgroundColorTrigger: () => null,
}));
jest.mock('../../../hooks/useBackgroundColors', () => ({
  useBackgroundColors: () => ({
    backgroundColor: '',
    setOverrideColor: jest.fn(),
  }),
}));
jest.mock('../contexts/PresentationContext', () => ({
  useCoursePresentation: () => ({}),
}));
jest.mock('./shared/BlockAppearanceForm', () => ({
  BlockAppearanceForm: () => null,
}));
jest.mock('../../../colors/ColorSelectionPopover', () => ({
  ColorSelectionPopover: () => null,
}));
jest.mock('../../markdown/MarkDownParser', () => ({
  parseStyleString: () => ({}),
}));

// The buttons of an open section need the document of the slide.
jest.mock('./shared/SectionBar', () => ({ SectionBar: () => null }));

Object.assign(mockEditors, {
  accordionContent: AccordionContentEditor,
  stepContent: StepContentEditor,
  tabContent: TabContentEditor,
});

const { MockBlock } = jest.requireMock('@mdxeditor/editor');

const theme = {
  ...createTheme(),
  breadcrumbs: {},
  button: {},
  form: {},
  input: {},
  nav: {},
};

function block(name: string, section: string, titles: string[]) {
  return {
    type: 'containerDirective',
    name,
    attributes: {},
    children: titles.map((title) => ({
      type: 'containerDirective',
      name: section,
      attributes: { title },
      children: [],
    })),
  } as ContainerDirective;
}

function renderBlocks(...blocks: [unknown, ContainerDirective][]) {
  render(
    <ThemeProvider theme={theme}>
      {blocks.map(([BlockEditor, node], index) => {
        const Block = BlockEditor as Editor;
        return (
          <section key={index} aria-label={`block ${index + 1}`}>
            <MockBlock.Provider value={node}>
              <Block {...mockEditorProps(node)} />
            </MockBlock.Provider>
          </section>
        );
      })}
    </ThemeProvider>,
  );
}

const inBlock = (number: number) =>
  within(screen.getByRole('region', { name: `block ${number}` }));

const repeatedIds = () => {
  const ids = Array.from(document.querySelectorAll('[id]'), ({ id }) => id);
  return ids.filter((id, index) => ids.indexOf(id) !== index);
};

const controlled = (element: HTMLElement) =>
  document.getElementById(element.getAttribute('aria-controls') ?? '');

it('links the tabs of each block to its own panels', () => {
  renderBlocks(
    [TabsEditor, block('tabs', 'tabContent', ['One', 'Two'])],
    [TabsEditor, block('tabs', 'tabContent', ['Three', 'Four'])],
  );

  expect(repeatedIds()).toEqual([]);
  for (const [number, title] of [
    [1, 'One'],
    [2, 'Three'],
  ] as const) {
    const panel = inBlock(number).getByRole('tabpanel', { name: title });
    expect(controlled(inBlock(number).getByRole('tab', { name: title }))).toBe(
      panel,
    );
  }
});

it('links the steps of each block to its own panels', () => {
  renderBlocks(
    [StepsEditor, block('steps', 'stepContent', ['One', 'Two'])],
    [StepsEditor, block('steps', 'stepContent', ['Three', 'Four'])],
  );

  expect(repeatedIds()).toEqual([]);
  for (const number of [1, 2]) {
    const panel = inBlock(number).getByRole('tabpanel', { name: 'Step 1' });
    const button = inBlock(number).getByRole('button', { name: 'Step 1' });
    expect(controlled(button)).toBe(panel);
    expect(button.getAttribute('data-testid')).toBe('step-0');
  }
});

it('repeats no id when tabs and steps share a slide', () => {
  renderBlocks(
    [TabsEditor, block('tabs', 'tabContent', ['One', 'Two'])],
    [StepsEditor, block('steps', 'stepContent', ['One', 'Two'])],
  );

  expect(repeatedIds()).toEqual([]);
});

it('links the headers of each accordion to its own sections', () => {
  renderBlocks(
    [AccordionEditor, block('accordion', 'accordionContent', ['One', 'Two'])],
    [
      AccordionEditor,
      block('accordion', 'accordionContent', ['Three', 'Four']),
    ],
  );
  const headers = screen.getAllByRole('button', {
    name: /^(One|Two|Three|Four)$/,
  });
  headers.forEach((header) => fireEvent.click(header));

  expect(repeatedIds()).toEqual([]);
  expect(headers).toHaveLength(4);
  for (const header of headers) {
    const sections = screen.getAllByRole('region', {
      name: header.textContent ?? '',
    });
    expect(sections).toContain(controlled(header));
  }
});
