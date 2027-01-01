import { useContext } from 'react';
import { act, render, waitFor } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { commonAppReducer } from '@rapid-cmi5/ui';
import { createFsFromVolume, Volume } from 'memfs';
import * as isomorphicGit from 'isomorphic-git';
import { dirname } from 'path-browserify';
import { Provider } from 'react-redux';

import {
  type AssetType,
  CurrentLessonAssetsContextProvider,
  useLessonAssets,
} from '../course/LessonAssetsContext';
import courseBuilder, {
  courseRevision,
  endedFileChanges,
  fileChanges,
  updateAuPath,
} from '../store/courseBuilderReducer';
import repoManager, { fsType, LoadingState } from '../store/repoManagerReducer';
import { warningModalId } from '../dialogs/constants';
import { ViewModeEnum } from '../dialogs/CourseBuilderTypes';
import { createNewFsInstance } from '../../services/storage/gitFsInstance';
import { useContextMenu } from '../../design-tools/course-builder/GitViewer/hooks/useContextMenu';
import { GitFS } from '../../services/storage/fileSystem';
import { GitOperations } from '../../services/git/gitOperations';
import { AuthorError } from '../../services/course/authorError';
import { createNewCourseInFs } from '../../services/course/useCourseOperationsUtils';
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
let assets: ReturnType<typeof useLessonAssets>;

const Probe = () => {
  git = useContext(GitContext);
  menu = useContextMenu();
  assets = useLessonAssets();
  return null;
};

// The result of act is not a full promise, so it cannot be passed to expect.
const run = async (work: () => unknown) => {
  await act(async () => {
    await work();
  });
};

// Opening a project rebuilds the tree once more, which empties it for a moment.
// A case that can run beside that rebuild waits for the tree before it looks.
const treePaths = () =>
  store
    .getState()
    .repoManager.fileState.directoryTree.map(({ id }) => String(id));

const modal = () => store.getState().commonApp.modal;

beforeEach(async () => {
  mockToast.mockClear();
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
  jest.spyOn(fs, 'openLocalRepo').mockResolvedValue(repo);

  store = createStore();
  render(
    <Provider store={store}>
      <GitContextProvider>
        <CurrentLessonAssetsContextProvider>
          <Probe />
        </CurrentLessonAssetsContextProvider>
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

  /** Pastes a folder of two files, the second of which cannot be written. */
  const pasteHalfway = async () => {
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
  };
  const copy = 'course/intro/images/logo.svg';

  it('reports a paste that stops halfway and keeps no part of it', async () => {
    await pasteHalfway();

    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({
        severity: 'error',
        message: expect.stringContaining('images'),
      }),
    );
    expect(volume.existsSync(`${disk}course/intro/images`)).toBe(false);
    expect(treePaths()).toContain('course/intro/slide-1.md');
    expect(treePaths()).not.toContain('course/intro/images');
    expect(git.modifiedFiles.map(({ name }) => name)).not.toContain(copy);
  });

  it('shows the part of a paste that could not be removed', async () => {
    jest
      .spyOn(fs.fs.promises, 'unlink')
      .mockRejectedValue(new Error('Disk busy'));
    await pasteHalfway();

    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({
        severity: 'error',
        message: expect.stringContaining(
          'a part of the copy is left in "course/intro/images"',
        ),
      }),
    );
    expect(treePaths()).toContain(copy);
    expect(git.modifiedFiles).toContainEqual({
      name: copy,
      status: 'untracked',
    });
  });
});

