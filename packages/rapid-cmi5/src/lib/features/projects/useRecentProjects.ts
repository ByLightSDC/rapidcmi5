import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  Answer,
  CreatedParts,
  HostError,
  HostRequest,
  Outcome,
  ProjectHost,
  ProjectInfo,
  ProjectRef,
  Prompt,
  RecentEntry,
  StorageHealth,
} from './projectHost';
import { folderOf, ProjectFacts, remoteText } from './projectLocation';

export type ProjectOrder = 'recent' | 'name';
export type ProjectSource = 'recent' | 'browser' | 'desktop';

export const tutorialName = 'RapidCMI5 tutorial';
export const pickFolderKey = 'pick-folder';
const tutorialKey = 'tutorial';

export interface ProjectRow {
  key: string;
  /** Without a reference the row is the tutorial, which does not exist yet. */
  ref?: ProjectRef;
  entry: ProjectFacts;
  /** Only a shortcut lists this desktop project, so removing the shortcut takes it off the list. */
  onlyShortcut?: boolean;
}

/** Gives the project with its reference. The tutorial that does not exist yet has none. */
export function listedEntry({
  ref,
  entry,
}: ProjectRow): RecentEntry | undefined {
  return ref && { ...entry, ref };
}

export interface ProjectGroup {
  id: 'pinned' | 'folders' | 'browser' | 'desktop' | 'sample';
  title: string;
  rows: ProjectRow[];
}

type Lists =
  | { status: 'loading' }
  | {
      status: 'ready';
      entries: RecentEntry[];
      /** The desktop projects that the RapidCMI5 folder did not list. */
      onlyShortcuts: RecentEntry[];
      failed: ProjectSource[];
    };

interface Pending extends HostRequest {
  key: string;
  action: 'open' | 'locate';
}

/**
 * A host reports what went wrong in its outcome. The words of an exception are
 * not written for the author and may hold an address with a password.
 */
const unexpected: HostError = { reason: 'other' };

let requestCount = 0;

function nextRequest(): HostRequest {
  requestCount += 1;
  return { requestId: `projects-${requestCount}` };
}

function rowKey(entry: RecentEntry): string {
  return entry.ref.kind === 'browser'
    ? `browser:${entry.ref.projectId}`
    : `shortcut:${entry.ref.id}`;
}

/**
 * The desktop list comes from the RapidCMI5 folder. The shortcuts add when a
 * project was last opened, and the projects whose folder is gone.
 */
function mergeDesktop(
  folders: RecentEntry[],
  shortcuts: RecentEntry[],
): { entries: RecentEntry[]; onlyShortcuts: RecentEntry[] } {
  const unlisted = new Map(
    shortcuts.map((entry) => [folderOf(entry.destination), entry]),
  );
  const listed = folders.map((entry) => {
    const folder = folderOf(entry.destination);
    const shortcut = unlisted.get(folder);
    unlisted.delete(folder);
    return shortcut
      ? {
          ...entry,
          lastOpened: entry.lastOpened ?? shortcut.lastOpened,
          addedAt: entry.addedAt ?? shortcut.addedAt,
          pinned: entry.pinned || shortcut.pinned,
        }
      : entry;
  });
  const onlyShortcuts = [...unlisted.values()];
  return { entries: [...listed, ...onlyShortcuts], onlyShortcuts };
}

function openedTime({ lastOpened, createdAt, addedAt }: ProjectFacts): number {
  const time = new Date(lastOpened ?? createdAt ?? addedAt ?? '').getTime();
  return Number.isNaN(time) ? 0 : time;
}

/**
 * Filters and orders the rows and puts them under the headings of the screen.
 * Pinned projects of every place come first, under a heading of their own.
 */
