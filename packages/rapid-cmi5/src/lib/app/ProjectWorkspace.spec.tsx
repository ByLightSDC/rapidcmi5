import '@testing-library/jest-dom';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { configureStore } from '@reduxjs/toolkit';
import { useContext, type ComponentProps, type ContextType } from 'react';
import { Provider } from 'react-redux';
import {
  AppNotificationsProvider,
  commonAppReducer,
  commonAppTransReducer,
  defaultCourseData,
  modal,
  ProductThemeProvider,
  setModal,
} from '@rapid-cmi5/ui';
import { FolderPermissionError } from '../services/storage/folderStore';
import { registerUnsavedText } from '../services/storage/unsavedText';
import { RC5Context } from '../state/course/RC5Context';
import { ViewModeEnum } from '../state/dialogs/CourseBuilderTypes';
import {
  deleteRepoModalId,
  saveCourseFileModalId,
  setGitConfigModalId,
} from '../state/dialogs/constants';
import { GitContext } from '../state/session/GitContext';
import courseBuilder, {
  changeViewMode,
  closeCourse,
  openCourse,
  openSlide,
  setIsChangingFiles,
  updateDirtyDisplay,
} from '../state/store/courseBuilderReducer';
import repoManager, {
  fsType,
  setCurrentRepo,
} from '../state/store/repoManagerReducer';
import { HostOptionsProvider } from './HostOptionsContext';
import type {
  EditorActions,
  HostOptions,
  OpenProject,
  SuggestedEdit,
} from './hostOptions';
import Landing from './Landing';
import { fakeAssistants } from '../features/assistant/test/fakeAssistants';
import { useFixtureHost, waitingEdit } from './test/hostFixture';
import { slideKeyOf } from './useSuggestedEdit';
import { mockMedia, wideWindow } from './test/media';

// Jest picks the server build of the library, which computes no layout. The
// browser build runs here as it does in the app.
jest.mock('react-resizable-panels', () =>
  jest.requireActual(
    '../../../../../node_modules/react-resizable-panels/dist/react-resizable-panels.browser.cjs.js',
  ),
);

// The tools and editors have specs of their own. This one is about the frame
// around them, so each of them is a short text here.
jest.mock('../design-tools/rapidcmi5_mdx/drawers/LessonDrawer', () => ({
  LessonDrawer: () => <p>Lessons</p>,
}));
jest.mock('../design-tools/rapidcmi5_mdx/drawers/FileDrawer', () => ({
  FileDrawer: () => <p>File tree</p>,
}));
jest.mock('../design-tools/rapidcmi5_mdx/drawers/GitDrawer', () => ({
  GitDrawer: () => <p>Branches</p>,
}));
jest.mock('../design-tools/rapidcmi5_mdx/editors/RC5VisualEditor', () => {
  const { OpenPreview } = jest.requireActual<
    typeof import('./preview/OpenPreview')
  >('./preview/OpenPreview');
  const { useContext } = jest.requireActual<typeof import('react')>('react');
  return () => {
    const preview = useContext(OpenPreview);
    return (
      <>
        <p>Slide</p>
        <input aria-label="Slide text" />
        <button onClick={(event) => preview(event.currentTarget)}>
          Preview
        </button>
      </>
    );
  };
});
// After an update of the app its older files are gone.
jest.mock('./preview/LessonPreview', () => {
  throw new Error('Loading chunk failed');
});
jest.mock('../design-tools/rapidcmi5_mdx/editors/RC5FileEditor', () => () => (
  <p>File text</p>
));
jest.mock('../design-tools/rapidcmi5_mdx/editors/RC5GitEditor', () => () => (
  <p>Changed files</p>
));
jest.mock('../features/projects/StartScreen', () => ({
  StartScreen: () => <p>Start screen</p>,
}));
jest.mock('../features/changes/ChangesScreen', () => ({
  ChangesScreen: () => <p>Changes since the last commit</p>,
}));

const createStore = () =>
  configureStore({
    reducer: {
      commonApp: commonAppReducer,
      commonAppTrans: commonAppTransReducer,
      courseBuilder,
      repoManager,
    },
    middleware: (getDefault) => getDefault({ serializableCheck: false }),
  });
let store: ReturnType<typeof createStore>;

