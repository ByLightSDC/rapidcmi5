import { act, renderHook } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { ReactNode } from 'react';
import { Provider } from 'react-redux';
import courseBuilder, {
  openCourse,
  updateDirtyDisplay,
} from '../../../state/store/courseBuilderReducer';
import { useDebouncedDirtyFlag } from './useDebouncedDirtyFlag';

const setup = () => {
  const store = configureStore({ reducer: { courseBuilder } });
  // Reading a course again gives a new source object with the same paths.
  const open = () => {
    store.dispatch(
      openCourse({
        courseData: store.getState().courseBuilder.courseData,
        source: { repoPath: 'repo', basePath: 'course' },
      }),
    );
    store.dispatch(updateDirtyDisplay({ counter: 0 }));
  };
  open();
  const { result, unmount } = renderHook(useDebouncedDirtyFlag, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <Provider store={store}>{children}</Provider>
    ),
  });
  return {
    ...result.current,
    dirty: () => store.getState().courseBuilder.dirtyDisplay,
    dispatch: store.dispatch,
    open,
    unmount,
  };
};

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

it('marks the course once, a second after the last edit', () => {
  const { dirty, schedule, unmount } = setup();
  schedule();
  jest.advanceTimersByTime(500);
  schedule();
  jest.advanceTimersByTime(999);
  expect(dirty()).toBe(0);
  jest.advanceTimersByTime(1);
  expect(dirty()).toBe(1);
  unmount();
  expect(dirty()).toBe(1);
});

it('marks a waiting edit at once when the editor closes', () => {
  const { dirty, schedule, unmount } = setup();
  schedule();
  act(unmount);
  expect(dirty()).toBe(1);
  jest.runAllTimers();
  expect(dirty()).toBe(1);
});

it('leaves nothing unsaved after a save that marked the edit first', () => {
  const { dirty, dispatch, flush, schedule } = setup();
  schedule();
  flush();
  expect(dirty()).toBe(1);
  dispatch(updateDirtyDisplay({ counter: 0 }));
  jest.runAllTimers();
  expect(dirty()).toBe(0);
});

it('keeps an edit that was made while a save was running', () => {
  const { dirty, dispatch, flush, schedule } = setup();
  flush();
  schedule();
  dispatch(updateDirtyDisplay({ counter: 0 }));
  jest.runAllTimers();
  expect(dirty()).toBe(1);
});

it.each(['timer', 'closing editor'])(
  'does not mark a course that was opened after the edit, by the %s',
  (trigger) => {
    const { dirty, open, schedule, unmount } = setup();
    schedule();
    open();
    if (trigger === 'timer') jest.runAllTimers();
    else act(unmount);
    expect(dirty()).toBe(0);
  },
);

it('asks while a new edit waits, including during a save of older text', () => {
  const { schedule, cancel, dispatch, open } = setup();
  const canLeave = () =>
    window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
  expect(canLeave()).toBe(true);
  schedule();
  schedule();
  dispatch(updateDirtyDisplay({ counter: 0 }));
  expect(canLeave()).toBe(false);
  cancel();
  expect(canLeave()).toBe(true);
  schedule();
  open();
  expect(canLeave()).toBe(true);
});
