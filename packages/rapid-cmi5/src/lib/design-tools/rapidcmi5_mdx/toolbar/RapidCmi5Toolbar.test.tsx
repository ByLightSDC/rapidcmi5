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
const mockRealm = { pub: mockPublish };
const mockCommands = new Map<unknown, (payload: boolean) => boolean>();
const mockEditor = {
  dispatchCommand: jest.fn(),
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
  markdownProcessingError$: 'markdownProcessingError',
  activeEditor$: 'activeEditor',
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
jest.mock('@rapid-cmi5/ui', () => ({
  editorInPlayback$: 'editorInPlayback',
  courseTheme$: 'courseTheme',
  toolbarRect$: {},
  maxSlideWidth$: {},
  debugLog: jest.fn(),
  useCoursePresentation: () => ({ rc5Theme: undefined }),
  ButtonInfoField: () => null,
  ViewExpander: ({ children }: { children: unknown }) => children,
}));
jest.mock('react-redux', () => ({ useSelector: () => '' }));
jest.mock('@lexical/react/LexicalComposerContext', () => ({
  useLexicalComposerContext: () => [mockEditor],
}));
let mockIsSlideValid = true;
let mockStoredText = '';
jest.mock('../contexts/RC5Context', () => ({
  RC5Context: jest.requireActual('react').createContext({
    getMarkdownData: () => '',
    saveSlide: () => {
      if (mockIsSlideValid) mockStoredText = 'typed text';
      return mockIsSlideValid;
    },
  }),
}));
jest.mock('../../../redux/courseBuilderReducer', () => ({}));
const mockLaunchedTexts: string[] = [];
jest.mock('../modals/useRC5Prompts', () => ({
  useRC5Prompts: () => ({
    promptTestInPlayer: () => mockLaunchedTexts.push(mockStoredText),
  }),
}));

jest.mock('../constants/toolbar', () => ({}));
jest.mock('./components/drawers', () => ({
  DRAWER_TYPE: { BLOCK: 'block', STYLES: 'styles', NONE: 'none' },
  drawerMode$: 'drawerMode',
  blockShowSeq$: 'blockShowSeq',
}));
jest.mock('./components/InsertActivities', () => ({
  InsertActivities: mockButton('Insert Activity'),
}));
jest.mock('./components/InsertAdmonitions', () => ({
  InsertAdmonitions: mockButton('Insert Admonition'),
}));
jest.mock('./components/InsertMermaid', () => ({
  InsertMermaid: mockButton('Insert Mermaid'),
}));
jest.mock('./components/InsertYoutube', () => ({
  InsertYoutube: mockButton('Insert Youtube'),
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
jest.mock('./components/InsertImage', () => ({
  InsertImage: mockButton('Insert Image'),
}));
jest.mock('./components/InsertVideo', () => ({
  InsertVideo: mockButton('Insert Video'),
}));
jest.mock('./components/InsertAudio', () => ({
  InsertAudio: mockButton('Insert Audio'),
}));
jest.mock('./components/InsertFile', () => ({
  InsertFile: mockButton('Insert File'),
}));
jest.mock('./components/InsertCodeBlock', () => ({
  InsertCodeBlock: mockButton('Insert Code Block'),
}));
jest.mock('./components/InsertGrid', () => ({
  InsertGrid: mockButton('Insert Grid'),
}));
jest.mock('./components/InsertLayoutBox', () => ({
  InsertLayoutBox: mockButton('Insert Layout Box'),
}));
jest.mock('./components/InsertAccordion', () => ({
  InsertAccordion: mockButton('Insert Accordion'),
}));
jest.mock('./components/InsertQuotes', () => ({
  InsertQuotes: mockButton('Insert Quotes'),
}));
jest.mock('./components/InsertStatements', () => ({
  InsertStatements: mockButton('Insert Statements'),
}));
jest.mock('./components/InsertSteps', () => ({
  InsertSteps: mockButton('Insert Steps'),
}));
jest.mock('./components/InsertTable', () => ({
  InsertTable: mockButton('Insert Table'),
}));
jest.mock('./components/InsertTabs', () => ({
  InsertTabs: mockButton('Insert Tabs'),
}));
jest.mock('./components/InsertThematicBreak', () => ({
  InsertThematicBreak: mockButton('Insert Thematic Break'),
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
  'Slides',
  'Edit Rich Text',
  'Preview',
  'Edit Markdown',
];
const courseAppearance = 'Course Appearance';
const editingRow = [
  'Bold',
  'Text Color',
  'Highlight',
  'Text Effects',
  'More Text Tools...',
  'Lists',
  'Insert Link',
  'Block Type',
  'Insert Image',
  'Insert Video',
  'Insert Audio',
  'Insert File',
  'Insert Code Block',
  'Insert Grid',
  'Insert Layout Box',
  'Insert Accordion',
  'Insert Quotes',
  'Insert Statements',
  'Insert Steps',
  'Insert Table',
  'Insert Tabs',
  'Insert Thematic Break',
  'Insert Animation',
  'Insert Block',
];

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
    mockCells.set('activeEditor', mockEditor);
    global.ResizeObserver = class {
      observe = jest.fn();
      unobserve = jest.fn();
      disconnect = jest.fn();
    };
  });

  it('shows every control while the slide is imported', () => {
    render(<RapidCmi5Toolbar />);

    expect(buttonNames().sort()).toEqual(
      [...editingRow, courseAppearance, ...undoRedo, ...alwaysAvailable].sort(),
    );
  });

  it('offers no editing control in any view while the import has failed', () => {
    render(<RapidCmi5Toolbar />);
    setImportError(importError);

    const inRichText = [courseAppearance, ...alwaysAvailable].sort();
    expect(buttonNames().sort()).toEqual(inRichText);

    // Course Appearance belongs to the rich text view, with or without an error.
    for (const view of ['Edit Markdown', 'Preview', 'Edit Rich Text']) {
      expect(button(view).disabled).toBe(false);
      fireEvent.click(button(view));
      expect(button(view).disabled).toBe(true);
      expect(buttonNames().sort()).toEqual(
        view === 'Edit Rich Text' ? inRichText : [...alwaysAvailable].sort(),
      );
    }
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
    expect(button('Insert Image')).toBeTruthy();
    expect(button('Undo').disabled).toBe(false);
  });

  it('closes an open Block Library while the import has failed', async () => {
    mockCells.set('drawerMode', 'block');
    render(<BlockLibraryDrawer />);
    expect(button('Insert Image')).toBeTruthy();

    setImportError(importError);
    await waitFor(() => expect(screen.queryAllByRole('button')).toEqual([]));

    setImportError(null);
    expect(button('Insert Image')).toBeTruthy();
  });

  it.each([
    ['stores the typed text before the player starts', true, ['typed text']],
    ['does not start the player with text it cannot store', false, []],
  ])('%s', (_name, isValid, launchedTexts) => {
    const environment = process.env['NODE_ENV'];
    process.env['NODE_ENV'] = 'development';
    try {
      mockIsSlideValid = isValid;
      mockStoredText = 'old text';
      mockLaunchedTexts.length = 0;
      render(<RapidCmi5Toolbar />);
      fireEvent.click(button('Launch CMI5 Player'));
      expect(mockLaunchedTexts).toEqual(launchedTexts);
    } finally {
      process.env['NODE_ENV'] = environment;
    }
  });
});