const openKey = () => {
  const { courseBuilder } = store.getState();
  return slideKeyOf(courseBuilder.courseSource, openSlide({ courseBuilder }));
};
const view = () => store.getState().courseBuilder.viewMode;
const dialog = () => modal(store.getState());
const isDirty = () => {
  store.dispatch(updateDirtyDisplay({ reason: 'typed' }));
};

type Git = Partial<ContextType<typeof GitContext>>;

/** The session around the editor, whose slide can always be captured. */
function Session({
  git,
  slides,
  host,
}: {
  git?: Git;
  slides?: Partial<ContextType<typeof RC5Context>>;
  host?: Partial<HostOptions>;
}) {
  const fixture = useFixtureHost({ desktop: false });
  return (
    <HostOptionsProvider value={{ ...fixture, ...host }}>
      <GitContext.Provider
        value={{
          ...useContext(GitContext),
          currentRepo: 'network',
          isRepoConnectedToRemote: true,
          ...git,
        }}
      >
        <RC5Context.Provider
          value={{
            ...useContext(RC5Context),
            saveSlide: () => true,
            sendMessage: ({ meta }) => {
              const destination = meta?.meta?.destination;
              if (destination) store.dispatch(changeViewMode(destination));
            },
            ...slides,
          }}
        >
          <Landing />
        </RC5Context.Provider>
      </GitContext.Provider>
    </HostOptionsProvider>
  );
}

/** A field with text that its block refuses, as the editor reports it. */
const fieldMessage = 'The field "Author Name" has a change that is not saved.';
const refusedField = {
  getUnsavedFieldMessage: () => fieldMessage,
  // The slide can be stored, but the step that closes it has to ask first.
  saveSlide: (staysOpen = false) => staysOpen,
};

/** A pull that waits in Changes, so nothing can be saved. */
const pullReview: Git['pullReview'] = {
  status: 'open',
  commits: { base: 'a', mine: 'b', theirs: 'c' },
  items: [],
  combined: [],
  refusals: [],
  isReady: false,
  isCommitted: false,
};

const course = { basePath: 'maps' };
const lostSlide = { slideTitle: 'First', filepath: 'maps/one/first.md' };
const browserRepo = { repoName: 'network', fileSystemType: fsType.inBrowser };

/** Mounts the app and opens the project, which always shows the outline first. */
function open(props: ComponentProps<typeof Session> = {}, repo = browserRepo) {
  store = createStore();
  store.dispatch(setCurrentRepo(repo));
  const subject = (next: ComponentProps<typeof Session>) => (
    <Provider store={store}>
      <ProductThemeProvider preference="light">
        <AppNotificationsProvider>
          <Session {...next} />
        </AppNotificationsProvider>
      </ProductThemeProvider>
    </Provider>
  );
  const { rerender } = render(subject(props));
  expect(screen.getByText('Start screen')).toBeInTheDocument();
  act(() => {
    store.dispatch(changeViewMode(ViewModeEnum.Designer));
  });
  return (next: ComponentProps<typeof Session>) => rerender(subject(next));
}

const control = (name: string | RegExp) => screen.getByRole('button', { name });

/** Uses a control from the keyboard, because jsdom has no layout to click in. */
async function press(element: HTMLElement) {
  act(() => element.focus());
  await userEvent.keyboard('{Enter}');
}

async function choose(item: string) {
  await press(control('Course menu, network'));
  await press(await screen.findByRole('menuitem', { name: item }));
}

/** Answers a question as its dialog does: it closes, and then it may move. */
const answerQuestion = (destination?: ViewModeEnum) =>
  act(async () => {
    store.dispatch(setModal({ type: '', id: null, name: null }));
    if (destination) store.dispatch(changeViewMode(destination));
  });

beforeEach(() => mockMedia(wideWindow));
afterEach(() => {
  Reflect.deleteProperty(window, 'fsApi');
  jest.restoreAllMocks();
});

