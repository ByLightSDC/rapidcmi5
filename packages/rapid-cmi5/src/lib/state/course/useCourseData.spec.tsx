import { act, renderHook } from '@testing-library/react';
import { CourseAU, CourseData, Operation } from '@rapid-cmi5/cmi5-build-common';

import {
  addCourseOperation,
  courseDataCache,
  currentAu,
  currentBlock,
  currentSlideNum,
  isLessonMounted,
  updateAuIndex,
  updateBlockIndex,
  updateCourseData,
} from '../store/courseBuilderReducer';
import { currentRepoAccessObjectSel } from '../store/repoManagerReducer';
import { createLesson } from '../../services/course/useCourseOperationsUtils';
import { acquireWriter } from '../../services/storage/writerLock';
import { fsType } from '../../services/storage/repository';
import { useCourseData } from './useCourseData';

const mockDispatch = jest.fn();
const mockSelected = new Map<unknown, unknown>();
const mockEditor = { courseSource: { repoPath: '/repo', basePath: 'b2' } };

jest.mock('react-redux', () => ({
  useDispatch: () => mockDispatch,
  useSelector: (selector: unknown) => mockSelected.get(selector),
  useStore: () => ({ getState: () => ({ courseBuilder: mockEditor }) }),
}));
jest.mock('../session/GitContext', () => ({
  GitContext: jest.requireActual('react').createContext({}),
}));
jest.mock('./RC5Context', () => ({
  RC5Context: jest.requireActual('react').createContext({}),
}));
jest.mock('../../services/course/useCourseOperationsUtils', () => ({
  createLesson: jest.fn(),
}));
jest.mock('../../services/storage/gitFsInstance', () => ({
  getFsInstance: jest.fn(),
}));

const lesson = (dirPath: string): CourseAU => ({
  auName: dirPath,
  dirPath,
  slides: [
    {
      slideTitle: 'Slide 1',
      content: '# Slide',
      filepath: `${dirPath}/slide-1.md`,
    },
  ],
});

const course: CourseData = {
  courseTitle: 'Course',
  courseId: 'https://course',
  blocks: [
    { blockName: 'Block 1', aus: [lesson('b1/one'), lesson('b1/two')] },
    { blockName: 'Block 2', aus: [lesson('b2/one'), lesson('b2/two')] },
  ],
};

describe('creating a lesson', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSelected.clear();
    mockSelected.set(courseDataCache, course);
    mockSelected.set(currentAu, 0);
    mockSelected.set(currentBlock, 0);
    mockSelected.set(currentSlideNum, 0);
    mockSelected.set(isLessonMounted, true);
    mockSelected.set(currentRepoAccessObjectSel, { repoName: 'repo' });
  });

  it('marks only the first slide of the new lesson as added', async () => {
    const [firstBlock, secondBlock] = course.blocks;
    const newCourse: CourseData = {
      ...course,
      blocks: [
        firstBlock,
        { ...secondBlock, aus: [...secondBlock.aus, lesson('b2/new-lesson')] },
      ],
    };
    jest.mocked(createLesson).mockResolvedValue(newCourse);

    const { result } = renderHook(() => useCourseData());
    await act(async () => {
      await result.current.handleCreateLesson({
        auName: 'New Lesson',
        blockIndex: 1,
        courseName: 'Course',
        repoPath: '/repo',
        coursePath: 'b2',
      });
    });

    const addedSlides = mockDispatch.mock.calls
      .map(([action]) => action)
      .filter(addCourseOperation.match)
      .map((action) => action.payload);
    expect(addedSlides).toEqual([
      { filepath: 'b2/new-lesson/slide-1.md', operation: Operation.Add },
    ]);

    // The new lesson must also become the selected lesson.
    expect(mockDispatch).toHaveBeenCalledWith(updateCourseData(newCourse));
    expect(mockDispatch).toHaveBeenCalledWith(updateAuIndex(2));
    expect(mockDispatch).toHaveBeenCalledWith(updateBlockIndex(1));
  });

  it('gives the reason when the project was lost, before it reads anything', async () => {
    mockSelected.set(currentRepoAccessObjectSel, {
      repoName: 'repo',
      fileSystemType: fsType.inBrowser,
    });
    const lease = await acquireWriter('browser-store');
    lease.lose();

    const { result } = renderHook(() => useCourseData());
    await expect(
      result.current.handleCreateLesson({
        auName: 'New Lesson',
        blockIndex: 1,
        courseName: 'Course',
        repoPath: '/repo',
        coursePath: 'b2',
      }),
    ).rejects.toThrow('nothing was saved');
    expect(createLesson).not.toHaveBeenCalled();
    expect(mockDispatch).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: addCourseOperation.type }),
    );
  });
});
