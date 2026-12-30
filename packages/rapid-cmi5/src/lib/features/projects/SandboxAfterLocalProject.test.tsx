import { useContext } from 'react';
import { act, render, waitFor } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import * as git from 'isomorphic-git';
import { createFsFromVolume, Volume } from 'memfs';
import YAML from 'yaml';
import { CourseData } from '@rapid-cmi5/cmi5-build-common';

import courseBuilder, {
  changeViewMode,
  saveSlideContent,
} from '../../state/store/courseBuilderReducer';
import repoManager, { fsType } from '../../state/store/repoManagerReducer';
import { ViewModeEnum } from '../../state/dialogs/CourseBuilderTypes';
import { GitContext, GitContextProvider } from '../../state/session/GitContext';
import { GitOperations } from '../../services/git/gitOperations';
import { BrowserStore } from '../../services/storage/browserStore';
import { createNewFsInstance } from '../../services/storage/gitFsInstance';
import { projectsOn } from '../../services/storage/test/browserProjects';
import { createNewCourseInFs } from '../../services/course/useCourseOperationsUtils';

jest.mock('../../state/session/usePublishActions', () => ({
  usePublishActions: () => ({}),
}));

let context: React.ContextType<typeof GitContext>;
const ContextProbe = () => {
  context = useContext(GitContext);
  return null;
};

afterEach(() => jest.restoreAllMocks());

/** A mounted local project with its own course and an uncommitted file. */
async function openLocalProject(repoName: string) {
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  const volume = new Volume();
  const fs = createNewFsInstance(false);
  fs.fs = createFsFromVolume(volume);
  // This stands in for the browser storage, so opening it mounts nothing.
  jest.spyOn(BrowserStore, 'open').mockResolvedValue(projectsOn(() => fs.fs));
  fs.isBrowserFsLoaded = false;
  const local = { fileSystemType: fsType.localFileSystem, repoName };
  await new GitOperations(fs).initGitRepo(local);
  await createNewCourseInFs({
    r: local,
    fsInstance: fs,
    courseTitle: 'sandbox',
    coursePath: 'sandbox',
    courseAu: 'intro',
    courseDescription: 'The own course of the author',
    courseId: 'https://own-course',
    baseSlideTitle: 'Slide 1',
    baseSlideContent: 'text of the author',
  });
  await fs.createFile(local, 'sentinel.txt', 'not committed');
  jest.spyOn(fs, 'openLocalRepo').mockResolvedValue(local);

  const store = configureStore({
    reducer: { courseBuilder, repoManager },
    middleware: (getDefault) => getDefault({ serializableCheck: false }),
  });
  render(
    <Provider store={store}>
      <GitContextProvider>
        <ContextProbe />
      </GitContextProvider>
    </Provider>,
  );
  await act(() => context.openLocalRepo());
  expect(store.getState().repoManager.repoAccessObject).toEqual(local);
  // This is what All Projects does. The local project stays selected.
  act(() => {
    store.dispatch(changeViewMode(ViewModeEnum.RepoSelector));
  });

  const filesIn = (folder: string) =>
    Object.fromEntries(
      Object.entries(volume.toJSON()).filter(([path]) =>
        path.startsWith(folder),
      ),
    );
  return { fs, store, volume, filesIn };
}

