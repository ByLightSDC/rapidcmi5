import '@testing-library/jest-dom';
import { readFileSync } from 'fs';
import { join } from 'path';
import { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import {
  createTheme,
  Dialog,
  Menu,
  Popper,
  ThemeProvider,
} from '@mui/material';
import { resetPersistance } from '@rapid-cmi5/ui';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';

import courseBuilder, {
  endCourseRead,
  handleRepoDeletion,
  startCourseRead,
} from '../../../state/store/courseBuilderReducer';
import {
  CourseLoadingStatus,
  CourseReadLock,
  SlideCoveredContext,
} from './CourseReadLock';

const theme = createTheme();
const createStore = () => configureStore({ reducer: { courseBuilder } });
let store: ReturnType<typeof createStore>;
const lock = () => act(() => void store.dispatch(startCourseRead()));
const unlock = () => act(() => void store.dispatch(endCourseRead()));
const isInert = (element: HTMLElement) => element.closest('[inert]') !== null;

/** A field of a form that hands its text over when the author leaves it. */
const Field = ({ onStore }: { onStore: (text: string) => void }) => {
  const [text, setText] = useState('');
  return (
    <input
      aria-label="field"
      value={text}
      onChange={(event) => setText(event.target.value)}
      onBlur={() => onStore(text)}
    />
  );
};

const show = (inside: JSX.Element, outside?: JSX.Element) =>
  render(
    <Provider store={store}>
      <ThemeProvider theme={theme}>
        <CourseReadLock>{inside}</CourseReadLock>
        {outside}
      </ThemeProvider>
    </Provider>,
  );

beforeEach(() => {
  store = createStore();
});

it.each([
  [
    'dialog',
    <Dialog open>
      <input aria-label="field" />
    </Dialog>,
  ],
  [
    'menu',
    <Menu open anchorEl={document.body}>
      <input aria-label="field" />
    </Menu>,
  ],
  [
    'popper',
    <Popper open anchorEl={document.body}>
      <input aria-label="field" />
    </Popper>,
  ],
])('locks a %s that lies outside of the editor', (_what, overlay) => {
  const { container } = show(overlay);
  const field = screen.getByLabelText('field');
  expect(container.contains(field)).toBe(false);
  expect(isInert(field)).toBe(false);

  lock();
  // The same field stays, with what the author typed in it.
  expect(screen.getByLabelText('field')).toBe(field);
  expect(isInert(field)).toBe(true);

  unlock();
  expect(isInert(field)).toBe(false);
});

it('locks the slide under a suggestion, but not a dialog that is open', () => {
  const onStore = jest.fn();
  const slide = (isCovered: boolean) => (
    <Provider store={store}>
      <SlideCoveredContext.Provider value={isCovered}>
        <CourseReadLock>
          <Field onStore={onStore} />
          <Popper open anchorEl={document.body}>
            <input aria-label="dialog field" />
          </Popper>
        </CourseReadLock>
      </SlideCoveredContext.Provider>
    </Provider>
  );
  const { rerender } = render(slide(false));
  const field = screen.getByLabelText('field');
  act(() => field.focus());

  rerender(slide(true));
  expect(isInert(field)).toBe(true);
  expect(field).not.toBeVisible();
  expect(onStore).toHaveBeenCalledTimes(1);
  expect(isInert(screen.getByLabelText('dialog field'))).toBe(false);

  rerender(slide(false));
  expect(field).toBeVisible();
  expect(field).toHaveFocus();
});

it.each(['mouse', 'keyboard'])(
  'keeps the cursor when the author selects suggested text and declines by %s',
  (way) => {
    const slide = (isCovered: boolean) => (
      <Provider store={store}>
        <SlideCoveredContext.Provider value={isCovered}>
          <CourseReadLock>
            <div role="textbox" tabIndex={0} aria-label="slide">
              Title
              <p>A long line</p>
            </div>
          </CourseReadLock>
        </SlideCoveredContext.Provider>
        {isCovered && <p>Suggested text</p>}
        <button>Bar</button>
      </Provider>
    );
    const { rerender } = render(slide(false));
    const text = screen.getByLabelText('slide');
    const line = screen.getByText('A long line').firstChild;
    const selection = getSelection();
    if (!line || !selection) throw new Error('Expected a line');
    act(() => text.focus());
    selection.setBaseAndExtent(line, 6, line, 2);

    rerender(slide(true));
    selection.selectAllChildren(screen.getByText('Suggested text'));
    const bar = screen.getByText('Bar');
    if (way === 'keyboard') act(() => bar.focus());
    rerender(slide(false));
    expect(way === 'keyboard' ? bar : text).toHaveFocus();
    expect([selection.anchorNode, selection.anchorOffset]).toEqual([line, 6]);
    expect([selection.focusNode, selection.focusOffset]).toEqual([line, 2]);
  },
);

it.each([
  ['the project is deleted', handleRepoDeletion('training')],
  ['the stored state is reset', resetPersistance()],
])('ends with the read also when %s meanwhile', (_what, reset) => {
  show(<p>slide</p>);
  lock();
  act(() => void store.dispatch(reset));
  expect(isInert(screen.getByText('slide'))).toBe(true);

  unlock();
  expect(isInert(screen.getByText('slide'))).toBe(false);
  lock();
  expect(isInert(screen.getByText('slide'))).toBe(true);
});

it('tells screen readers that the course is loading while a dialog is open', () => {
  jest.useFakeTimers();
  show(
    <Dialog open>
      <input aria-label="field" />
    </Dialog>,
    <CourseLoadingStatus />,
  );
  lock();
  // The element is there before its text, or the text is not announced.
  expect(screen.getByRole('status').textContent).toBe('');

  act(() => void jest.advanceTimersByTime(300));
  expect(screen.getByRole('status').textContent).toBe('The course is loading.');
  unlock();
  expect(screen.queryByText('The course is loading.')).toBeNull();
  jest.useRealTimers();
});

it('tells it also when a menu opens before the message comes', async () => {
  jest.useFakeTimers();
  const menu = (open: boolean) => (
    <Provider store={store}>
      <ThemeProvider theme={createTheme()}>
        <CourseLoadingStatus />
        <Menu open={open} anchorEl={document.body}>
          <input aria-label="field" />
        </Menu>
      </ThemeProvider>
    </Provider>
  );
  const { rerender } = render(menu(false));
  lock();
  rerender(menu(true));
  await act(async () => undefined);
  expect(screen.getByRole('status').textContent).toBe('');

  act(() => void jest.advanceTimersByTime(300));
  expect(screen.getByRole('status').textContent).toBe('The course is loading.');
  unlock();
  jest.useRealTimers();
});

it('leaves the dialogs of the app alone', () => {
  show(
    <p>slide</p>,
    <Dialog open>
      <input aria-label="course name" />
    </Dialog>,
  );
  lock();

  expect(isInert(screen.getByText('slide'))).toBe(true);
  expect(isInert(screen.getByLabelText('course name'))).toBe(false);
});

it('locks the popups that the text editor puts in the page', () => {
  // The text editor does not run in Jest, so its code has to have this name.
  const name = 'mdxeditor-popup-container';
  const library = join(
    require.resolve('@mdxeditor/editor/package.json'),
    '../dist/MDXEditor.js',
  );
  expect(readFileSync(library, 'utf8')).toContain(`"${name}"`);
  const popups = document.createElement('div');
  popups.className = name;
  document.body.append(popups);
  show(<p>slide</p>);

  lock();
  expect(isInert(popups)).toBe(true);
  unlock();
  expect(isInert(popups)).toBe(false);
  popups.remove();
});

it('hands over the text of a field before it locks, and gives the focus back', () => {
  const onStore = jest.fn();
  show(<Field onStore={onStore} />);
  const field = screen.getByLabelText('field');
  act(() => field.focus());
  fireEvent.change(field, { target: { value: 'typed text' } });

  lock();
  expect(onStore).toHaveBeenCalledWith('typed text');
  expect(document.activeElement).toBe(document.body);
  unlock();
  expect(document.activeElement).toBe(field);
});

it('leaves the focus where the author put it meanwhile', () => {
  show(<input aria-label="field" />, <button>Projects</button>);
  act(() => screen.getByLabelText('field').focus());
  lock();
  act(() => screen.getByRole('button').focus());
  unlock();
  expect(document.activeElement).toBe(screen.getByRole('button'));
});
