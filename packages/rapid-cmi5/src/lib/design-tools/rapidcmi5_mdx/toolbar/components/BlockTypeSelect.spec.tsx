import { act, render, screen } from '@testing-library/react';
import { BlockTypeSelect } from './BlockTypeSelect';

// The shared Jest setup replaces the editor packages with stubs, so this test
// keeps a small cell store that, like the real one, reads cells through a
// React hook. That keeps the hook order of the component under test real.
const mockCellValues = new Map<string, unknown>();
const mockListeners = new Set<() => void>();

function setCell(cell: string, value: unknown) {
  mockCellValues.set(cell, value);
  mockListeners.forEach((listener) => listener());
}

jest.mock('@mdxeditor/gurx', () => ({
  useCellValue: (cell: string) =>
    jest.requireActual('react').useSyncExternalStore(
      (listener: () => void) => {
        mockListeners.add(listener);
        return () => mockListeners.delete(listener);
      },
      () => mockCellValues.get(cell),
    ),
  usePublisher: () => jest.fn(),
}));

jest.mock('@mdxeditor/editor', () => ({
  activePlugins$: 'activePlugins',
  allowedHeadingLevels$: 'allowedHeadingLevels',
  convertSelectionToNode$: 'convertSelectionToNode',
  currentBlockType$: 'currentBlockType',
  useTranslation:
    () => (_key: string, fallback: string, values?: { level: number }) =>
      fallback.replace('{{level}}', String(values?.level ?? '')),
  Select: ({ items }: { items: { label: string; value: string }[] }) => (
    <ul>
      {items.map((item) => (
        <li key={item.value}>{item.label}</li>
      ))}
    </ul>
  ),
}));

jest.mock('@rapid-cmi5/ui', () => ({
  controlSizes: {},
  editorBar: {},
  $createFootnoteReferenceNode: jest.fn(),
  $createTocHeadingNode: jest.fn(),
  githubSlugger$: 'githubSlugger',
}));

jest.mock('@lexical/react/LexicalComposerContext', () => ({
  useLexicalComposerContext: () => [{ update: jest.fn() }],
}));

beforeEach(() => {
  mockCellValues.clear();
  mockCellValues.set('currentBlockType', 'paragraph');
  mockCellValues.set('allowedHeadingLevels', [1, 2, 3]);
});

function blockTypes() {
  return screen.queryAllByRole('listitem').map((item) => item.textContent);
}

it('offers paragraph and quote when headings are not enabled', () => {
  mockCellValues.set('activePlugins', ['quote']);
  render(<BlockTypeSelect />);
  expect(blockTypes()).toEqual(['Paragraph', 'Quote']);
});

it('adds the allowed heading levels when headings are enabled after the first render', () => {
  mockCellValues.set('activePlugins', ['quote']);
  render(<BlockTypeSelect />);

  act(() => setCell('activePlugins', ['quote', 'headings']));

  expect(blockTypes()).toEqual([
    'Paragraph',
    'Quote',
    'Heading 1',
    'Heading 2',
    'Heading 3',
  ]);
});

it('shows the block types once a block plugin is enabled after rendering nothing', () => {
  mockCellValues.set('activePlugins', []);
  render(<BlockTypeSelect />);
  expect(blockTypes()).toEqual([]);

  act(() => setCell('activePlugins', ['headings']));

  expect(blockTypes()).toEqual([
    'Paragraph',
    'Heading 1',
    'Heading 2',
    'Heading 3',
  ]);
});