it('returns to the text of the author when Preview cannot be loaded', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  open();
  const text = screen.getByLabelText('Slide text');
  act(() => text.focus());
  await userEvent.keyboard('Lake');
  // A second attempt ends in the same way.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    await press(control('Preview'));
    expect(
      await screen.findByText(
        'Preview could not be opened. Save your work and reload the app.',
      ),
    ).toBeInTheDocument();
    expect(text).toBeInTheDocument();
    expect(text).toHaveValue('Lake');
    expect(text.closest('[inert]')).toBeNull();
    await waitFor(() => expect(control('Preview')).toHaveFocus());
  }
});

describe('the tools of the frame', () => {
  it('show their panel and editor, and the pressed one follows the view', async () => {
    open();
    expect(screen.getByText('Lessons')).toBeInTheDocument();
    expect(screen.getByText('Slide')).toBeInTheDocument();
    expect(control('Course outline')).toHaveAttribute('aria-pressed', 'true');

    await press(control('Project Files'));
    expect(screen.getByText('File tree')).toBeInTheDocument();
    expect(screen.getByText('File text')).toBeInTheDocument();
    expect(screen.queryByText('Slide')).not.toBeInTheDocument();
    expect(control('Project Files')).toHaveAttribute('aria-pressed', 'true');

    await press(control(/^Source Control/));
    expect(screen.getByText('Branches')).toBeInTheDocument();
    expect(screen.getByText('Changed files')).toBeInTheDocument();
  });

  it('shows and hides the Changes list in the side panel', async () => {
    open();
    await press(control('Changes'));
    expect(
      screen.getByText('Changes since the last commit'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Lessons')).not.toBeInTheDocument();
    expect(control('Hide side panel')).toBeVisible();
    expect(control('Changes')).toHaveAttribute('aria-pressed', 'true');
    await press(control('Changes'));
    expect(control('Changes')).toHaveAttribute('aria-pressed', 'false');
    await press(control('Changes'));
    expect(control('Changes')).toHaveAttribute('aria-pressed', 'true');

    // Open slide on the screen changes the view the same way.
    act(() => {
      store.dispatch(changeViewMode(ViewModeEnum.Designer));
    });
    expect(control('Course outline')).toHaveAttribute('aria-pressed', 'true');
    expect(
      screen.getByRole('heading', { name: 'Course outline' }),
    ).toBeInTheDocument();
  });

  it('move focus into Changes once it shows', async () => {
    open();
    await press(control('Changes'));
    expect(screen.getByRole('heading', { name: 'Changes' })).toHaveFocus();
  });

  it('request a save and stay on the unsaved slide if it closes without continuing', async () => {
    open();
    act(isDirty);

    await press(control('Project Files'));

    expect(dialog().type).toBe(saveCourseFileModalId);
    await answerQuestion();
    expect(screen.getByText('Slide')).toBeInTheDocument();
    expect(control('Course outline')).toHaveAttribute('aria-pressed', 'true');
    expect(control('Project Files')).toHaveAttribute('aria-pressed', 'false');
  });

  it('lead from a waiting pull to Changes with the text of the slide', async () => {
    const refresh = open({ git: { pullReview } });
    act(isDirty);

    expect(
      screen.getByText(/saving waits until it is finished/),
    ).toBeInTheDocument();
    // Nothing can be saved during a review, so no dialog offers it.
    await press(control('Open Changes'));
    expect(dialog().type).toBe('');
    expect(view()).toBe(ViewModeEnum.Changes);
    expect(screen.queryByRole('button', { name: 'Open Changes' })).toBeNull();

    await press(control('Course outline'));
    refresh({ git: { pullReview }, slides: refusedField });
    const slide = screen.getByText('Slide');
    await press(control('Open Changes'));
    expect(dialog().type).toBe('');
    expect(view()).toBe(ViewModeEnum.Changes);
    expect(store.getState().courseBuilder.dirtyDisplay).toBeGreaterThan(0);
    expect(screen.getByText(fieldMessage)).toBeInTheDocument();
    expect(slide).not.toBeVisible();
    await press(control('Recent projects'));
    expect(dialog().type).toBe(saveCourseFileModalId);
    await answerQuestion();
    await press(control('Course outline'));
    expect(screen.getByText('Slide')).toBe(slide);
    expect(slide).toBeVisible();
  });

  it('do not move from a slide that cannot be captured', async () => {
    open({ slides: { saveSlide: () => false } });

    await press(control('Project Files'));
    await press(control('Recent projects'));

    expect(view()).toBe(ViewModeEnum.Designer);
    expect(dialog().type).toBe('');
  });

  it('open a hidden panel only once the author has left', async () => {
    open();
    await press(control('Course outline'));
    expect(
      screen.queryByRole('heading', { name: 'Course outline' }),
    ).toBeNull();
    act(isDirty);

    await press(control('Project Files'));
    expect(
      screen.queryByRole('heading', { name: 'Course outline' }),
    ).toBeNull();
    await answerQuestion(ViewModeEnum.CodeEditor);

    expect(
      await screen.findByRole('heading', { name: 'Project Files' }),
    ).toBeInTheDocument();
  });

  it('requests a save from the keyboard when the course has no slide', async () => {
    open({ git: { currentCourse: course }, slides: { lessonSlides: [] } });
    act(isDirty);
    await userEvent.keyboard('{Control>}s{/Control}');
    await waitFor(() => expect(dialog().type).toBe(saveCourseFileModalId));
  });

  it('show no text editor for a course without a slide', async () => {
    open({ git: { currentCourse: course }, slides: { lessonSlides: [] } });

    expect(screen.getByRole('alert')).toHaveTextContent(
      'There is no slide to edit.',
    );
    expect(screen.queryByText('Slide')).toBeNull();
    expect(screen.getByRole('button', { name: 'Export' })).toBeEnabled();
    expect(screen.getByText('Lessons')).toBeInTheDocument();
    await press(control('Project Files'));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('File text')).toBeInTheDocument();
  });

  it('name the missing file of the open slide, and keep the editor away', async () => {
    open({
      git: { currentCourse: course },
      slides: { lessonSlides: [{ ...lostSlide, content: '' }] },
    });
    act(() => {
      store.dispatch(
        openCourse({
          courseData: {
            ...defaultCourseData,
            blocks: [
              {
                blockName: 'Block',
                aus: [
                  { auName: 'One', dirPath: 'maps/one', slides: [lostSlide] },
                ],
              },
            ],
          },
          source: { repoPath: 'network', basePath: 'maps' },
          missingSlides: [lostSlide.filepath],
        }),
      );
    });

    expect(screen.getByRole('alert')).toHaveTextContent(
      'The file "maps/one/first.md" of this slide is missing.',
    );
    expect(screen.queryByText('Slide')).toBeNull();
    expect(screen.getByText('Lessons')).toBeInTheDocument();
  });

  it('leave it to the editor to say why a course is closed', () => {
    open({ git: { currentCourse: course }, slides: { lessonSlides: [] } });
    act(() => {
      store.dispatch(closeCourse('The course file has an error.'));
    });

    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('Slide')).toBeInTheDocument();
  });
});

