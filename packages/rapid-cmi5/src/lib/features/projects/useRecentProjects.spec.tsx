import { act, renderHook, waitFor } from '@testing-library/react';
import {
  ago,
  browserEntry,
  createFixtureHost,
  day,
  desktopEntry,
  FixtureOptions,
  folderEntry,
  hour,
} from './fixtureHost';
import type { Outcome, ProjectInfo } from './projectHost';
import {
  arrangeProjects,
  pickFolderKey,
  ProjectRow,
  tutorialName,
  useRecentProjects,
} from './useRecentProjects';

type Release = (outcome: Outcome<ProjectInfo>) => void;

/** Lets a test decide when, and in which order, the host answers each open. */
function heldOpens(options: FixtureOptions) {
  const host = createFixtureHost(options);
  const releases: { requestId: string; release: Release }[] = [];
  host.open = (_target, { requestId }) =>
    new Promise((release) => releases.push({ requestId, release }));
  return { host, releases };
}

function done(requestId: string, name: string): Outcome<ProjectInfo> {
  return {
    requestId,
    projectId: name,
    kind: 'done',
    value: {
      projectId: name,
      name,
      destination: { kind: 'folder', folderName: name },
    },
  };
}

async function renderProjects(
  host: ReturnType<typeof createFixtureHost>,
  environment: 'browser' | 'desktop' = 'browser',
) {
  const onOpened = jest.fn();
  const view = renderHook(() =>
    useRecentProjects({ host, environment, onOpened }),
  );
  await waitFor(() => expect(view.result.current.status).toBe('ready'));
  const row = (name: string): ProjectRow => {
    const found = view.result.current.rows.find(
      ({ entry }) => entry.name === name,
    );
    if (!found) throw new Error(`No row ${name}`);
    return found;
  };
  return { ...view, onOpened, row };
}

const names = (rows: ProjectRow[]) => rows.map(({ entry }) => entry.name);

describe('the lists', () => {
  it('joins folder and browser projects and offers the tutorial', async () => {
    const { result } = await renderProjects(
      createFixtureHost({
        recent: [folderEntry('Networks')],
        browser: [browserEntry('Onboarding')],
      }),
    );
    expect(names(result.current.rows)).toEqual([
      'Networks',
      'Onboarding',
      tutorialName,
    ]);
  });

  it('offers no second tutorial once it exists', async () => {
    const { result } = await renderProjects(
      createFixtureHost({
        browser: [browserEntry('My tutorial', { tutorial: true })],
      }),
    );
    expect(names(result.current.rows)).toEqual(['My tutorial']);
  });

  it('lists every desktop folder with the time and pin of its shortcut, and the missing ones', async () => {
    const lastOpened = ago(hour);
    const { result, row } = await renderProjects(
      createFixtureHost({
        desktop: [desktopEntry('Networks'), desktopEntry('Never opened')],
        recent: [
          desktopEntry('Networks', { lastOpened, pinned: true }),
          desktopEntry('Moved', { access: 'not-found' }),
        ],
      }),
      'desktop',
    );
    expect(names(result.current.rows)).toEqual([
      'Networks',
      'Never opened',
      'Moved',
      tutorialName,
    ]);
    expect(row('Networks').entry).toMatchObject({ lastOpened, pinned: true });
  });

  it('keeps the list that can be read and names the one that cannot', async () => {
    const { result } = await renderProjects(
      createFixtureHost({
        recent: [folderEntry('Networks')],
        listProblems: { browser: 'fails' },
      }),
    );
    expect(names(result.current.rows)).toEqual(['Networks']);
    expect(result.current.failedSources).toEqual(['browser']);
  });

  it('withholds the desktop projects until the RapidCMI5 folder can be read', async () => {
    const host = createFixtureHost({
      recent: [desktopEntry('Moved', { access: 'not-found' })],
      listProblems: { desktop: 'fails' },
    });
    const { result } = await renderProjects(host, 'desktop');
    expect(result.current.failedSources).toEqual(['desktop']);
    expect(names(result.current.rows)).toEqual([]);

    host.desktopProjects = async () => [desktopEntry('Networks')];
    act(() => result.current.reload());
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.failedSources).toEqual([]);
    expect(names(result.current.rows)).toEqual([
      'Networks',
      'Moved',
      tutorialName,
    ]);
  });

  it('reads the lists again on request', async () => {
    const options: FixtureOptions = { listProblems: { recent: 'fails' } };
    const host = createFixtureHost(options);
    const { result } = await renderProjects(host);
    expect(result.current.failedSources).toEqual(['recent']);

    host.recent = async () => [folderEntry('Networks')];
    act(() => result.current.reload());
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.failedSources).toEqual([]);
    expect(names(result.current.rows)).toContain('Networks');
  });

  it('ignores an older list that arrives after a newer one', async () => {
    const host = createFixtureHost({});
    const { result } = await renderProjects(host);
    let releaseOld: (names: string) => void = () => undefined;
    host.recent = () =>
      new Promise((resolve) => {
        releaseOld = (name) => resolve([folderEntry(name)]);
      });
    act(() => result.current.reload());
    host.recent = async () => [folderEntry('New')];
    act(() => result.current.reload());
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(async () => releaseOld('Old'));
    expect(names(result.current.rows)).toEqual(['New', tutorialName]);
  });

  it('asks about browser storage only once a browser project exists', async () => {
    const without = await renderProjects(
      createFixtureHost({ recent: [folderEntry('Networks')] }),
    );
    expect(without.result.current.health).toBeUndefined();

    const warned = await renderProjects(
      createFixtureHost({
        browser: [browserEntry('Onboarding')],
        health: { persisted: false, level: 'warn' },
      }),
    );
    await waitFor(() =>
      expect(warned.result.current.health).toEqual({
        persisted: false,
        level: 'warn',
      }),
    );

    const unknown = await renderProjects(
      createFixtureHost({
        browser: [browserEntry('Onboarding')],
        health: 'fails',
      }),
    );
    await waitFor(() => expect(unknown.result.current.health).toBe('unknown'));
  });
});

