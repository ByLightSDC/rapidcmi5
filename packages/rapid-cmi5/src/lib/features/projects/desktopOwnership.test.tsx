import { repoNameInUseMessage } from '../../services/course/messages';
import { useContext } from 'react';
import { act, render } from '@testing-library/react';
import { Provider } from 'react-redux';
import { GitContext, GitContextProvider } from '../../state/session/GitContext';
import type { NewProject } from '../../services/course/writeNewProject';
import { createNewFsInstance } from '../../services/storage/gitFsInstance';
import {
  desktopProjects,
  desktopRoot,
} from '../../services/storage/test/desktopProjects';
import { ViewModeEnum } from '../../state/dialogs/CourseBuilderTypes';
import { changeViewMode } from '../../state/store/courseBuilderReducer';
import { setCurrentRepo } from '../../state/store/repoManagerReducer';
import { store } from '../../state/store/store';

jest.mock('@rapid-cmi5/ui', () => ({
  ...jest.requireActual('@rapid-cmi5/ui'),
  useToaster: () => jest.fn(),
}));

// The desktop app records who has a project open, but only the window knows
// when the author opens, makes or leaves one. The app is replaced where the
// window calls it, and keeps the project that it was last told about.

const author = { authorName: 'Author', authorEmail: 'author@example.com' };
const local: NewProject = {
  name: 'made',
  branch: 'work',
  author: { name: author.authorName, email: author.authorEmail },
  course: {
    name: 'Made',
    id: 'https://example.com/made',
    description: '',
    lessonName: 'Lesson 1',
  },
};
const clone = {
  name: 'made',
  url: 'https://example.com/made.git',
  branch: 'work',
  shallow: true,
  author: { name: author.authorName, email: author.authorEmail },
};

let git: React.ContextType<typeof GitContext>;
let calls: string[];
let held: string | null;
let desktop: ReturnType<typeof desktopProjects>;
let opens: jest.Mock;
let answers: typeof desktop.calls & {
  chooseProject: () => string;
  cloneRepo: (dir: string) => Promise<void>;
};

const Probe = () => {
  git = useContext(GitContext);
  return null;
};
// The result of act is not a full promise, so it cannot be passed to expect.
const run = async (work: () => unknown) => {
  await act(async () => {
    await work();
  });
};
const hasFolder = (name: string) =>
  desktop.disk.existsSync(`${desktopRoot}/${name}`);
/** The calls that change or list a project, in their order. */
const changes = () =>
  calls.filter((call) =>
    /^(makeProjectsFolder|openProject|addRecentProject|gitInitRepo|cloneRepo|setGitConfig)/.test(
      call,
    ),
  );

/** The same calls without those that write the settings of a project. */
const ownership = () =>
  changes().filter((call) => !call.startsWith('setGitConfig'));

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  calls = [];
  held = null;
  opens = jest.fn().mockReturnValue(true);
  desktop = desktopProjects();
  desktop.disk.mkdirSync(`${desktopRoot}/course`, { recursive: true });
  answers = {
    ...desktop.calls,
    chooseProject: () => 'course',
    openProject: async (name) => {
      if (!opens(name)) return false;
      if (hasFolder(name)) held = name;
      return true;
    },
    closeProject: async () => {
      held = null;
    },
    cloneRepo: (dir) => desktop.calls.gitInitRepo(dir, 'main'),
    getStatus: async () => [],
    listRepoRemotes: async () => [],
    getAllGitBranches: async () => ['main'],
    getCurrentBranch: async () => 'main',
  };
  const app = new Proxy(
    {},
    {
      get:
        (_target, name: string) =>
        async (...args: unknown[]) => {
          calls.push(`${name} ${args[0] ?? ''}`.trim());
          const answer: unknown = Reflect.get(answers, name);
          return typeof answer === 'function' ? answer(...args) : undefined;
        },
    },
  );
  Reflect.set(window, 'fsApi', app);
  store.dispatch(setCurrentRepo(null));
  store.dispatch(changeViewMode(ViewModeEnum.RepoSelector));
  createNewFsInstance(true);
  render(
    <Provider store={store}>
      <GitContextProvider>
        <Probe />
      </GitContextProvider>
    </Provider>,
  );
  calls = [];
});

