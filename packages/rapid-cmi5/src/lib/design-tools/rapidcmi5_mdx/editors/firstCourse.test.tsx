import { useContext } from 'react';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { createTheme, ThemeProvider } from '@mui/material';
import { configureStore } from '@reduxjs/toolkit';
import {
  commonAppReducer,
  commonAppTransReducer,
  defaultCourseData,
} from '@rapid-cmi5/ui';
import { createFsFromVolume, Volume } from 'memfs';
import { Provider } from 'react-redux';

import courseBuilder, {
  changeViewMode,
  openCourse,
  reorderSlide,
  updateAuIndex,
} from '../../../state/store/courseBuilderReducer';
import repoManager, {
  fsType,
  setCurrentRepo,
  unselectCourse,
} from '../../../state/store/repoManagerReducer';
import { ViewModeEnum } from '../../../state/dialogs/CourseBuilderTypes';
import { noCourseToSaveMessage } from '../../../state/session/constants';
import {
  GitContext,
  GitContextProvider,
} from '../../../state/session/GitContext';
import { createNewFsInstance } from '../../../services/storage/gitFsInstance';
import { GitOperations } from '../../../services/git/gitOperations';
import {
  RC5Context,
  RC5ContextProvider,
} from '../../../state/course/RC5Context';
import RC5VisualEditor from './RC5VisualEditor';

// The real text editor does not run in Jest. A text field takes its place with
// the same ref, and everything around it is real.
jest.mock('@mdxeditor/editor', () => {
  const { forwardRef, useImperativeHandle, useRef } =
    jest.requireActual<typeof import('react')>('react');
  const createPlugin = () => () => ({});
  return {
    ...Object.fromEntries(
      [
        'toolbarPlugin',
        'listsPlugin',
        'linkPlugin',
        'thematicBreakPlugin',
        'codeBlockPlugin',
        'directivesPlugin',
        'frontmatterPlugin',
        'quotePlugin',
      ].map((name) => [name, createPlugin()]),
    ),
    realmPlugin: createPlugin,
    Cell: () => ({}),
    Signal: () => ({}),
    Action: () => ({}),
    MDXEditor: forwardRef<
      { getMarkdown: () => string },
      { onChange: (text: string) => void }
    >(function TextField({ onChange }, ref) {
      const field = useRef<HTMLTextAreaElement>(null);
      useImperativeHandle(ref, () => ({
        getMarkdown: () => field.current?.value ?? '',
        setMarkdown: (text: string) => {
          if (field.current) field.current.value = text;
        },
        focus: () => undefined,
      }));
      return (
        <textarea
          ref={field}
          aria-label="slide"
          onChange={(event) => onChange(event.target.value)}
        />
      );
    }),
  };
});
jest.mock('../toolbar/RapidCmi5Toolbar', () => ({
  RapidCmi5Toolbar: () => null,
}));
jest.mock('../../../state/session/usePublishActions', () => ({
  usePublishActions: () => ({}),
}));

const repo = { repoName: 'training', fileSystemType: fsType.inBrowser };
const slidePath = '/inBrowser/training/first/introduction/slide-1.md';

const createStore = () =>
  configureStore({
    reducer: {
      commonApp: commonAppReducer,
      commonAppTrans: commonAppTransReducer,
      courseBuilder,
      repoManager,
    },
    middleware: (getDefault) => getDefault({ serializableCheck: false }),
  });

let store: ReturnType<typeof createStore>;
let volume: InstanceType<typeof Volume>;
let git: React.ContextType<typeof GitContext>;
let lessons: React.ContextType<typeof RC5Context>;

const Probe = () => {
  git = useContext(GitContext);
  lessons = useContext(RC5Context);
  return null;
};

const run = async (work: () => unknown) => {
  await act(async () => {
    await work();
  });
};
const createCourse = (courseName: string) =>
  run(() =>
    git.handleCreateCourse({
      courseName,
      courseDescription: '',
      courseId: `https://example.com/${courseName}`,
      firstAuName: 'Introduction',
    }),
  );
const type = (text: string) =>
  fireEvent.change(screen.getByLabelText('slide'), { target: { value: text } });
/** Closes the course as the project does when no course is left in its folder. */
const closeCourse = (courseName: string) => {
  volume.rmSync(`/inBrowser/training/${courseName}`, { recursive: true });
  act(() => {
    store.dispatch(unselectCourse());
    store.dispatch(openCourse({ courseData: defaultCourseData, source: null }));
  });
};
/** Types in the open slide and saves it as the Save Files button does. */
const typeAndSave = async (text: string) => {
  type(text);
  act(() => {
    expect(lessons.saveSlide()).toBe(true);
  });
  await run(() => lessons.saveCourseFile());
};
const modalType = () => store.getState().commonApp.modal.type;