describe('order and search', () => {
  const rows = [
    folderEntry('Beta', { lastOpened: ago(hour) }),
    folderEntry('alpha 10', {
      lastOpened: ago(day),
      remoteUrl: 'https://ann:hidden@git.example.com/course.git',
    }),
    folderEntry('Alpha 9', { createdAt: ago(3 * day) }),
    folderEntry('Pinned', { lastOpened: ago(9 * day), pinned: true }),
  ].map((entry, index) => ({ key: String(index), ref: entry.ref, entry }));
  const shown = (query: string, order: 'recent' | 'name') =>
    arrangeProjects(rows, query, order).flatMap((group) => names(group.rows));

  it('puts pinned projects first in both orders', () => {
    expect(shown('', 'recent')).toEqual([
      'Pinned',
      'Beta',
      'alpha 10',
      'Alpha 9',
    ]);
    expect(shown('', 'name')).toEqual([
      'Pinned',
      'Alpha 9',
      'alpha 10',
      'Beta',
    ]);
  });

  it.each(['recent', 'name'] as const)(
    'puts a pinned project of any place above every other, by %s',
    (order) => {
      const mixed = [
        folderEntry('Zulu', { lastOpened: ago(hour) }),
        browserEntry('Alpha', { lastOpened: ago(9 * day), pinned: true }),
        browserEntry('Bravo', { lastOpened: ago(2 * hour) }),
      ].map((entry) => ({ key: entry.name, ref: entry.ref, entry }));
      const groups = arrangeProjects(mixed, '', order);
      expect(groups.map(({ title, rows: all }) => [title, names(all)])).toEqual(
        [
          ['Pinned', ['Alpha']],
          ['Folders', ['Zulu']],
          ['In this browser', ['Bravo']],
        ],
      );
    },
  );

  it('finds a name, a remote or a folder in any case, but no credential', () => {
    expect(shown('ALPHA', 'name')).toEqual(['Alpha 9', 'alpha 10']);
    expect(shown('example.com', 'name')).toEqual(['alpha 10']);
    expect(shown('hidden', 'name')).toEqual([]);
    expect(shown('nothing here', 'name')).toEqual([]);
  });

  it('keeps a tutorial that was never opened below the projects of the author', () => {
    const entry = {
      ...browserEntry('A tutorial'),
      tutorial: true,
    };
    const groups = arrangeProjects(
      [{ key: 'tutorial', entry }, ...rows],
      '',
      'name',
    );
    expect(groups.map(({ id }) => id)).toEqual(['pinned', 'folders', 'sample']);
  });
});

