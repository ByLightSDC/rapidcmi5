import { createTheme, ThemeProvider } from '@mui/material';
import { CourseData } from '@rapid-cmi5/cmi5-build-common';
import { commonAppReducer, commonAppTransReducer } from '@rapid-cmi5/ui';
import { configureStore } from '@reduxjs/toolkit';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { NotificationsProvider } from '@toolpad/core';
import { createFsFromVolume, Volume } from 'memfs';
import { Provider } from 'react-redux';
import YAML from 'yaml';

import { GitFS } from '../design-tools/course-builder/GitViewer/utils/fileSystem';
import { GitOperations } from '../design-tools/course-builder/GitViewer/utils/gitOperations';
import { getCourseDataInFs } from '../design-tools/course-builder/GitViewer/utils/useCourseOperationsUtils';
import { RC5ContextProvider } from '../design-tools/rapidcmi5_mdx/contexts/RC5Context';
import { useCourseData } from '../design-tools/rapidcmi5_mdx/data-hooks/useCourseData';
import LessonTree from '../design-tools/rapidcmi5_mdx/drawers/components/LessonTree';
import courseBuilder, {
  updateAuIndex,
  updateBlockIndex,
  updateCourseData,
} from '../redux/courseBuilderReducer';
import repoManager, { fsType } from '../redux/repoManagerReducer';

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
    return <LessonTree courseData={editor.courseData} />;
  }
  const theme = { ...createTheme(), nav: { fill: 'white', icon: 'black' } };
  try {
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
  } catch (error) {
    // Only the tree's duplicate node rejection prevents a selection here.
    if (
      layout !== 'blocks' ||
      !(error instanceof Error) ||
      error.message !==
        'Multiple TreeView nodes have the same ID. IDs must be unique.'
    )
      throw error;
    return error;
  }
  const selected = () =>
    editor.lessonSlides[editor.currentSlideIndex]?.filepath;
  expect(selected()).toBe(startAtHill ? hill : lake);
  return {
    selected,
    select: (name: string) => act(() => editor.changeLesson('North', name, 0)),
  };
}

const lake = 'field/lake/start.md';
const hill = 'field/hill/start.md';

function expandLessons() {
  if (!screen.queryByText('Lake')) fireEvent.click(screen.getByText('Map'));
  if (!screen.queryByText('Hill')) fireEvent.click(screen.getByText('Trail'));
  return ['Lake', 'Hill'].filter((title) => screen.queryByText(title));
}

describe.each([
  { startAtHill: false, target: 'Hill', expected: hill },
  { startAtHill: true, target: 'Lake', expected: lake },
])('selecting $target', ({ startAtHill, target, expected }) => {
  async function switchLesson(layout: 'unique' | 'blocks') {
    const tree = await openCourse(layout, startAtHill);
    if (tree instanceof Error) return tree;
    expect(expandLessons()).toEqual(['Lake', 'Hill']);
    fireEvent.click(screen.getByText(target));
    return tree.selected();
  }

  it('opens the other lesson in one block', async () => {
    expect(await switchLesson('unique')).toBe(expected);
  });

  describe('across blocks', () => {
    let path: string | Error | undefined;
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
  let visible: string[] | Error;
  beforeEach(async () => {
    const tree = await openCourse('blocks');
    visible = tree instanceof Error ? tree : expandLessons();
  });

  // The author cannot see both blocks in the lesson tree.
  it.failing('shows both first slides together', () => {
    expect(visible).toEqual(['Lake', 'Hill']);
  });
});

describe('lessons with the same name', () => {
  let path: string | undefined;
  beforeEach(async () => {
    const tree = await openCourse('duplicate');
    if (tree instanceof Error) throw tree;
    const lessons = screen.getAllByText('Map');
    expect(lessons).toHaveLength(2);
    fireEvent.click(lessons[1]);
    fireEvent.click(screen.getByText('Hill'));
    path = tree.selected();
  });

  // The author opens the first lesson instead of the one they selected.
  it.failing('opens the lesson that owns the selected slide', () => {
    expect(path).toBe(hill);
  });
});

async function afterRename(name: string) {
  const tree = await openCourse('unique');
  if (tree instanceof Error) throw tree;
  fireEvent.click(screen.getAllByLabelText('lesson options')[1]);
  fireEvent.click(screen.getByText('Rename Lesson'));
  const input = screen.getByRole('textbox');
  fireEvent.change(input, { target: { value: 'Walk' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(screen.getByText('Walk')).toBeTruthy();
  expect(screen.queryByText('Trail')).toBeNull();
  expect(tree.selected()).toBe(lake);
  tree.select(name);
  return tree.selected();
}

it('opens a renamed lesson by its new name', async () => {
  expect(await afterRename('Walk')).toBe(hill);
});

describe('a request using the previous lesson name', () => {
  let path: string | undefined;
  beforeEach(async () => {
    path = await afterRename('Trail');
  });

  // A stale lesson name leaves the author without an open slide.
  it.failing(
    'keeps the open lesson when the requested name no longer exists',
    () => {
      expect(path).toBe(lake);
    },
  );
});
