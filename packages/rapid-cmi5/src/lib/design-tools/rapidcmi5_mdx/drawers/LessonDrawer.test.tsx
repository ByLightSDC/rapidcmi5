import { useContext } from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { createFsFromVolume, Volume } from 'memfs';
import { createTheme, ThemeProvider } from '@mui/material';
import courseBuilder, {
  saveSlideContent,
} from '../../../redux/courseBuilderReducer';
import repoManager, {
  fsType,
  setCurrentRepo,
} from '../../../redux/repoManagerReducer';
import { GitContextProvider } from '../../course-builder/GitViewer/session/GitContext';
import { GitOperations } from '../../course-builder/GitViewer/utils/gitOperations';
import { createNewFsInstance } from '../../course-builder/GitViewer/utils/gitFsInstance';
import { createNewCourseInFs } from '../../course-builder/GitViewer/utils/useCourseOperationsUtils';
import { RC5Context, RC5ContextProvider } from '../contexts/RC5Context';
import { LessonDrawer } from './LessonDrawer';

const mockToast = jest.fn();
jest.mock('@rapid-cmi5/ui', () => ({
  ...jest.requireActual('@rapid-cmi5/ui'),
  useToaster: () => mockToast,
  ButtonOptions: ({ children }: React.PropsWithChildren) => children,
}));
jest.mock('../../course-builder/GitViewer/session/usePublishActions', () => ({
  usePublishActions: () => ({}),
}));
jest.mock('../modals/useRC5Prompts', () => ({ useRC5Prompts: () => ({}) }));
jest.mock('../../course-builder/selectors/CourseSelector', () => () => null);
jest.mock('./components/LessonTree', () => () => null);
jest.mock('./components/LessonTreeNode', () => ({}));
jest.mock('./components/Renamer', () => ({
  Renamer: ({ onSave }: { onSave: (name: string) => void }) => (
    <button onClick={() => onSave('New')}>Apply</button>
  ),
}));

let discard: () => Promise<void>;
const DiscardProbe = () => {
  discard = useContext(RC5Context).discardLessonChanges;
  return null;
};

afterEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

it.each(['old', 'new'])(
  'reports a failed metadata write in %s and keeps the course open',
  async (folder) => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const fs = createNewFsInstance(false);
    fs.fs = createFsFromVolume(new Volume());
    const r = { repoName: 'repo', fileSystemType: fsType.inBrowser };
    await new GitOperations(fs).initGitRepo(r);
    await createNewCourseInFs({
      r,
      fsInstance: fs,
      courseTitle: 'Old',
      coursePath: 'old',
      courseAu: 'intro',
      courseDescription: 'Course',
      courseId: 'course',
    });
    const store = configureStore({ reducer: { courseBuilder, repoManager } });
    store.dispatch(setCurrentRepo(r.repoName));
    const original = fs.updateFile;
    const write = jest
      .spyOn(fs, 'updateFile')
      .mockImplementation(async (repo, path, data) => {
        if (path.startsWith(folder + '/')) throw new Error('Disk full');
        return original(repo, path, data);
      });
    const theme = { ...createTheme(), nav: { fill: 'white', icon: 'black' } };
    const { getByText } = render(
      <Provider store={store}>
        <ThemeProvider theme={theme}>
          <GitContextProvider>
            <RC5ContextProvider>
              <LessonDrawer />
              <DiscardProbe />
            </RC5ContextProvider>
          </GitContextProvider>
        </ThemeProvider>
      </Provider>,
    );
    const selected = () =>
      store.getState().repoManager.fileState.selectedCourse?.basePath;
    await waitFor(() => expect(selected()).toBe('old'));
    await waitFor(() =>
      expect(store.getState().courseBuilder.courseData.courseTitle).toBe('Old'),
    );
    // Selecting the course loads it a second time.
    await act(() => new Promise((resolve) => setTimeout(resolve, 300)));
    store.dispatch(saveSlideContent({ position: 0, content: 'own text' }));
    fireEvent.click(getByText('Rename Course'));
    fireEvent.click(getByText('Apply'));
    await waitFor(() =>
      expect(write).toHaveBeenCalledTimes(folder === 'old' ? 1 : 2),
    );
    await waitFor(() =>
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({ severity: 'error' }),
      ),
    );
    expect(selected()).toBe('old');
    expect(await fs.dirExists('/inBrowser/repo/old')).toBe(true);
    expect(await fs.dirExists('/inBrowser/repo/new')).toBe(false);
    const text = () =>
      store.getState().courseBuilder.courseData.blocks[0].aus[0].slides[0]
        .content;
    expect(text()).toBe('own text');

    await expect(discard()).rejects.toThrow('stopped part way');
    expect(text()).toBe('own text');
  },
);