describe('opening', () => {
  it('opens a project once however often it is chosen', async () => {
    const host = createFixtureHost({ recent: [folderEntry('Networks')] });
    const { result, row, onOpened } = await renderProjects(host);
    act(() => {
      result.current.open(row('Networks'));
      result.current.open(row('Networks'));
    });
    expect(result.current.openingKey).toBe(row('Networks').key);
    await waitFor(() => expect(onOpened).toHaveBeenCalledTimes(1));
    expect(host.calls).toEqual(['open folder:Networks']);
    expect(result.current.openingKey).toBeUndefined();
  });

  it('lets a newer choice win and ignores the late answer of the older one', async () => {
    const { host, releases } = heldOpens({
      recent: [folderEntry('Slow'), folderEntry('Fast')],
    });
    const { result, row, onOpened } = await renderProjects(host);
    act(() => result.current.open(row('Slow')));
    act(() => result.current.open(row('Fast')));
    expect(host.calls).toEqual([`cancel ${releases[0].requestId}`]);

    await act(async () =>
      releases[0].release({
        requestId: releases[0].requestId,
        projectId: 'Slow',
        kind: 'failed',
        error: { reason: 'stalled' },
        cleanedUp: true,
      }),
    );
    expect(result.current.failure).toBeUndefined();
    expect(result.current.errors[row('Slow').key]).toBeUndefined();
    expect(result.current.openingKey).toBe(row('Fast').key);

    await act(async () =>
      releases[1].release(done(releases[1].requestId, 'Fast')),
    );
    expect(onOpened).toHaveBeenCalledTimes(1);
    expect(onOpened).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Fast' }),
    );
  });

  it('ignores an older choice that rejects after a newer one', async () => {
    const host = createFixtureHost({
      recent: [folderEntry('Slow'), folderEntry('Fast')],
    });
    const rejects: (() => void)[] = [];
    host.open = () =>
      new Promise((_resolve, reject) => {
        rejects.push(() => reject(new Error('The bridge is gone')));
      });
    const { result, row } = await renderProjects(host);
    act(() => result.current.open(row('Slow')));
    act(() => result.current.open(row('Fast')));
    await act(async () => rejects[0]());
    expect(result.current.openingKey).toBe(row('Fast').key);
    expect(result.current.failure).toBeUndefined();
    expect(result.current.errors[row('Slow').key]).toBeUndefined();
  });

  it('reports what a superseded open had written, on its own row', async () => {
    const { host, releases } = heldOpens({
      recent: [folderEntry('Slow'), folderEntry('Fast')],
    });
    const { result, row } = await renderProjects(host);
    act(() => result.current.open(row('Slow')));
    act(() => result.current.open(row('Fast')));
    const created = {
      name: 'Slow',
      destination: { kind: 'folder', folderName: 'Slow' } as const,
      parts: ['a Git copy'],
    };
    await act(async () =>
      releases[0].release({
        requestId: releases[0].requestId,
        projectId: 'Slow',
        kind: 'superseded',
        created,
      }),
    );
    expect(result.current.written[row('Slow').key]).toEqual(created);
    expect(result.current.openingKey).toBe(row('Fast').key);
  });

  it.each([
    [false, true],
    ['unknown', true],
    [true, false],
  ] as const)(
    'reports what a failed open left behind when cleanedUp is %p',
    async (cleanedUp, reported) => {
      const created = {
        name: 'Networks',
        destination: { kind: 'folder', folderName: 'Networks' } as const,
        parts: ['a Git copy'],
      };
      const host = createFixtureHost({
        recent: [folderEntry('Networks')],
        onOpen: {
          Networks: {
            kind: 'failed',
            error: { reason: 'stalled' },
            created,
            cleanedUp,
          },
        },
      });
      const { result, row } = await renderProjects(host);
      act(() => result.current.open(row('Networks')));
      await waitFor(() => expect(result.current.failure).toBeDefined());
      expect(result.current.written[row('Networks').key]).toEqual(
        reported ? created : undefined,
      );
    },
  );

  it('reports what an open had written after another action ended it', async () => {
    const { host, releases } = heldOpens({ recent: [folderEntry('Networks')] });
    const { result, row, onOpened } = await renderProjects(host);
    act(() => result.current.open(row('Networks')));
    act(() => result.current.stop());
    expect(host.calls).toEqual([`cancel ${releases[0].requestId}`]);
    expect(result.current.openingKey).toBeUndefined();
    const created = {
      name: 'Networks',
      destination: { kind: 'folder', folderName: 'Networks' } as const,
      parts: ['a Git copy'],
    };
    await act(async () =>
      releases[0].release({
        requestId: releases[0].requestId,
        projectId: 'Networks',
        kind: 'superseded',
        created,
      }),
    );
    expect(result.current.written[row('Networks').key]).toEqual(created);
    expect(onOpened).not.toHaveBeenCalled();
  });

  it('ends the request on unmount and ignores its late answer', async () => {
    const { host, releases } = heldOpens({ recent: [folderEntry('Networks')] });
    const { result, row, onOpened, unmount } = await renderProjects(host);
    act(() => result.current.open(row('Networks')));
    unmount();
    expect(host.calls).toEqual([`cancel ${releases[0].requestId}`]);
    await act(async () =>
      releases[0].release(done(releases[0].requestId, 'Networks')),
    );
    expect(onOpened).not.toHaveBeenCalled();
  });

  it('keeps a row that failed, with the reason the open found', async () => {
    const host = createFixtureHost({
      recent: [folderEntry('Networks')],
      onOpen: { Networks: { kind: 'failed', error: { reason: 'not-found' } } },
    });
    const { result, row } = await renderProjects(host);
    act(() => result.current.open(row('Networks')));
    await waitFor(() =>
      expect(result.current.failure?.key).toBe(row('Networks').key),
    );
    expect(row('Networks').entry.access).toBe('not-found');
  });

  it.each([
    [
      'rejects',
      () => Promise.reject(new Error('https://ann:hidden@git.example.com')),
    ],
    [
      'throws',
      () => {
        throw new Error('https://ann:hidden@git.example.com');
      },
    ],
  ])('keeps the words of a host that %s to itself', async (_how, open) => {
    const host = createFixtureHost({ recent: [folderEntry('Networks')] });
    host.open = open;
    const { result, row } = await renderProjects(host);
    act(() => result.current.open(row('Networks')));
    await waitFor(() =>
      expect(result.current.errors[row('Networks').key]).toEqual({
        reason: 'other',
      }),
    );
    expect(result.current.openingKey).toBeUndefined();
  });

  it('says nothing after a dismissed picker', async () => {
    const host = createFixtureHost({
      onOpen: { 'pick-folder': { kind: 'cancelled' } },
    });
    const { result } = await renderProjects(host);
    act(() => result.current.pickFolder());
    expect(result.current.openingKey).toBe(pickFolderKey);
    await waitFor(() => expect(result.current.openingKey).toBeUndefined());
    expect(result.current.errors[pickFolderKey]).toBeUndefined();
    expect(result.current.failure).toBeUndefined();
  });

  it('keeps what the row knew when a replacement folder cannot be used', async () => {
    const host = createFixtureHost({
      desktop: [],
      recent: [desktopEntry('Moved', { access: 'not-found' })],
      onOpen: { Moved: { kind: 'failed', error: { reason: 'denied' } } },
    });
    const { result, row } = await renderProjects(host, 'desktop');
    act(() => result.current.locate(row('Moved')));
    await waitFor(() => expect(result.current.failure?.action).toBe('locate'));
    expect(row('Moved').entry.access).toBe('not-found');
    expect(result.current.errors[row('Moved').key]).toBeUndefined();
    expect(result.current.locateErrors[row('Moved').key]).toEqual({
      reason: 'denied',
    });

    act(() => result.current.locate(row('Moved')));
    expect(result.current.locateErrors[row('Moved').key]).toBeUndefined();
  });

  it('keeps the reason of a failed open while the folder is located', async () => {
    const host = createFixtureHost({
      recent: [folderEntry('Networks')],
      onOpen: {
        Networks: { kind: 'failed', error: { reason: 'not-found' } },
      },
    });
    const { result, row } = await renderProjects(host);
    act(() => result.current.open(row('Networks')));
    await waitFor(() => expect(row('Networks').entry.access).toBe('not-found'));
    host.locate = () => new Promise(() => undefined);
    act(() => result.current.locate(row('Networks')));
    expect(row('Networks').entry.access).toBe('not-found');
  });

  it('lets nothing replace the tutorial while it is created', async () => {
    const host = createFixtureHost({
      recent: [folderEntry('Networks')],
      onOpen: { tutorial: { kind: 'hang' } },
    });
    const { result, row } = await renderProjects(host);
    act(() => result.current.open(row(tutorialName)));
    expect(result.current.creatingTutorial).toBe(true);
    act(() => result.current.open(row('Networks')));
    expect(host.calls).toEqual(['open tutorial']);
  });
});

