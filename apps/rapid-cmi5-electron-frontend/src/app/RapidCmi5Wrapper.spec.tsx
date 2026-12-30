import { saveEditorPreferences } from '@rapid-cmi5/react-editor';
import { combineReducers, configureStore } from '@reduxjs/toolkit';
import { act, render } from '@testing-library/react';
import { Provider } from 'react-redux';
import type {
  HostOptions,
  RapidCmi5Opts,
  SuggestedEdit,
} from '@rapid-cmi5/react-editor';
import {
  commonAppReducer,
  commonAppTransReducer,
  setAppHeaderVisible,
  setBreadCrumbVisible,
} from '@rapid-cmi5/ui';
import { AppUiProvider } from './contexts/AppUiContext';
import { RapidCmi5Wrapper } from './RapidCmi5Wrapper';
import { ShellThemeProvider } from './styles/ShellThemeProvider';

// The shared UI barrel loads renderers that ship only as ES modules, which this
// project's Jest setup does not transform. None of them takes part here.
jest.mock('react-syntax-highlighter', () => ({ __esModule: true, Prism: {} }));
jest.mock('hastscript', () => ({ __esModule: true }));
jest.mock('micromark-extension-gfm-strikethrough', () => ({
  __esModule: true,
  gfmStrikethrough: jest.fn(),
}));
jest.mock('mdast-util-to-hast', () => ({
  __esModule: true,
  toHast: jest.fn(),
}));
jest.mock('hast-util-to-html', () => ({ __esModule: true, toHtml: jest.fn() }));
jest.mock('mdast-util-highlight-mark', () => ({ __esModule: true }));
jest.mock('mdast-util-gfm-table', () => ({
  __esModule: true,
  gfmTable: jest.fn(),
  gfmTableToMarkdown: jest.fn(),
}));

// The editor is the other side of the boundary, so the spec reads what it gets.
let mockPassed: RapidCmi5Opts & Partial<HostOptions>;
jest.mock('@rapid-cmi5/react-editor', () => ({
  ...jest.requireActual(
    '../../../../packages/rapid-cmi5/src/lib/app/useEditorPreferences',
  ),
  ...jest.requireActual(
    '../../../../packages/rapid-cmi5/src/lib/services/git/typedAccounts',
  ),
  RapidCmi5: (props: RapidCmi5Opts & Partial<HostOptions>) => {
    mockPassed = props;
    return null;
  },
}));

function setUp({ desktop = false } = {}) {
  if (desktop)
    Object.defineProperty(window, 'fsApi', { configurable: true, value: {} });
  const store = configureStore({
    reducer: combineReducers({
      commonApp: commonAppReducer,
      commonAppTrans: commonAppTransReducer,
    }),
  });
  render(
    <Provider store={store}>
      <ShellThemeProvider readStored={async () => undefined}>
        <AppUiProvider>
          <RapidCmi5Wrapper />
        </AppUiProvider>
      </ShellThemeProvider>
    </Provider>,
  );
  return store;
}

afterEach(() => {
  Reflect.deleteProperty(window, 'fsApi');
  localStorage.clear();
});

it('hides Developer tools by default and offers no desktop panel on the web', () => {
  setUp();
  expect(mockPassed.developerTools).toBe(false);
  expect(mockPassed.terminal?.available).toBe(false);
  expect(mockPassed.ai?.available).toBe(false);
  expect(mockPassed.onSuggestedEditChange).toBeUndefined();
});

it('opens and hides the panels of the desktop app', () => {
  setUp({ desktop: true });
  expect(mockPassed.terminal).toMatchObject({ available: true, open: false });
  expect(mockPassed.ai).toMatchObject({
    available: true,
    enabled: true,
    open: false,
    thinking: false,
  });

  expect(mockPassed.onSuggestedEditChange).toEqual(expect.any(Function));

  act(() => {
    saveEditorPreferences({ developerTools: true });
  });
  act(() => mockPassed.terminal?.toggle());
  expect(mockPassed.terminal?.open).toBe(true);
  act(() => mockPassed.terminal?.hide());
  expect(mockPassed.terminal?.open).toBe(false);

  act(() => {
    mockPassed.terminal?.toggle();
  });
  act(() => {
    saveEditorPreferences({ developerTools: false });
  });
  expect(mockPassed.terminal?.open).toBe(false);
  act(() => mockPassed.ai?.toggle());
  expect(mockPassed.ai?.open).toBe(true);
  act(() => mockPassed.ai?.hide());
  expect(mockPassed.ai?.open).toBe(false);
});

it.each([
  ['waiting', true],
  ['elsewhere', true],
  ['stale', false],
  ['applied', false],
] as const)(
  'tells the editor whether a suggested edit that is %s needs the author',
  (state, waits) => {
    setUp({ desktop: true });
    expect(mockPassed.ai?.hasSuggestedEdit).toBe(false);
    act(() => mockPassed.onSuggestedEditChange?.({ state } as SuggestedEdit));
    expect(mockPassed.ai?.hasSuggestedEdit).toBe(waits);
    expect(mockPassed.ai?.open).toBe(false);
  },
);

it('passes on which parts of the page the address switched off', () => {
  const store = setUp();
  expect(mockPassed.chrome).toEqual({
    headerVisible: true,
    breadcrumbsVisible: true,
  });
  act(() => {
    store.dispatch(setAppHeaderVisible(false));
  });
  expect(mockPassed.chrome).toEqual({
    headerVisible: false,
    breadcrumbsVisible: true,
  });
  act(() => {
    store.dispatch(setBreadCrumbVisible(false));
  });
  expect(mockPassed.chrome).toEqual({
    headerVisible: false,
    breadcrumbsVisible: false,
  });
});
