import { combineReducers, configureStore } from '@reduxjs/toolkit';
import { act, render } from '@testing-library/react';
import { Provider } from 'react-redux';
import type { HostOptions, RapidCmi5Opts } from '@rapid-cmi5/react-editor';
import {
  commonAppReducer,
  commonAppTransReducer,
  setAppHeaderVisible,
  setBreadCrumbVisible,
  themeColor,
} from '@rapid-cmi5/ui';
import { AppUiProvider } from './contexts/AppUiContext';
import { RapidCmi5Wrapper } from './RapidCmi5Wrapper';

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
  RapidCmi5: (props: RapidCmi5Opts & Partial<HostOptions>) => {
    mockPassed = props;
    return null;
  },
}));

function setUp({ desktop = false, deviceDark = false } = {}) {
  if (desktop)
    Object.defineProperty(window, 'fsApi', { configurable: true, value: {} });
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: (query: string) => ({
      matches: deviceDark && query === '(prefers-color-scheme: dark)',
    }),
  });
  const store = configureStore({
    reducer: combineReducers({
      commonApp: commonAppReducer,
      commonAppTrans: commonAppTransReducer,
    }),
  });
  render(
    <Provider store={store}>
      <AppUiProvider>
        <RapidCmi5Wrapper />
      </AppUiProvider>
    </Provider>,
  );
  return store;
}

afterEach(() => {
  Reflect.deleteProperty(window, 'fsApi');
  localStorage.clear();
});

it('shows Developer tools and offers no desktop panel on the web', () => {
  setUp();
  expect(mockPassed.developerTools).toBe(true);
  expect(mockPassed.terminal?.available).toBe(false);
  expect(mockPassed.ai?.available).toBe(false);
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

  act(() => mockPassed.terminal?.toggle());
  expect(mockPassed.terminal?.open).toBe(true);
  act(() => mockPassed.terminal?.hide());
  expect(mockPassed.terminal?.open).toBe(false);

  act(() => mockPassed.ai?.toggle());
  expect(mockPassed.ai?.open).toBe(true);
  act(() => mockPassed.ai?.hide());
  expect(mockPassed.ai?.open).toBe(false);
});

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

it('changes the theme of the app and remembers an explicit choice', () => {
  const store = setUp({ deviceDark: true });
  expect(mockPassed.appearance).toMatchObject({
    preference: 'light',
    resolvedMode: 'light',
  });

  act(() => mockPassed.appearance?.setPreference('dark'));
  expect(themeColor(store.getState())).toBe('dark');
  expect(mockPassed.appearance?.resolvedMode).toBe('dark');
  expect(localStorage.getItem('themeColor')).toBe('dark');

  act(() => mockPassed.appearance?.setPreference('light'));
  expect(localStorage.getItem('themeColor')).toBe('light');
  act(() => mockPassed.appearance?.setPreference('system'));
  expect(themeColor(store.getState())).toBe('dark');
  expect(localStorage.getItem('themeColor')).toBeNull();
});

it('leaves out what the app cannot do yet', () => {
  setUp({ desktop: true });
  expect(mockPassed).not.toHaveProperty('settings');
  expect(mockPassed).not.toHaveProperty('onProjectChange');
  expect(mockPassed).not.toHaveProperty('onEditorActionsChange');
});