describe('questions', () => {
  const asking: FixtureOptions = {
    recent: [folderEntry('Networks'), folderEntry('Other')],
    onOpen: {
      Networks: {
        kind: 'ask',
        prompt: { kind: 'compatibility', environment: 'browser' },
      },
    },
  };

  it('waits for the answer, takes it once and then opens', async () => {
    const host = createFixtureHost(asking);
    const { result, row, onOpened } = await renderProjects(host);
    act(() => result.current.open(row('Networks')));
    await waitFor(() =>
      expect(result.current.prompt?.kind).toBe('compatibility'),
    );
    expect(onOpened).not.toHaveBeenCalled();
    act(() => {
      result.current.answer({ choice: 'copy' });
      result.current.answer({ choice: 'copy' });
    });
    await waitFor(() => expect(onOpened).toHaveBeenCalledTimes(1));
    expect(host.calls).toEqual(['open folder:Networks', 'answer copy']);
  });

  it('drops the question of an open that a newer choice replaced', async () => {
    const host = createFixtureHost({
      ...asking,
      onOpen: { ...asking.onOpen, Other: { kind: 'hang' } },
    });
    const { result, row } = await renderProjects(host);
    act(() => result.current.open(row('Networks')));
    await waitFor(() => expect(result.current.prompt).toBeDefined());
    act(() => result.current.open(row('Other')));
    expect(result.current.prompt).toBeUndefined();
    act(() => result.current.answer({ choice: 'copy' }));
    expect(host.calls).not.toContain('answer copy');
  });
});

