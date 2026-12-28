import type { ContainerDirective } from 'mdast-util-directive';
import { render } from '@testing-library/react';
import { QuotesContainerEditor } from './quotes/QuotesContainerEditor';
import { StatementsContainerEditor } from './statements/StatementsContainerEditor';

jest.mock('@mdxeditor/editor', () => ({
  useCellValues: () => [false],
  useMdastNodeUpdater: jest.fn(),
}));
jest.mock('./shared/RC5NestedLexicalEditor', () => ({
  RC5NestedLexicalEditor: () => null,
}));
jest.mock('../../../hooks/useBackgroundColors', () => ({
  useBackgroundColors: () => ({ setOverrideColor: jest.fn() }),
}));
jest.mock('../../../colors/BackgroundColorTrigger', () => ({
  BackgroundColorTrigger: () => null,
}));
jest.mock('../contexts/PresentationContext', () => ({
  useCoursePresentation: () => ({}),
}));
jest.mock('../../markdown/MarkDownParser', () => ({}));
jest.mock('../../../colors/ColorSelectionPopover', () => ({
  ColorSelectionPopover: () => null,
}));
jest.mock('../components/DeleteIconButton', () => () => null);
jest.mock('../components/InsertLineReturnButton', () => () => null);
jest.mock('./shared/useGutterRight', () => ({ useGutterRight: () => ({}) }));
jest.mock('./image/methods', () => ({}));
jest.mock('./quotes/QuotesSettings', () => () => null);
jest.mock('./statements/StatementsSettings', () => () => null);

describe.each([
  { name: 'quotes', Editor: QuotesContainerEditor },
  { name: 'statements', Editor: StatementsContainerEditor },
])('$name container', ({ name, Editor }) => {
  it.each([
    { description: 'empty', children: [] },
    {
      description: 'starting with plain text',
      children: [
        {
          type: 'paragraph',
          children: [{ type: 'text', value: 'Hello' }],
        } as ContainerDirective['children'][number],
      ],
    },
  ])('renders when $description', ({ children }) => {
    const Container = Editor as React.ComponentType<{
      mdastNode: ContainerDirective;
    }>;
    const mdastNode: ContainerDirective = {
      type: 'containerDirective',
      name,
      attributes: {},
      children,
    };
    expect(() => render(<Container mdastNode={mdastNode} />)).not.toThrow();
  });
});
