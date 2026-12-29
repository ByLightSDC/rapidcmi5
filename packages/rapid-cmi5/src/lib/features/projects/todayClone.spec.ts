import * as git from 'isomorphic-git';
import { AuthorError } from '../../services/course/authorError';
import { repoNameInUseMessage } from '../../services/course/messages';
import {
  CloneFailedError,
  UnreachableError,
} from '../../services/git/cloneFailure';
import { signInRefusedMessages } from '../../services/git/pullMessages';
import type { CloneProject } from '../../services/git/types';
import {
  FolderPermissionError,
  StalledWriteError,
} from '../../services/storage/folderStore';
import { UnfinishedProjectError } from '../../services/storage/reserveRoot';
import {
  StorageHeldError,
  StorageLocksMissingError,
} from '../../services/storage/writerLock';
import type { CloneRequest } from './cloneForm';
import { todayClone } from './todayClone';

const request: CloneRequest = {
  url: 'https://git.example.com/ada/course.git',
  name: 'course',
  place: 'folder',
  usePickedFolder: false,
  shallow: false,
};
const http = (status: number) =>
  new git.Errors.HttpError(status, 'Answer', 'You sent made-up-word');

function cloneWith(cloneProject: CloneProject) {
  const onHeld = jest.fn();
  const onNotOpened = jest.fn();
  const rememberAuthor = jest.fn();
  const onClone = todayClone(() => ({ cloneProject }), {
    onHeld,
    onNotOpened,
    rememberAuthor,
  });
  return { onClone, onHeld, onNotOpened, rememberAuthor };
}

function outcomeFor(error: unknown, changed: Partial<CloneRequest> = {}) {
  const { onClone } = cloneWith(async () => {
    throw error;
  });
  return onClone({ ...request, ...changed }, () => undefined);
}

