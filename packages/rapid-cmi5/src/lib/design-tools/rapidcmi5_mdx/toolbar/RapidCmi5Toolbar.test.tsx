/**
 * @jest-environment jsdom
 */
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { CAN_UNDO_COMMAND } from 'lexical';
import { BlockLibraryDrawer } from './components/BlockLibraryDrawer';
import { RapidCmi5Toolbar } from './RapidCmi5Toolbar';
import { OpenPreview } from '../../../app/preview/OpenPreview';

/**
 * The shared Jest setup replaces the editor library with an empty shell, so
 * this file gives the toolbar a small cell store to read from and publish to.
 * The toolbar, its view switches and Undo and Redo are the real components.
 * The other controls are named buttons, because only their presence matters.
 */
const mockCells = new Map<string, unknown>();
const mockListeners = new Set<() => void>();
function mockPublish(cell: string, value: unknown) {
  mockCells.set(cell, value);
  mockListeners.forEach((listener) => listener());
}
function mockCellHooks() {
  const { useSyncExternalStore } = jest.requireActual('react');
  const useCellValue = (cell: string) =>
    useSyncExternalStore(
      (listener: () => void) => {
        mockListeners.add(listener);
        return () => mockListeners.delete(listener);
      },
      () => mockCells.get(cell),
    );
  const useCellValues = (...cells: string[]) => cells.map(useCellValue);
  return { useCellValue, useCellValues };
}
// The real publishers and realm keep their identity between renders.
const mockPublishers = new Map<string, (value: unknown) => void>();
const mockUsePublisher = (cell: string) => {
  const publish =
    mockPublishers.get(cell) ?? ((value: unknown) => mockPublish(cell, value));
  mockPublishers.set(cell, publish);
  return publish;
};
const mockRealm = {
  pub: mockPublish,
  getValue: (cell: string) => mockCells.get(cell),
};
const mockCommands = new Map<unknown, (payload: boolean) => boolean>();
const mockEditor = {
  getRootElement: () => null,
  dispatchCommand: jest.fn(),
  registerUpdateListener: () => () => undefined,
  registerCommand: (
    command: unknown,
    listener: (payload: boolean) => boolean,
  ) => {
    mockCommands.set(command, listener);
    return () => mockCommands.delete(command);
  },
};
function mockButton(name: string) {
  const { createElement } = jest.requireActual('react');
  return () => createElement('button', null, name);
}

jest.mock('@mdxeditor/editor', () => ({
  viewMode$: 'viewMode',
  markdown$: 'markdown',
  readOnly$: 'readOnly',
  markdownProcessingError$: 'markdownProcessingError',
  activeEditor$: 'activeEditor',
  rootEditor$: 'rootEditor',
  iconComponentFor$: 'iconComponentFor',
  ...mockCellHooks(),
  usePublisher: (cell: string) => mockUsePublisher(cell),
  useRealm: () => mockRealm,
  useTranslation: () => (_key: string, fallback: string) => fallback,
  Separator: () => null,
  StrikeThroughSupSubToggles: mockButton('Strikethrough'),
}));
jest.mock('@mdxeditor/gurx', () => ({
  ...mockCellHooks(),
  usePublisher: (cell: string) => mockUsePublisher(cell),
}));
jest.mock('../../../state/course/usePublishCourse', () => ({
  usePublishCourse: () => ({ canPublish: true, publishCourse: jest.fn() }),
}));
jest.mock('../plugins/image/ImageNode', () => ({ $isImageNode: () => false }));
jest.mock('@rapid-cmi5/ui', () => ({
  ...jest.requireActual(
    '../../../../../../ui/src/lib/inputs/buttons/ToolButton',
  ),
  ...jest.requireActual('../../../../../../ui/src/lib/styles/theme/controls'),
  editorInPlayback$: 'editorInPlayback',
  toolDrawer: () => ({}),
  activity: {},
  menuLayout: { paper: {} },
  EditorIcon: () => null,
  ActivityTable: 'table',
  courseTheme$: 'courseTheme',
  toolbarRect$: {},
  maxSlideWidth$: {},
  debugLog: jest.fn(),
  useToaster: () => jest.fn(),
  useHasFieldDrafts: () => mockCellHooks().useCellValue('drafts'),
  useCoursePresentation: () => ({ rc5Theme: undefined }),
  ButtonInfoField: () => null,
}));
jest.mock('react-redux', () => ({ useSelector: () => '' }));
jest.mock('@lexical/react/LexicalComposerContext', () => ({
  useLexicalComposerContext: () => [mockEditor],
}));
jest.mock('../../../state/course/RC5Context', () => ({
  RC5Context: jest.requireActual('react').createContext({
    askAboutUnsavedField: () => false,
    getMarkdownData: () => '',
  }),
}));
jest.mock('../../../state/store/courseBuilderReducer', () => ({}));
jest.mock('../../../state/dialogs/useRC5Prompts', () => ({
  useRC5Prompts: () => ({}),
}));

