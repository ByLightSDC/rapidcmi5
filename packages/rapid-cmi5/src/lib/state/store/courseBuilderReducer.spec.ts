import { CourseData } from '@rapid-cmi5/cmi5-build-common';
import {
  addASlide,
  courseBuilderSlice,
  handleCacheChange,
  moveRememberedPaths,
  navigateSlide,
  openCourse,
  removeCourseAu,
  setIsLessonMounted,
  updateAuAndSlideIndex,
  updateAuIndex,
  updateAuPath,
  updateBlockIndex,
} from './courseBuilderReducer';

const reduce = courseBuilderSlice.reducer;

/** A course with one block for each number, which says how many lessons it has. */
const makeCourse = (name: string, lessonsOfBlocks: number[]): CourseData => ({
  courseTitle: name,
  courseId: `https://example.com/${name}`,
  blocks: lessonsOfBlocks.map((lessons, block) => ({
    blockName: `Block ${block}`,
    aus: Array.from({ length: lessons }, (_, lesson) => {
      const dirPath = `${name}/block-${block}-lesson-${lesson}`;
      return {
        auName: `Lesson ${lesson}`,
        dirPath,
        slides: [0, 1].map((slide) => ({
          slideTitle: `Slide ${slide}`,
          type: 'markdown',
          content: '',
          filepath: `${dirPath}/slide-${slide}.md`,
        })),
      };
    }),
  })),
});

type State = ReturnType<typeof reduce>;

const open = (state: State | undefined, courseData: CourseData) =>
  reduce(
    reduce(state, openCourse({ courseData, source: null })),
    handleCacheChange({
      currentRepo: 'project',
      currentCourse: courseData.courseTitle,
    }),
  );

const select = (state: State, block: number, lesson: number, slide: number) =>
  [updateBlockIndex(block), updateAuIndex(lesson), navigateSlide(slide)].reduce(
    reduce,
    state,
  );

const position = (state: State) => [
  state.currentBlockIndex,
  state.currentAuIndex,
  state.currentSlideIndex,
];

const oneBlock = makeCourse('one', [2]);
const twoBlocks = makeCourse('two', [1, 3]);
const otherTwoBlocks = makeCourse('other', [2, 2]);

describe('The slide that a course opens at', () => {
  it('is the one that was open in a later block', () => {
    let state = select(open(undefined, twoBlocks), 1, 2, 1);
    state = open(state, oneBlock);
    expect(position(state)).toEqual([0, 0, 0]);
    state = open(state, twoBlocks);
    expect(position(state)).toEqual([1, 2, 1]);
  });

  it('is the one that was opened together with its lesson', () => {
    let state = select(open(undefined, twoBlocks), 1, 2, 0);
    state = reduce(state, updateAuAndSlideIndex([1, 1]));
    state = open(open(state, oneBlock), twoBlocks);
    expect(position(state)).toEqual([1, 1, 1]);
  });

  it('is the first one of a lesson that was opened without a slide', () => {
    let state = select(open(undefined, twoBlocks), 1, 2, 1);
    state = reduce(state, updateAuIndex(1));
    state = open(open(state, oneBlock), twoBlocks);
    expect(position(state)).toEqual([1, 1, 0]);
  });

  it('is the one of the first block after a later block of another course', () => {
    let state = select(open(undefined, oneBlock), 0, 1, 1);
    state = select(open(state, twoBlocks), 1, 2, 0);
    state = open(state, oneBlock);
    expect(position(state)).toEqual([0, 1, 1]);
  });

  it('is found when the block that was noted for it is another one', () => {
    let state = select(open(undefined, twoBlocks), 1, 2, 1);
    // The editor goes to the first block when the next course has fewer blocks.
    state = reduce(state, openCourse({ courseData: oneBlock, source: null }));
    state = reduce(state, updateBlockIndex(0));
    state = open(state, oneBlock);
    state = select(open(state, otherTwoBlocks), 1, 1, 0);
    state = open(state, twoBlocks);
    expect(position(state)).toEqual([1, 2, 1]);
  });

  describe('when two blocks have a lesson in one folder', () => {
    const shareFolder = (areSlidesShared: boolean) => {
      const course = makeCourse('shared', [2, 2]);
      const [first, second] = course.blocks;
      second.aus[1].dirPath = first.aus[0].dirPath;
      if (areSlidesShared) second.aus[1].slides = first.aus[0].slides;
      return select(open(undefined, course), 1, 1, 1);
    };
    const openAgain = (state: State) =>
      reduce(
        state,
        handleCacheChange({ currentRepo: 'project', currentCourse: 'shared' }),
      );

    it('is the one of the lesson that lists it', () => {
      expect(position(openAgain(shareFolder(false)))).toEqual([1, 1, 1]);
    });

    it('is the one of the lesson that lists it when they are in one block', () => {
      const course = makeCourse('shared', [2]);
      const [first, second] = course.blocks[0].aus;
      second.dirPath = first.dirPath;
      const state = select(open(undefined, course), 0, 1, 1);
      expect(position(openAgain(state))).toEqual([0, 1, 1]);
    });

    it('is in the noted block when neither lesson has a slide', () => {
      const course = makeCourse('shared', [2, 2]);
      const [first, second] = course.blocks;
      second.aus[1].dirPath = first.aus[0].dirPath;
      first.aus[0].slides = second.aus[1].slides = [];
      const state = select(open(undefined, course), 1, 1, 0);
      expect(position(openAgain(state))).toEqual([1, 1, 0]);
    });

    it('is the one of the noted block when both lessons list it', () => {
      expect(position(openAgain(shareFolder(true)))).toEqual([1, 1, 1]);
    });
  });
});

