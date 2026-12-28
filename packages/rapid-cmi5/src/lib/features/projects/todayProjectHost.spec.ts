import {
  FolderPermissionError,
  FolderUnavailableError,
} from '../../services/storage/folderStore';
import { StepTimeoutError } from '../../services/storage/withTimeout';
import {
  StorageHeldError,
  StorageNotOwnedError,
} from '../../services/storage/writerLock';
import type { OpenTarget, Outcome, ProjectInfo } from './projectHost';
import { TodayCalls, todayProjectHost } from './todayProjectHost';

const request = { requestId: 'request-1' };
const recent: OpenTarget = { kind: 'shortcut', id: 'one' };
const abort = () => new DOMException('Not now', 'AbortError');

function hostOf(calls: Partial<TodayCalls> = {}, isDesktop = false) {
  const today: TodayCalls = {
    getLocalFolders: async () => [],
    openLocalRepo: async () => undefined,
    locateLocalRepo: async () => undefined,
    openSandbox: async () => undefined,
    deleteRecentProject: async () => undefined,
    ...calls,
  };
  const onHeld = jest.fn();
  const host = todayProjectHost(() => today, { isDesktop, onHeld });
  return { host, today, onHeld };
}

/** Gives the question that a call asked, or fails the test. */
function questionOf(outcome: Outcome<ProjectInfo>) {
  if (outcome.kind !== 'needs-answer') throw new Error(outcome.kind);
  return outcome;
}

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

describe('the list', () => {
  const meta = {
    id: 'one',
    name: 'Networks',
    isValid: true,
    lastAccessed: '2026-01-02T00:00:00.000Z',
    createdAt: '2026-01-01T00:00:00.000Z',
    remoteUrl: 'https://ann:hidden@git.example.com/a.git',
  };

  it.each([
    [false, { kind: 'folder', folderName: 'Networks' }],
    [true, { kind: 'desktop', folderName: 'Networks', fullPath: '' }],
  ])(
    'gives each project without a credential, desktop: %p',
    async (isDesktop, destination) => {
      const { host } = hostOf(
        { getLocalFolders: async () => [meta] },
        isDesktop,
      );
      await expect(host.recent()).resolves.toEqual([
        {
          ref: { kind: 'shortcut', id: 'one' },
          name: 'Networks',
          destination,
          lastOpened: meta.lastAccessed,
          createdAt: meta.createdAt,
          remoteUrl: 'https://git.example.com/a.git',
          pinned: false,
          access: 'ready',
        },
      ]);
    },
  );

  it('marks a folder without permission, and shows no address where there is none', async () => {
    const { host } = hostOf({
      getLocalFolders: async () => [
        { ...meta, isValid: false, remoteUrl: 'No remote URL' },
      ],
    });
    const [entry] = await host.recent();
    expect(entry.access).toBe('needs-permission');
    expect(entry.remoteUrl).toBeUndefined();
  });

  it('rejects when the list cannot be read', async () => {
    const { host } = hostOf({
      getLocalFolders: () => Promise.reject(new Error('locked')),
    });
    await expect(host.recent()).rejects.toThrow('locked');
  });

  it('names the listed project in the outcome of its open', async () => {
    const { host } = hostOf({ getLocalFolders: async () => [meta] });
    await host.recent();
    expect(await host.open(recent, request)).toEqual({
      ...request,
      projectId: 'one',
      kind: 'done',
      value: {
        projectId: 'one',
        name: 'Networks',
        destination: { kind: 'folder', folderName: 'Networks' },
      },
    });
  });
});