describe('pasting a folder with a course', () => {
  beforeEach(() => run(() => git.openLocalRepo()));

  const paste = async (source: string, folder: string) => {
    const node = (id: string) => ({
      id,
      name: id,
      parent: null,
      children: [],
    });
    await run(() => menu.onCopy(node(source)));
    await run(() => menu.onPaste(node(folder)));
  };

  it('says nothing when the copy has a new id', async () => {
    await paste('course', 'media');

    expect(treePaths()).toContain('media/course/RC5.yaml');
    expect(mockToast).not.toHaveBeenCalled();
  });

  it('names only the course file whose slides name the original', async () => {
    const lesson = '{ auName: Intro, dirPath: field/intro, slides: [] }';
    await run(() =>
      fs.createFile(
        repo,
        'field/RC5.yaml',
        `ownField: &a ${lesson}\ncourseTitle: Field\ncourseId: field\nblocks:\n  - blockName: North\n    aus: [*a]\n`,
      ),
    );

    await paste('field', 'media');

    expect(mockToast).toHaveBeenCalledTimes(1);
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({
        severity: 'warning',
        message:
          'The folder was pasted. The slides in "media/field/RC5.yaml" still name the folder of the original, so rename the course before you edit it.',
      }),
    );
  });

  it.each([
    ['the project', 'readdir', ''],
    ['a folder with another course', 'readdir', 'field'],
    ['what a folder is', 'stat', 'field'],
  ] as const)(
    'keeps the copy and the list, and reports it, when %s cannot be read for the list',
    async (_part, method, path) => {
      const courses = () =>
        store
          .getState()
          .repoManager.fileState.availableCourses.map(
            ({ basePath }) => basePath,
          )
          .sort();
      await run(() => fs.createFile(repo, 'field/RC5.yaml', 'blocks: []'));
      await paste('field', 'media');
      expect(courses()).toEqual(['course', 'field', 'media/field']);
      mockToast.mockClear();
      const read = fs.fs.promises[method];
      const failed = jest.fn();
      jest
        .spyOn(fs.fs.promises, method)
        .mockImplementation(async (...args: unknown[]) => {
          // The courses are listed once the tree shows the copy.
          if (
            String(args[0]).replace(/\/$/, '') ===
              `${disk}${path}`.replace(/\/$/, '') &&
            treePaths().includes('media/course/RC5.yaml')
          ) {
            failed();
            throw Object.assign(new Error('The disk failed.'), { code: 'EIO' });
          }
          return Reflect.apply(read, fs.fs.promises, args);
        });

      await paste('course', 'media');

      expect(failed).toHaveBeenCalled();
      expect(courses()).toEqual(['course', 'field', 'media/field']);
      expect(volume.existsSync(`${disk}media/course/RC5.yaml`)).toBe(true);
      expect(treePaths()).toContain('media/course/RC5.yaml');
      expect(mockToast).toHaveBeenCalledTimes(1);
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({
          severity: 'error',
          message:
            'Pasting "course" into "media" did not finish. Check the files in the project.',
        }),
      );
    },
  );

  it('names the course file that keeps the id of the original', async () => {
    await run(() => fs.createFile(repo, 'broken/RC5.yaml', 'blocks: ['));

    await paste('broken', 'media');

    expect(volume.readFileSync(`${disk}media/broken/RC5.yaml`, 'utf8')).toBe(
      'blocks: [',
    );
    expect(treePaths()).toContain('media/broken/RC5.yaml');
    expect(mockToast).toHaveBeenCalledTimes(1);
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({
        severity: 'warning',
        message:
          'The folder was pasted. The app could not safely change the course id in "media/broken/RC5.yaml". This course keeps the id of the original, so an LMS takes both for the same course. Check the file and give it another courseId. The slides in "media/broken/RC5.yaml" still name the folder of the original, so rename the course before you edit it.',
      }),
    );
  });

  /** Adds a course that can be read, and whose id another field repeats. */
  const addSharedId = async () => {
    const course = volume
      .readFileSync(`${disk}course/RC5.yaml`, 'utf8')
      .toString()
      .replace('courseId: ', 'courseId: &id ');
    const shared = `${course}ownField: *id\n`;
    expect(shared).toContain('&id');
    await run(() => fs.createFile(repo, 'shared/RC5.yaml', shared));
    return shared;
  };

  it('does not call a course unreadable when another field repeats its id', async () => {
    const shared = await addSharedId();

    await paste('shared', 'media');

    expect(volume.readFileSync(`${disk}media/shared/RC5.yaml`, 'utf8')).toBe(
      shared,
    );
    expect(mockToast).toHaveBeenCalledTimes(1);
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({
        severity: 'warning',
        message:
          'The folder was pasted. The app could not safely change the course id in "media/shared/RC5.yaml". This course keeps the id of the original, so an LMS takes both for the same course. Check the file and give it another courseId.',
      }),
    );
  });

  describe.each([
    [
      'the disk',
      new Error('Disk full'),
      'Pasting "shared" into "media" did not finish. Check the files in the project.',
    ],
    [
      'a problem the author can solve',
      new AuthorError('The browser needs your permission again.'),
      'The browser needs your permission again.',
    ],
  ])('when %s stops the paste after its course', (_, failure, start) => {
    const copy = 'media/shared/RC5.yaml';

    describe.each([
      ['can', false],
      ['cannot', true],
    ])('and the Git status %s be read after that', (_can, isUnread) => {
      /** Pastes the course while the write of its lesson fails. */
      const pasteHalfway = async () => {
        const shared = await addSharedId();
        await run(() => fs.createFile(repo, 'shared/intro/start.md', 'text'));
        const { writeFile, lstat } = fs.fs.promises;
        const unread = jest.fn();
        jest
          .spyOn(fs.fs.promises, 'writeFile')
          .mockImplementation(async (...args: unknown[]) => {
            if (args[0] !== `${disk}media/shared/intro/start.md`)
              return Reflect.apply(writeFile, fs.fs.promises, args);
            if (isUnread)
              jest
                .spyOn(fs.fs.promises, 'lstat')
                .mockImplementation(async (...args: unknown[]) => {
                  if (args[0] === `${disk}media/images/logo.svg`) {
                    unread();
                    throw new Error('The folder does not answer.');
                  }
                  return Reflect.apply(lstat, fs.fs.promises, args);
                });
            throw failure;
          });
        await paste('shared', 'media');
        expect(unread.mock.calls.length > 0).toBe(isUnread);
        return shared;
      };

      it('gives only the reason when the copy is gone', async () => {
        await pasteHalfway();

        expect(volume.existsSync(`${disk}media/shared`)).toBe(false);
        expect(treePaths()).not.toContain(copy);
        expect(mockToast).toHaveBeenCalledTimes(1);
        expect(mockToast).toHaveBeenCalledWith(
          expect.objectContaining({ severity: 'error', message: start }),
        );
      });

      it('names the course that keeps its id when it is still there', async () => {
        jest
          .spyOn(fs.fs.promises, 'unlink')
          .mockRejectedValue(new Error('Disk busy'));
        const shared = await pasteHalfway();

        // The folder of the lesson is in the copy, and its slide is not.
        expect(volume.readFileSync(disk + copy, 'utf8')).toBe(
          shared.replace('dirPath: course/', 'dirPath: media/shared/'),
        );
        expect(treePaths()).toContain(copy);
        expect(mockToast).toHaveBeenCalledTimes(1);
        expect(mockToast).toHaveBeenCalledWith(
          expect.objectContaining({
            severity: 'error',
            message: `"shared" could not be copied, and a part of the copy is left in "media/shared". Another program may have saved files there, so look at them before you delete that folder. The app could not safely change the course id in "${copy}". This course keeps the id of the original, so an LMS takes both for the same course. Check the file and give it another courseId.`,
          }),
        );
      });
    });
  });

  it('names every course file that keeps the id of its original', async () => {
    await run(() => fs.createFile(repo, 'all/a/RC5.yaml', 'blocks: ['));
    await run(() => fs.createFile(repo, 'all/b/RC5.yaml', 'blocks: ['));

    await paste('all', 'media');

    expect(mockToast).toHaveBeenCalledTimes(1);
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({
        severity: 'warning',
        message:
          'The folder was pasted. The app could not safely change the course id in "media/all/a/RC5.yaml" and "media/all/b/RC5.yaml". These courses keep the ids of the originals, so an LMS takes each for the same course as its original. Check the files and give each course another courseId. The slides in "media/all/a/RC5.yaml" and "media/all/b/RC5.yaml" still name the folders of the originals, so rename these courses before you edit them.',
      }),
    );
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

  it('undoes a folder rename that cannot remove the old folder', async () => {
    const removeFolder = fs.fs.promises.rmdir.bind(fs.fs.promises);
    jest.spyOn(fs.fs.promises, 'rmdir').mockImplementation(async (path) => {
      if (String(path).includes('/media')) throw new Error('Disk busy');
      await removeFolder(String(path));
    });

    await expect(
      run(() => git.handleRenameFile('media', 'assets', true)),
    ).rejects.toThrow('Disk busy');
    // A rejected act leaves the last state update unrendered.
    await run(() => undefined);

    expect(treePaths()).toContain('media/images/logo.svg');
    expect(treePaths()).not.toContain('assets');
    expect(git.modifiedFiles).toEqual([]);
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
    await waitFor(() => expect(treePaths()).toContain('notes.txt'));
  });

  it('counts a changed file and leaves the editor of the slide as it is', async () => {
    const state = () => store.getState() as never;
    const changes = fileChanges(state());
    const revision = courseRevision(state());
    await run(() => git.handleUpdateFile('notes.txt', 'More notes'));
    expect(volume.readFileSync(`${disk}notes.txt`, 'utf8')).toBe('More notes');
    expect(fileChanges(state())).toBeGreaterThan(changes);
    // A new revision starts the editor again, which takes its focus and Undo.
    expect(courseRevision(state())).toBe(revision);
  });

  const heldRename = () =>
    git.handleRenameFile('notes.txt', 'moved.txt', false);
  const heldDelete = () => git.handleDeleteFile('notes.txt', false);
  it.each([
    ['a rename', 'rm', heldRename, ['moved.txt', 'notes.txt'], undefined],
    ['a delete', 'unlink', heldDelete, ['notes.txt'], undefined],
    [
      'a delete that fails',
      'unlink',
      heldDelete,
      ['notes.txt'],
      'notes.txt could not be deleted',
    ],
  ] as const)(
    'counts %s when it starts and notes its paths when it ends',
    async (_what, step, start, paths, error) => {
      const count = () => fileChanges(store.getState() as never);
      const ended = () => endedFileChanges(store.getState() as never);
      const work = fs.fs.promises[step];
      let finish = (): void => undefined;
      const gate = new Promise<void>((resolve) => (finish = resolve));
      const held = jest
        .spyOn(fs.fs.promises, step)
        .mockImplementation(async (...args: unknown[]) => {
          await gate;
          if (error) throw new Error('Disk busy');
          return Reflect.apply(work, fs.fs.promises, args);
        });
      const before = count();
      const settled = jest.fn();
      let change: Promise<unknown> = Promise.resolve();
      await run(() => {
        change = start().then(
          () => settled('done'),
          (reason: Error) => settled(reason.message),
        );
      });
      await waitFor(() => expect(held).toHaveBeenCalled());
      const during = count();
      expect(during).toBeGreaterThan(before);
      expect(ended()).toEqual([]);
      expect(settled).not.toHaveBeenCalled();

      finish();
      await run(() => change);
      expect(settled.mock.calls).toEqual([
        [error ? expect.stringContaining(error) : 'done'],
      ]);
      expect(volume.existsSync(`${disk}notes.txt`)).toBe(Boolean(error));
      expect(ended()).toEqual(paths);
      // A card for another slide must stay, so the end is not counted for all.
      expect(count()).toBe(during);
    },
  );

  it.each([
    [
      'a new file',
      () => git.handleCreateFile('media/new.txt', false, 'New'),
      ['media/new.txt'],
    ],
    [
      'a changed file',
      () => git.handleUpdateFile('notes.txt', 'More notes'),
      ['notes.txt'],
    ],
    [
      'a copy',
      () => git.handleCopyFile('notes.txt', 'media'),
      ['notes.txt', 'media/notes.txt'],
    ],
    [
      'a renamed folder',
      () => git.handleRenameFile('media/images', 'pictures', true),
      ['media/pictures', 'media/images'],
    ],
  ])('notes the paths of %s when it ends', async (_what, work, paths) => {
    await run(work);
    expect(endedFileChanges(store.getState() as never)).toEqual(paths);
    for (const path of paths) {
      expect(volume.existsSync(`${disk}${path}`)).toBe(path !== 'media/images');
    }
  });

  it('reports a folder that cannot be deleted', async () => {
    jest.spyOn(fs.fs.promises, 'rm').mockRejectedValue(new Error('Disk busy'));

    await expect(
      run(() => git.handleDeleteFile('media', true)),
    ).rejects.toThrow('media could not be deleted');
  });

  it('lists a renamed file in a folder under its full path', async () => {
    await run(() =>
      git.handleRenameFile('media/images/logo.svg', 'brand.svg', false),
    );

    await waitFor(() =>
      expect(treePaths()).toContain('media/images/brand.svg'),
    );
    expect(git.modifiedFiles).toEqual(
      expect.arrayContaining([
        { name: 'media/images/brand.svg', status: 'untracked' },
        { name: 'media/images/logo.svg', status: 'deleted_unstaged' },
      ]),
    );
  });
});

