import type {
  Access,
  CleanedUp,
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
> & {
  access?: Access;
  /** Tells two projects of the same kind and name apart. */
  id?: string;
};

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

function entryOf(
  name: string,
  destination: Destination,
  { id = `${destination.kind}:${name}`, ...fields }: EntryFields,
): RecentEntry {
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
  | { kind: 'cancelled'; created?: CreatedParts; cleanedUp?: CleanedUp }
  | { kind: 'superseded'; created?: CreatedParts; cleanedUp?: CleanedUp }
  | { kind: 'kept-current'; projectName: string }
  | {
      kind: 'failed';
      error: HostError;
      created?: CreatedParts;
      /** Without it the parts are reported as left behind. */
      cleanedUp?: CleanedUp;
    }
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
  /** Every call that would change something, in order, with the id of the project, such as "open folder:Networks". */
  calls: string[];
}

function idOf(ref: ProjectRef): string {
  return ref.kind === 'browser' ? ref.projectId : ref.id;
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
    [...lists.recent, ...lists.browser, ...lists.desktop].find(
      (entry) => entry.ref.kind === ref.kind && idOf(entry.ref) === idOf(ref),
    );

  const known = (ref: ProjectRef) => {
    const entry = find(ref);
    if (!entry) throw new Error(`The fixture holds no ${idOf(ref)}`);
    return entry;
  };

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
    const scope = { ...request, projectId: project.projectId };
    switch (step.kind) {
      case 'done':
        return { ...scope, kind: 'done', value: project };
      case 'hang':
        return never();
      case 'kept-current':
        return {
          ...scope,
          kind: 'kept-current',
          pending: { projectName: step.projectName },
        };
      case 'ask':
        return {
          ...scope,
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
      case 'failed':
        return { ...scope, cleanedUp: !step.created, ...step };
      default:
        return { ...scope, ...step };
    }
  };

  const openTarget = async (
    verb: string,
    target: OpenTarget,
    request: HostRequest,
  ) => {
    if (target.kind === 'pick-folder' || target.kind === 'tutorial') {
      const name = target.kind;
      calls.push(`${verb} ${name}`);
      return run(
        onOpen[name] ?? { kind: 'done' },
        {
          projectId: name,
          name,
          destination: { kind: 'folder', folderName: name },
        },
        request,
      );
    }
    const { name, destination } = known(target);
    const projectId = idOf(target);
    calls.push(`${verb} ${projectId}`);
    return run(
      onOpen[name] ?? { kind: 'done' },
      { projectId, name, destination },
      request,
    );
  };

  const remove = async (
    call: string,
    ref: ProjectRef,
    request: HostRequest,
  ): Promise<Outcome<void>> => {
    calls.push(call);
    await wait();
    const error = onRemove[known(ref).name];
    const scope = { ...request, projectId: idOf(ref) };
    return error
      ? { ...scope, kind: 'failed', error, cleanedUp: true }
      : { ...scope, kind: 'done', value: undefined };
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
    open: (target, request) => openTarget('open', target, request),
    locate: (id, request) =>
      openTarget('locate', { kind: 'shortcut', id }, request),
    forget: (id, request) =>
      remove(`forget ${id}`, { kind: 'shortcut', id }, request),
    removeClosed: withoutRemoveClosed
      ? undefined
      : (ref, confirmName, request) =>
          remove(`remove ${ref.projectId} as ${confirmName}`, ref, request),
    cancel: (requestId) => {
      calls.push(`cancel ${requestId}`);
    },
  };
}