describe('the course menu', () => {
  it('opens the settings of the project', async () => {
    open();
    await choose('Project settings');
    expect(dialog().type).toBe(setGitConfigModalId);
  });

  it.each(['Recent projects', 'Close project'])(
    '%s goes to the start screen',
    async (item) => {
      open();
      await choose(item);
      expect(await screen.findByText('Start screen')).toBeInTheDocument();
    },
  );

  it('asks about an unsaved file before it asks to delete the project', async () => {
    open();
    await press(control('Project Files'));
    const discard = jest.fn();
    let isUnsaved = true;
    const forget = registerUnsavedText({
      isUnsaved: () => isUnsaved,
      texts: () => [],
      file: {
        save: async () => undefined,
        discard: () => {
          isUnsaved = false;
          discard();
        },
      },
    });

    await choose('Delete project…');
    await press(await screen.findByRole('button', { name: 'Cancel' }));
    expect(dialog().type).toBe('');

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await choose('Delete project…');
    await press(await screen.findByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(dialog().type).toBe(deleteRepoModalId));
    expect(dialog().name).toBe('network');
    expect(discard).toHaveBeenCalledTimes(1);
    forget();
  });
});

it.each<[string, () => Promise<void>]>([
  ['Project Files', () => press(control('Project Files'))],
  ['Source Control', () => press(control(/^Source Control/))],
  ['Recent projects', () => press(control('Recent projects'))],
  ['Recent projects in the menu', () => choose('Recent projects')],
  ['Close project in the menu', () => choose('Close project')],
])('%s stops each time for a field with refused text', async (_name, leave) => {
  open({ slides: refusedField });
  for (let asked = 0; asked < 2; asked += 1) {
    await leave();
    expect(dialog()).toMatchObject({
      type: saveCourseFileModalId,
      meta: { notify: 'navigate' },
    });
    await answerQuestion();
    expect(view()).toBe(ViewModeEnum.Designer);
  }
});

