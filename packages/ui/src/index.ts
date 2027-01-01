// these constants must be exported prior to any exported component using them
// to avoid an error when launching app (example: ERROR! Cannot read property of undefined FormCrudType)
export { config } from './lib/environments/FrontendEnvironment.env';
export { defaultExport } from './lib/environments/defaultExport';
export { readEnv } from './lib/environments/readEnv';

export * from './lib/accessibility/HiddenHeader';
export * from './lib/accessibility/LiveStatusRegion';
export * from './lib/apps/RapidCmi5Icon';
export * from './lib/apps/RapidCmi5Title';
export * from './lib/cmi5/markdown/MarkDownParser';
export { plainStyle } from './lib/cmi5/markdown/authorAttributes';
export * from './lib/cmi5/markdown/constants/SlideEvents';
export * from './lib/cmi5/markdown/constants/SlideTriggers';
export * from './lib/cmi5/mdx/index';
export * from './lib/cmi5/ctf/CTF';
export * from './lib/cmi5/ctf/ctfReducer';
export * from './lib/cmi5/ctf/useCTFGrader';
export * from './lib/cmi5/codeRunner/CodeRunner';
export * from './lib/cmi5/quiz/Quiz';
export * from './lib/cmi5/quiz/QuizQuestion';
export * from './lib/cmi5/quiz/QuizScore';
export * from './lib/cmi5/mdx/plugins/TOC/index';
export * from './lib/cmi5/mdx/plugins/TOC/TocHeading';
export * from './lib/dashboards/constants';
export * from './lib/data-display/OverflowTypography';
export * from './lib/data-display/ListView';
export * from './lib/hooks/useBackgroundColors';
export * from './lib/hooks/useLiveAnnouncer';
export * from './lib/hooks/useDisplayDateFormatter';
export * from './lib/hooks/useDisplayFocus';
export * from './lib/hooks/useItemVisibleInBounds';
export * from './lib/cmi5/hooks/useLessonThemeStyles';
export * from './lib/cmi5/hooks/useLessonStyles';
export * from './lib/cmi5/LabPlayback';
export * from './lib/hooks/useVariableItemHeight';
export * from './lib/hooks/useNavigateAlias';
export * from './lib/hooks/useTimeStampUUID';
export * from './lib/hooks/useVisibility';
export * from './lib/indicators/Loading';
export * from './lib/inputs/SearchBar';
export * from './lib/inputs/selectors/selectors';
export * from './lib/inputs/tabs/tabs';
export * from './lib/inputs/textfields/textfields';
export * from './lib/inputs/textfields/RenameField';
export * from './lib/inputs/file-download/FileDownloadLink';
export * from './lib/inputs/file-upload/FileUpload';
export * from './lib/layout/PanelTitle';
export * from './lib/layout/EmptyState';
export * from './lib/navigation/ActionMenu';
export * from './lib/navigation/OutlineControls';
export * from './lib/navigation/SearchPopover';
export * from './lib/layout/SizingContext';
export * from './lib/modals/ModalDialog';
export * from './lib/modals/DropQuestion';
export * from './lib/modals/DynamicModal';
export * from './lib/modals/DeleteDialog';
export * from './lib/navigation/bookmark/BookmarksContext';
export * from './lib/navigation/bookmark/bookmarksReducer';
export * from './lib/navigation/paging/paginationReducer';
export * from './lib/navigation/stepper/Stepper';
export * from './lib/data-display/changes/ChangeBar';
export * from './lib/data-display/changes/ChangeMark';
export * from './lib/surfaces/ViewExpander';
export * from './lib/types/actionRowTypes';
export * from './lib/types/form';
export * from './lib/utility/logger';
export * from './lib/utility/string';
export * from './lib/forms/DataFetcher';
export * from './lib/forms/MiniForm';
export * from './lib/forms/ActivityCard';
export {
  FieldCaptureContext,
  FieldCaptureError,
  FieldEditContext,
  cancelPendingAutoSaves,
  captureFields,
  flushPendingAutoSaves,
  showActivityErrors,
  flushPendingFields,
  getFieldDrafts,
  getOpenFieldNames,
  hasUnsavedFieldDrafts,
  leaveOutClosedFields,
  takeFieldDrafts,
  useFieldAttachment,
  useHasFieldDrafts,
  useFieldVerifier,
} from './lib/forms/autoSave';
export type { FieldDraft, FieldVerifier } from './lib/forms/autoSave';
export { RC5NestedLexicalEditor } from './lib/cmi5/mdx/plugins/shared/RC5NestedLexicalEditor';
export {
  OpenDialogsContext,
  openModalSelector,
  useOpenDialog,
} from './lib/modals/openDialogs';
export { withLineFeeds } from './lib/cmi5/mdx/util/lineFeeds';
export { useUnwrapBlock } from './lib/cmi5/mdx/plugins/shared/useUnwrapBlock';
export { holdsOneParagraph } from './lib/cmi5/mdx/plugins/shared/useNestedFieldCapture';
export * from './lib/forms/FormControlCheckboxField';
export * from './lib/forms/FormControlTextField';
export * from './lib/forms/FormControlCodeField';
export * from './lib/forms/MonacoEditor';
export * from './lib/forms/AppTextEditor';
export * from './lib/forms/FormControlIntegerField';
export * from './lib/forms/FormControlSelectField';
export * from './lib/forms/FormControlUIContext';
export * from './lib/forms/selection/ActionRow';
export * from './lib/inputs/buttons/buttonsmodal';
export * from './lib/inputs/buttons/ToolButton';
export * from './lib/inputs/MediaFileInput';
export * from './lib/forms/FormFieldArray';
export * from './lib/forms/FileFormFieldArray';
export * from './lib/forms/DynamicSelectorFieldGroup';
export * from './lib/forms/FormControlPassword';
export * from './lib/forms/ReadOnlyTextField';
export * from './lib/forms/TimePickerContext';
export * from './lib/cmi5/markdown/components/AdmonitionStyles';
export * from './lib/forms/DataCacheOrFetcher';
export * from './lib/forms/SharedFormWithProvider';
export * from './lib/redux/commonAppReducer';
export * from './lib/redux/utils/store';
export * from './lib/redux/utils/types';
export * from './lib/redux/useCacheSelection';
export * from './lib/redux/commonAppReducer';
export * from './lib/redux/commonAppTransReducer';
export * from './lib/validation/validation';
export * from './lib/validation/validationTypes';
export * from './lib/utility/buttons';
export * from './lib/utility/useToaster';
export * from './lib/utility/appLoadProblem';
export * from './lib/utility/AppNotificationsProvider';
export * from './lib/utility/logger';
export * from './lib/styles/typography';
// The raw theme options stay internal to the package, so only the built themes are public.
export {
  primaryDateStyle,
  primaryTimeStyle,
  timeStyleWithSeconds,
  fieldMarginTop,
  lightTheme,
} from './lib/styles/muiTheme';
export {
  primaryDateStyleDark,
  primaryTimeStyleDark,
  timeStyleWithSecondsDark,
  dividerColorDark,
  darkTheme,
} from './lib/styles/muiThemeDark';
export * from './lib/styles/lessonThemeStyles';
export * from './lib/styles/theme';
export type { LegacySections } from './lib/styles/theme/legacy';
export * from './lib/styles/typography';
export * from './lib/cmi5/mdx/contexts/PresentationContext';
export * from './lib/utility/useQueryCache';
export * from './lib/utility/useQueryDetails';
export * from './lib/cmi5/mdx/util/conversion';
export * from './lib/colors/ColorSelectionPopover';
export * from './lib/language/LanguageSelectionPopover';
export * from './lib/cmi5/mdx/plugins/shared/BlockAppearanceForm';
export * from './lib/cmi5/mdx/plugins/shared/StyleFields';
export * from './lib/cmi5/mdx/plugins/shared/keepBlockPlugin';
export * from './lib/cmi5/mdx/components/AlignmentToolbarControls';
export * from './lib/cmi5/mdx/components/BlockTools';
export * from './lib/cmi5/mdx/components/BlockProperties';
export { BlockSurface } from './lib/cmi5/mdx/components/BlockSurface';
export * from './lib/contexts/ApiContext';
export * from './lib/utility/date';
export * from './lib/utility/errors';
export * from './lib/utility/keyboard';
export * from './lib/api/scenarios/useRangeApi';
export * from './lib/api/quizBank/useQuizBankApi';
export * from './lib/api/codeRunner/useCodeRunnerApi';
export { LessonSlide } from './lib/cmi5/reader/components/player/LessonSlide';
export type { ReaderSession } from './lib/cmi5/reader/ReaderSession';