describe('A slide that is added', () => {
  const add = (state: State, blockIndex: number, auIndex: number) =>
    reduce(
      state,
      addASlide({
        blockIndex,
        auIndex,
        slide: { ...oneBlock.blocks[0].aus[0].slides[0], filepath: 'new.md' },
      }),
    );
  const openLesson = select(open(undefined, otherTwoBlocks), 1, 0, 0);

  it('is opened in the open lesson', () => {
    expect(position(add(openLesson, 1, 0))).toEqual([1, 0, 2]);
  });

  it.each([
    [0, 0],
    [1, 1],
  ])('leaves the open slide alone from block %s lesson %s', (block, lesson) => {
    const state = add(openLesson, block, lesson);
    expect(state.courseData.blocks[block].aus[lesson].slides).toHaveLength(3);
    expect(position(state)).toEqual([1, 0, 0]);
  });
});

describe('A lesson that is deleted', () => {
  /** Deletes a lesson of the second block while its middle lesson is open. */
  const remove = (blockIndex: number, lessonIndex: number, openLesson = 1) => {
    const course = makeCourse('three', [2, 3]);
    let state = select(open(undefined, course), 1, openLesson, 1);
    const { dirPath } = course.blocks[1].aus[openLesson];
    state = reduce(state, updateAuPath(dirPath));
    state = reduce(state, setIsLessonMounted(true));
    return reduce(state, removeCourseAu({ blockIndex, lessonIndex }));
  };
  const places = (state: State) => {
    const { lastAuPath, lastSlidePath } =
      state.repoCache['project'].courses['three'];
    return [state.currentAuPath, lastAuPath, lastSlidePath];
  };
  const pathsOf = (lesson: number, slide: number) => {
    const folder = `three/block-1-lesson-${lesson}`;
    return [folder, folder, `${folder}/slide-${slide}.md`];
  };

  it.each([
    ['before it', 1, 0, [1, 0, 1]],
    ['after it', 1, 2, [1, 1, 1]],
    ['in another block', 0, 0, [1, 1, 1]],
  ])('leaves the open slide open %s', (_name, block, lesson, place) => {
    const state = remove(block, lesson);

    expect(position(state)).toEqual(place);
    expect(places(state)).toEqual(pathsOf(1, 1));
    expect(state.isLessonMounted).toBe(true);
  });

  it.each([
    ['the next lesson', 1, [1, 1, 0], 2],
    ['the one before when it was the last', 2, [1, 1, 0], 1],
  ])('opens %s when it was open', (_name, lesson, place, next) => {
    const state = remove(1, lesson, lesson);

    expect(position(state)).toEqual(place);
    expect(places(state)).toEqual(pathsOf(next, 0));
    // The editor reads the scenario of the lesson when it mounts it.
    expect(state.isLessonMounted).toBe(false);
  });
});

describe('The paths that the editor remembers', () => {
  const lesson = 'two/block-0-lesson-0';
  // The folder of the first lesson is free after the first move.
  const steps = [
    { from: lesson, to: 'two/chart' },
    { from: 'two/block-1-lesson-0', to: lesson },
    { from: 'two/chart/slide-1.md', to: 'two/chart/end.md' },
  ].map((move) => ({ type: 'move' as const, move }));
  const moveIn = (state: State, isOpen: boolean) =>
    reduce(
      state,
      moveRememberedPaths({
        repoName: 'project',
        basePath: 'two',
        steps,
        isOpen,
      }),
    );
  const remembered = (state: State) =>
    state.repoCache['project'].courses['two'];
  const twoOpen = reduce(
    select(open(undefined, twoBlocks), 0, 0, 1),
    updateAuPath(lesson),
  );

  it('follow every move of a save in order', () => {
    const state = moveIn(twoOpen, true);
    expect(remembered(state)).toEqual({
      currentBlockIndex: 0,
      lastAuPath: 'two/chart',
      lastSlidePath: 'two/chart/end.md',
    });
    expect(state.currentAuPath).toBe('two/chart');
  });

  it('follow it for a course that was left during the save', () => {
    const left = reduce(open(twoOpen, oneBlock), updateAuPath(lesson));
    const state = moveIn(left, false);
    expect(remembered(state).lastAuPath).toBe('two/chart');
    expect(state.currentAuPath).toBe(lesson);
  });

  it('stay for a course that was opened again during the save', () => {
    expect(moveIn(twoOpen, false)).toEqual(twoOpen);
  });

  it('stay when nothing is remembered for the course', () => {
    const state = open(undefined, oneBlock);
    expect(moveIn(state, false)).toEqual(state);
  });
});