jest.mock('../constants/toolbar', () => ({}));
jest.mock('./components/drawers', () => ({
  DRAWER_TYPE: { BLOCK: 'block', STYLES: 'styles', NONE: 'none' },
  drawerMode$: 'drawerMode',
  blockShowSeq$: 'blockShowSeq',
}));
jest.mock('./components/InsertList', () => ({
  InsertList: mockButton('Insert List'),
}));

jest.mock('../menu/SlideMenu', () => ({ SlideMenu: mockButton('Slides') }));
jest.mock('./components/SaveSlideButton', () => ({
  SaveSlideButton: mockButton('Save Files'),
}));
jest.mock('./components/BoldItalicUnderlineToggles', () => ({
  BoldItalicUnderlineToggles: mockButton('Bold'),
}));
jest.mock('./components/ColorTextSplitButton', () => ({
  ColorTextSplitButton: mockButton('Text Color'),
}));
jest.mock('./components/HighlightSplitButton', () => ({
  HighlightSplitButton: mockButton('Highlight'),
}));
jest.mock('./components/TextFxButton', () => ({
  TextFxButton: mockButton('Text Effects'),
  useTextFxRefresh: () => undefined,
}));
jest.mock('./components/LanguageSpanButton', () => ({
  LanguageSpanButton: mockButton('Language'),
}));
jest.mock('./components/ListsToggle', () => ({
  ListsToggle: mockButton('Lists'),
}));
jest.mock('./components/BlockTypeSelect', () => ({
  BlockTypeSelect: mockButton('Block Type'),
}));
jest.mock('./components/LessonStyleButton', () => ({
  LessonStyleButton: mockButton('Course Appearance'),
}));
jest.mock('./components/InsertLink', () => ({
  InsertLink: mockButton('Insert Link'),
}));
jest.mock('./components/InsertAnimation', () => ({
  InsertAnimation: mockButton('Insert Animation'),
}));
jest.mock('./components/InsertBlockMenu', () => ({
  InsertBlockMenu: mockButton('Insert Block'),
}));

const importError = { error: 'Unknown directive', source: '::unknown' };
const undoRedo = ['Undo', 'Redo'];
const alwaysAvailable = [
  'Save Files',
  'Preview',
  'Export',
  'More formatting and Markdown',
];
const courseAppearance = 'Course Appearance';
const editingRow = [
  'Bold',
  'Highlight',
  'Lists',
  'Insert Link',
  'Block Type',
  'Insert Block',
];
const more = 'More formatting and Markdown';
/** Lists the buttons a person can reach, which leaves out hidden ones. */
const buttonNames = () =>
  screen
    .getAllByRole('button')
    .map((button) => button.getAttribute('aria-label') ?? button.textContent);