describe('removing', () => {
  it('removes a shortcut once and keeps the others', async () => {
    const host = createFixtureHost({
      recent: [folderEntry('Networks'), folderEntry('Other')],
    });
    const { result, row } = await renderProjects(host);
    const onEnd = jest.fn();
    const networks = row('Networks');
    act(() => {
      result.current.forget(networks, onEnd);
      result.current.forget(networks, onEnd);
    });
    await waitFor(() => expect(onEnd).toHaveBeenCalledWith('done'));
    expect(host.calls).toEqual(['forget folder:Networks']);
    expect(names(result.current.rows)).toEqual(['Other', tutorialName]);
  });

  it('opens nothing that is being removed', async () => {
    const host = createFixtureHost({ recent: [folderEntry('Networks')] });
    host.forget = () => new Promise(() => undefined);
    const { result, row } = await renderProjects(host);
    act(() => result.current.forget(row('Networks'), jest.fn()));
    act(() => result.current.open(row('Networks')));
    act(() => result.current.locate(row('Networks')));
    expect(host.calls).toEqual([]);
    expect(result.current.openingKey).toBeUndefined();
  });

  it('keeps the row and its reason when the removal fails', async () => {
    const host = createFixtureHost({
      browser: [browserEntry('Damaged', { access: 'unreadable' })],
      onRemove: { Damaged: { reason: 'other', detail: 'the store is full' } },
    });
    const { result, row } = await renderProjects(host);
    const onEnd = jest.fn();
    act(() => result.current.removeClosed(row('Damaged'), 'Damaged', onEnd));
    await waitFor(() => expect(onEnd).toHaveBeenCalledWith('failed'));
    expect(result.current.removeErrors[row('Damaged').key]?.detail).toBe(
      'the store is full',
    );
  });

  it('keeps the words of a removal that rejects to itself', async () => {
    const host = createFixtureHost({ recent: [folderEntry('Networks')] });
    host.forget = () => Promise.reject(new Error('ann:hidden@git.example.com'));
    const { result, row } = await renderProjects(host);
    const onEnd = jest.fn();
    act(() => result.current.forget(row('Networks'), onEnd));
    await waitFor(() => expect(onEnd).toHaveBeenCalledWith('failed'));
    expect(result.current.removeErrors[row('Networks').key]).toEqual({
      reason: 'other',
    });
  });

  it('tells nobody about a removal that ends after unmount', async () => {
    const host = createFixtureHost({
      recent: [folderEntry('Networks')],
      delay: 5,
    });
    const { result, row, unmount } = await renderProjects(host);
    const onEnd = jest.fn();
    act(() => result.current.forget(row('Networks'), onEnd));
    unmount();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(host.calls).toEqual(['forget folder:Networks']);
    expect(onEnd).not.toHaveBeenCalled();
  });
});