const treeNode = (id: string, isBranch = false) => ({
  id,
  name: id.split('/').pop() ?? id,
  isBranch,
  parent: null,
  children: [],
});

/** Reads every file of the project, without git metadata. */
const projectFiles = () =>
  Object.fromEntries(
    Object.entries(volume.toJSON(disk)).filter(
      ([path]) => !path.includes('/.rapid-git/'),
    ),
  );

const takenMessage = (name: string) =>
  `A file or folder named "${name}" already exists there. Nothing was changed.`;

describe('renaming or pasting onto a name that is taken', () => {
  beforeEach(async () => {
    mockToast.mockClear();
    await run(() => git.openLocalRepo());
    await run(() =>
      createNewCourseInFs({
        r: repo,
        fsInstance: fs,
        courseTitle: 'Other',
        coursePath: 'other',
        courseAu: 'intro',
        courseDescription: 'Other',
        courseId: 'other',
      }),
    );
    await run(() => fs.createFile(repo, 'media/images/brand.svg', 'brand'));
    await run(() => fs.createFile(repo, 'course/intro/images/logo.svg', 'old'));
    await run(() => fs.createFile(repo, 'course/notes.txt', 'old notes'));
  });

  it.each([
    ['a folder onto another course', 'other', 'course', true],
    ['a file onto another file', 'media/images/brand.svg', 'logo.svg', false],
  ])('refuses to rename %s', async (_what, path, newName, isBranch) => {
    const before = projectFiles();

    await run(() => menu.onRename(newName, treeNode(path, isBranch)));

    expect(projectFiles()).toEqual(before);
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({
        severity: 'error',
        message: takenMessage(newName),
      }),
    );
  });

  it.each([
    ['a folder', 'media/images', 'course/intro', 'images'],
    ['a file', 'notes.txt', 'course', 'notes.txt'],
    [
      'a file into its own folder',
      'media/images/logo.svg',
      'media/images',
      'logo.svg',
    ],
  ])(
    'refuses to paste %s onto a taken name',
    async (_what, source, folder, name) => {
      const before = projectFiles();

      await run(() => menu.onCopy(treeNode(source)));
      await run(() => menu.onPaste(treeNode(folder, true)));

      expect(projectFiles()).toEqual(before);
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({
          severity: 'error',
          message: takenMessage(name),
        }),
      );
    },
  );

  it('still renames and pastes onto a free name', async () => {
    await run(() => menu.onRename('assets', treeNode('media', true)));
    await run(() => menu.onCopy(treeNode('notes.txt')));
    await run(() => menu.onPaste(treeNode('other', true)));

    expect(mockToast).not.toHaveBeenCalled();
    expect(treePaths()).toContain('assets/images/brand.svg');
    expect(treePaths()).not.toContain('media/images/brand.svg');
    expect(projectFiles()[`${disk}other/notes.txt`]).toBe('notes');
  });
});