export function arrangeProjects(
  rows: ProjectRow[],
  query: string,
  order: ProjectOrder,
): ProjectGroup[] {
  const words = query.toLowerCase().trim().split(/\s+/);
  const matching = rows.filter(({ entry }) => {
    const text = [
      entry.name,
      remoteText(entry.remoteUrl),
      folderOf(entry.destination),
    ]
      .join(' ')
      .toLowerCase();
    return words.every((word) => text.includes(word));
  });
  matching.sort(
    ({ entry: a }, { entry: b }) =>
      (order === 'recent' ? openedTime(b) - openedTime(a) : 0) ||
      a.name.localeCompare(b.name, undefined, { numeric: true }),
  );
  const others = matching.filter(({ entry }) => !entry.pinned);
  const listed = (kind: RecentEntry['destination']['kind']) =>
    others.filter(({ ref, entry }) => ref && entry.destination.kind === kind);
  const groups: ProjectGroup[] = [
    {
      id: 'pinned',
      title: 'Pinned',
      rows: matching.filter(({ entry }) => entry.pinned),
    },
    { id: 'folders', title: 'Folders', rows: listed('folder') },
    { id: 'browser', title: 'In this browser', rows: listed('browser') },
    { id: 'desktop', title: 'Projects', rows: listed('desktop') },
    {
      id: 'sample',
      title: 'Sample project',
      rows: others.filter(({ ref }) => !ref),
    },
  ];
  return groups.filter(({ rows: shown }) => shown.length > 0);
}

/**
 * Holds what the Recent projects screen shows: the lists, the one project that
 * is opening, and what each row has to say. A newer choice replaces the one that
 * is opening, and an answer to an older choice or after unmount changes nothing
 * except a report of what it had written. A host whose calls cannot be stopped
 * refuses the newer choice instead.
 * @param host Keep the same object between renders, because a new one reads the lists again.
 */
