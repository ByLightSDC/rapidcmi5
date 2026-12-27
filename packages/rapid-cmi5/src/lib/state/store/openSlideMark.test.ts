import { defaultCourseData, resetPersistance } from '@rapid-cmi5/ui';
import { CourseData, SlideType } from '@rapid-cmi5/cmi5-build-common';
import { UnknownAction } from '@reduxjs/toolkit';
import courseBuilder, {
  addASlide,
  CourseBuilderState,
  deleteSlide,
  handleRepoDeletion,
  navigateSlide,
  openCourse,
  openSlide,
  removeCourseAu,
  reorderLesson,
  reorderSlide,
  saveSlideContent,
  updateAuAndSlideIndex,
  updateAuIndex,
  updateCourseData,
  updateCourseSlideData,
  updateDisplayText,
  updateScenario,
} from './courseBuilderReducer';

// No slide has a path here and all have the same text and title, so the mark
// alone can tell them apart.
const slide = (): SlideType => ({
  slideTitle: 'Slide',
  content: '# Slide',
  filepath: '',
});
const course = (): CourseData => {
  const [block] = defaultCourseData.blocks;
  const lesson = (dirPath: string) => ({
    ...block.aus[0],
    dirPath,
    slides: [slide(), slide(), slide()],
  });
  return {
    ...defaultCourseData,
    blocks: [{ ...block, aus: [lesson('first'), lesson('second')] }],
  };
};
const open = openCourse({ courseData: course(), source: null });

let state: CourseBuilderState;
const run = (...actions: UnknownAction[]) => {
  const before = state?.openSlideMark;
  state = actions.reduce(courseBuilder, state);
  return state.openSlideMark - before;
};

beforeEach(() => {
  state = courseBuilder(undefined, open);
  run(open, navigateSlide(1));
});

const place = { currentBlockIndex: 0, currentAuIndex: 0, newAuIndex: 0 };

it.each([
  ['another slide', navigateSlide(2)],
  ['another lesson', updateAuIndex(1)],
  ['the same place in another lesson', updateAuAndSlideIndex([1, 1])],
  ['a new slide', addASlide({ slide: slide(), blockIndex: 0, auIndex: 0 })],
  ['the course again', openCourse({ courseData: course(), source: null })],
  ['no course', handleRepoDeletion('training')],
  ['nothing after a reset', resetPersistance()],
])('changes on opening %s', (_name, action) => {
  expect(run(action)).toBe(1);
});

describe('a course that is read again', () => {
  const read = (basePath: string, filepath: string, content = 'Harbor') => {
    const courseData = course();
    Object.assign(courseData.blocks[0].aus[0].slides[1], { filepath, content });
    return openCourse({ courseData, source: { repoPath: '/repo', basePath } });
  };

  beforeEach(() => run(read('tides', 'one.md')));

  it('still has the same slide open when its file has not changed', () => {
    expect(run(read('tides', 'one.md'))).toBe(0);
  });

  it.each([
    ['another file', read('tides', 'two.md')],
    ['a new text in the same file', read('tides', 'one.md', 'Bay')],
    ['no file', read('tides', '')],
    ['a file with the same path in another course', read('bays', 'one.md')],
  ])('loads the open slide when it has %s there', (_name, action) => {
    expect(run(action)).toBe(1);
  });
});

it('changes when the next slide takes the place of a deleted one', () => {
  run(navigateSlide(0));
  expect(run(deleteSlide({ lessonIndex: 0, slideIndex: 0 }))).toBe(1);
  expect(state.currentSlideIndex).toBe(0);
});

it('changes when the next lesson takes the place of a deleted one', () => {
  expect(run(removeCourseAu({ blockIndex: 0, lessonIndex: 0 }))).toBe(1);
});

it.each([
  ['is opened again', navigateSlide(1)],
  ['is shown', updateDisplayText('# Slide')],
  ['is stored', saveSlideContent({ position: 0, content: 'Edited' })],
  [
    'is renamed',
    updateCourseSlideData({
      blockIndex: 0,
      lessonIndex: 0,
      slideIndex: 1,
      slide: { ...slide(), slideTitle: 'Renamed', filepath: 'renamed.md' },
    }),
  ],
  ['gets other course data', updateCourseData(course())],
  ['gets a scenario', updateScenario({ scenario: undefined })],
  [
    'moves',
    reorderSlide({
      ...place,
      currentSlideIndex: 1,
      newSlideIndex: 2,
      currentSlideMarkdown: 'Edited',
    }),
  ],
  [
    'gets another place',
    reorderSlide({ ...place, currentSlideIndex: 0, newSlideIndex: 2 }),
  ],
  ['moves with its lesson', reorderLesson({ ...place, newAuIndex: 1 })],
  [
    'stays before a deleted slide',
    deleteSlide({ lessonIndex: 0, slideIndex: 2 }),
  ],
])('stays while the slide %s', (_name, action) => {
  expect(run(action)).toBe(0);
  expect(openSlide({ courseBuilder: state })).toBeDefined();
});
