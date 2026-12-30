import { useContext } from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { createFsFromVolume, Volume } from 'memfs';
import { createTheme, ThemeProvider } from '@mui/material';
import courseBuilder, {
  saveSlideContent,
} from '../../../state/store/courseBuilderReducer';
import repoManager, {
  fsType,
  setCurrentRepo,
} from '../../../state/store/repoManagerReducer';
import { GitContextProvider } from '../../../state/session/GitContext';
import { GitOperations } from '../../../services/git/gitOperations';
import { createNewFsInstance } from '../../../services/storage/gitFsInstance';
import { createNewCourseInFs } from '../../../services/course/useCourseOperationsUtils';
import {
  RC5Context,
  RC5ContextProvider,
} from '../../../state/course/RC5Context';
import { LessonDrawer } from './LessonDrawer';

const mockToast = jest.fn();
jest.mock('@rapid-cmi5/ui', () => ({
  ...jest.requireActual('@rapid-cmi5/ui'),
  useToaster: () => mockToast,
}));
jest.mock('../../../state/session/usePublishActions', () => ({
  usePublishActions: () => ({}),
}));
jest.mock('../../../state/dialogs/useRC5Prompts', () => ({
  useRC5Prompts: () => ({}),
}));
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
    const manifest = (name: string) => `/inBrowser/repo/${name}/RC5.yaml`;
    const writes: string[] = [];
    const original = fs.fs.promises.writeFile;
    jest
      .spyOn(fs.fs.promises, 'writeFile')
      .mockImplementation(async (...args: unknown[]) => {
        const path = String(args[0]);
        if (path.endsWith('/RC5.yaml')) writes.push(path);
        if (path === manifest(folder)) throw new Error('Disk full');
        return Reflect.apply(original, fs.fs.promises, args);
      });
    const theme = { ...createTheme(), nav: { fill: 'white', icon: 'black' } };
    const { getByText, getByLabelText } = render(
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
    fireEvent.click(getByLabelText('course options'));
    fireEvent.click(getByText('Rename Course'));
    fireEvent.click(getByText('Apply'));
    await waitFor(() =>
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({ severity: 'error' }),
      ),
    );
    expect(writes).toEqual(
      folder === 'old'
        ? [manifest('old')]
        : [manifest('old'), manifest('new'), manifest('old')],
    );
    expect(String(await fs.fs.promises.readFile(manifest('old')))).toContain(
      'courseTitle: Old',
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
