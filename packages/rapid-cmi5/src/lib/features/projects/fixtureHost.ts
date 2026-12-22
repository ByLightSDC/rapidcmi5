import type {
  Access,
  CreatedParts,
  Destination,
  HostError,
  HostRequest,
  OpenTarget,
  Outcome,
  ProjectHost,
  ProjectInfo,
  ProjectRef,
  Prompt,
  RecentEntry,
  StorageHealth,
} from './projectHost';

const minute = 60_000;
export const hour = 60 * minute;
export const day = 24 * hour;

/** Gives a stored time that lies this many milliseconds in the past. */
export function ago(milliseconds: number): string {
  return new Date(Date.now() - milliseconds).toISOString();
}

type EntryFields = Partial<
  Omit<RecentEntry, 'ref' | 'name' | 'destination' | 'access'>
> & { access?: Access };

export function folderEntry(name: string, fields: EntryFields = {}) {
  return entryOf(name, { kind: 'folder', folderName: name }, fields);
}

export function browserEntry(name: string, fields: EntryFields = {}) {
  return entryOf(name, { kind: 'browser' }, fields);
}

export function desktopEntry(name: string, fields: EntryFields = {}) {
  return entryOf(
    name,
    {
      kind: 'desktop',
      folderName: name,
      fullPath: `/home/author/RapidCMI5/localFileSystem/${name}`,
    },
    fields,
  );
}

let entryCount = 0;

function entryOf(
  name: string,
  destination: Destination,
  fields: EntryFields,
): RecentEntry {
  entryCount += 1;
  const id = `project-${entryCount}`;
  return {
    ref:
      destination.kind === 'browser'
        ? { kind: 'browser', projectId: id }
        : { kind: 'shortcut', id },
    name,
    destination,
    pinned: false,
    access: 'ready',
    ...fields,
  };
}

/** What the fixture does when a project is opened or located. */
export type OpenStep =
  | { kind: 'done' }
  | { kind: 'cancelled'; created?: CreatedParts }
  | { kind: 'superseded'; created?: CreatedParts }
  | { kind: 'kept-current'; projectName: string }
  | { kind: 'failed'; error: HostError; created?: CreatedParts }
  | { kind: 'ask'; prompt: Prompt; then?: OpenStep }
  /** Never answers, like a drive that hangs. */
  | { kind: 'hang' };

export interface FixtureOptions {
  recent?: RecentEntry[];
  browser?: RecentEntry[];
  desktop?: RecentEntry[];
  /** The lists that cannot be read. A list that hangs keeps the screen loading. */
  listProblems?: Partial<
    Record<'recent' | 'browser' | 'desktop', 'fails' | 'hangs'>
  >;
  health?: StorageHealth | 'fails';
  /** What happens on open and locate, by project name, "pick-folder" or "tutorial". */
  onOpen?: Record<string, OpenStep>;
  /** Leaves out the removal of browser projects, as a host does that cannot do it yet. */
  withoutRemoveClosed?: boolean;
  /** What happens on a removal, by project name. Without an entry it works. */
  onRemove?: Record<string, HostError>;
  /** How long each call takes. */
  delay?: number;
}

export interface FixtureHost extends ProjectHost {
  /** Every call that would change something, in order, such as "open Networks". */
  calls: string[];
}

const never = <T>() => new Promise<T>(() => undefined);

/**
 * A host without storage for the stories and specs of the project screens. It
 * holds its projects in memory and follows the steps it was given.
 */
export function createFixtureHost({
  recent = [],
  browser = [],
  desktop = [],
  listProblems = {},
  health = { persisted: true, level: 'ok' },
  onOpen = {},
  onRemove = {},
  withoutRemoveClosed = false,
  delay = 0,
}: FixtureOptions = {}): FixtureHost {
  const lists = { recent, browser, desktop };
  const calls: string[] = [];
  const wait = () => new Promise<void>((done) => setTimeout(done, delay));

  const find = (ref: ProjectRef) =>
    [...lists.recent, ...lists.browser, ...lists.desktop].find((entry) =>
      ref.kind === 'browser'
        ? entry.ref.kind === 'browser' && entry.ref.projectId === ref.projectId
        : entry.ref.kind === 'shortcut' && entry.ref.id === ref.id,
    );

  const read = async (name: keyof typeof lists) => {
    if (listProblems[name] === 'hangs') return never<RecentEntry[]>();
    await wait();
    if (listProblems[name] === 'fails') throw new Error('The list is locked');
    return lists[name];
  };

  const run = async (
    step: OpenStep,
    project: ProjectInfo,
    request: HostRequest,
  ): Promise<Outcome<ProjectInfo>> => {
    await wait();
    const { requestId } = request;
    switch (step.kind) {
      case 'done':
        return { requestId, kind: 'done', value: project };
      case 'hang':
        return never();
      case 'kept-current':
        return {
          requestId,
          kind: 'kept-current',
          pending: { projectName: step.projectName },
        };
      case 'ask':
        return {
          requestId,
          kind: 'needs-answer',
          prompt: step.prompt,
          answer: (answer) => {
            calls.push(
              `answer ${answer === 'cancel' ? answer : answer.choice}`,
            );
            return run(
              answer === 'cancel'
                ? { kind: 'cancelled' }
                : (step.then ?? { kind: 'done' }),
              project,
              request,
            );
          },
        };
      default:
        return { requestId, ...step };
    }
  };

  const openNamed = (
    verb: string,
    name: string,
    entry: RecentEntry | undefined,
    request: HostRequest,
  ) => {
    calls.push(`${verb} ${name}`);
    return run(
      onOpen[name] ?? { kind: 'done' },
      {
        projectId: name,
        name,
        destination: entry?.destination ?? { kind: 'folder', folderName: name },
      },
      request,
    );
  };

  const removeNamed = async (
    verb: string,
    ref: ProjectRef,
    { requestId }: HostRequest,
  ): Promise<Outcome<void>> => {
    const name = find(ref)?.name ?? 'unknown';
    calls.push(`${verb} ${name}`);
    await wait();
    const error = onRemove[name];
    return error
      ? { requestId, kind: 'failed', error }
      : { requestId, kind: 'done', value: undefined };
  };

  return {
    calls,
    recent: () => read('recent'),
    browserProjects: () => read('browser'),
    desktopProjects: () => read('desktop'),
    storageHealth: async () => {
      await wait();
      if (health === 'fails') throw new Error('No estimate');
      return health;
    },
    open: (target: OpenTarget, request) => {
      if (target.kind === 'pick-folder' || target.kind === 'tutorial') {
        return openNamed('open', target.kind, undefined, request);
      }
      const entry = find(target);
      return openNamed('open', entry?.name ?? 'unknown', entry, request);
    },
    locate: (id, request) => {
      const entry = find({ kind: 'shortcut', id });
      return openNamed('locate', entry?.name ?? 'unknown', entry, request);
    },
    forget: (id, request) =>
      removeNamed('forget', { kind: 'shortcut', id }, request),
    removeClosed: withoutRemoveClosed
      ? undefined
      : (ref, confirmName, request) =>
          removeNamed(`remove as ${confirmName}:`, ref, request),
    cancel: (requestId) => {
      calls.push(`cancel ${requestId}`);
    },
  };
}