export function useRecentProjects({
  host,
  environment,
  onOpened,
  offerTutorial = true,
  whileOpening = 'replace',
}: {
  host: ProjectHost;
  environment: 'browser' | 'desktop';
  offerTutorial?: boolean;
  whileOpening?: 'replace' | 'refuse';
  onOpened: (project: ProjectInfo) => void;
}) {
  const [lists, setLists] = useState<Lists>({ status: 'loading' });
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set());
  const [pending, setPending] = useState<Pending>();
  const [refused, setRefused] = useState<Pick<Pending, 'key'>>();
  const [prompt, setPrompt] = useState<Prompt>();
  const [removing, setRemoving] = useState<ReadonlySet<string>>(new Set());
  const [errors, setErrors] = useState<Record<string, HostError | undefined>>(
    {},
  );
  // A folder that could not replace a missing one says nothing about the project,
  // so its error does not change what the row knows.
  const [locateErrors, setLocateErrors] = useState<
    Record<string, HostError | undefined>
  >({});
  const [removeErrors, setRemoveErrors] = useState<
    Record<string, HostError | undefined>
  >({});
  const [written, setWritten] = useState<
    Record<string, CreatedParts | undefined>
  >({});
  const [failure, setFailure] = useState<Pending>();
  const [health, setHealth] = useState<StorageHealth | 'unknown'>();

  const mounted = useRef(false);
  const current = useRef<Pending>();
  const question = useRef<(answer: Answer) => Promise<Outcome<ProjectInfo>>>();
  const latestLoad = useRef(0);
  const beingRemoved = useRef(new Set<string>());
  const latestOnOpened = useRef(onOpened);
  useEffect(() => {
    latestOnOpened.current = onOpened;
  }, [onOpened]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (current.current) host.cancel(current.current.requestId);
      current.current = undefined;
      question.current = undefined;
    };
  }, [host]);

  const load = useCallback(async () => {
    latestLoad.current += 1;
    const thisLoad = latestLoad.current;
    setLists({ status: 'loading' });
    const second: ProjectSource =
      environment === 'browser' ? 'browser' : 'desktop';
    const [shortcuts, stored] = await Promise.allSettled([
      host.recent(),
      second === 'browser' ? host.browserProjects() : host.desktopProjects(),
    ]);
    if (!mounted.current || latestLoad.current !== thisLoad) return;
    const failed: ProjectSource[] = [];
    if (shortcuts.status === 'rejected') failed.push('recent');
    if (stored.status === 'rejected') failed.push(second);
    const recent = shortcuts.status === 'fulfilled' ? shortcuts.value : [];
    let entries: RecentEntry[] = [];
    let onlyShortcuts: RecentEntry[] = [];
    if (second === 'browser') {
      entries =
        stored.status === 'fulfilled' ? recent.concat(stored.value) : recent;
    } else if (stored.status === 'fulfilled') {
      // While the RapidCMI5 folder cannot be read, no project in it is called missing.
      ({ entries, onlyShortcuts } = mergeDesktop(stored.value, recent));
    }
    setLists({ status: 'ready', failed, entries, onlyShortcuts });
  }, [environment, host]);

  const reload = useCallback(() => {
    // The lists settle into their own error state, so this only catches a defect.
    load().catch((error: unknown) => {
      if (!mounted.current) return;
      console.error('Could not list the projects', error);
      setLists({
        status: 'ready',
        entries: [],
        onlyShortcuts: [],
        failed: ['recent'],
      });
    });
  }, [load]);
  useEffect(reload, [reload]);

  const rows = useMemo<ProjectRow[]>(() => {
    if (lists.status === 'loading') return [];
    const listed = lists.entries
      .map((entry) => ({
        key: rowKey(entry),
        ref: entry.ref,
        entry,
        onlyShortcut: lists.onlyShortcuts.includes(entry),
      }))
      .filter(({ key }) => !removed.has(key))
      .map((row) => {
        const error = errors[row.key];
        // A failed open knows more than the list did when it was read.
        return error && error.reason !== 'other'
          ? {
              ...row,
              entry: {
                ...row.entry,
                access: error.reason,
                accessDetail: error.detail,
              },
            }
          : row;
      });
    // A list that could not be read may hold the tutorial, so it is not offered as new.
    if (
      !offerTutorial ||
      lists.failed.some((source) => source !== 'recent') ||
      listed.some(({ entry }) => entry.tutorial)
    ) {
      return listed;
    }
    return [
      ...listed,
      {
        key: tutorialKey,
        entry: {
          name: tutorialName,
          destination:
            environment === 'browser'
              ? { kind: 'browser' }
              : { kind: 'desktop', folderName: tutorialName, fullPath: '' },
          pinned: false,
          access: 'ready',
          tutorial: true,
        },
      },
    ];
  }, [environment, errors, lists, offerTutorial, removed]);

  const hasBrowserProject = rows.some(({ ref }) => ref?.kind === 'browser');
  useEffect(() => {
    if (!hasBrowserProject) return undefined;
    let wanted = true;
    host.storageHealth().then(
      (value) => {
        if (wanted) setHealth(value);
      },
      () => {
        if (wanted) setHealth('unknown');
      },
    );
    return () => {
      wanted = false;
    };
  }, [hasBrowserProject, host]);

  const fail = useCallback((request: Pending, error: HostError) => {
    if (current.current?.requestId !== request.requestId) return;
    current.current = undefined;
    setPending(undefined);
    const setError = request.action === 'open' ? setErrors : setLocateErrors;
    setError((all) => ({ ...all, [request.key]: error }));
    setFailure(request);
  }, []);

  const settle = useCallback(
    (request: Pending, outcome: Outcome<ProjectInfo>) => {
      if (
        'created' in outcome &&
        outcome.created &&
        outcome.cleanedUp !== true
      ) {
        const { created } = outcome;
        setWritten((all) => ({ ...all, [request.key]: created }));
      }
      if (current.current?.requestId !== request.requestId) return;
      if (outcome.kind === 'needs-answer') {
        question.current = outcome.answer;
        setPrompt(outcome.prompt);
        return;
      }
      if (outcome.kind === 'failed') {
        fail(request, outcome.error);
        return;
      }
      if (outcome.kind === 'kept-current') {
        fail(request, {
          reason: 'other',
          detail: `${outcome.pending.projectName} has changes that couldn't be saved yet`,
        });
        return;
      }
      current.current = undefined;
      setPending(undefined);
      if (outcome.kind === 'done') latestOnOpened.current(outcome.value);
    },
    [fail],
  );

  const follow = useCallback(
    (request: Pending, answer: Promise<Outcome<ProjectInfo>>) => {
      answer.then(
        (outcome) => settle(request, outcome),
        () => fail(request, unexpected),
      );
    },
    [fail, settle],
  );

  /** Ends the project that is opening, because the author chose something else. */
  const stop = useCallback(() => {
    const running = current.current;
    if (!running || running.key === tutorialKey) return;
    host.cancel(running.requestId);
    current.current = undefined;
    question.current = undefined;
    setPrompt(undefined);
    setPending(undefined);
  }, [host]);

  const start = useCallback(
    (
      { key, action }: Pick<Pending, 'key' | 'action'>,
      call: (request: HostRequest) => Promise<Outcome<ProjectInfo>>,
    ) => {
      const running = current.current;
      // The same choice runs once, nothing replaces the tutorial while it is written,
      // and a project that is being removed is not opened.
      if (
        running?.key === key ||
        running?.key === tutorialKey ||
        beingRemoved.current.has(key)
      ) {
        return;
      }
      if (running && whileOpening === 'refuse') {
        setRefused({ key });
        return;
      }
      stop();
      setRefused(undefined);
      const request = { ...nextRequest(), key, action };
      current.current = request;
      setPending(request);
      if (action === 'open') {
        setErrors((all) => ({ ...all, [key]: undefined }));
      }
      setLocateErrors((all) => ({ ...all, [key]: undefined }));
      setRemoveErrors((all) => ({ ...all, [key]: undefined }));
      setWritten((all) => ({ ...all, [key]: undefined }));
      follow(
        request,
        // A host that throws at once ends like one that rejects.
        (async () => call({ requestId: request.requestId }))(),
      );
    },
    [follow, stop, whileOpening],
  );

  const open = useCallback(
    ({ key, ref }: ProjectRow) => {
      start({ key, action: 'open' }, (request) =>
        host.open(ref ?? { kind: 'tutorial' }, request),
      );
    },
    [host, start],
  );

  const pickFolder = useCallback(() => {
    start({ key: pickFolderKey, action: 'open' }, (request) =>
      host.open({ kind: 'pick-folder' }, request),
    );
  }, [host, start]);

  const locate = useCallback(
    ({ key, ref }: ProjectRow) => {
      if (ref?.kind !== 'shortcut') return;
      start({ key, action: 'locate' }, (request) =>
        host.locate(ref.id, request),
      );
    },
    [host, start],
  );

  const answer = useCallback(
    (given: Answer) => {
      const reply = question.current;
      const request = current.current;
      if (!reply || !request) return;
      question.current = undefined;
      setPrompt(undefined);
      follow(request, reply(given));
    },
    [follow],
  );

  /** Runs one removal per row. The caller hears how it ended while the screen is open. */
  const remove = useCallback(
    (
      { key }: ProjectRow,
      call: (request: HostRequest) => Promise<Outcome<void>>,
      onEnd: (kind: Outcome<void>['kind']) => void,
    ) => {
      if (beingRemoved.current.has(key) || current.current?.key === key) return;
      beingRemoved.current.add(key);
      setRemoving(new Set(beingRemoved.current));
      setRemoveErrors((all) => ({ ...all, [key]: undefined }));
      const finish = (kind: Outcome<void>['kind'], error?: HostError) => {
        beingRemoved.current.delete(key);
        if (!mounted.current) return;
        setRemoving(new Set(beingRemoved.current));
        setRemoveErrors((all) => ({ ...all, [key]: error }));
        if (kind === 'done') setRemoved((all) => new Set(all).add(key));
        onEnd(kind);
      };
      (async () => call(nextRequest()))().then(
        (outcome) =>
          finish(
            outcome.kind,
            outcome.kind === 'failed' ? outcome.error : undefined,
          ),
        () => finish('failed', unexpected),
      );
    },
    [],
  );

  const forget = useCallback(
    (row: ProjectRow, onEnd: (kind: Outcome<void>['kind']) => void) => {
      const { ref } = row;
      if (ref?.kind !== 'shortcut') return;
      remove(row, (request) => host.forget(ref.id, request), onEnd);
    },
    [host, remove],
  );

  const removeClosed = useCallback(
    (
      row: ProjectRow,
      confirmName: string,
      onEnd: (kind: Outcome<void>['kind']) => void,
    ) => {
      const { ref } = row;
      const { removeClosed: call } = host;
      if (ref?.kind !== 'browser' || !call) return;
      remove(row, (request) => call(ref, confirmName, request), onEnd);
    },
    [host, remove],
  );

  return {
    status: lists.status,
    failedSources: lists.status === 'ready' ? lists.failed : [],
    rows,
    openingKey: pending?.key,
    /** The choice that was refused, for as long as another project is opening. */
    refused: pending && refused,
    creatingTutorial: pending?.key === tutorialKey,
    prompt,
    removing,
    errors,
    locateErrors,
    removeErrors,
    written,
    /** The newest request that failed, so the screen can move focus to its message once. */
    failure,
    health: hasBrowserProject ? health : undefined,
    reload,
    open,
    pickFolder,
    stop,
    locate,
    answer,
    forget,
    removeClosed,
  };
}