describe('the call', () => {
  it.each<[string, OpenTarget, keyof TodayCalls, unknown[]]>([
    [
      'a recent project',
      recent,
      'openLocalRepo',
      ['one', expect.any(Function)],
    ],
    [
      'a picked folder',
      { kind: 'pick-folder' },
      'openLocalRepo',
      [undefined, expect.any(Function)],
    ],
    ['the tutorial', { kind: 'tutorial' }, 'openSandbox', []],
  ])('starts %s inside the click', async (_what, target, name, args) => {
    const { host, today } = hostOf();
    const call = jest.spyOn(today, name);
    const outcome = host.open(target, request);
    // Nothing was awaited yet.
    expect(call).toHaveBeenCalledTimes(1);
    expect(call).toHaveBeenCalledWith(...args);
    expect((await outcome).kind).toBe('done');
  });

  it('starts a locate inside the click', async () => {
    const { host, today } = hostOf();
    const call = jest.spyOn(today, 'locateLocalRepo');
    const outcome = host.locate('one', request);
    expect(call).toHaveBeenCalledTimes(1);
    expect((await outcome).kind).toBe('done');
  });

  it('is the newest one that the app gave', async () => {
    const used: string[] = [];
    let name = 'first';
    const host = todayProjectHost(
      () => {
        const now = name;
        return {
          ...hostOf().today,
          openSandbox: async () => {
            used.push(now);
          },
        };
      },
      { isDesktop: false, onHeld: jest.fn() },
    );
    name = 'second';
    await host.open({ kind: 'tutorial' }, request);
    expect(used).toEqual(['second']);
  });
});

describe('an open that ends without a project', () => {
  const refusal = 'The project folder "linked" is a link to another place.';
  const refused = new Error(
    `Error invoking remote method 'fs:projectLocation': ProjectRefusedError: ${refusal}`,
  );
  it.each<[string, unknown, object, boolean?]>([
    [
      'a refused permission',
      new FolderPermissionError('Networks'),
      { reason: 'denied', folderName: 'Networks' },
    ],
    [
      'a missing folder',
      new FolderUnavailableError('Networks', 'missing'),
      { reason: 'not-found', folderName: 'Networks' },
    ],
    [
      'a silent folder',
      new FolderUnavailableError('Networks', 'stalled'),
      { reason: 'stalled', folderName: 'Networks' },
    ],
    [
      'a busy folder',
      new FolderUnavailableError('Networks', 'busy'),
      { reason: 'other', detail: expect.stringContaining('earlier write') },
    ],
    [
      'a link on desktop',
      refused,
      { reason: 'unreadable', detail: refusal },
      true,
    ],
    [
      'a missing folder on desktop',
      new Error('Could not find dir'),
      { reason: 'not-found' },
      true,
    ],
    [
      'the same text in a browser',
      new Error('Could not find dir'),
      { reason: 'other', detail: 'Could not find dir' },
    ],
    [
      'a storage that this tab lost',
      new StorageNotOwnedError(),
      {
        reason: 'other',
        detail: expect.stringContaining('This tab may no longer write'),
      },
    ],
    [
      'a step that took too long',
      new StepTimeoutError('checking the project', 5),
      {
        reason: 'other',
        detail: expect.stringContaining('checking the project'),
      },
    ],
    [
      'an unknown error',
      new Error('The disk is gone'),
      { reason: 'other', detail: 'The disk is gone' },
      true,
    ],
    [
      'an error without words',
      new Error(''),
      { reason: 'other', detail: undefined },
    ],
  ])('reports %s', async (_what, error, expected, isDesktop = false) => {
    const fails = () => Promise.reject(error);
    const { host, onHeld } = hostOf(
      { openLocalRepo: fails, locateLocalRepo: fails },
      isDesktop,
    );
    for (const outcome of [
      await host.open(recent, request),
      await host.locate('one', request),
    ]) {
      expect(outcome).toEqual({
        ...request,
        projectId: 'one',
        kind: 'failed',
        error: expected,
        cleanedUp: 'unknown',
      });
    }
    expect(onHeld).not.toHaveBeenCalled();
  });

  it('ends as a cancel when the author chose nothing', async () => {
    const { host, onHeld } = hostOf({
      openLocalRepo: () => Promise.reject(abort()),
    });
    expect((await host.open({ kind: 'pick-folder' }, request)).kind).toBe(
      'cancelled',
    );
    expect(onHeld).not.toHaveBeenCalled();
  });

  it('fails when the storage of the tutorial stops, because its author had nothing to cancel', async () => {
    const { host } = hostOf({ openSandbox: () => Promise.reject(abort()) });
    expect(await host.open({ kind: 'tutorial' }, request)).toMatchObject({
      kind: 'failed',
      error: {
        reason: 'other',
        detail: expect.stringContaining('stopped writing'),
      },
    });
  });

  it('says nothing about another tab once the screen has gone away', async () => {
    let refuse: (error: Error) => void = () => undefined;
    const { host, onHeld } = hostOf({
      openLocalRepo: () => new Promise((_resolve, reject) => (refuse = reject)),
    });
    const opening = host.open({ kind: 'pick-folder' }, request);
    host.cancel(request.requestId);
    refuse(new StorageHeldError('picked-folders'));
    expect((await opening).kind).toBe('cancelled');
    expect(onHeld).not.toHaveBeenCalled();
  });

  it('says what another tab kept from opening', async () => {
    const held = () => Promise.reject(new StorageHeldError('picked-folders'));
    const { host, onHeld } = hostOf({
      openLocalRepo: held,
      locateLocalRepo: held,
      openSandbox: held,
    });
    const kinds = [
      await host.open(recent, request),
      await host.open({ kind: 'pick-folder' }, request),
      await host.open({ kind: 'tutorial' }, request),
      await host.locate('two', request),
    ].map(({ kind }) => kind);
    expect(kinds).toEqual(Array(4).fill('cancelled'));
    expect(onHeld.mock.calls).toEqual([
      [{ type: 'recent', id: 'one' }],
      [{ type: 'folder' }],
      [{ type: 'sandbox' }],
      [{ type: 'recent', id: 'two' }],
    ]);
  });
});

