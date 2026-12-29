import { AuthorError } from '../../services/course/authorError';
import { repoNameInUseMessage } from '../../services/course/messages';
import { ProjectNotOpenedError } from '../../services/course/writeNewProject';
import {
  FolderFileError,
  FolderPermissionError,
  StalledWriteError,
} from '../../services/storage/folderStore';
import { UnfinishedProjectError } from '../../services/storage/reserveRoot';
import {
  StorageHeldError,
  StorageLocksMissingError,
} from '../../services/storage/writerLock';
import type { NewProjectRequest } from './newProjectForm';
import { todayCreate } from './todayCreate';

const request: NewProjectRequest = {
  name: 'harbor',
  place: 'folder',
  start: {
    kind: 'blank',
    courseId: 'https://example.com/harbor',
    lessonName: 'Tides',
  },
  courseName: 'Harbor Basics',
  description: 'Ships and tides',
  branch: 'work',
  author: { name: 'Ada', email: 'ada@example.com', remember: false },
  remote: { url: 'https://example.com/harbor.git' },
};

type Create = Parameters<typeof todayCreate>[0] extends () => infer Calls
  ? Calls extends { createProject: infer Call }
    ? Call
    : never
  : never;

function hostOf(createProject: Create) {
  const onHeld = jest.fn();
  const onNotOpened = jest.fn();
  const rememberAuthor = jest.fn();
  const onStep = jest.fn();
  const create = todayCreate(() => ({ createProject }), {
    onHeld,
    onNotOpened,
    rememberAuthor,
  });
  return {
    onHeld,
    onNotOpened,
    rememberAuthor,
    onStep,
    create: (changes: Partial<NewProjectRequest> = {}) =>
      create({ ...request, ...changes }, onStep),
  };
}

const failing = (error: unknown) =>
  hostOf(async () => {
    throw error;
  });
const remembered = {
  author: { name: 'Ada', email: 'ada@example.com', remember: true },
};
/** The text of an error of the desktop app, as Electron gives it to the window. */
const fromDesktop = (text: string) =>
  new Error(`Error invoking remote method 'fs:gitInitRepo': ${text}`);

let log: jest.SpyInstance;
beforeEach(() => {
  log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

it('asks for the project inside the click and tells its steps', async () => {
  const createProject = jest.fn<ReturnType<Create>, Parameters<Create>>(
    async (_project, onStep) => onStep('course'),
  );
  const { create, onStep, rememberAuthor } = hostOf(createProject);
  const creating = create();
  expect(createProject).toHaveBeenCalledWith(
    {
      name: 'harbor',
      branch: 'work',
      author: { name: 'Ada', email: 'ada@example.com' },
      remoteUrl: 'https://example.com/harbor.git',
      course: {
        name: 'Harbor Basics',
        id: 'https://example.com/harbor',
        description: 'Ships and tides',
        lessonName: 'Tides',
      },
    },
    expect.any(Function),
  );
  expect(await creating).toEqual({ kind: 'done' });
  expect(onStep).toHaveBeenCalledWith('course');
  expect(rememberAuthor).not.toHaveBeenCalled();
});

it('gives the author to keep only after the project was made', async () => {
  const made = hostOf(async () => undefined);
  await made.create(remembered);
  expect(made.rememberAuthor).toHaveBeenCalledWith({
    authorName: 'Ada',
    authorEmail: 'ada@example.com',
  });

  const failed = failing(new Error('The disk is full.'));
  await failed.create(remembered);
  expect(failed.rememberAuthor).not.toHaveBeenCalled();
});

it('goes back to the form without a word when no folder was chosen', async () => {
  const { create } = failing(new DOMException('Closed', 'AbortError'));
  expect(await create()).toEqual({ kind: 'cancelled' });
  expect(log).not.toHaveBeenCalled();
});

it('reports a write that the browser stopped', async () => {
  const { create } = hostOf(async (_project, onStep) => {
    onStep('folder');
    throw new DOMException('Blocked', 'AbortError');
  });
  expect(await create()).toMatchObject({ kind: 'failed' });
});

it('says that another tab has the folders, and tells the screen', async () => {
  const error = new StorageHeldError('picked-folders');
  const { create, onHeld } = failing(error);
  expect(await create()).toEqual({ kind: 'failed', message: error.message });
  expect(onHeld).toHaveBeenCalledTimes(1);
});

it('says where a complete project is that could not be opened', async () => {
  const { create, onNotOpened, rememberAuthor } = failing(
    new ProjectNotOpenedError('harbor', new Error('Too slow')),
  );
  expect(await create(remembered)).toEqual({
    kind: 'failed',
    message:
      'The project was created in harbor, but it could not be opened. Open it from Recent projects.',
  });
  expect(onNotOpened).toHaveBeenCalledTimes(1);
  expect(rememberAuthor).toHaveBeenCalledTimes(1);
});

it.each([
  ['the browser app', new Error(repoNameInUseMessage)],
  ['the desktop app', fromDesktop(`Error: ${repoNameInUseMessage}`)],
])('puts a name that is in use on the name, in %s', async (_, error) => {
  expect(await failing(error).create()).toEqual({
    kind: 'failed',
    message: repoNameInUseMessage,
    field: 'name',
  });
});

it.each([
  ['window', new DOMException('Refused', 'NotAllowedError')],
  ['write', new FolderFileError('EACCES', 'harbor')],
  ['permission', new FolderPermissionError('projects')],
])('puts a refused %s on the place', async (_, error) => {
  expect(await failing(error).create()).toEqual({
    kind: 'failed',
    message:
      'The browser did not allow saving in that folder. Choose it again and allow changes.',
    field: 'place',
  });
});

it.each([
  [
    'the first reason',
    new UnfinishedProjectError('harbor', new AuthorError('The disk is full.')),
    'The project could not be finished. The disk is full.',
  ],
  [
    'no technical reason',
    new UnfinishedProjectError('harbor', new Error('EIO: /home/ada/x')),
    'The project could not be finished.',
  ],
  [
    'the desktop app',
    fromDesktop('UnfinishedProjectError: EIO: /home/ada/x Check the folder.'),
    'The project could not be finished.',
  ],
])(
  'names the folder that an unfinished project left, with %s',
  async (_, error, message) => {
    expect(await failing(error).create()).toEqual({
      kind: 'failed',
      message,
      leftAt: 'harbor',
    });
  },
);

it('names the folder that the browser may still write to', async () => {
  const error = new StalledWriteError('harbor/a.md', Promise.resolve());
  error.folderName = 'harbor';
  expect(await failing(error).create()).toMatchObject({
    kind: 'failed',
    leftAt: 'harbor',
  });
});

it('gives the text that was written for the author', async () => {
  const error = new StorageLocksMissingError();
  expect(await failing(error).create()).toEqual({
    kind: 'failed',
    message: error.message,
  });
});

it('keeps any other error for the console', async () => {
  const error = fromDesktop("Error: EACCES: mkdir '/home/ada/RapidCMI5'");
  const outcome = await failing(error).create();
  expect(outcome).toEqual({
    kind: 'failed',
    message: expect.stringMatching(/^The project could not be created\./),
  });
  expect(log).toHaveBeenCalledWith(expect.any(String), error);
});