describe('text of a slide that waits behind Changes during a review', () => {
  let actions: EditorActions | null;
  const openChanges = async () => {
    open({
      git: { pullReview },
      host: { onEditorActionsChange: (next) => (actions = next) },
    });
    act(isDirty);
    await press(control('Open Changes'));
    expect(view()).toBe(ViewModeEnum.Changes);
  };
  const isUnsaved = () => store.getState().courseBuilder.dirtyDisplay > 0;

  it.each<[string, () => Promise<void>]>([
    ['Recent projects', () => press(control('Recent projects'))],
    ['Recent projects in the menu', () => choose('Recent projects')],
    ['Close project in the menu', () => choose('Close project')],
  ])('is asked about by %s', async (_name, leave) => {
    await openChanges();

    await leave();
    expect(dialog().type).toBe(saveCourseFileModalId);
    await answerQuestion();
    expect(view()).toBe(ViewModeEnum.Changes);
    expect(isUnsaved()).toBe(true);

    await leave();
    await answerQuestion(ViewModeEnum.RepoSelector);
    expect(screen.getByText('Start screen')).toBeInTheDocument();
  });

  it('is asked about when the host closes the project', async () => {
    await openChanges();
    let closing: ReturnType<EditorActions['closeProject']> | undefined;
    await act(async () => {
      closing = actions?.closeProject();
    });
    expect(dialog().type).toBe(saveCourseFileModalId);
    await answerQuestion();
    expect(await closing).toMatchObject({ closed: false });
    expect(isUnsaved()).toBe(true);
  });

  it('stays until the author confirms that the project is deleted', async () => {
    await openChanges();
    await choose('Delete project…');
    await waitFor(() => expect(dialog().type).toBe(deleteRepoModalId));
    await answerQuestion();
    expect(view()).toBe(ViewModeEnum.Changes);
    expect(isUnsaved()).toBe(true);
  });
});

describe('closing the project for the host', () => {
  let actions: EditorActions | null;
  const host = {
    onEditorActionsChange: (next: EditorActions | null) => {
      actions = next;
    },
  };
  const close = () => {
    const result = actions?.closeProject();
    if (!result) throw new Error('No project is open.');
    return result;
  };

  it('closes a saved project at once', async () => {
    open({ host });
    await act(async () => {
      expect(await close()).toEqual({ closed: true });
    });
    expect(screen.getByText('Start screen')).toBeInTheDocument();
    expect(actions).toBeNull();
  });

  it('tells that the author stayed, and closes when they leave the next time', async () => {
    open({ host });
    act(isDirty);
    let first: ReturnType<typeof close> | undefined;
    await act(async () => {
      first = close();
    });
    await answerQuestion();
    expect(await first).toMatchObject({ closed: false });

    let second: ReturnType<typeof close> | undefined;
    await act(async () => {
      second = close();
    });
    await answerQuestion(ViewModeEnum.RepoSelector);
    expect(await second).toEqual({ closed: true });
  });

  it.each([
    ['a course that can be saved', undefined],
    ['a course whose browser storage was lost', 'lost' as const],
  ])(
    'waits for the answer about a field with refused text in %s',
    async (_name, storageEnd) => {
      open({
        host,
        git: { storageEnd },
        slides: refusedField,
      });
      const results: unknown[] = [];
      const closeAndRecord = () =>
        act(async () => {
          // A rejection is recorded too, so that it fails the case.
          close().then(
            (result) => results.push(result),
            (error) => results.push(error),
          );
        });

      await closeAndRecord();
      expect(dialog().type).toBe(saveCourseFileModalId);
      expect(results).toEqual([]);
      await answerQuestion();
      expect(results).toEqual([expect.objectContaining({ closed: false })]);
      expect(screen.getByText('Slide')).toBeInTheDocument();

      await closeAndRecord();
      await answerQuestion(ViewModeEnum.RepoSelector);
      expect(results.slice(1)).toEqual([{ closed: true }]);
    },
  );

  it('stays when the slide cannot be captured', async () => {
    open({ host, slides: { saveSlide: () => false } });
    await act(async () => {
      expect(await close()).toMatchObject({ closed: false });
    });
    expect(screen.getByText('Slide')).toBeInTheDocument();
  });

  it('knows whether text is unsaved', () => {
    open({ host });
    expect(actions?.closeRisk()).toEqual({ safe: true });
    const forget = registerUnsavedText({
      isUnsaved: () => true,
      texts: () => [],
    });
    expect(actions?.closeRisk()).toMatchObject({ safe: false });
    forget();
  });
});