describe('renaming to another case only', () => {
  const entries = (folder = '') =>
    volume.readdirSync(disk + folder).map(String);

  it.each([
    ['a file', 'notes.txt', 'Notes.txt', false, 'Notes.txt'],
    ['a folder', 'media', 'Media', true, 'Media/images/logo.svg'],
  ])(
    'renames %s on a case-sensitive disk',
    async (_what, path, newName, isDir, moved) => {
      await run(() => git.openLocalRepo());
      const before = String(
        volume.readFileSync(disk + (isDir ? 'media/images/logo.svg' : path)),
      );

      await run(() => git.handleRenameFile(path, newName, isDir));

      expect(entries()).toContain(newName);
      expect(entries()).not.toContain(path);
      expect(String(volume.readFileSync(disk + moved))).toBe(before);
      await waitFor(() => expect(treePaths()).toContain(moved));
    },
  );

  it('gives the old name back when only the second step fails', async () => {
    await run(() => git.openLocalRepo());
    const write = fs.fs.promises.writeFile;
    jest
      .spyOn(fs.fs.promises, 'writeFile')
      .mockImplementation(async (...args: unknown[]) => {
        if (args[0] === `${disk}Notes.txt`) throw new Error('Disk full');
        return Reflect.apply(write, fs.fs.promises, args);
      });

    await expect(
      run(() => git.handleRenameFile('notes.txt', 'Notes.txt', false)),
    ).rejects.toThrow('Disk full');
    expect(String(volume.readFileSync(`${disk}notes.txt`))).toBe('notes');
    expect(entries()).not.toContain('.notes.txt.renaming');
  });

  it('says where the files are when the second step fails', async () => {
    await run(() => git.openLocalRepo());
    const write = fs.fs.promises.writeFile;
    jest
      .spyOn(fs.fs.promises, 'writeFile')
      .mockImplementation(async (...args: unknown[]) => {
        // The old name cannot be given back either.
        if (/^notes.txt$/i.test(String(args[0]).slice(disk.length)))
          throw new Error('Disk full');
        return Reflect.apply(write, fs.fs.promises, args);
      });

    await run(() => menu.onRename('Notes.txt', treeNode('notes.txt')));

    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({
        severity: 'error',
        message:
          'Renaming to "Notes.txt" stopped halfway. Check "Notes.txt" and ".notes.txt.renaming" for the files.',
      }),
    );
    expect(String(volume.readFileSync(`${disk}.notes.txt.renaming`))).toBe(
      'notes',
    );
    expect(treePaths()).toContain('.notes.txt.renaming');
    expect(git.modifiedFiles).toContainEqual({
      name: '.notes.txt.renaming',
      status: 'untracked',
    });
  });

  it('leaves only the old file when that one cannot be removed', async () => {
    await run(() => git.openLocalRepo());
    jest.spyOn(fs.fs.promises, 'rm').mockRejectedValue(new Error('Disk busy'));
    mockToast.mockClear();

    await run(() => menu.onRename('Notes.txt', treeNode('notes.txt')));

    expect(mockToast).toHaveBeenCalledTimes(1);
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({
        severity: 'error',
        message: expect.not.stringContaining('.renaming'),
      }),
    );
    expect(String(volume.readFileSync(`${disk}notes.txt`))).toBe('notes');
    expect(treePaths()).toContain('notes.txt');
    expect(treePaths()).not.toContain('.notes.txt.renaming');
    expect(git.modifiedFiles).toEqual([]);
  });

  it.each([
    {
      what: 'only partly removed',
      path: 'media',
      newName: 'Media',
      method: 'rmdir' as const,
      failing: 'media/images',
    },
    {
      what: 'only partly copied',
      path: 'media/images',
      newName: 'Images',
      method: 'writeFile' as const,
      failing: 'media/.images.renaming/photo.svg',
    },
  ])(
    'puts a folder back that is $what in the first step',
    async ({ path, newName, method, failing }) => {
      await run(() => fs.createFile(repo, 'media/images/photo.svg', '<svg/>'));
      await run(() => git.openLocalRepo());
      const before = projectFiles();
      const original: unknown = fs.fs.promises[method];
      if (typeof original !== 'function') throw Error(`No ${method}`);
      jest
        .spyOn(fs.fs.promises, method)
        .mockImplementation(async (...args: unknown[]) => {
          if (args[0] === disk + failing) throw new Error('Disk busy');
          return Reflect.apply(original, fs.fs.promises, args);
        });
      mockToast.mockClear();

      await run(() => menu.onRename(newName, treeNode(path, true)));

      expect(projectFiles()).toEqual(before);
      expect(treePaths()).toContain('media/images/photo.svg');
      expect(mockToast).toHaveBeenCalledTimes(1);
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({
          severity: 'error',
          message: expect.not.stringContaining('.renaming'),
        }),
      );
    },
  );

  describe('when the git status cannot be read either', () => {
    beforeEach(async () => {
      await run(() => git.openLocalRepo());
      const read = fs.fs.promises.readFile;
      jest
        .spyOn(fs.fs.promises, 'readFile')
        .mockImplementation(async (...args: unknown[]) => {
          if (String(args[0]).startsWith(`${disk}.rapid-git/`)) {
            throw new Error('Git folder lost');
          }
          return Reflect.apply(read, fs.fs.promises, args);
        });
      mockToast.mockClear();
    });

    it('still says where the files are after a failed rename', async () => {
      const write = fs.fs.promises.writeFile;
      jest
        .spyOn(fs.fs.promises, 'writeFile')
        .mockImplementation(async (...args: unknown[]) => {
          // The old name cannot be given back either.
          if (/^notes.txt$/i.test(String(args[0]).slice(disk.length)))
            throw new Error('Disk full');
          return Reflect.apply(write, fs.fs.promises, args);
        });

      await run(() => menu.onRename('Notes.txt', treeNode('notes.txt')));

      expect(mockToast).toHaveBeenCalledTimes(1);
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({
          severity: 'error',
          message:
            'Renaming to "Notes.txt" stopped halfway. Check "Notes.txt" and ".notes.txt.renaming" for the files.',
        }),
      );
      expect(treePaths()).toContain('.notes.txt.renaming');
    });

    it('reports the status after a rename that worked', async () => {
      await expect(
        run(() => git.handleRenameFile('notes.txt', 'Notes.txt', false)),
      ).rejects.toThrow('Git folder lost');

      expect(entries()).toContain('Notes.txt');
      await waitFor(() => expect(treePaths()).toContain('Notes.txt'));
    });
  });

  describe('on a case-insensitive disk', () => {
    // Finds each part of a path the way a case-insensitive disk that keeps the
    // case of new names does: an exact match first, then a match in any case.
    const fold = (path: string) => {
      let current = '';
      for (const part of path.split('/').filter(Boolean)) {
        const names = volume.existsSync(current || '/')
          ? volume.readdirSync(current || '/').map(String)
          : [];
        const match =
          names.find((name) => name === part) ??
          names.find((name) => name.toLowerCase() === part.toLowerCase());
        current = `${current}/${match ?? part}`;
      }
      return current || '/';
    };

    beforeEach(async () => {
      await run(() => git.openLocalRepo());
      // Each test has its own file system, so the methods are not restored.
      const { promises } = fs.fs;
      for (const method of [
        'stat',
        'lstat',
        'readdir',
        'readFile',
        'writeFile',
        'mkdir',
        'rm',
        'rmdir',
        'unlink',
      ]) {
        const original: unknown = Reflect.get(promises, method);
        if (typeof original !== 'function') throw Error(`No ${method}`);
        Reflect.set(promises, method, (path: unknown, ...rest: unknown[]) =>
          Reflect.apply(original, promises, [
            typeof path === 'string' ? fold(path) : path,
            ...rest,
          ]),
        );
      }
    });

    it('renames a file to another case only', async () => {
      await run(() => git.handleRenameFile('notes.txt', 'Notes.txt', false));

      expect(entries()).toContain('Notes.txt');
      expect(entries()).not.toContain('notes.txt');
      expect(String(volume.readFileSync(`${disk}Notes.txt`))).toBe('notes');
    });

    it('still refuses a name that differs from a taken one in case only', async () => {
      const before = projectFiles();

      await expect(
        run(() => git.handleRenameFile('notes.txt', 'MEDIA', false)),
      ).rejects.toThrow(takenMessage('MEDIA'));
      expect(projectFiles()).toEqual(before);
    });
  });
});

