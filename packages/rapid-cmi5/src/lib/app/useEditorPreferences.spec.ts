import { act, renderHook } from '@testing-library/react';
import {
  saveEditorPreferences,
  useEditorPreferences,
} from './useEditorPreferences';

const key = 'rapidCmi5.editorPreferences';
const defaults = { developerTools: false, formattingOnSelection: true };

beforeEach(() => localStorage.clear());
afterEach(() => jest.restoreAllMocks());

it('starts with device defaults and writes nothing until a change', () => {
  const { result } = renderHook(useEditorPreferences);
  expect(result.current).toEqual(defaults);
  expect(localStorage).toHaveLength(0);
});

it('updates every reader and reads both choices back on the next launch', () => {
  const first = renderHook(useEditorPreferences);
  const second = renderHook(useEditorPreferences);
  act(() => {
    expect(saveEditorPreferences({ developerTools: true })).toBe(true);
    expect(saveEditorPreferences({ formattingOnSelection: false })).toBe(true);
  });
  const changed = { developerTools: true, formattingOnSelection: false };
  expect(first.result.current).toEqual(changed);
  expect(second.result.current).toEqual(changed);
  first.unmount();
  second.unmount();
  expect(Object.keys(localStorage)).toEqual([key]);
  expect(JSON.parse(localStorage.getItem(key) ?? 'null')).toEqual(changed);
  expect(renderHook(useEditorPreferences).result.current).toEqual(changed);
});

it('follows changes and clearing storage in another window', () => {
  const { result } = renderHook(useEditorPreferences);
  act(() => {
    localStorage.setItem(key, '{"developerTools":true}');
    window.dispatchEvent(new StorageEvent('storage', { key }));
  });
  expect(result.current.developerTools).toBe(true);
  act(() => {
    localStorage.clear();
    window.dispatchEvent(new StorageEvent('storage', { key: null }));
  });
  expect(result.current).toEqual(defaults);
});

it.each([
  '{',
  'null',
  'false',
  '{"developerTools":"true","formattingOnSelection":0}',
])('ignores broken preferences (%s)', (value) => {
  localStorage.setItem(key, value);
  expect(renderHook(useEditorPreferences).result.current).toEqual(defaults);
});

it('keeps valid choices when another field is invalid', () => {
  localStorage.setItem(
    key,
    '{"developerTools":1,"formattingOnSelection":false}',
  );
  expect(renderHook(useEditorPreferences).result.current).toEqual({
    ...defaults,
    formattingOnSelection: false,
  });
});

it('reports a failed write without showing the unsaved choice', () => {
  const { result } = renderHook(useEditorPreferences);
  jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('Blocked', 'SecurityError');
  });
  expect(saveEditorPreferences({ developerTools: true })).toBe(false);
  expect(result.current).toEqual(defaults);
});

it('can start even when the browser blocks local storage', () => {
  jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new DOMException('Blocked', 'SecurityError');
  });
  expect(renderHook(useEditorPreferences).result.current).toEqual(defaults);
  expect(saveEditorPreferences({ developerTools: true })).toBe(false);
});

it('remembers the comparison view separately from other editor choices', () => {
  const first = renderHook(useEditorPreferences);
  act(() => {
    saveEditorPreferences({ inlineChanges: true });
    saveEditorPreferences({ developerTools: true });
  });
  expect(first.result.current.inlineChanges).toBe(true);
  first.unmount();
  const second = renderHook(useEditorPreferences);
  expect(second.result.current.inlineChanges).toBe(true);
  act(() => {
    saveEditorPreferences({ inlineChanges: false });
  });
  expect(second.result.current.inlineChanges).toBeFalsy();
  expect(second.result.current.developerTools).toBe(true);
});