describe('where the project is', () => {
  let project: OpenProject | null;
  const host = {
    onProjectChange: (next: OpenProject | null) => {
      project = next;
    },
  };
  const folderRepo = {
    repoName: 'network',
    fileSystemType: fsType.localFileSystem,
  };

  it('is this browser, without a word about a backup that cannot be made', async () => {
    open({ host });
    await press(control(/Kept only in this browser/));
    const popover = await screen.findByRole('dialog');
    expect(popover).toHaveTextContent('Clearing site data deletes it.');
    expect(popover).not.toHaveTextContent(/backup/i);
  });

  it.each([
    ['folder', false, /^Folder$/, /in a folder you chose.*network/],
    ['computer', true, /^On this computer$/, /in your RapidCMI5 folder/],
  ])(
    'describes the %s without saying that the text is saved',
    async (_place, desktop, chip, sentence) => {
      // The app tells that it runs on the desktop by its file system bridge.
      if (desktop) {
        Reflect.set(window, 'fsApi', {
          projectLocation: () => new Promise(() => undefined),
        });
      }
      open({ host }, folderRepo);
      act(isDirty);
      await press(control(chip));
      const popover = await screen.findByRole('dialog');
      expect(popover).toHaveTextContent(sentence);
      expect(popover).not.toHaveTextContent(/saved/i);
    },
  );

  it('is the chosen folder', () => {
    open({ host }, folderRepo);
    expect(control(/^Folder$/)).toBeInTheDocument();
    expect(project?.destination).toEqual({
      kind: 'folder',
      folderName: 'network',
    });
  });

  it('is this computer, with the full path once the app knows it', async () => {
    let answer: (place: { name: string; path: string }) => void = () =>
      undefined;
    const projectLocation = jest.fn(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    Reflect.set(window, 'fsApi', { projectLocation });
    open({ host }, folderRepo);
    expect(control(/^On this computer$/)).toBeInTheDocument();
    expect(projectLocation).toHaveBeenCalledWith('network');

    await act(async () =>
      answer({ name: 'network', path: '/home/author/network' }),
    );

    expect(project?.destination).toMatchObject({
      fullPath: '/home/author/network',
    });
  });

  it('is told without the path when the app cannot read it', async () => {
    Reflect.set(window, 'fsApi', {
      projectLocation: async () => {
        throw new Error('The folder is gone');
      },
    });
    open({ host }, folderRepo);
    await act(async () => undefined);
    expect(control(/^On this computer$/)).toBeInTheDocument();
    expect(project?.destination).toMatchObject({ fullPath: '' });
  });
});

describe('the notices above the frame', () => {
  const trouble = new FolderPermissionError('network');

  it('say that the folder refuses the changes, with a way to allow it', async () => {
    const restoreAccess = jest.fn();
    open({ git: { folderTrouble: trouble, restoreAccess } });
    const notice = screen.getByTestId('folder-trouble-notice');
    await press(within(notice).getByRole('button', { name: 'Grant access' }));
    expect(restoreAccess).toHaveBeenCalledTimes(1);
  });

  it('say that another page took over, instead of the trouble with the folder', () => {
    open({ git: { folderTrouble: trouble, storageEnd: 'lost' } });
    const notice = screen.getByTestId('storage-lost-notice');
    expect(
      within(notice).getByRole('button', { name: 'Copy text' }),
    ).toBeVisible();
    expect(screen.queryByTestId('folder-trouble-notice')).toBeNull();
  });
});

it.each<[string, Git]>([
  ['Source Control, 3 commits not pushed', { unpushedCommits: 3 }],
  ['Source Control', { unpushedCommits: 0 }],
  ['Source Control, no remote', { isRepoConnectedToRemote: false }],
  [
    'Source Control, no push confirmed yet',
    { noPushConfirmed: true, unpushedCommits: null },
  ],
  ['Source Control, status unavailable', { unpushedCommits: null }],
  ['Source Control, status unavailable', { isRepoConnectedToRemote: null }],
])('names the tool "%s" for %j', (name, git) => {
  open({ git });
  expect(control(/^Source Control/)).toHaveAccessibleName(name);
});

it('works in the compact bar for a host that says nothing about itself', async () => {
  store = createStore();
  store.dispatch(setCurrentRepo(browserRepo));
  render(
    <Provider store={store}>
      <ProductThemeProvider preference="light">
        <Session
          host={{
            chrome: undefined,
            appearance: undefined,
            settings: undefined,
            terminal: undefined,
            ai: undefined,
            onProjectChange: undefined,
          }}
        />
      </ProductThemeProvider>
    </Provider>,
  );
  act(() => {
    store.dispatch(changeViewMode(ViewModeEnum.Designer));
  });
  expect(control('Course menu, network')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^Use .* theme$/ })).toBeNull();
});