it('confirms course creation without staging advice in a plain folder', async () => {
  volume.rmSync(disk, { recursive: true });
  volume.mkdirSync(disk);
  await run(() => git.openLocalRepo());
  await run(() =>
    git.handleCreateCourse({
      courseName: 'First',
      courseDescription: 'First',
      courseId: 'https://example.com/first',
      firstAuName: 'Intro',
    }),
  );
  expect(volume.existsSync(disk + 'first/RC5.yaml')).toBe(true);
  expect(volume.existsSync(disk + '.rapid-git')).toBe(false);
  expect(mockToast).toHaveBeenCalledWith(
    expect.objectContaining({
      message:
        'The course was saved in this folder. This folder does not use Git.',
    }),
  );
});

it('does not advise staging when renaming a course in a plain folder', async () => {
  volume.rmSync(disk + '.rapid-git', { recursive: true });
  await run(() => git.openLocalRepo());
  await run(() => git.handleLoadCourse('course'));
  await run(() => git.handleRenameCourse('Renamed'));
  expect(volume.existsSync(disk + 'renamed/RC5.yaml')).toBe(true);
});

it('reports incomplete Git metadata when creating a course without a HEAD', async () => {
  await run(() => git.openLocalRepo());
  await waitFor(() =>
    expect(store.getState().courseBuilder.runningReads).toBe(0),
  );
  volume.unlinkSync(disk + '.rapid-git/HEAD');
  await run(() =>
    git.handleCreateCourse({
      courseName: 'Second',
      courseDescription: 'Second',
      courseId: 'https://example.com/second',
      firstAuName: 'Intro',
    }),
  );
  expect(mockToast).toHaveBeenCalledWith(
    expect.objectContaining({
      severity: 'warning',
      message: expect.stringContaining('The course was created'),
    }),
  );
});

describe('a project of which the git status cannot be read', () => {
  const index = `${disk}.rapid-git/index`;
  const breakIndex = () => volume.writeFileSync(index, 'this is not an index');
  let goodIndex: ReturnType<typeof volume.readFileSync>;

  beforeEach(() => {
    goodIndex = volume.readFileSync(index);
    breakIndex();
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
    ).rejects.toThrow('Could not stage all files.');
  });

  it('keeps a created course and says that it is not staged', async () => {
    await run(() => git.openLocalRepo());
    // No course can be created while the project still reads its own.
    await waitFor(() =>
      expect(store.getState().courseBuilder.runningReads).toBe(0),
    );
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
    // A course opens only when the index tells that it has no conflicts.
    volume.writeFileSync(index, goodIndex);
    await run(() => git.openLocalRepo());
    await run(() => git.handleLoadCourse('course'));
    breakIndex();
    await expect(run(() => git.handleRenameCourse('Renamed'))).rejects.toThrow(
      'The course was renamed',
    );

    expect(volume.existsSync(`${disk}renamed/RC5.yaml`)).toBe(true);
  });
});

