/**
 * The values and actions that cross the boundary between the frontend, which
 * owns the host policy, and the editor, which owns the project. They are
 * defined here once, so that every screen of the shell reads the same shape.
 */
import type { AssistantApi } from '@rapid-cmi5/cmi5-build-common';
import type { RapidCmi5Opts } from '../state/session/RapidCmi5OptsContext';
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

export type CourseSection =
  | 'course-details'
  | 'player-appearance'
  | 'lab-connections';

export interface CoursePanel {
  section: CourseSection;
  target: HTMLElement;
  close: () => void;
  edit?: (action: () => void) => void;
  pending: boolean;
}

export type ShowCoursePanel = (panel: CoursePanel | null) => void;

export type SettingsSection =
  | CourseSection
  | 'appearance'
  | 'integrations'
  | 'developer-tools'
  | 'editing-saving'
  | 'this-device'
  | 'more'
  | 'about';

/** Settings can return to Export or leave both windows for the course editor. */
export interface OpenExportForm {
  changed: boolean;
  close: () => void;
}

export interface HostSettings {
  /** A slide editor can supply course controls while it is mounted. */
  registerCoursePanel?: (show: ShowCoursePanel) => () => void;
  open: (section?: SettingsSection, fromExport?: OpenExportForm) => void;
}

/** Hiding the terminal keeps its session and output. */
export interface HostTerminal {
  available: boolean;
  open: boolean;
  toggle: () => void;
  hide: () => void;
}

export interface HostAi {
  /** The host can run AI Tools at all. They are among the developer tools. */
  available: boolean;
  /** The author has AI Tools switched on. */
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

/** An edit of the open slide that waits for the author, or that the author applied. */
export interface SuggestedEdit {
  kind: 'slide';
  id: string;
  /** It stays the same when the editor corrects the text, which gets another ID. */
  suggestion: string;
  slideTitle: string;
  /** Where its slide is in the open course. */
  place: { block: number; lesson: number; slide: number };
  /** Tells its slide apart from every other one, also in another course. */
  slideKey: string;
  before: string;
  /** The text that Apply puts in, as the editor writes it. */
  after: string;
  /**
   * Both texts in the spelling of the editor and without the ids that it gives
   * to pictures, so that they differ only in what was suggested.
   */
  compared: { before: string; after: string };
  /**
   * An edit is elsewhere while the author looks at something else. A stale one
   * was made for a text that the slide no longer has.
   */
  state: 'waiting' | 'elsewhere' | 'stale' | 'applied';
  /** What the author has to know about the last Apply or Take back. */
  problem?: string;
  /** Whether it took the place of an edit that still waited. */
  hasReplacedEarlier: boolean;
  /** An edit that takes the place of another one can be applied a moment later. */
  canApply: boolean;
  /** Whether the course was not saved since the edit was applied. */
  isUnsaved: boolean;
  /** Whether Take back can put the earlier text in. Any later edit ends it. */
  canUndo: boolean;
  /** Each action does nothing once another edit is shown. */
  apply: () => void;
  undo: () => void;
  /** Declines an edit that waits, and closes any other. */
  close: () => void;
}

/** What the frontend passes to the editor. */
export interface HostOptions extends Pick<RapidCmi5Opts, 'developerTools'> {
  chrome: HostChrome;
  appearance: HostAppearance;
  settings: HostSettings;
  terminal: HostTerminal;
  ai: HostAi;
  /** The connection to the assistants. A host that has one gets the AI chat. */
  assistant?: AssistantApi;
  /** Called with the open project, and with null when none is open. */
  onProjectChange: (project: OpenProject | null) => void;
  /** Hands the host the actions of the open project, and null when none is open. */
  onEditorActionsChange?: (actions: EditorActions | null) => void;
  /**
   * Hands the host the suggested edit to show, and null when there is none. An
   * assistant can only suggest edits to a host that listens here.
   */
  onSuggestedEditChange?: (edit: SuggestedEdit | null) => void;
  /** The edit that the host got, for the author to apply or decline on its slide. */
  suggestedEdit?: SuggestedEdit | null;
}
