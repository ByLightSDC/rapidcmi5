/**
 * The values and actions that cross the boundary between the frontend, which
 * owns the host policy, and the editor, which owns the project. They are
 * defined here once, so that every screen of the shell reads the same shape.
 */
import type { ProductMode, ProductPreference } from '@rapid-cmi5/ui';

/** Which parts of the page around the editor the host wants to show. */
export interface HostChrome {
  headerVisible: boolean;
  breadcrumbsVisible: boolean;
}

export interface HostAppearance {
  /** What the author chose, or system while nothing was chosen. */
  preference: ProductPreference;
  /** The mode on screen now, after the device was asked. */
  resolvedMode: ProductMode;
  setPreference: (preference: ProductPreference) => void;
}

export type SettingsSection =
  | 'appearance'
  | 'integrations'
  | 'developer-tools'
  | 'editing-saving'
  | 'this-device'
  | 'more'
  | 'about';

export interface HostSettings {
  open: (section?: SettingsSection) => void;
}

/** Hiding the terminal keeps its session and output. */
export interface HostTerminal {
  available: boolean;
  open: boolean;
  toggle: () => void;
  hide: () => void;
}

export interface HostAi {
  /** The host can run AI Tools at all. */
  available: boolean;
  /** The author has AI Tools switched on. Developer tools does not change it. */
  enabled: boolean;
  open: boolean;
  thinking: boolean;
  toggle: () => void;
  hide: () => void;
}

/** The full path is shown on the desktop only, because a browser does not reveal it. */
export type ProjectDestination =
  | { kind: 'browser' }
  | { kind: 'folder'; folderName: string }
  | {
      kind: 'desktop';
      folderName: string;
      /** Empty while it is not known. */
      fullPath: string;
    };

/** The last copy of the project that was made outside the place it lives in. */
export interface LastBackup {
  /** An ISO date. */
  at: string;
  how: 'requested' | 'saved' | 'pushed';
}

/** What the host may display about the open project. It is not a way to reach it. */
export interface OpenProject {
  name: string;
  destination: ProjectDestination;
  chipText: string;
  sentence: string;
  saving: 'on-save' | 'automatic';
  /** Null when none was made yet, and absent while the project cannot be backed up. */
  lastBackup?: LastBackup | null;
  storageNote?: string;
}

/** A backup of one named project. Another project must never be backed up by it. */
export interface BackupAction {
  projectId: string;
  available: boolean;
  run: () => void;
}

export type CloseProjectResult =
  | { closed: true }
  | { closed: false; reason: string };

export type CloseRisk = { safe: true } | { safe: false; what: string };

/**
 * What the editor offers the frontend while a project is open. Actions kept after
 * that do nothing, and they report a risk because they cannot know there is none.
 */
export interface EditorActions {
  /** Null until the project can be backed up. */
  backupAction: BackupAction | null;
  /** Asks first, and keeps the project open with a reason when the author stays. */
  closeProject: () => Promise<CloseProjectResult>;
  /** Answers at once, because a closing page cannot wait. */
  closeRisk: () => CloseRisk;
}

/** What the frontend passes to the editor. */
export interface HostOptions {
  /** Shows Source Control and the terminal. They show unless the host passes false. */
  developerTools?: boolean;
  chrome: HostChrome;
  appearance: HostAppearance;
  settings: HostSettings;
  terminal: HostTerminal;
  ai: HostAi;
  /** Called with the open project, and with null when none is open. */
  onProjectChange: (project: OpenProject | null) => void;
  /** Hands the host the actions of the open project, and null when none is open. */
  onEditorActionsChange?: (actions: EditorActions | null) => void;
}
