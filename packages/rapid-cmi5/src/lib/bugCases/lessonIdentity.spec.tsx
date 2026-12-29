import { createTheme, ThemeProvider } from '@mui/material';
import { CourseData } from '@rapid-cmi5/cmi5-build-common';
import { commonAppReducer, commonAppTransReducer } from '@rapid-cmi5/ui';
import { configureStore } from '@reduxjs/toolkit';
import { fireEvent, render, screen } from '@testing-library/react';
import { NotificationsProvider } from '@toolpad/core';
import { createFsFromVolume, Volume } from 'memfs';
import { useContext } from 'react';
import { Provider } from 'react-redux';
import YAML from 'yaml';

import { GitFS } from '../services/storage/fileSystem';
import { GitOperations } from '../services/git/gitOperations';
import { getCourseDataInFs } from '../services/course/useCourseOperationsUtils';
import { RC5ContextProvider } from '../state/course/RC5Context';
import { useCourseData } from '../state/course/useCourseData';
import { GitContext } from '../state/session/GitContext';
import { LessonDrawer } from '../design-tools/rapidcmi5_mdx/drawers/LessonDrawer';
import courseBuilder, {
  updateAuIndex,
  updateBlockIndex,
  updateCourseData,
} from '../state/store/courseBuilderReducer';
import repoManager, { fsType } from '../state/store/repoManagerReducer';

// Drag and drop is unrelated to selecting a slide and ships as ES modules.
jest.mock('react-dnd', () => ({
  DndProvider: ({ children }: React.PropsWithChildren) => children,
  useDrag: () => [{}, jest.fn()],
  useDrop: () => [{}, jest.fn()],
}));
jest.mock('react-dnd-html5-backend', () => ({}));

type Layout = 'unique' | 'duplicate' | 'blocks';

async function openCourse(layout: Layout, startAtHill = false) {
  const fs = new GitFS();
  fs.fs = createFsFromVolume(new Volume());
  const r = { repoName: 'atlas', fileSystemType: fsType.inBrowser };
  await new GitOperations(fs).initGitRepo(r);
  const lessons = ['Lake', 'Hill'].map((slideTitle, i) => {
    const dirPath = `field/${slideTitle.toLowerCase()}`;
    return {
      auName: i === 0 || layout === 'duplicate' ? 'Map' : 'Trail',
      dirPath,
      slides: [{ slideTitle, filepath: `${dirPath}/start.md` }],
    };
  });
  const course: CourseData = {
    courseTitle: 'Field',
    courseId: 'https://example.org/field',
    blocks:
      layout === 'blocks'
        ? [
            { blockName: 'North', aus: [lessons[0]] },
            { blockName: 'South', aus: [lessons[1]] },
          ]
        : [{ blockName: 'North', aus: lessons }],
  };
  await fs.createFile(r, 'field/RC5.yaml', YAML.stringify(course));
  for (const { slides } of lessons) {
    await fs.createFile(r, slides[0].filepath, `# ${slides[0].slideTitle}`);
  }
  const loaded = await getCourseDataInFs({
    r,
    fsInstance: fs,
    coursePath: 'field',
  });
  if (!loaded) throw new Error('Cannot open field course');
  expect(
    loaded.blocks.flatMap((block) =>
      block.aus.map((au) => au.slides[0].content),
    ),
  ).toEqual(['# Lake', '# Hill']);
  const store = configureStore({
    reducer: {
      courseBuilder,
      repoManager,
      commonApp: commonAppReducer,
      commonAppTrans: commonAppTransReducer,
    },
  });
  store.dispatch(updateCourseData(loaded));
  if (startAtHill) {
    store.dispatch(
      layout === 'blocks' ? updateBlockIndex(1) : updateAuIndex(1),
    );
  }
  let editor: ReturnType<typeof useCourseData>;
  function Navigation() {
    editor = useCourseData();
    // The lessons only show while their course is the open one.
    const project = useContext(GitContext);
    return (
      <GitContext.Provider
        value={{ ...project, currentCourse: { basePath: 'field' } }}
      >
        <LessonDrawer />
      </GitContext.Provider>
    );
  }
  const theme = { ...createTheme(), nav: { fill: 'white', icon: 'black' } };
  render(
    <Provider store={store}>
      <ThemeProvider theme={theme}>
        <NotificationsProvider>
          <RC5ContextProvider>
            <Navigation />
          </RC5ContextProvider>
        </NotificationsProvider>
      </ThemeProvider>
    </Provider>,
  );
  const selected = () =>
    editor.lessonSlides[editor.currentSlideIndex]?.filepath;
  expect(selected()).toBe(startAtHill ? hill : lake);
  return selected;
}

