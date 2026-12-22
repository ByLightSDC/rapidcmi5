import { ReactNode } from 'react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { renderHook } from '@testing-library/react';
import { CourseData, Operation } from '@rapid-cmi5/cmi5-build-common';
import { useCourseOperations } from './useCourseOperations';
import { getRepoPath, GitFS } from '../../../../services/storage/fileSystem';
import { computeCourseFromJsonFs } from '../../../../services/course/useCourseOperationsUtils';
import { fsType, initFileState } from '../../../../redux/repoManagerReducer';
import courseBuilder, {
  addCourseOperation,
  openCourse,
} from '../../../../redux/courseBuilderReducer';

jest.mock('./GitContext', () => ({
  getRepoAccess: (repo: unknown) => repo,
}));
jest.mock('../../../../redux/repoManagerReducer', () => ({
  ...jest.requireActual('../../../../redux/repoManagerReducer'),
  recalculateFileTree: () => ({ type: 'recalculateFileTree' }),
}));
jest.mock('../../../../services/course/useCourseOperationsUtils', () => ({
  computeCourseFromJsonFs: jest.fn(),
}));

const mockCompute = jest.mocked(computeCourseFromJsonFs);
const repo = { repoName: 'repo', fileSystemType: fsType.localFileSystem };
const courseData = {
  courseTitle: 'Course',
  blocks: [],
} as unknown as CourseData;
const pending = { 'course/lesson/slide.md': Operation.Edit };

const createStore = () => {
  const store = configureStore({ reducer: { courseBuilder } });
  store.dispatch(
    openCourse({
      courseData,
      source: { repoPath: getRepoPath(repo), basePath: 'course' },
    }),
  );
  store.dispatch(
    addCourseOperation({
      filepath: 'course/lesson/slide.md',
      operation: Operation.Edit,
    }),
  );
  return store;
};

const save = (store: ReturnType<typeof createStore>) => {
  const { result } = renderHook(
    () =>
      useCourseOperations({} as GitFS, repo, {
        ...initFileState,
        selectedCourse: { basePath: 'course', courseData },
      }),
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <Provider store={store}>{children}</Provider>
      ),
    },
  );
  return result.current.syncCurrentCourseWithGit(courseData);
};

describe('syncCurrentCourseWithGit', () => {
  beforeEach(() => jest.clearAllMocks());

  it('rejects and keeps the pending operations when the save fails', async () => {
    const store = createStore();
    mockCompute.mockRejectedValue(new Error('Quota exceeded'));

    await expect(save(store)).rejects.toThrow('Quota exceeded');

    expect(store.getState().courseBuilder.courseOperations).toEqual(pending);
  });

  it('clears the pending operations after a successful save', async () => {
    const store = createStore();
    const changedFiles = ['course/lesson/slide.md'];
    const saved = { ...courseData, courseTitle: 'Saved' };
    mockCompute.mockResolvedValue({
      changedFiles,
      courseData: saved,
      steps: [],
    });

    await expect(save(store)).resolves.toEqual(changedFiles);

    expect(mockCompute).toHaveBeenCalledWith(
      expect.objectContaining({ courseOperationsSet: pending }),
    );
    expect(store.getState().courseBuilder.courseData).toEqual(saved);
    expect(store.getState().courseBuilder.courseOperations).toEqual({});
  });
});