beforeEach(async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.spyOn(console, 'info').mockImplementation(() => undefined);
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  volume = new Volume();
  const fs = createNewFsInstance(false);
  fs.fs = createFsFromVolume(volume);
  await new GitOperations(fs).initGitRepo(repo);
  store = createStore();
  store.dispatch(changeViewMode(ViewModeEnum.Designer));
  store.dispatch(setCurrentRepo(repo.repoName));
  // The project has no course, so its first load ends by replacing this one.
  store.dispatch(
    openCourse({
      courseData: { ...defaultCourseData, courseTitle: 'not loaded yet' },
      source: null,
    }),
  );
  const theme = { ...createTheme(), nav: {}, button: {}, input: {} };
  render(
    <Provider store={store}>
      <ThemeProvider theme={theme}>
        <GitContextProvider>
          <RC5ContextProvider>
            <RC5VisualEditor />
            <Probe />
          </RC5ContextProvider>
        </GitContextProvider>
      </ThemeProvider>
    </Provider>,
  );
  await waitFor(() =>
    expect(store.getState().courseBuilder.courseData.courseTitle).toBe(
      defaultCourseData.courseTitle,
    ),
  );
  expect(screen.getByText(/create or open a course/)).toBeTruthy();
});

afterEach(() => jest.restoreAllMocks());

it('saves the text that is typed in the first course of a project', async () => {
  await createCourse('first');

  for (const text of ['first text', 'second text']) {
    await typeAndSave(text);
    expect(volume.readFileSync(slidePath, 'utf8')).toBe(text);
  }
});

it('has no slide to save after the course is closed', async () => {
  await createCourse('first');
  type('typed before the course was closed');
  closeCourse('first');

  expect(lessons.getMarkdownData()).toBeUndefined();
  expect(lessons.hasEditorCrashed()).toBe(false);
  act(() => {
    expect(lessons.saveSlide()).toBe(true);
  });
  expect(modalType()).toBe('');
  await expect(lessons.saveCourseFile()).rejects.toThrow(noCourseToSaveMessage);
});

it('saves the course that is created after the last one was closed', async () => {
  await createCourse('other');
  closeCourse('other');
  await createCourse('first');
  await typeAndSave('text of the next course');

  expect(volume.readFileSync(slidePath, 'utf8')).toBe(
    'text of the next course',
  );
});

it('keeps what is typed while the open course is read once more', async () => {
  await createCourse('first');
  type('typed at once');
  const { courseData, courseSource } = store.getState().courseBuilder;
  act(() => {
    store.dispatch(
      openCourse({
        courseData: structuredClone(courseData),
        source: courseSource && { ...courseSource },
      }),
    );
  });

  expect(lessons.getMarkdownData()).toBe('typed at once');
});

describe('slides with the same text and no path', () => {
  const shownText = () =>
    screen.getByLabelText<HTMLTextAreaElement>('slide').value;
  const slides = (lesson: number) =>
    store
      .getState()
      .courseBuilder.courseData.blocks[0].aus[
        lesson
      ].slides.map(({ content }) => content);

  beforeEach(async () => {
    await createCourse('first');
    const [block] = defaultCourseData.blocks;
    const slide = { slideTitle: 'Slide', content: 'Harbor', filepath: '' };
    const lesson = (dirPath: string) => ({
      ...block.aus[0],
      dirPath,
      slides: [{ ...slide }, { ...slide }],
    });
    act(() => {
      store.dispatch(
        openCourse({
          courseData: {
            ...defaultCourseData,
            courseTitle: 'Tides',
            blocks: [{ ...block, aus: [lesson('first'), lesson('second')] }],
          },
          source: null,
        }),
      );
    });
  });

  it('shows the first slide of the next lesson without the edit before it', () => {
    type('Harbor, edited');
    // A click on the next lesson does both before the editor renders again.
    act(() => {
      expect(lessons.saveSlide()).toBe(true);
      store.dispatch(updateAuIndex(1));
    });

    expect(shownText()).toBe('Harbor');
    act(() => {
      expect(lessons.saveSlide()).toBe(true);
    });
    expect(slides(0)).toEqual(['Harbor, edited', 'Harbor']);
    expect(slides(1)).toEqual(['Harbor', 'Harbor']);
  });

  it('keeps the text of the open slide when the slide moves', () => {
    type('Harbor, edited');
    act(() => {
      store.dispatch(
        reorderSlide({
          currentBlockIndex: 0,
          currentAuIndex: 0,
          newAuIndex: 0,
          currentSlideIndex: 0,
          newSlideIndex: 1,
          currentSlideMarkdown: lessons.getMarkdownData(),
        }),
      );
    });

    expect(shownText()).toBe('Harbor, edited');
    expect(lessons.getMarkdownData()).toBe('Harbor, edited');
    expect(slides(0)).toEqual(['Harbor', 'Harbor, edited']);
  });
});