afterEach(() => {
  Reflect.deleteProperty(window, 'fsApi');
  jest.restoreAllMocks();
});

const viewMode = () => store.getState().courseBuilder.viewMode;

it('lists a chosen project once the author has let it open', async () => {
  await run(() => git.openLocalRepo());

  expect(changes()).toEqual(['openProject course', 'addRecentProject course']);
  expect(viewMode()).toBe(ViewModeEnum.Designer);
  expect(held).toBe('course');
});

it('does not list a chosen project that the author leaves to another app', async () => {
  opens.mockReturnValue(false);

  await expect(run(() => git.openLocalRepo())).rejects.toMatchObject({
    name: 'AbortError',
  });

  expect(changes()).toEqual(['openProject course']);
  expect(held).toBeNull();
});

it('closes the project when the author goes back to the list', async () => {
  await run(() => git.openLocalRepo());
  await run(() => store.dispatch(changeViewMode(ViewModeEnum.GitEditor)));
  expect(held).toBe('course');

  await run(() => store.dispatch(changeViewMode(ViewModeEnum.RepoSelector)));

  expect(held).toBeNull();
});

it('closes a project that could not be read once it was open', async () => {
  answers.getAllGitBranches = () => {
    throw new Error('The disk is gone');
  };

  await expect(run(() => git.openLocalRepo())).rejects.toThrow();

  expect(calls).toContain('openProject course');
  expect(viewMode()).toBe(ViewModeEnum.RepoSelector);
  expect(held).toBeNull();
});

const cloneMade = () => git.cloneProject(clone, () => undefined);
const making: [string, string, () => unknown, RegExp][] = [
  [
    'made',
    'gitInitRepo',
    () => git.createProject(local, () => undefined),
    /created in made, but it could not be opened/,
  ],
  [
    'cloned',
    'cloneRepo',
    cloneMade,
    /was cloned into "made", but it could not be opened/,
  ],
];
describe.each(making)('a project that is %s', (_how, method, make, unread) => {
  it('opens once it is there', async () => {
    await run(make);

    expect(ownership()).toEqual([
      'makeProjectsFolder',
      `${method} /localFileSystem/made`,
      'openProject made',
      'addRecentProject made',
    ]);
    expect(viewMode()).toBe(ViewModeEnum.Designer);
    expect(held).toBe('made');
  });

  it('changes nothing when one of its name is open elsewhere', async () => {
    desktop.disk.mkdirSync(`${desktopRoot}/made`);
    opens.mockReturnValue(false);
    await expect(run(make)).rejects.toThrow(repoNameInUseMessage);
    expect(changes()).toEqual([
      'makeProjectsFolder',
      `${method} /localFileSystem/made`,
    ]);
    expect(held).toBeNull();
    expect(viewMode()).toBe(ViewModeEnum.RepoSelector);
  });

  it('names the new folder if another app opens it first', async () => {
    opens.mockReturnValue(false);
    await expect(run(make)).rejects.toThrow(/another RapidCMI5.*"made"/);
    expect(hasFolder('made')).toBe(true);
    expect(held).toBeNull();
    expect(ownership()).toEqual([
      'makeProjectsFolder',
      `${method} /localFileSystem/made`,
      'openProject made',
    ]);
  });

  it('is named when it is there but cannot be read', async () => {
    answers.getAllGitBranches = () => {
      throw new Error('The disk is gone');
    };
    await expect(run(make)).rejects.toThrow(unread);
    expect(hasFolder('made')).toBe(true);
    expect(held).toBeNull();
    expect(viewMode()).toBe(ViewModeEnum.RepoSelector);
  });
});

it('says that the project was cloned when only the settings write failed', async () => {
  answers.setGitConfig = () => {
    throw new Error('Disk full');
  };
  await expect(run(cloneMade)).rejects.toThrow(
    'The project was cloned into "made", but its settings were not saved.',
  );
  expect(hasFolder('made')).toBe(true);
  expect(calls).toContain('addRecentProject made');
});