const lake = 'field/lake/start.md';
const hill = 'field/hill/start.md';

function expandLessons() {
  const fallback = screen.queryByTestId('lesson-tree-error');
  if (fallback) return fallback.textContent;
  if (!screen.queryByText('Lake')) fireEvent.click(screen.getByText('Map'));
  if (!screen.queryByText('Hill')) fireEvent.click(screen.getByText('Trail'));
  return ['Lake', 'Hill'].filter((title) => screen.queryByText(title));
}

describe.each([
  { startAtHill: false, target: 'Hill', expected: hill },
  { startAtHill: true, target: 'Lake', expected: lake },
])('selecting $target', ({ startAtHill, target, expected }) => {
  async function switchLesson(layout: 'unique' | 'blocks') {
    const selected = await openCourse(layout, startAtHill);
    const visible = expandLessons();
    if (!Array.isArray(visible)) return visible;
    expect(visible).toEqual(['Lake', 'Hill']);
    fireEvent.click(screen.getByText(target));
    return selected();
  }

  it('opens the other lesson in one block', async () => {
    expect(await switchLesson('unique')).toBe(expected);
  });

  describe('across blocks', () => {
    let path: string | null | undefined;
    beforeEach(async () => {
      path = await switchLesson('blocks');
    });

    // The author cannot switch to the first slide in another block.
    it.failing('opens the first slide in the other block', () => {
      expect(path).toBe(expected);
    });
  });
});

describe('expanding two populated blocks', () => {
  let visible: ReturnType<typeof expandLessons>;
  beforeEach(async () => {
    await openCourse('blocks');
    visible = expandLessons();
  });

  // The author cannot see both blocks in the lesson tree.
  it.failing('shows both first slides together', () => {
    expect(visible).toEqual(['Lake', 'Hill']);
  });
});

async function selectMap(target: 'Lake' | 'Hill') {
  const selected = await openCourse('duplicate', target === 'Lake');
  const lessons = screen.getAllByText('Map');
  expect(lessons).toHaveLength(2);
  fireEvent.click(lessons[target === 'Lake' ? 0 : 1]);
  fireEvent.click(screen.getByText(target));
  return selected();
}

it('opens the first of two lessons with the same name', async () => {
  expect(await selectMap('Lake')).toBe(lake);
});

describe('lessons with the same name', () => {
  let path: string | undefined;
  beforeEach(async () => {
    path = await selectMap('Hill');
  });

  // The author opens the first lesson instead of the one they selected.
  it.failing('opens the lesson that owns the selected slide', () => {
    expect(path).toBe(hill);
  });
});

it('opens a renamed lesson by its new name', async () => {
  const selected = await openCourse('unique');
  fireEvent.click(screen.getAllByLabelText('lesson options')[1]);
  fireEvent.click(screen.getByText('Rename Lesson'));
  const input = screen.getByRole('textbox');
  fireEvent.change(input, { target: { value: 'Walk' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(screen.queryByText('Trail')).toBeNull();
  expect(selected()).toBe(lake);
  fireEvent.click(screen.getByText('Walk'));
  fireEvent.click(screen.getByText('Hill'));
  expect(selected()).toBe(hill);
});
