import { useContext } from 'react';
import { act, render } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { commonAppReducer } from '@rapid-cmi5/ui';
import { createFsFromVolume, Volume } from 'memfs';
import { Provider } from 'react-redux';

import courseBuilder from '../../../../redux/courseBuilderReducer';
import repoManager, {
  fsType,
  LoadingState,
} from '../../../../redux/repoManagerReducer';
import { warningModalId } from '../../../rapidcmi5_mdx/modals/constants';
import { ViewModeEnum } from '../../CourseBuilderTypes';
import { createNewFsInstance } from '../utils/gitFsInstance';
import { useContextMenu } from '../hooks/useContextMenu';
import { GitFS } from '../utils/fileSystem';
import { GitOperations } from '../utils/gitOperations';
import { createNewCourseInFs } from '../utils/useCourseOperationsUtils';
import { GitContext, GitContextProvider } from './GitContext';

const mockToast = jest.fn();
jest.mock('@rapid-cmi5/ui', () => ({
  ...jest.requireActual('@rapid-cmi5/ui'),
  useToaster: () => mockToast,
}));
jest.mock('./usePublishActions', () => ({ usePublishActions: () => ({}) }));

const repo = { repoName: 'repo', fileSystemType: fsType.localFileSystem };
const disk = '/localFileSystem/repo/';

const createStore = () =>
  configureStore({
    reducer: { commonApp: commonAppReducer, courseBuilder, repoManager },
    middleware: (getDefault) => getDefault({ serializableCheck: false }),
  });

let store: ReturnType<typeof createStore>;
let volume: InstanceType<typeof Volume>;
let fs: GitFS;
let git: React.ContextType<typeof GitContext>;
let menu: ReturnType<typeof useContextMenu>;

const Probe = () => {
  git = useContext(GitContext);
  menu = useContextMenu();
  return null;
};

// The result of act is not a full promise, so it cannot be passed to expect.
const run = async (work: () => unknown) => {
  await act(async () => {
    await work();
  });
};

const treePaths = () =>
  store
    .getState()
    .repoManager.fileState.directoryTree.map(({ id }) => String(id));

const modal = () => store.getState().commonApp.modal;

beforeEach(async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  volume = new Volume();
  fs = createNewFsInstance(false);
  fs.fs = createFsFromVolume(volume);
  const operations = new GitOperations(fs);
  await operations.initGitRepo(repo);
  await createNewCourseInFs({
    r: repo,
    fsInstance: fs,
    courseTitle: 'Course',
    coursePath: 'course',
    courseAu: 'intro',
    courseDescription: 'Course',
    courseId: 'course',
  });
  await fs.createFile(repo, 'notes.txt', 'notes');
  await fs.createFile(repo, 'media/images/logo.svg', '<svg/>');
  await operations.gitAddAllModified(
    repo,
    await operations.gitRepoStatus(repo),
  );
  await operations.gitCommit(repo, 'First', 'author@example.com', 'Author');
  jest.spyOn(fs, 'openLocalRepo').mockResolvedValue(repo.repoName);

  store = createStore();
  render(
    <Provider store={store}>
      <GitContextProvider>
        <Probe />
      </GitContextProvider>
    </Provider>,
  );
});

afterEach(() => jest.restoreAllMocks());

describe('pasting into a committed folder', () => {
  beforeEach(() => run(() => git.openLocalRepo()));

  it.each([
    ['notes.txt', 'course/intro/notes.txt'],
    ['media/images', 'course/intro/images/logo.svg'],
  ])('shows the copy of %s as a change', async (source, copy) => {
    expect(treePaths()).not.toContain(copy);
    await run(() => git.handleCopyFile(source, 'course/intro'));

    expect(volume.existsSync(disk + copy)).toBe(true);
    expect(treePaths()).toContain(copy);
    expect(git.modifiedFiles).toContainEqual({
      name: copy,
      status: 'untracked',
    });
  });

  it('reports a paste that stops halfway and shows what was written', async () => {
    await run(() => fs.createFile(repo, 'media/images/photo.svg', '<svg/>'));
    const write = fs.fs.promises.writeFile;
    jest
      .spyOn(fs.fs.promises, 'writeFile')
      .mockImplementation(async (...args: unknown[]) => {
        if (args[0] === `${disk}course/intro/images/photo.svg`) {
          throw new Error('Disk full');
        }
        return Reflect.apply(write, fs.fs.promises, args);
      });
    const node = (id: string, name: string) => ({
      id,
      name,
      parent: null,
      children: [],
    });

    await run(() => menu.onCopy(node('media/images', 'images')));
    await run(() => menu.onPaste(node('course/intro', 'intro')));

    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({
        severity: 'error',
        message: expect.stringContaining('images'),
      }),
    );
    const copy = 'course/intro/images/logo.svg';
    expect(treePaths()).toContain(copy);
    expect(git.modifiedFiles).toContainEqual({
      name: copy,
      status: 'untracked',
    });
  });
});