describe('uploading media into a lesson', () => {
  const media = new Uint8Array([137, 80, 78, 71, 0, 255]);
  const image = 'course/intro/Assets/Images/photo.png';
  const author = { authorEmail: 'author@example.com', authorName: 'Author' };

  const commitAll = () =>
    run(() => git.handleCommit({ ...author, commitMessage: 'Media' }));

  /** Reads the committed file from the Git objects, or null if there is none. */
  const readCommitted = async (filepath: string) => {
    const options = {
      fs: fs.getFs(),
      dir: disk,
      gitdir: `${disk}.rapid-git`,
    };
    const oid = await isomorphicGit.resolveRef({ ...options, ref: 'HEAD' });
    return isomorphicGit.readBlob({ ...options, oid, filepath }).then(
      ({ blob }) => Array.from(blob),
      () => null,
    );
  };

  beforeEach(async () => {
    await run(() => git.openLocalRepo());
    await run(() => store.dispatch(updateAuPath('course/intro')));
  });

  it.each<[AssetType, string]>([
    ['image', 'Assets/Images/photo.png'],
    ['video', 'Assets/Videos/photo.png'],
    ['audio', 'Assets/Audio/photo.png'],
    ['file', 'Assets/Downloads/photo.png'],
  ])('lists an uploaded %s as added and commits it', async (type, path) => {
    await run(() => assets.uploadAsset(type, 'photo.png', media));

    const name = `course/intro/${path}`;
    expect(git.modifiedFiles).toEqual([{ name, status: 'added' }]);
    expect(git.canCommit).toBe(true);

    await commitAll();
    expect(await readCommitted(name)).toEqual(Array.from(media));
    expect(git.modifiedFiles).toEqual([]);
  });

  it('lists every file of an upload of several files', async () => {
    await run(() =>
      Promise.all(
        ['photo.png', 'photo.png', 'logo.png'].map((name) =>
          assets.uploadAsset('image', name, media),
        ),
      ),
    );

    expect(git.modifiedFiles.map(({ name }) => name)).toEqual([
      image,
      'course/intro/Assets/Images/photo-1.png',
      'course/intro/Assets/Images/logo.png',
    ]);
  });

  it('does not read the whole project for an upload', async () => {
    const readProject = jest.spyOn(fs, 'getFolderStructureWithMtime');
    await run(() => assets.uploadAsset('image', 'photo.png', media));

    expect(git.modifiedFiles).toHaveLength(1);
    expect(readProject).not.toHaveBeenCalled();
  });

  it('keeps the upload function, which the editor plugins depend on', async () => {
    const { uploadAsset } = assets;
    await run(() => uploadAsset('image', 'photo.png', media));
    expect(assets.uploadAsset).toBe(uploadAsset);
  });

  it.each([
    ['in the file tree', () => git.handleDeleteFile(image, false)],
    ['from the list of changes', () => git.handleRemoveFile(image)],
    [
      'after a rename',
      async () => {
        await git.handleRenameFile(image, 'renamed.png', false);
        await git.handleDeleteFile(
          'course/intro/Assets/Images/renamed.png',
          false,
        );
      },
    ],
  ])('leaves out an upload that is deleted %s', async (_where, remove) => {
    await run(() => assets.uploadAsset('image', 'photo.png', media));
    await run(() => assets.uploadAsset('image', 'kept.png', media));
    await run(remove);

    const kept = 'course/intro/Assets/Images/kept.png';
    const deleted = { name: image, status: 'added_then_deleted' };
    expect(git.modifiedFiles).toHaveLength(2);
    expect(git.modifiedFiles).toEqual(
      expect.arrayContaining([{ name: kept, status: 'added' }, deleted]),
    );
    await commitAll();
    expect(await readCommitted(kept)).toEqual(Array.from(media));
    expect(await readCommitted(image)).toBeNull();
    expect(git.modifiedFiles).toEqual([deleted]);
  });

  it('leaves out an upload that is deleted with its folder', async () => {
    await run(() => assets.uploadAsset('image', 'photo.png', media));
    await run(() => assets.uploadAsset('audio', 'kept.mp3', media));
    await run(() => git.handleDeleteFile('course/intro/Assets/Images', true));

    const kept = 'course/intro/Assets/Audio/kept.mp3';
    expect(git.modifiedFiles).toEqual([
      { name: kept, status: 'added' },
      { name: image, status: 'added_then_deleted' },
    ]);
    await commitAll();
    expect(await readCommitted(kept)).toEqual(Array.from(media));
    expect(await readCommitted(image)).toBeNull();
  });

  it('does not list an upload in a project that was opened meanwhile', async () => {
    const other = { ...repo, repoName: 'other' };
    await run(() => new GitOperations(fs).initGitRepo(other));
    const write = fs.fs.promises.writeFile;
    let upload: Promise<string> | undefined;
    const finishWrite = await new Promise<() => void>((onWrite) => {
      jest
        .spyOn(fs.fs.promises, 'writeFile')
        .mockImplementation(async (...args: unknown[]) => {
          if (args[0] === disk + image) {
            await new Promise<void>((finish) => onWrite(finish));
          }
          return Reflect.apply(write, fs.fs.promises, args);
        });
      upload = assets.uploadAsset('image', 'photo.png', media);
    });
    await run(() => git.handleChangeRepo('other'));
    await run(() => {
      finishWrite();
      return upload;
    });

    expect(store.getState().repoManager.repoAccessObject?.repoName).toBe(
      'other',
    );
    expect(git.modifiedFiles).toEqual([]);
  });

  it('rejects an upload that cannot be staged', async () => {
    volume.writeFileSync(`${disk}.rapid-git/index`, 'this is not an index');
    await expect(
      run(() => assets.uploadAsset('image', 'photo.png', media)),
    ).rejects.toThrow();
  });

  it.each([
    ['reading the status fails', 'status' as const, 1],
    ['writing the index fails', 'index' as const, 2],
    ['the clean-up cannot write the index either', 'index' as const, Infinity],
  ])(
    'keeps one copy when %s and the upload is repeated',
    async (_what, failing, times) => {
      const index = `${disk}.rapid-git/index`;
      const { writeFile, lstat } = fs.fs.promises;
      let failures = times;
      let isStaged = false;
      // The Git library repeats a failed write once, so one error is not enough.
      const write = jest
        .spyOn(fs.fs.promises, 'writeFile')
        .mockImplementation(async (...args: unknown[]) => {
          if (args[0] === index && failing === 'index' && failures-- > 0) {
            throw new Error('Disk full');
          }
          await Reflect.apply(writeFile, fs.fs.promises, args);
          if (args[0] === index) isStaged = true;
        });
      const stat = jest
        .spyOn(fs.fs.promises, 'lstat')
        .mockImplementation(async (...args: unknown[]) => {
          if (
            args[0] === disk + image &&
            failing === 'status' &&
            isStaged &&
            failures-- > 0
          ) {
            throw new Error('Disk full');
          }
          return Reflect.apply(lstat, fs.fs.promises, args);
        });

      await expect(
        run(() => assets.uploadAsset('image', 'photo.png', media)),
      ).rejects.toThrow('Disk full');
      // A rejected act leaves the last state update unrendered.
      await run(() => undefined);
      expect(volume.existsSync(disk + image)).toBe(false);
      expect(git.modifiedFiles).toEqual([]);

      write.mockRestore();
      stat.mockRestore();
      await run(() => assets.uploadAsset('image', 'photo.png', media));

      const inImages = (paths: string[]) =>
        paths.filter((path) => path.includes('/Assets/Images/'));
      const options = {
        fs: fs.getFs(),
        dir: disk,
        gitdir: `${disk}.rapid-git`,
      };
      expect(volume.readdirSync(dirname(disk + image))).toEqual(['photo.png']);
      expect(inImages(await isomorphicGit.listFiles(options))).toEqual([image]);
      expect(git.modifiedFiles).toEqual([{ name: image, status: 'added' }]);
      await commitAll();
      expect(
        inImages(await isomorphicGit.listFiles({ ...options, ref: 'HEAD' })),
      ).toEqual([image]);
    },
  );

  const indexed = async () =>
    isomorphicGit.listFiles({
      fs: fs.getFs(),
      dir: disk,
      gitdir: `${disk}.rapid-git`,
    });

  /** Reads what the index holds of a file, or null if it has no entry. */
  const readStaged = async (
    filepath: string,
    dir = disk,
  ): Promise<number[] | null> => {
    const options = { fs: fs.getFs(), dir, gitdir: `${dir}.rapid-git` };
    const found: { oid?: string } = {};
    await isomorphicGit.walk({
      ...options,
      trees: [isomorphicGit.STAGE()],
      map: async (path, [entry]) => {
        if (path === filepath) found.oid = await entry?.oid();
      },
    });
    if (!found.oid) return null;
    const { blob } = await isomorphicGit.readBlob({
      ...options,
      oid: found.oid,
    });
    return Array.from(blob);
  };

  /** Refuses writes of the index. The Git library repeats a failed one once. */
  const refuseIndexWrites = (times: number) => {
    const { writeFile } = fs.fs.promises;
    let failures = times;
    return jest
      .spyOn(fs.fs.promises, 'writeFile')
      .mockImplementation(async (...args: unknown[]) => {
        if (args[0] === `${disk}.rapid-git/index` && failures-- > 0)
          throw new Error('Disk full');
        return Reflect.apply(writeFile, fs.fs.promises, args);
      });
  };

  const earlier = new Uint8Array([1, 2, 3]);
  const later = new Uint8Array([4, 5, 6, 7]);

  describe.each<[string, () => Promise<void>, number[] | null]>([
    [
      'a committed file whose deletion is not staged',
      async () => {
        await assets.uploadAsset('image', 'photo.png', media);
        await git.handleCommit({ ...author, commitMessage: 'Media' });
        await git.handleDeleteFile(image, false);
      },
      Array.from(media),
    ],
    [
      'a committed file whose deletion is staged',
      async () => {
        await assets.uploadAsset('image', 'photo.png', media);
        await git.handleCommit({ ...author, commitMessage: 'Media' });
        await git.handleDeleteFile(image, false);
        await git.handleStageFile(image);
      },
      null,
    ],
    [
      'a committed file with a staged edit',
      async () => {
        await assets.uploadAsset('image', 'photo.png', media);
        await git.handleCommit({ ...author, commitMessage: 'Media' });
        await git.handleDeleteFile(image, false);
        await assets.uploadAsset('image', 'photo.png', earlier);
        await git.handleDeleteFile(image, false);
      },
      Array.from(earlier),
    ],
    [
      'a new file that was staged',
      async () => {
        await assets.uploadAsset('image', 'photo.png', earlier);
        await git.handleDeleteFile(image, false);
      },
      Array.from(earlier),
    ],
  ])('in the place of %s', (_what, prepare, staged) => {
    beforeEach(async () => {
      await run(prepare);
      expect(await readStaged(image)).toEqual(staged);
    });

    it('leaves the index as it was when the index cannot be written', async () => {
      const before = git.modifiedFiles;
      const refusal = refuseIndexWrites(2);
      await expect(
        run(() => assets.uploadAsset('image', 'photo.png', later)),
      ).rejects.toThrow('Disk full');
      refusal.mockRestore();
      // A rejected act leaves the last state update unrendered.
      await run(() => undefined);

      expect(volume.existsSync(disk + image)).toBe(false);
      expect(await readStaged(image)).toEqual(staged);
      expect(git.modifiedFiles).toEqual(before);
    });

    it('stages all of it or nothing when the status cannot be read', async () => {
      const { writeFile, lstat } = fs.fs.promises;
      let isIndexWritten = false;
      let failures = 1;
      jest
        .spyOn(fs.fs.promises, 'writeFile')
        .mockImplementation(async (...args: unknown[]) => {
          await Reflect.apply(writeFile, fs.fs.promises, args);
          if (args[0] === `${disk}.rapid-git/index`) isIndexWritten = true;
        });
      jest
        .spyOn(fs.fs.promises, 'lstat')
        .mockImplementation(async (...args: unknown[]) => {
          if (args[0] === disk + image && isIndexWritten && failures-- > 0)
            throw new Error('Disk full');
          return Reflect.apply(lstat, fs.fs.promises, args);
        });
      let isDone = true;
      await run(() =>
        assets.uploadAsset('image', 'photo.png', later).catch(() => {
          isDone = false;
        }),
      );

      expect(failures).toBeLessThan(1);
      expect(volume.existsSync(disk + image)).toBe(isDone);
      expect(await readStaged(image)).toEqual(
        isDone ? Array.from(later) : staged,
      );
    });
  });

  it('leaves another project alone when an upload fails after a switch', async () => {
    await run(() => assets.uploadAsset('image', 'photo.png', media));
    await commitAll();
    await run(() => git.handleDeleteFile(image, false));

    const other = { ...repo, repoName: 'other' };
    const operations = new GitOperations(fs);
    await run(() => operations.initGitRepo(other));
    await fs.createFile(other, image, earlier);
    await run(() => operations.gitStageFile(other, image));

    const write = fs.fs.promises.writeFile;
    // The Git library repeats a failed write once.
    let failures = 2;
    let upload: Promise<unknown> | undefined;
    const finishWrite = await new Promise<() => void>((onWrite) => {
      jest
        .spyOn(fs.fs.promises, 'writeFile')
        .mockImplementation(async (...args: unknown[]) => {
          if (args[0] === disk + image)
            await new Promise<void>((finish) => onWrite(finish));
          if (args[0] === `${disk}.rapid-git/index` && failures-- > 0)
            throw new Error('Disk full');
          return Reflect.apply(write, fs.fs.promises, args);
        });
      upload = assets.uploadAsset('image', 'photo.png', later).then(
        () => 'done',
        () => 'failed',
      );
    });
    await run(() => git.handleChangeRepo('other'));
    await run(async () => {
      finishWrite();
      expect(await upload).toBe('failed');
    });

    expect(await readStaged(image, disk.replace('repo/', 'other/'))).toEqual(
      Array.from(earlier),
    );
    expect(await readStaged(image)).toEqual(Array.from(media));
  });

  it('leaves out a file that another program puts into a pasted folder', async () => {
    const draft = 'course/intro/images/draft.txt';
    const write = fs.fs.promises.writeFile;
    jest
      .spyOn(fs.fs.promises, 'writeFile')
      .mockImplementation(async (...args: unknown[]) => {
        if (args[0] === `${disk}course/intro/images/logo.svg`)
          volume.writeFileSync(disk + draft, 'draft');
        return Reflect.apply(write, fs.fs.promises, args);
      });
    await run(() => git.handleCopyFile('media/images', 'course/intro'));
    expect(volume.existsSync(disk + draft)).toBe(true);
    await run(() => assets.uploadAsset('image', 'kept.png', media));
    await commitAll();

    expect(await readCommitted(draft)).toBeNull();
  });

  const renamedImage = 'course/intro/Assets/Images/renamed.png';

  it.each<[string, () => Promise<void>, string]>([
    [
      'a pasted file',
      () => git.handleCopyFile('notes.txt', 'course/intro'),
      'course/intro/notes.txt',
    ],
    [
      'an upload that was renamed',
      async () => {
        await assets.uploadAsset('image', 'photo.png', media);
        await git.handleRenameFile(image, 'renamed.png', false);
      },
      renamedImage,
    ],
  ])('commits a save after %s was edited', async (_what, change, file) => {
    await run(change);
    await fs.createFile(repo, file, 'edited');
    await run(() => assets.uploadAsset('image', 'kept.png', media));
    await run(() =>
      git.handleCommit({ ...author, commitMessage: 'Save' }, 'save'),
    );

    const kept = 'course/intro/Assets/Images/kept.png';
    expect(await readCommitted(kept)).toEqual(Array.from(media));
    expect(await readCommitted(file)).toBeNull();
  });

  it.each<[string, () => Promise<void>, string]>([
    [
      'a paste',
      async () => {
        await git.handleCopyFile('notes.txt', 'course/intro');
        await git.handleStageFile('course/intro/notes.txt');
        await git.handleCommit({ ...author, commitMessage: 'Notes' });
        await git.handleDeleteFile('course/intro/notes.txt', false);
        await fs.createFile(repo, 'notes.txt', 'newer notes');
        await git.handleCopyFile('notes.txt', 'course/intro');
      },
      'course/intro/notes.txt',
    ],
    [
      'a rename',
      async () => {
        await assets.uploadAsset('image', 'renamed.png', earlier);
        await git.handleCommit({ ...author, commitMessage: 'Media' });
        await git.handleDeleteFile(renamedImage, false);
        await assets.uploadAsset('image', 'photo.png', media);
        await git.handleRenameFile(image, 'renamed.png', false);
      },
      renamedImage,
    ],
  ])(
    'warns when %s takes the name of a missing committed file',
    async (_what, change, file) => {
      await run(change);

      expect(git.modifiedFiles).toContainEqual({
        name: file,
        status: 'modified',
      });
      expect(mockToast).toHaveBeenCalledTimes(1);
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({
          severity: 'warning',
          message: expect.stringContaining(
            'Git still has an earlier version of a file here. Look at this change in Changes',
          ),
        }),
      );
    },
  );

  it('warns when a staged upload leaves the next commit by a rename', async () => {
    await run(() => assets.uploadAsset('image', 'photo.png', media));
    expect(mockToast).not.toHaveBeenCalled();
    await run(() => git.handleRenameFile(image, 'renamed.png', false));

    expect(mockToast).toHaveBeenCalledTimes(1);
    expect(git.modifiedFiles).toContainEqual({
      name: renamedImage,
      status: 'untracked',
    });
  });

  it('gives no notice for a paste or a rename of other files', async () => {
    await run(() => git.handleCopyFile('media/images', 'course/intro'));
    await run(() => git.handleRenameFile('notes.txt', 'plan.txt', false));
    expect(mockToast).not.toHaveBeenCalled();
  });

  it('says that an ignored upload stays out of Git', async () => {
    await run(() => fs.createFile(repo, '.gitignore', '*.png'));
    await run(() => assets.uploadAsset('image', 'photo.png', media));

    expect(volume.existsSync(disk + image)).toBe(true);
    expect(await indexed()).not.toContain(image);
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({
        severity: 'warning',
        message: expect.stringContaining('photo.png'),
      }),
    );
  });

  it('gives no notice for an upload that Git takes', async () => {
    await run(() => assets.uploadAsset('image', 'photo.png', media));
    expect(mockToast).not.toHaveBeenCalled();
  });

  it('leaves the index to the author for a deleted folder of new files', async () => {
    const names = ['a.png', 'b.png', 'c.png'];
    await run(() =>
      Promise.all(
        names.map((name) => assets.uploadAsset('image', name, media)),
      ),
    );
    expect(git.modifiedFiles).toHaveLength(3);
    const write = jest.spyOn(fs.fs.promises, 'writeFile');
    const indexWrites = () =>
      write.mock.calls.filter(([path]) => String(path).endsWith('/index'));
    await run(() => git.handleDeleteFile('course/intro/Assets', true));

    expect(git.modifiedFiles.map(({ status }) => status)).toEqual(
      names.map(() => 'added_then_deleted'),
    );
    expect(indexWrites()).toHaveLength(0);

    await fs.createFile(repo, 'notes.txt', 'changed');
    await run(() => git.handleStageFile('notes.txt'));
    write.mockClear();
    await commitAll();

    expect(indexWrites()).toHaveLength(0);
    for (const name of names) {
      expect(
        await readCommitted(`course/intro/Assets/Images/${name}`),
      ).toBeNull();
    }
    expect(await readCommitted('notes.txt')).toEqual(
      Array.from(new TextEncoder().encode('changed')),
    );

    // One write takes the deleted files out once the author ticks them.
    await run(() => git.handleStageAll(true));
    expect(indexWrites()).toHaveLength(1);
    expect(git.modifiedFiles).toEqual([]);
  });
});