// The second name has no folder named sandbox beside it. A write to the local
// path would then end up outside every mounted folder.
it.each(['sandbox', 'my-project'])(
  'creates the first sandbox in the browser storage after the local project %s',
  async (localName) => {
    const { fs, store, volume, filesIn } = await openLocalProject(localName);
    const localFiles = filesIn('/localFileSystem');
    expect(localFiles[`/localFileSystem/${localName}/sentinel.txt`]).toBe(
      'not committed',
    );
    expect(filesIn('/inBrowser')).toEqual({});

    await act(() => context.openSandbox());

    expect(filesIn('/localFileSystem')).toEqual(localFiles);
    const { repoAccessObject, fileState } = store.getState().repoManager;
    expect(repoAccessObject).toEqual({
      fileSystemType: fsType.inBrowser,
      repoName: 'sandbox',
    });
    expect(fileState.selectedCourse?.basePath).toBe('network-foundations');
    const course = fileState.selectedCourse?.courseData;
    expect(course?.courseTitle).toBe('Network foundations');
    expect(
      course?.blocks[0].aus.map(({ auName, slides }) => [
        auName,
        slides.length,
      ]),
    ).toEqual([
      ['Packet delivery', 2],
      ['Loading a page', 2],
      ['Putting it together', 2],
    ]);
    const meta = YAML.parse(
      volume.readFileSync(
        '/inBrowser/sandbox/sandbox/RC5.yaml',
        'utf8',
      ) as string,
    ) as CourseData;
    expect(meta.courseTitle).toBe('Getting started');
    expect(meta.courseId).toMatch(
      /^https:\/\/example\.com\/getting-started\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/,
    );
    const sandbox = {
      fs: fs.getFs(),
      dir: '/inBrowser/sandbox',
      gitdir: '/inBrowser/sandbox/.rapid-git',
    };
    expect(await git.listBranches(sandbox)).toEqual([]);
    expect(await git.listFiles(sandbox)).toEqual([
      'network-foundations/RC5.yaml',
      'network-foundations/loading-a-page/looking-up-a-name.md',
      'network-foundations/loading-a-page/requests-and-responses.md',
      'network-foundations/packet-delivery/choosing-the-next-hop.md',
      'network-foundations/packet-delivery/the-journey-of-a-packet.md',
      'network-foundations/putting-it-together/check-your-understanding.md',
      'network-foundations/putting-it-together/find-the-delay.md',
      'sandbox/RC5.yaml',
      'sandbox/intro/slide-1.md',
    ]);
  },
);

it('opens and saves the sample activities without rewriting any slide', async () => {
  const { store, filesIn } = await openLocalProject('example');
  await act(() => context.openSandbox());
  const slides = () =>
    Object.entries(filesIn('/inBrowser/sandbox/')).filter(([path]) =>
      path.endsWith('.md'),
    );
  const before = slides();
  expect(before).toHaveLength(7);
  for (const path of ['network-foundations', 'sandbox']) {
    await act(() => context.handleLoadCourse(path));
    const course = store.getState().courseBuilder.courseData;
    await act(() => context.syncCurrentCourseWithGit(course));
  }
  expect(slides()).toEqual(before);
});

it('keeps an edit in the new sandbox when it is opened again', async () => {
  const { store, filesIn } = await openLocalProject('sandbox');
  const localFiles = filesIn('/localFileSystem');
  await act(() => context.openSandbox());
  const editor = () => store.getState().courseBuilder;
  await act(() => context.handleLoadCourse('network-foundations'));
  await waitFor(() =>
    expect(editor().courseSource?.repoPath).toBe('/inBrowser/sandbox'),
  );

  act(() => {
    store.dispatch(saveSlideContent({ position: 0, content: 'own edit' }));
  });
  await act(() => context.syncCurrentCourseWithGit(editor().courseData));
  act(() => {
    store.dispatch(changeViewMode(ViewModeEnum.RepoSelector));
  });
  await act(() => context.openSandbox());

  const selected =
    store.getState().repoManager.fileState.selectedCourse?.courseData;
  expect(selected?.blocks[0].aus[0].slides[0].content).toBe('own edit');
  expect(filesIn('/localFileSystem')).toEqual(localFiles);
});

it('leaves the tutorial of a returning author alone', async () => {
  const { fs, filesIn } = await openLocalProject('existing');
  const r = { fileSystemType: fsType.inBrowser, repoName: 'sandbox' };
  await new GitOperations(fs).initGitRepo(r);
  const own = '# My introduction';
  await createNewCourseInFs({
    r,
    fsInstance: fs,
    courseTitle: 'sandbox',
    coursePath: 'sandbox',
    courseAu: 'intro',
    courseDescription: 'My tutorial',
    courseId: 'https://example.com/old',
    baseSlideTitle: 'Slide 1',
    baseSlideContent: own,
  });
  const root = '/inBrowser/sandbox';
  const before = filesIn(root + '/sandbox/');
  await act(() => context.openSandbox());
  expect(filesIn(root + '/sandbox/')).toEqual(before);
  expect(filesIn(root + '/network-foundations/')).toEqual({});
  expect(
    await fs.fs.promises.readFile(root + '/sandbox/intro/slide-1.md', 'utf8'),
  ).toBe(own);
});