let logged: jest.SpyInstance;
beforeEach(() => {
  logged = jest.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

it('clones inside the click, with what the author entered', async () => {
  const cloneProject = jest.fn(async () => undefined);
  const { onClone } = cloneWith(cloneProject);
  const running = onClone(
    {
      ...request,
      branch: 'lessons',
      shallow: true,
      signIn: {
        origin: 'https://git.example.com',
        user: 'ada',
        password: 'made-up-word',
        remember: false,
      },
      author: { name: 'Ada', email: 'ada@example.com', remember: false },
    },
    () => undefined,
  );
  expect(cloneProject).toHaveBeenCalledWith(
    {
      name: 'course',
      url: 'https://git.example.com/ada/course.git',
      branch: 'lessons',
      shallow: true,
      signIn: { user: 'ada', password: 'made-up-word' },
      author: { name: 'Ada', email: 'ada@example.com' },
    },
    expect.any(Function),
  );
  await expect(running).resolves.toEqual({ kind: 'done' });
});

it('sends no sign-in and no branch that the author did not enter', async () => {
  const cloneProject = jest.fn(async () => undefined);
  await cloneWith(cloneProject).onClone(request, () => undefined);
  expect(cloneProject).toHaveBeenCalledWith(
    {
      name: 'course',
      url: 'https://git.example.com/ada/course.git',
      shallow: false,
      author: { name: '', email: '' },
    },
    expect.any(Function),
  );
});

it('tells the steps of the clone', async () => {
  const onProgress = jest.fn();
  const { onClone } = cloneWith(async (_project, tell) => {
    tell({ step: 'receiving' });
    tell({ step: 'opening' });
  });
  await onClone(request, onProgress);
  expect(onProgress.mock.calls).toEqual([
    [{ step: 'receiving' }],
    [{ step: 'opening' }],
  ]);
});

describe('the author', () => {
  const author = { name: 'Ada', email: 'ada@example.com' };

  it('is remembered after the clone when that was asked for', async () => {
    let finish: () => void = () => undefined;
    const { onClone, rememberAuthor } = cloneWith(
      () => new Promise((resolve) => (finish = resolve)),
    );
    const running = onClone(
      { ...request, author: { ...author, remember: true } },
      () => undefined,
    );
    expect(rememberAuthor).not.toHaveBeenCalled();
    finish();
    await running;
    expect(rememberAuthor.mock.calls).toEqual([
      [{ authorName: 'Ada', authorEmail: 'ada@example.com' }],
    ]);
  });

  it('is remembered for a project that was cloned but not opened', async () => {
    const { onClone, onNotOpened, rememberAuthor } = cloneWith(
      async (_project, tell) => {
        tell({ step: 'opening' });
        throw new AuthorError('It could not be opened.');
      },
    );
    await expect(
      onClone(
        { ...request, author: { ...author, remember: true } },
        () => undefined,
      ),
    ).resolves.toMatchObject({ message: 'It could not be opened.' });
    expect(onNotOpened).toHaveBeenCalledTimes(1);
    expect(rememberAuthor).toHaveBeenCalledTimes(1);
  });

  it.each([
    [false, async () => undefined],
    [
      true,
      async () => {
        throw new Error('no clone');
      },
    ],
  ])(
    'is not remembered otherwise, box ticked: %s',
    async (remember, cloneProject) => {
      const { onClone, onNotOpened, rememberAuthor } = cloneWith(cloneProject);
      await onClone(
        { ...request, author: { ...author, remember } },
        () => undefined,
      );
      expect(rememberAuthor).not.toHaveBeenCalled();
      expect(onNotOpened).not.toHaveBeenCalled();
    },
  );
});

describe('a clone that did not work', () => {
  it('is a cancel when the author closes the folder window', async () => {
    await expect(
      outcomeFor(new DOMException('The user aborted a request.', 'AbortError')),
    ).resolves.toEqual({ kind: 'cancelled' });
  });

  it.each([
    ['a server that asks for a sign-in', http(401), { kind: 'sign-in' }],
    [
      'a repository that is not there',
      http(404),
      { kind: 'failed', reason: 'not-found' },
    ],
    [
      'a server that is not reached',
      new UnreachableError(new TypeError('Failed to fetch')),
      { kind: 'failed', reason: 'unreachable' },
    ],
    [
      'an account without access',
      http(403),
      {
        kind: 'failed',
        reason: 'other',
        field: 'signInPassword',
        message: signInRefusedMessages[403],
      },
    ],
    [
      'a reason of the desktop app',
      new CloneFailedError({ reason: 'not-found' }),
      { kind: 'failed', reason: 'not-found' },
    ],
    [
      'a name that is in use',
      new Error(repoNameInUseMessage),
      {
        kind: 'failed',
        reason: 'other',
        field: 'name',
        message: repoNameInUseMessage,
      },
    ],
    [
      'a folder that the browser does not let the app change',
      new DOMException('Denied', 'NotAllowedError'),
      {
        kind: 'failed',
        reason: 'other',
        field: 'place',
        message:
          'The browser did not allow saving in that folder. Choose it again and allow changes.',
      },
    ],
    [
      'an error with a text for the author',
      new AuthorError('The project was cloned, but not opened.'),
      {
        kind: 'failed',
        reason: 'other',
        message: 'The project was cloned, but not opened.',
      },
    ],
    [
      'a permission that was taken back',
      new FolderPermissionError('courses'),
      {
        kind: 'failed',
        reason: 'other',
        message: 'RapidCMI5 needs permission to the folder "courses" again.',
      },
    ],
  ])('says so for %s', async (_name, error, outcome) => {
    await expect(outcomeFor(error)).resolves.toEqual(outcome);
    expect(logged).not.toHaveBeenCalled();
  });

  it.each([
    ['lessons', 'The repository has no branch with this name.'],
    [
      undefined,
      'The repository has no default branch. Enter the name of a branch.',
    ],
  ])('names the branch %s that is not there', async (branch, message) => {
    await expect(
      outcomeFor(new git.Errors.NotFoundError('HEAD'), { branch }),
    ).resolves.toEqual({
      kind: 'failed',
      reason: 'other',
      field: 'branch',
      message,
    });
  });

  it('shows and logs nothing that the server sent', async () => {
    const outcome = await outcomeFor(http(500));
    expect(outcome).toEqual({
      kind: 'failed',
      reason: 'other',
      message: 'The project could not be cloned. Try again.',
    });
    expect(logged.mock.calls).toEqual([['HttpError 500']]);
  });

  it('names the folder that may hold files', async () => {
    await expect(
      outcomeFor(
        new UnfinishedProjectError(
          'course',
          new UnreachableError(new TypeError('network error')),
        ),
      ),
    ).resolves.toEqual({
      kind: 'failed',
      reason: 'unreachable',
      leftAt: 'course',
    });
    await expect(
      outcomeFor(new UnfinishedProjectError('course', http(401))),
    ).resolves.toEqual({
      kind: 'failed',
      reason: 'other',
      field: 'signInPassword',
      message: 'This server did not accept the sign-in.',
      leftAt: 'course',
    });
    const stalled = new StalledWriteError('course/a.md', Promise.resolve());
    stalled.folderName = 'course';
    await expect(outcomeFor(stalled)).resolves.toEqual({
      kind: 'failed',
      reason: 'other',
      message: stalled.message,
      leftAt: 'course',
    });
  });
});

describe('a tab that may not write', () => {
  it('says that another tab has the folders, and tells the screen', async () => {
    const held = new StorageHeldError('picked-folders');
    const { onClone, onHeld } = cloneWith(async () => {
      throw held;
    });
    await expect(onClone(request, () => undefined)).resolves.toEqual({
      kind: 'failed',
      reason: 'other',
      message: held.message,
    });
    expect(onHeld).toHaveBeenCalledTimes(1);
  });

  it('says that the browser cannot keep two tabs apart', async () => {
    const error = new StorageLocksMissingError();
    const { onClone, onHeld } = cloneWith(async () => {
      throw error;
    });
    await expect(onClone(request, () => undefined)).resolves.toEqual({
      kind: 'failed',
      reason: 'other',
      message: error.message,
    });
    expect(onHeld).not.toHaveBeenCalled();
  });
});
