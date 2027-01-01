import { ReactNode } from 'react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { renderHook } from '@testing-library/react';
import { CourseData, Operation } from '@rapid-cmi5/cmi5-build-common';
import { useCourseOperations } from './useCourseOperations';
import { getRepoPath, GitFS } from '../../services/storage/fileSystem';
import { computeCourseFromJsonFs } from '../../services/course/useCourseOperationsUtils';
import { fsType, initFileState } from '../store/repoManagerReducer';
import courseBuilder, {
  addCourseOperation,
  markSlideEdited,
  openCourse,
} from '../store/courseBuilderReducer';

jest.mock('./GitContext', () => ({
  getRepoAccess: (repo: unknown) => repo,
}));
jest.mock('../store/repoManagerReducer', () => ({
  ...jest.requireActual('../store/repoManagerReducer'),
  recalculateFileTree: () => ({ type: 'recalculateFileTree' }),
}));
jest.mock('../../services/course/useCourseOperationsUtils', () => ({
  ...jest.requireActual('../../services/course/useCourseOperationsUtils'),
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
      matchedSlides: {},
      outline: '',
      steps: [],
    });

    await expect(save(store)).resolves.toEqual(changedFiles);

    expect(mockCompute).toHaveBeenCalledWith(
      expect.objectContaining({ courseOperationsSet: pending }),
    );
    expect(store.getState().courseBuilder.courseData).toEqual(saved);
    expect(store.getState().courseBuilder.courseOperations).toEqual({});
  });

  describe('with a slide whose edit was undone', () => {
    const slide = 'course/lesson/undone.md';
    const later = 'course/lesson/later.md';
    const edited = (store: ReturnType<typeof createStore>) =>
      store.getState().courseBuilder.editedSlides;
    const saved = {
      changedFiles: [],
      courseData,
      matchedSlides: {},
      outline: '',
      steps: [],
    };

    it('gives it to the save and forgets it afterwards', async () => {
      const store = createStore();
      store.dispatch(markSlideEdited(slide));
      store.dispatch(markSlideEdited(slide));
      mockCompute.mockResolvedValue(saved);

      await save(store);

      expect(mockCompute).toHaveBeenCalledWith(
        expect.objectContaining({ editedSlides: [slide] }),
      );
      expect(edited(store)).toEqual([]);
    });

    it('keeps it for the next save when the save fails', async () => {
      const store = createStore();
      store.dispatch(markSlideEdited(slide));
      mockCompute.mockImplementation(async () => {
        store.dispatch(markSlideEdited(later));
        throw new Error('Quota exceeded');
      });

      await expect(save(store)).rejects.toThrow('Quota exceeded');

      expect(edited(store)).toEqual([slide, later]);
    });

    it('keeps an edit that was made while the save was running', async () => {
      const store = createStore();
      store.dispatch(markSlideEdited(slide));
      mockCompute.mockImplementation(async () => {
        store.dispatch(markSlideEdited(slide));
        return saved;
      });

      await save(store);

      expect(edited(store)).toEqual([slide]);
    });

    it('follows a slide that the running save moves', async () => {
      const store = createStore();
      mockCompute.mockImplementation(async () => {
        store.dispatch(markSlideEdited(slide));
        const move = { from: 'course/lesson', to: 'course/harbour' };
        return { ...saved, steps: [{ type: 'move', move }] };
      });

      await save(store);

      expect(edited(store)).toEqual(['course/harbour/undone.md']);
    });

    it('forgets it with its course', () => {
      const store = createStore();
      store.dispatch(markSlideEdited(slide));
      store.dispatch(openCourse({ courseData, source: null }));
      expect(edited(store)).toEqual([]);
    });

    it('saves a course that an older version of the app stored', async () => {
      const store = createStore();
      const older = { ...store.getState().courseBuilder };
      Reflect.deleteProperty(older, 'editedSlides');
      const oldStore = configureStore({
        reducer: { courseBuilder },
        preloadedState: { courseBuilder: older },
      });
      mockCompute.mockResolvedValue(saved);

      await save(oldStore);
      oldStore.dispatch(markSlideEdited(slide));

      expect(edited(oldStore)).toEqual([slide]);
    });
  });
});