it('opens a project with a readable git status without a warning', async () => {
  await run(() => git.openLocalRepo());

  expect(store.getState().courseBuilder.viewMode).toBe(ViewModeEnum.Designer);
  expect(modal().type).toBe('');
});

describe('a project whose last commit was interrupted', () => {
  const gitdir = `${disk}.rapid-git`;
  const index = `${gitdir}/index`;
  const note = `${gitdir}/rapid-commit.json`;
  const author = { authorEmail: 'author@example.com', authorName: 'Author' };
  let operations: GitOperations;

  const staged = (file: string) =>
    isomorphicGit
      .listFiles({ fs: fs.fs, dir: disk, gitdir })
      .then((files) => files.includes(file));
  const warnings = () =>
    mockToast.mock.calls.map(([{ message }]) => String(message));

  beforeEach(async () => {
    operations = new GitOperations(fs);
    await fs.createFile(repo, 'new.txt', 'new');
    await fs.createFile(repo, 'notes.txt', 'other notes');
    const { reviewed: shown } = await operations.readChanges(repo);
    const earlier = await volume.promises.readFile(index);
    const outcome = await operations.gitCommit(
      repo,
      'Second',
      'author@example.com',
      'Author',
      shown,
    );
    if (outcome.status !== 'committed') throw new Error(outcome.status);
    // The app ended after the branch moved and before the index was replaced.
    const { oid } = await isomorphicGit.hashBlob({
      object: new Uint8Array(Buffer.from(earlier)),
    });
    volume.writeFileSync(index, earlier);
    volume.writeFileSync(
      note,
      JSON.stringify({
        version: 1,
        earlier: shown.commit,
        made: { commit: outcome.commit, index: oid },
        time: volume.statSync(index).mtimeMs,
      }),
    );
    expect(await staged('new.txt')).toBe(false);
  });

  it('opens with the files of the commit staged, and says nothing', async () => {
    await run(() => git.openLocalRepo());

    expect(await staged('new.txt')).toBe(true);
    expect(git.modifiedFiles).toEqual([]);
    expect(warnings()).toEqual([]);
    expect(modal().type).toBe('');
    expect(volume.existsSync(note)).toBe(false);
  });

  it('names the files that only the author can stage', async () => {
    volume.writeFileSync(`${disk}theirs.txt`, 'theirs');
    await isomorphicGit.add({
      fs: fs.fs,
      dir: disk,
      gitdir,
      filepath: 'theirs.txt',
    });

    await run(() => git.openLocalRepo());

    expect(warnings()).toEqual([
      expect.stringMatching(/new\.txt, notes\.txt.*Click the checkbox/),
    ]);
    expect(await staged('theirs.txt')).toBe(true);
    expect(await staged('new.txt')).toBe(false);

    // The author does what the message says.
    await run(() => git.handleUnStageFile('new.txt'));
    await run(() => git.handleStageFile('notes.txt'));
    await run(() => git.handleCommit({ ...author, commitMessage: 'Theirs' }));
    const committed = await isomorphicGit.listFiles({
      fs: fs.fs,
      dir: disk,
      gitdir,
      ref: 'HEAD',
    });
    expect(committed).toEqual(
      expect.arrayContaining(['new.txt', 'theirs.txt']),
    );
    expect(git.modifiedFiles).toEqual([]);
  });

  it('opens when the index is refused, and stages them with the next file', async () => {
    const write = fs.fs.promises.writeFile;
    const refused = jest
      .spyOn(fs.fs.promises, 'writeFile')
      .mockImplementation(async (...args) => {
        if (String(args[0]) === index) throw new Error('No room');
        return Reflect.apply(write, fs.fs.promises, args);
      });

    await run(() => git.openLocalRepo());

    expect(git.isGitLoaded).toBe(true);
    expect(modal().type).toBe('');
    expect(await staged('new.txt')).toBe(false);
    refused.mockRestore();

    await fs.createFile(repo, 'later.txt', 'later');
    await run(() => git.handleStageFile('later.txt'));

    expect(await staged('later.txt')).toBe(true);
    expect(await staged('new.txt')).toBe(true);
  });
});