describe('renaming in the file tree', () => {
  beforeEach(() => run(() => git.openLocalRepo()));

  it('shows a top-level folder that gets its old name back', async () => {
    await run(() => git.handleRenameFile('media', 'assets', true));
    expect(treePaths()).toContain('assets/images/logo.svg');
    expect(git.modifiedFiles).toEqual(
      expect.arrayContaining([
        { name: 'assets/images/logo.svg', status: 'untracked' },
        { name: 'media/images/logo.svg', status: 'deleted_unstaged' },
      ]),
    );

    await run(() => git.handleRenameFile('assets', 'media', true));
    expect(treePaths()).toContain('media/images/logo.svg');
    expect(treePaths()).not.toContain('assets');
    expect(git.modifiedFiles).toEqual([]);
  });

  it('reports a folder rename that stops halfway and shows both folders', async () => {
    jest
      .spyOn(fs.fs.promises, 'rmdir')
      .mockRejectedValue(new Error('Disk busy'));

    await expect(
      run(() => git.handleRenameFile('media', 'assets', true)),
    ).rejects.toThrow('Disk busy');
    // A rejected act leaves the last state update unrendered.
    await run(() => undefined);

    expect(treePaths()).toContain('assets/images/logo.svg');
    expect(git.modifiedFiles).toContainEqual({
      name: 'assets/images/logo.svg',
      status: 'untracked',
    });
  });

  it.each([
    ['in the file tree', () => git.handleDeleteFile('notes.txt', false)],
    ['from the list of changes', () => git.handleRemoveFile('notes.txt')],
  ])('reports a file that cannot be deleted %s', async (_where, remove) => {
    jest
      .spyOn(fs.fs.promises, 'unlink')
      .mockRejectedValue(new Error('Disk busy'));

    await expect(run(remove)).rejects.toThrow('notes.txt could not be deleted');
    expect(volume.existsSync(`${disk}notes.txt`)).toBe(true);
    expect(treePaths()).toContain('notes.txt');
  });

  it('reports a folder that cannot be deleted', async () => {
    jest
      .spyOn(fs.fs.promises, 'rmdir')
      .mockRejectedValue(new Error('Disk busy'));

    await expect(
      run(() => git.handleDeleteFile('media', true)),
    ).rejects.toThrow('media could not be deleted');
  });

  it('lists a renamed file in a folder under its full path', async () => {
    await run(() =>
      git.handleRenameFile('media/images/logo.svg', 'brand.svg', false),
    );

    expect(treePaths()).toContain('media/images/brand.svg');
    expect(git.modifiedFiles).toEqual(
      expect.arrayContaining([
        { name: 'media/images/brand.svg', status: 'untracked' },
        { name: 'media/images/logo.svg', status: 'deleted_unstaged' },
      ]),
    );
  });
});

describe('a project of which the git status cannot be read', () => {
  beforeEach(() => {
    volume.writeFileSync(`${disk}.rapid-git/index`, 'this is not an index');
    // The editor reads the status of files that changed after the last commit.
    const later = Date.now() / 1000 + 60;
    volume.utimesSync(`${disk}notes.txt`, later, later);
  });

  it('opens with a warning', async () => {
    await run(() => git.openLocalRepo());

    const { fileState, loadingState } = store.getState().repoManager;
    expect(fileState.selectedCourse?.basePath).toBe('course');
    expect(loadingState).toBe(LoadingState.loaded);
    expect(store.getState().courseBuilder.viewMode).toBe(ViewModeEnum.Designer);
    expect(git.isGitLoaded).toBe(true);
    expect(modal().type).toBe(warningModalId);
    expect(modal().meta.message).toContain('Git status');
  });

  it('still reports that files could not be staged', async () => {
    await run(() => git.openLocalRepo());

    await expect(
      run(() => git.handleStageAll(false, ['course/RC5.yaml'])),
    ).rejects.toThrow('Could not stage all files');
  });

  it('keeps a created course and says that it is not staged', async () => {
    await run(() => git.openLocalRepo());
    await run(() =>
      git.handleCreateCourse({
        courseName: 'Second',
        courseDescription: 'Second',
        courseId: 'https://example.com/second',
        firstAuName: 'Intro',
      }),
    );

    expect(volume.existsSync(`${disk}second/RC5.yaml`)).toBe(true);
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining('The course was created'),
      }),
    );
  });

  it('says that a renamed course is renamed but not staged', async () => {
    await run(() => git.openLocalRepo());
    await run(() => git.handleLoadCourse('course'));
    await expect(run(() => git.handleRenameCourse('Renamed'))).rejects.toThrow(
      'The course was renamed',
    );

    expect(volume.existsSync(`${disk}renamed/RC5.yaml`)).toBe(true);
  });
});

it('opens a project with a readable git status without a warning', async () => {
  await run(() => git.openLocalRepo());

  expect(store.getState().courseBuilder.viewMode).toBe(ViewModeEnum.Designer);
  expect(modal().type).toBe('');
});