describe('a question', () => {
  /** Opens only after a yes, as the app does with an older project. */
  const asking = () => {
    const answers: boolean[] = [];
    const view = hostOf({
      openLocalRepo: async (_id, warn) => {
        const proceed = await warn?.('browser');
        answers.push(Boolean(proceed));
        if (!proceed) throw abort();
      },
    });
    return { ...view, answers };
  };

  it.each([
    [{ choice: 'copy' }, true, 'done'],
    ['cancel', false, 'cancelled'],
  ] as const)('passes on %j', async (given, passed, kind) => {
    const { host, answers } = asking();
    const question = questionOf(await host.open(recent, request));
    expect(question.prompt).toEqual({
      kind: 'compatibility',
      environment: 'browser',
    });
    expect((await question.answer(given)).kind).toBe(kind);
    expect(answers).toEqual([passed]);
  });

  it('follows another one of the same open', async () => {
    const { host } = hostOf({
      locateLocalRepo: async (_id, confirm, warn) => {
        if (!(await confirm({ name: 'Basics', courses: ['cables'] })))
          throw abort();
        if (!(await warn?.('browser'))) throw abort();
      },
    });
    const first = questionOf(await host.locate('one', request));
    expect(first.prompt).toEqual({
      kind: 'confirm-project',
      found: 'the project Basics',
      courses: ['cables'],
    });
    const second = questionOf(await first.answer({ choice: 'confirm' }));
    expect(second.prompt.kind).toBe('compatibility');
    expect((await second.answer({ choice: 'copy' })).kind).toBe('done');
  });

  it('is answered with no when the screen goes away', async () => {
    const { host, answers } = asking();
    const question = questionOf(await host.open(recent, request));
    host.cancel(request.requestId);
    expect((await question.answer({ choice: 'copy' })).kind).toBe('cancelled');
    expect(answers).toEqual([false]);
  });

  it('is answered with no when it comes after the screen went away', async () => {
    let ask: () => void = () => undefined;
    const { host } = hostOf({
      openLocalRepo: async (_id, warn) => {
        await new Promise<void>((resolve) => (ask = resolve));
        if (!(await warn?.('browser'))) throw abort();
      },
    });
    const opening = host.open(recent, request);
    host.cancel(request.requestId);
    ask();
    expect((await opening).kind).toBe('cancelled');
  });
});

describe('a removal', () => {
  it('only takes the project off the list', async () => {
    const { host, today } = hostOf();
    const calls = Object.keys(today).map((name) =>
      jest.spyOn(today, name as keyof TodayCalls),
    );
    expect((await host.forget('one', request)).kind).toBe('done');
    expect(calls.flatMap(({ mock }) => mock.calls)).toEqual([['one']]);
    expect(today.deleteRecentProject).toHaveBeenCalledTimes(1);
  });

  it('says why it failed', async () => {
    const { host } = hostOf({
      deleteRecentProject: () =>
        Promise.reject(new Error('The list is locked')),
    });
    expect(await host.forget('one', request)).toMatchObject({
      kind: 'failed',
      error: { reason: 'other', detail: 'The list is locked' },
    });
  });
});
