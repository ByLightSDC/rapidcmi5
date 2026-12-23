/**
 * The calls a project screen makes to the program around it. The browser and
 * the desktop app each provide one host, and the screens never touch storage
 * themselves. A screen that needs another call adds it here.
 */

/** Where the files of a project live. */
export type Destination =
  | { kind: 'browser' }
  | { kind: 'folder'; folderName: string }
  | { kind: 'desktop'; folderName: string; fullPath: string };

/** Whether a listed project can be opened now, and if not, why. */
export type Access =
  | 'ready'
  | 'needs-permission'
  | 'denied'
  | 'unavailable'
  | 'stalled'
  // The folder or its drive is missing. A folder that may not be read is denied.
  | 'not-found'
  | 'unreadable'
  | 'incomplete'
  | 'open-elsewhere';

export interface HostRequest {
  requestId: string;
}

/** What every result says about the request and the project it belongs to. */
export interface Scoped extends HostRequest {
  projectId: string;
  revision?: number;
}

/** What a row opens. Browser projects have no shortcut, so they carry their own id. */
export type ProjectRef =
  | { kind: 'shortcut'; id: string }
  | { kind: 'browser'; projectId: string };

export type OpenTarget =
  | ProjectRef
  | { kind: 'pick-folder' }
  | { kind: 'tutorial' };

export interface LastBackup {
  at: string;
  how: 'requested' | 'saved' | 'pushed';
}

export interface RecentEntry {
  ref: ProjectRef;
  name: string;
  destination: Destination;
  lastOpened?: string;
  createdAt?: string;
  addedAt?: string;
  remoteUrl?: string;
  lastBackup?: LastBackup;
  pinned: boolean;
  access: Access;
  /** Why the project cannot be read, in the words of the host. */
  accessDetail?: string;
  /** What a project that was never finished holds. */
  created?: CreatedParts;
  /** True for the project that the tutorial created. */
  tutorial?: boolean;
}

export interface ProjectInfo {
  projectId: string;
  name: string;
  destination: Destination;
}

/** What a storage call had written before its request ended. */
export interface CreatedParts {
  name: string;
  destination: Destination;
  parts: string[];
}

export interface HostError {
  reason: Exclude<Access, 'ready' | 'needs-permission'> | 'other';
  detail?: string;
  /** The folder the author picked, when the error is about that folder. */
  folderName?: string;
}

/** A question the host asks while it opens a project. */
export type Prompt =
  | { kind: 'compatibility'; environment: 'browser' | 'desktop' }
  | { kind: 'permission'; folderName: string }
  | { kind: 'open-elsewhere'; holder: { host: string; lastSeen: string } }
  | { kind: 'confirm-project'; found: string; courses: string[] };

/** Every question of this screen is answered with a choice or a cancel. */
export type Answer = 'cancel' | { choice: string };

/** Whether the host removed what an unfinished call had written. */
export type CleanedUp = boolean | 'unknown';

export type Outcome<T> = Scoped &
  (
    | { kind: 'done'; value: T }
    | { kind: 'cancelled'; created?: CreatedParts; cleanedUp?: CleanedUp }
    | { kind: 'superseded'; created?: CreatedParts; cleanedUp?: CleanedUp }
    | {
        kind: 'needs-answer';
        prompt: Prompt;
        answer: (answer: Answer) => Promise<Outcome<T>>;
      }
    | { kind: 'kept-current'; pending: { projectName: string } }
    | {
        kind: 'failed';
        error: HostError;
        created?: CreatedParts;
        cleanedUp: CleanedUp;
      }
  );

export interface StorageHealth {
  persisted: boolean;
  /** The host warns when the browser storage is almost full. */
  level: 'ok' | 'warn';
}

export interface ProjectHost {
  /** Reads the shortcuts. No call that lists projects removes one. */
  recent(): Promise<RecentEntry[]>;
  browserProjects(): Promise<RecentEntry[]>;
  desktopProjects(): Promise<RecentEntry[]>;
  storageHealth(): Promise<StorageHealth>;
  open(target: OpenTarget, request: HostRequest): Promise<Outcome<ProjectInfo>>;
  /** Asks for the folder of a shortcut and opens it. */
  locate(id: string, request: HostRequest): Promise<Outcome<ProjectInfo>>;
  /** Removes a shortcut. The folder stays as it is. */
  forget(id: string, request: HostRequest): Promise<Outcome<void>>;
  /** Deletes a browser project that cannot be opened. A host without it offers no removal. */
  removeClosed?(
    ref: Extract<ProjectRef, { kind: 'browser' }>,
    confirmName: string,
    request: HostRequest,
  ): Promise<Outcome<void>>;
  /** Ends a request. A storage call that already runs is not stopped. */
  cancel(requestId: string): void;
}