const button = (name: string) =>
  screen.getByRole('button', { name }) as HTMLButtonElement;
const setImportError = (error: typeof importError | null) =>
  act(() => mockPublish('markdownProcessingError', error));

describe('RapidCmi5Toolbar', () => {
  beforeEach(() => {
    mockCells.clear();
    mockCells.set('markdownProcessingError', null);
    mockCells.set('markdown', '');
    mockCells.set('activeEditor', mockEditor);
    mockCells.set('rootEditor', mockEditor);
    global.ResizeObserver = class {
      observe = jest.fn();
      unobserve = jest.fn();
      disconnect = jest.fn();
    };
  });

  it('asks before leaving while a field still holds a draft', () => {
    const canLeave = () =>
      window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
    const toolbar = render(<RapidCmi5Toolbar />);
    expect(canLeave()).toBe(true);
    act(() => mockPublish('drafts', true));
    expect(canLeave()).toBe(false);
    act(() => mockPublish('drafts', false));
    expect(canLeave()).toBe(true);
    act(() => mockPublish('drafts', true));
    toolbar.unmount();
    expect(canLeave()).toBe(true);
  });

  it('offers primary tools in the row and other formatting through More', () => {
    render(<RapidCmi5Toolbar />);

    expect(buttonNames().sort()).toEqual(
      [...editingRow, ...undoRedo, ...alwaysAvailable].sort(),
    );
    fireEvent.click(button(more));
    expect(buttonNames().sort()).toEqual(
      [
        'Bold',
        'Lists',
        'Text Color',
        'Text Effects',
        'Language',
        'Slides',
        'Edit Markdown',
        'Insert Animation',
        courseAppearance,
      ].sort(),
    );
  });

  it('offers no editing control in any view while the import has failed', () => {
    const open = jest.fn();
    render(
      <OpenPreview.Provider value={open}>
        <RapidCmi5Toolbar />
      </OpenPreview.Provider>,
    );
    setImportError(importError);

    const inRichText = [...alwaysAvailable].sort();
    expect(buttonNames().sort()).toEqual(inRichText);

    fireEvent.click(button(more));
    expect(buttonNames()).toEqual([
      'Slides',
      'Edit Markdown',
      courseAppearance,
    ]);
    fireEvent.click(button('Edit Markdown'));
    expect(buttonNames().sort()).toEqual(
      [...inRichText, 'Back to editor'].sort(),
    );
    fireEvent.click(button(more));
    expect(button('Edit Markdown').disabled).toBe(true);
    expect(buttonNames()).toEqual(['Slides', 'Edit Markdown']);
    fireEvent.keyDown(button('Edit Markdown'), { key: 'Escape' });
    fireEvent.click(button('Preview'));
    expect(open).toHaveBeenCalledWith(button('Preview'));
    expect(mockCells.get('editorInPlayback')).toBe(false);
    expect(buttonNames().sort()).toEqual(
      [...inRichText, 'Back to editor'].sort(),
    );
    fireEvent.click(button('Back to editor'));
    expect(buttonNames().sort()).toEqual(inRichText);
  });

  it('restores the controls and the undo state once the import succeeds', () => {
    render(<RapidCmi5Toolbar />);
    act(() => {
      mockCommands.get(CAN_UNDO_COMMAND)?.(true);
    });
    expect(button('Undo').disabled).toBe(false);

    setImportError(importError);
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();

    setImportError(null);
    expect(button('Insert Block')).toBeTruthy();
    expect(button('Undo').disabled).toBe(false);
  });

  it('closes an open Block Library while the import has failed', async () => {
    mockCells.set('drawerMode', 'block');
    render(<BlockLibraryDrawer />);
    expect(button('Insert List')).toBeTruthy();

    setImportError(importError);
    await waitFor(() => expect(screen.queryAllByRole('button')).toEqual([]));

    setImportError(null);
    expect(button('Insert List')).toBeTruthy();
  });
});
