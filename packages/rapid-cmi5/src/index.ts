// Loads the theme types for every project that compiles the editor from source.
import type {} from './theme';

export { editingAreaMinWidth } from './lib/app/shellLayout';
export {
  useEditorPreferences,
  saveEditorPreferences,
  type EditorPreferences,
} from './lib/app/useEditorPreferences';
export { RapidCmi5 } from './lib/app/main';
export type {
  BackupAction,
  CloseProjectResult,
  CloseRisk,
  EditorActions,
  HostAi,
  HostAppearance,
  HostChrome,
  HostOptions,
  HostSettings,
  HostTerminal,
  LastBackup,
  OpenProject,
  ProjectDestination,
  CourseSection,
  ShowCoursePanel,
  OpenExportForm,
  SettingsSection,
  SuggestedEdit,
} from './lib/app/hostOptions';
export { backupText } from './lib/app/projectLocationText';
export { hasUnsavedText } from './lib/services/storage/unsavedText';
export { BrandWordmark, SparkleIcon } from './lib/app/BrandArtwork';
export {
  forgetTypedAccountFor,
  forgetTypedAccounts,
} from './lib/services/git/typedAccounts';
export type { AppDispatch } from './lib/state/store/store';
export type {
  AiPanelMode,
  ApiUrls,
  RapidCmi5Opts,
  UserAuth,
} from './lib/state/session/RapidCmi5OptsContext';
export type { fsApi, ipc } from './lib/services/desktop/window';
export { videoPlugin } from './lib/design-tools/rapidcmi5_mdx/plugins/video';
export { audioPlugin } from './lib/design-tools/rapidcmi5_mdx/plugins/audio';
