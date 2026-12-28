import { act, renderHook } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { defaultCourseData } from '@rapid-cmi5/ui';
import { ReactNode } from 'react';
import { Provider } from 'react-redux';
import courseBuilder, {
  navigateSlide,
  openCourse,
  updateCourseData,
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
    edited: () => store.getState().courseBuilder.editedSlides,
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

describe('the slide that was edited', () => {
  const lesson = (folder: string) => ({
    auName: 'Lesson',
    dirPath: folder,
    slides: ['one', 'two'].map((name) => ({
      slideTitle: name,
      filepath: `${folder}/${name}.md`,
      content: name,
    })),
  });
  const courseIn = (folder: string) => ({
    ...defaultCourseData,
    blocks: [{ ...defaultCourseData.blocks[0], aus: [lesson(folder)] }],
  });
  const setupCourse = () => {
    const hook = setup();
    hook.dispatch(
      openCourse({
        courseData: courseIn('course/lesson'),
        source: { repoPath: 'repo', basePath: 'course' },
      }),
    );
    return hook;
  };

  it('is noted by the time that the course is marked', () => {
    const { edited, schedule } = setupCourse();
    schedule();
    expect(edited()).toEqual([]);
    jest.runAllTimers();
    expect(edited()).toEqual(['course/lesson/one.md']);
  });

  it('is still the first one when the next slide opened meanwhile', () => {
    const { dispatch, edited, flush, schedule } = setupCourse();
    schedule();
    dispatch(navigateSlide(1));
    flush();
    expect(edited()).toEqual(['course/lesson/one.md']);
  });

  it('is noted for every slide', () => {
    const { dispatch, edited, flush, schedule } = setupCourse();
    schedule();
    flush();
    dispatch(navigateSlide(1));
    schedule();
    flush();
    expect(edited()).toEqual(['course/lesson/one.md', 'course/lesson/two.md']);
  });

  it('is noted under the path that a save gave it meanwhile', () => {
    const { dispatch, edited, flush, schedule } = setupCourse();
    schedule();
    dispatch(updateCourseData(courseIn('course/harbour')));
    flush();
    expect(edited()).toEqual(['course/harbour/one.md']);
  });

  it('is not noted when it was deleted', () => {
    const { cancel, edited, schedule } = setupCourse();
    schedule();
    cancel();
    jest.runAllTimers();
    expect(edited()).toEqual([]);
  });

  it('is not noted when nothing was edited', () => {
    const { edited, flush } = setupCourse();
    flush();
    expect(edited()).toEqual([]);
  });
});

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
