import '@testing-library/jest-dom';
import { configureStore } from '@reduxjs/toolkit';
import { commonAppReducer, commonAppTransReducer } from '@rapid-cmi5/ui';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { NotificationsProvider } from '@toolpad/core';
import * as isomorphicGit from 'isomorphic-git';
import { createFsFromVolume, Volume } from 'memfs';
import { type ContextType, useContext } from 'react';
import { Provider } from 'react-redux';
import * as YAML from 'yaml';
import { ChangesInPanel } from '../features/changes/test/ChangesInPanel';
import type { useComparison } from '../features/changes/useComparison';
import { GitOperations } from '../services/git/gitOperations';
import { createNewFsInstance } from '../services/storage/gitFsInstance';
import { RC5ContextProvider } from '../state/course/RC5Context';
import { useCourseData } from '../state/course/useCourseData';
import { ViewModeEnum } from '../state/dialogs/CourseBuilderTypes';
import { slideFileChangedMessage } from '../state/session/constants';
import { GitContext, GitContextProvider } from '../state/session/GitContext';
import courseBuilder, {
  changeViewMode,
  openSlide,
  saveSlideContent,
  updateDirtyDisplay,
} from '../state/store/courseBuilderReducer';
import repoManager, { fsType } from '../state/store/repoManagerReducer';
import RC5Modals from './RC5Modals';

jest.mock('../state/session/usePublishActions', () => ({
  usePublishActions: () => ({}),
}));
// Keep the real slide actions when skipping the Markdown parser.
jest.mock('../features/changes/useComparison', () => ({
  useComparison: (): ReturnType<typeof useComparison> => ({
    key: '',
    both: true,
    rows: [],
    isFolded: false,
    changes: [],
    slideChange: undefined,
    source: null,
    writeOut: (text: string) => text,
    note: undefined,
    onCrash: () => undefined,
  }),
}));

const repo = { repoName: 'birds', fileSystemType: fsType.localFileSystem };
const dir = '/localFileSystem/birds';
const slideFile = `${dir}/course/owls/one.md`;
const courseText = YAML.stringify({
  courseTitle: 'Birds',
  courseId: 'https://example.com/course',
  blocks: [
    {
      blockName: 'Part',
      aus: [
        {
          auName: 'Owls',
          dirPath: 'course/owls',
          slides: [{ slideTitle: 'One', filepath: 'course/owls/one.md' }],
        },
      ],
    },
  ],
});

let git: ContextType<typeof GitContext>;
const Probe = () => {
  git = useContext(GitContext);
  // The course data of the editor follows the selected course.
  useCourseData();
  return null;
};

/** Opens the Changes screen on a changed slide that also has an unsaved edit. */
async function showUnsavedSlide() {
  const volume = new Volume();
  const fs = createNewFsInstance(false);
  fs.fs = createFsFromVolume(volume);
  jest.spyOn(fs, 'openLocalRepo').mockResolvedValue(repo);
  const operations = new GitOperations(fs);
  await operations.initGitRepo(repo);
  for (const [path, value] of [
    ['user.name', 'Author'],
    ['user.email', 'author@example.com'],
  ])
    await isomorphicGit.setConfig({
      fs: fs.getFs(),
      dir,
      gitdir: `${dir}/.rapid-git`,
      path,
      value,
    });
  volume.mkdirSync(`${dir}/course/owls`, { recursive: true });
  volume.writeFileSync(`${dir}/course/RC5.yaml`, courseText);
  volume.writeFileSync(slideFile, 'one');
  await operations.gitAddAllModified(
    repo,
    await operations.gitRepoStatus(repo),
  );
  await operations.gitCommit(repo, 'First', 'author@example.com', 'Author');

  const store = configureStore({
    reducer: {
      commonApp: commonAppReducer,
      commonAppTrans: commonAppTransReducer,
      courseBuilder,
      repoManager,
    },
    middleware: (getDefault) => getDefault({ serializableCheck: false }),
  });
  const page = (screens: JSX.Element) => (
    <Provider store={store}>
      <NotificationsProvider>
        <GitContextProvider>
          <RC5ContextProvider>
            <>
              <Probe />
              {screens}
            </>
          </RC5ContextProvider>
        </GitContextProvider>
      </NotificationsProvider>
    </Provider>
  );
  const { rerender } = render(page(<div />));
  await act(async () => {
    await git.openLocalRepo();
  });
  await waitFor(() => expect(openSlide(store.getState())?.content).toBe('one'));
  volume.writeFileSync(slideFile, 'one edited');
  await act(async () => {
    store.dispatch(changeViewMode(ViewModeEnum.Changes));
    rerender(
      page(
        <>
          <ChangesInPanel />
          <RC5Modals />
        </>,
      ),
    );
  });
  fireEvent.click(
    await screen.findByRole(
      'button',
      { name: /^One/ },
      // Every file is compared before the list shows.
      { timeout: 10_000 },
    ),
  );
  act(() => {
    store.dispatch(saveSlideContent({ position: 0, content: 'my edit' }));
    store.dispatch(updateDirtyDisplay({ reason: 'slide edited' }));
  });
  return { store, volume };
}

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

it.each([
  {
    name: 'opens the slide that the author just saved',
    answer: 'Save',
    onDisk: 'my edit',
    shown: 'my edit',
    view: ViewModeEnum.Designer,
    message: undefined,
  },
  {
    name: 'opens nothing after a discard when the file changed since',
    answer: "Don't save",
    onDisk: 'from elsewhere',
    shown: 'from elsewhere',
    view: ViewModeEnum.Changes,
    message: slideFileChangedMessage,
  },
  {
    name: 'stays in Changes with the unsaved edit after a cancel',
    answer: 'Cancel',
    onDisk: 'one edited',
    shown: 'my edit',
    view: ViewModeEnum.Changes,
    message: undefined,
  },
])('$name', async ({ answer, onDisk, shown, view, message }) => {
  const { store, volume } = await showUnsavedSlide();
  fireEvent.click(screen.getByRole('button', { name: 'Open slide' }));
  const dialog = await screen.findByRole('dialog', {
    name: 'Save your changes?',
  });
  expect(dialog).toHaveTextContent(
    "Your latest changes to Birds aren't saved yet.",
  );
  if (answer === "Don't save") volume.writeFileSync(slideFile, onDisk);
  const button = within(dialog).getByRole('button', { name: answer });
  await waitFor(() => expect(button).toBeEnabled());
  await act(async () => {
    fireEvent.click(button);
  });
  // The file changed after the course was opened.
  if (answer === 'Save')
    fireEvent.click(
      await screen.findByRole('button', { name: 'Keep my text' }),
    );
  await waitFor(
    () => {
      const { commonApp, courseBuilder } = store.getState();
      expect([courseBuilder.viewMode, commonApp.modal.meta?.message]).toEqual([
        view,
        message,
      ]);
    },
    // The slide is saved and read again first.
    { timeout: 10_000 },
  );
  expect(openSlide(store.getState())?.content).toBe(shown);
  expect(store.getState().courseBuilder.dirtyDisplay > 0).toBe(
    answer === 'Cancel',
  );
  expect(
    screen.queryByRole('dialog', { name: 'Save your changes?' }),
  ).not.toBeInTheDocument();
  expect(String(volume.readFileSync(slideFile))).toBe(onDisk);
});