it('keeps the course title while project files change', () => {
  open({ git: { currentCourse: course } });
  act(() => {
    store.dispatch(
      openCourse({
        courseData: {
          ...store.getState().courseBuilder.courseData,
          courseTitle: 'Maps',
        },
        source: { repoPath: 'network', basePath: 'maps' },
      }),
    );
    store.dispatch(setIsChangingFiles(true));
  });
  expect(control('Course menu, Maps')).toHaveAccessibleDescription('maps');
});

describe('the AI chat', () => {
  // jsdom has no layout to watch or to scroll.
  beforeAll(() => {
    window.ResizeObserver = class {
      observe = () => undefined;
      unobserve = () => undefined;
      disconnect = () => undefined;
    };
    Element.prototype.scrollTo = () => undefined;
    Element.prototype.scrollIntoView = () => undefined;
  });
  const slides = {
    lessonSlides: [{ slideTitle: 'Maps', filepath: 'maps.md' }],
  };

  it('shows its suggestion on the slide, where the author decides', async () => {
    const apply = jest.fn();
    const assistant = fakeAssistants().api;
    const change = open({ slides, host: { assistant } });
    await press(control('AI chat'));
    const box = await screen.findByRole('textbox', { name: 'Message' });
    expect(box).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'Apply' })).toBeNull();

    const suggest = (changes: Partial<SuggestedEdit>) =>
      change({
        slides,
        host: {
          assistant,
          suggestedEdit: {
            ...waitingEdit,
            slideKey: openKey(),
            apply,
            ...changes,
          },
        },
      });
    const shown = () =>
      screen.queryByRole('region', { name: 'Suggested slide' });
    const paint = jest.spyOn(window, 'requestAnimationFrame');
    suggest({});
    expect(shown()).toHaveTextContent('After');
    // Nobody has seen the text before the page has painted it.
    expect(control('Apply')).toBeDisabled();
    act(() => paint.mock.calls.forEach(([onPaint]) => onPaint(0)));
    paint.mockRestore();
    expect(control('Apply')).toBeEnabled();

    // Another slide never shows it, not even until the app notices the move.
    suggest({ slideKey: 'another' });
    expect(shown()).toBeNull();
    expect(screen.queryByRole('button', { name: 'Apply' })).toBeNull();

    suggest({});
    await waitFor(() => expect(control('Apply')).toBeEnabled());
    await press(control('Apply'));
    expect(apply).toHaveBeenCalledTimes(1);
    suggest({ state: 'applied' });
    expect(shown()).toBeNull();
    expect(screen.queryByRole('button', { name: 'Apply' })).toBeNull();
    // The conversation stays when the chat is hidden.
    act(() => box.focus());
    await userEvent.keyboard('Shorter');
    await press(control('AI chat'));
    await press(control('AI chat'));
    expect(box).toHaveValue('Shorter');
    expect(box).toHaveFocus();
  });
});
