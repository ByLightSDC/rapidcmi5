# Upgrading to v1

This guide compares v1 with 0.28.0. It has three parts:

1. [Authors and learners](#authors-and-learners)
2. [Pipelines and the command line builder](#pipelines-and-the-command-line-builder)
3. [Users of the npm packages](#users-of-the-npm-packages)

## Authors and learners

Your courses open in v1. Read this before you publish one again.

### Before you start

- **AI chat** in the desktop app uses your own Claude or Codex. It can suggest edits to a slide or draft lessons from a
  course plan. Review the suggestions and choose **Apply** to change the course. Use **Save** to write the files.
- **The app starts on Recent projects**, with **New project**, **Open folder** and **Clone** above the list. The desktop app
  also offers **Build a course with AI**.
- **The repository ZIP import is gone.** Use **Clone** to get a project from its Git server. **Open folder** needs a
  project folder that still has its Git history.
- **AI Tools** opens Codex in a terminal. Turn on **Developer tools** in **Settings** to use it. AI chat is
  available separately.
- **Hiding AI Tools or the Terminal no longer ends the program in it.** Use **End** to stop AI Tools. In the Terminal,
  press **Ctrl+C**.
- **The desktop app runs as one instance.**

### Lesson ids and learner credit

A lesson that you rename now keeps its id, so its learners keep their credit. The editor writes one optional line,
`keptId`, into `RC5.yaml`.

- Rename, export and build such a course only with v1 or later, in the app and in the command line builder. Older versions
  export the renamed lesson as a new one, and can give its credit to a new lesson that has the old name.
- A lesson that was renamed with an earlier version keeps the id of its present name.
- A new lesson that takes the first name of a deleted lesson also takes its id and learner credit.
- A copy of a course that you paste in the app gets a course id of its own.

### What looks different in the editor

- **The course name opens one menu** for course and project commands. Choose **Switch course** when the project has several courses. In an empty project, open the project name and choose **New course**.
- Use **Add lesson** below the outline or **Add slide** below a lesson. To insert a slide, open a slide’s menu and choose **Add slide after**. **Export** is in the top bar.

- Blocks have new frames and colors, taken from the theme. What a block writes to the slide stays the same.
- The course canvas now starts from the same colors as the player. Text colors, shadows, corners and headings look a
  little different.
- Links on a slide take the product link color and are underlined.
- Roboto and Barlow Condensed no longer ship with the app. Your own HTML that names one of them falls back to the next
  font.
- Tabs, steps and accordion sections are renamed, moved, added and removed in the slide itself. The settings dialogs of
  these blocks are gone. The last section cannot be removed.
- The Block Library is one list with a search field.
- Quiz settings sit in one section above the questions. A CTF shows one question at a time. There is no view of all
  questions, no dragging and no **Delete All**. Use the arrows to move a question earlier or later. Remove options one
  at a time.
- Forms and the export dialog name what to correct, for example a graded question without a right option or a lab without a
  class ID.
- A lesson takes one lab. A lesson that already has several shows a message at each.
- A slide that the rich text view cannot hold, for example one with a table without rows, is not opened there. A notice
  names the element, its line and the reason. Choose **Edit Markdown** to change it.
- A single-line field, such as a callout title, takes one line.

### Saving and Git

- **Save** and Ctrl+S write your course files at once. Saving never commits or shares your work.
- Review the files in **Changes** before you commit. Files you staged before the upgrade may still be staged.
- Every commit takes what is staged and shown. A file edited after it was staged is shown as changed.
- A pull where both sides changed the same thing waits in **Changes** until you decide.
- A course with unsaved text is not read again or replaced until you save or discard it.

### Publish again

- **Pictures take the alignment and width that you chose**, as in the preview. Courses show this after you publish them
  again.
- **Links that leave a lesson open in a new window**, also in courses that exist today, once they are published with v1.
  A site that checks which page a visitor came from no longer sees the lesson.
- The player leaves out an animation that it cannot read, and shows the block without it. Examples are a word as order, no
  `enabled` field, an unknown trigger, a quoted duration or delay, a number as `id`, or `enabled: yes`. Check animations
  that you wrote by hand.
- A slide with a quiz or CTF that has no data or no list of questions can stay open, so the lesson cannot be completed until
  the slide is repaired.
- In the desktop app, a page embedded in a slide opens web and mail links only. Links such as `tel:` do not open.
- Two lessons must not name the same folder or produce the same id. Rename one if an export says so.

### What learners notice

- The lesson stands in a new frame: the slide list on the left, the lesson name and tools above, the slide controls below
  and a lab console beside the slide. On screens narrower than 920 px the slide list opens as a dialog. Text can wrap
  differently, because the slide has another width.
- A console stays connected while it is docked, floating, full page or hidden.
- A learner who chose a class earlier **is asked for it once more**.
- The player says when the learning system has not confirmed the learner's progress. A learning system that answers a
  stored save with a status other than 204, or redirects saves, also shows this notice.
- The pass and completion of a unit follow the cmi5 launch rules (move on, mastery score, launch mode).
- A lower retake no longer takes away a pass. Results that are already saved are not graded or sent again.
- A flag activity without a passing mark asks for 70% on screen, the same as in the recorded result.
- A passing mark of 0 is used as it is.
- A code runner that cannot be reached submits nothing. The learner keeps the code and can submit again.
- Quiz answers are saved on submit and when the page is left.
- The result of a quiz or another activity stays when its slide was renamed or moved, for a slide that the learner had
  opened.
- A lesson opened as a test says that nothing is saved.

## Pipelines and the command line builder

**Run your builds once with v1 before you rely on them.** Some builds that passed with 0.28.0 now stop with a message and
exit code 1.

### Labs, Moodle and OpenDash

For team sign-in, allow the learning platform to show the sign-in page in a frame or set the lesson to open in a new window.

- A lesson whose lab cannot be mapped stops the command. The builder tries the other lessons first and then lists every
  lesson that failed. A course that was already built or uploaded stays.
- A course upload or deployment that Moodle refuses stops the command.
- With `build-moodle --apply-au-mappings`, a missing endpoint, `JWT_DEVOPS_API` or `MOODLE_WS_TOKEN` stops the command
  before the build.
- A failed OpenDash upload stops the command. The builder waits up to 10 minutes for the import. After that, check the
  course in OpenDash before you try again.

Before you rerun: `build-moodle` deploys the next version, and `build-opendash` without `--use-real-auid` adds a second set
of mappings.

### Files of the course

The build stops before it changes the output when:

- a course file, slide, lesson or block folder, picture or download is needed through a link that leads outside the course
  folder. One message names every such link. Copy the files into the course folder. This also holds for `--convert`
  (`mkdocs.yml`, pages, the docs folder, `assets`) and for `generate-au-terraform`.
- a link points to a missing file, back into the course, or to the output folder.
- slides are listed but none has a file path or none is found, or slide paths start with different course folders.
- a slide or lesson path is absolute, has a drive letter or `..`, or a lesson path is only spaces.

A single missing slide file is a warning. Links in `Assets` folders that lead outside are left out with a warning.

### Lesson ids

The build stops when:

- two lessons have the same id, or two lessons name the same folder, or a lesson folder is the package root;
- a `keptId` line is not in the right form;
- the course id holds an invisible character or one that XML does not allow.

With `--generate-tf` or `generate-au-terraform`, the command also stops when two lab links would get the same key.

### Course metadata

With `--course-meta`, the build stops when the file cannot be loaded, when `courseName`, `courseBaseId` or
`courseDescription` is a list or a mapping, when the theme is not accepted, when a palette color is not in `#rgb`,
`#rrggbb`, `rgb()`, `rgba()`, `hsl()`, `hsla()` or `color()` form (names such as `white` are refused), or when a link names
a missing file.

`--course-meta` now works with `build`, `build-moodle` and `build-opendash`, with or without `--convert`. For an existing
RC5 course it changes `courseName`, `courseBaseId`, `courseDescription` and `courseTheme` in the built `RC5.yaml`.
`courseTheme` replaces the whole theme. `courseName` also changes the kept id of a renamed lesson.

### Proxies, images and versions

- An upload through a proxy uses `CONNECT`, so the proxy has to allow it.
- When an OpenDash upload is redirected to another host, a subdomain included, the sign-in header is not sent.
- `NO_PROXY` accepts address ranges such as `10.0.0.0/8`.
- In a GitLab job, set `entrypoint: [""]` for the builder image.
- `cmi5-builder --version` now reports the release version.

## Users of the npm packages

The packages publish less than before, and only their main entry can be imported. They have no source maps.

**If you use `RapidCmi5` from the editor:** import from the package name. The editor reads its `--rc-*` style variables
from the theme and uses notifications to show the result of a save. If your app already provides either one, keep the
existing provider.

```tsx
import { RapidCmi5 } from '@rapid-cmi5/react-editor';
import { AppNotificationsProvider, ProductThemeProvider } from '@rapid-cmi5/ui';

<ProductThemeProvider preference="system">
  <AppNotificationsProvider>
    <RapidCmi5 {...options} />
  </AppNotificationsProvider>
</ProductThemeProvider>;
```

**How to check:** upgrade, run your type check, then build your application. A removed name shows up as a missing export. A
path inside a package can pass the type check and still fail in the build (see below).

### Import from the package name only

Each package now has an `exports` map with two entries: `"."` and `"./package.json"`.

- A path inside a package, such as `@rapid-cmi5/ui/src/lib/...`, no longer resolves in Node, webpack, Jest or TypeScript
  with `bundler` or `node16` resolution. The package name with a trailing slash fails too.
- TypeScript with `"moduleResolution": "node"` ignores exports maps. A path inside a package still passes the type check
  there and fails when the app is bundled.
- In Jest the error is "Cannot find module", or "Jest encountered an unexpected token" with the Nx resolver.
- There is no separate entry for style sheets, fonts or tokens. Style sheets still load with their components. Your
  application loads its own fonts.

Files that also moved inside the packages, if you read them by path:

| Package | Before, under `src/lib`                                                                     | Now                                        |
| ------- | ------------------------------------------------------------------------------------------- | ------------------------------------------ |
| `ui`    | `hooks/useLessonStyles`, `hooks/useLessonThemeStyles`                                       | `cmi5/hooks/`                              |
| `ui`    | `cmi5/mdx/constants/languages`                                                              | `language/languages`                       |
| editor  | app shell, project screens, services and state under `design-tools/`, `hooks/` and `redux/` | `app/`, `features/`, `services/`, `state/` |

`ui/src/lib/shared-styles.css` and `ui/src/lib/cmi5/markdown/toc.css` are removed. Keep your own copy if you used one.

### Names with a replacement

| Package             | Removed                                                        | Use instead                                                         |
| ------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------- |
| `ui`                | `UUID_GROUP_OPTIONS()` and `UUID_GROUP_OPTIONS(true)`          | `UUID_GROUP`, which has the same rules                              |
| `ui`                | `ToMarkdownOptions`                                            | `Options` from `mdast-util-to-markdown`                             |
| `cmi5-build-common` | the contract type aliases below, except `LanguagesResponseApi` | `z.infer<typeof …Schema>` with the schema that stays                |
| `cmi5-build-common` | `LanguagesResponseApi`                                         | `z.infer<(typeof codeRunnerContract.listLanguages.responses)[200]>` |

The schema has the name of the alias plus `Schema`, except `ExecuteCodeBodyApi` (`ExecuteCodeBodySchema`) and
`ExecuteCodeResponseApi` (`ExecuteCodeResponseSchema`). `UUID_GROUP_OPTIONS(false)`, the optional form, and all other removed
names have no replacement.

### Lesson ids

`RC5.yaml` has one new optional lesson field, `keptId`. The `CourseDataSchema` of an older version refuses a course that has
it.

Code that finds a lesson of a course must call `getLessonId({ blockId, au })` instead of `generateAuId`. It returns the kept
id when there is one, and throws on a `keptId` that is not in the right form. `generateAuId` still makes the id from the
name alone. `checkLessonIds(courseData)` checks a whole course.

### Changed types and props

- `ui`: `CoursePresentationProvider` no longer takes `baseLightTheme` and `baseDarkTheme`. Remove both props.
- `ui`: `tCommonAppTransState` and `initialCommonAppTransState` lose `breadCrumbLeft` and `plugins`, and
  `commonAppTransSlice.actions` loses `setBreadCrumbLeft` and `setPlugins`.
- `ui`: the second argument of `customMarkdownParser` now needs `current`.
- `ui`: `ProductTokens` has a new required field, `font.mono`. If you pass a whole set of your own, spread the product
  tokens first:
  ```ts
  const tokens: ProductTokens = {
    ...productTokens,
    font: { ...productTokens.font, ui: 'My Sans, sans-serif' },
  };
  ```
- `cmi5-build-common`: `CertInfo` loses `subject` and has an optional `identities`.
- editor: if you implement the desktop bridge, `fsApi` loses `gitResolveRef` and `pullRepo` and gains required methods for
  staging, review, merge and project folders, and `ipc` requires `testInPlayer`.
- editor: `RapidCmi5` also takes the optional `HostOptions` (chrome, appearance, settings, terminal, assistant, developer
  tools and two change callbacks).

### Dependencies

To avoid errors in third-party declarations, set `"skipLibCheck": true` in your host’s `tsconfig.json`, as Vite’s React
template does.

- The editor brings its own `@zenfs/core`. If your `package.json` forces another version with `overrides`, remove that entry.
- The editor no longer lists `react-router-dom` as a peer dependency.
- Install `@emotion/react@^11.14.0` and `@emotion/styled@^11.14.1` in the host application. Both React packages need these
  peer dependencies for Material UI at runtime.
- `ui` now declares the dependencies that it imports.
- The packages state their license, AGPL-3.0-only, in `package.json`.

### Default element ids in `@rapid-cmi5/ui`

Components that had a fixed default id no longer repeat it, so two of them can be on one page. An id that you pass is kept.
The CTF activity is the exception: its own ids, such as `#ctf-answer`, stay as they were and may appear twice on a page.

- Code, tests or styles that find a component by a default id, such as `#submit-button`, `#main-button` or `#selector`, must
  use the test id or pass an id. The old default is still the `data-testid` of the buttons, `selector`, `item_list`,
  `select-multiple` and the select button of a record. The text field input keeps `field-field` and the file input keeps
  `file-upload`.
- `list-view-button` and `single-item-view-button` had no test id and can be found by their label.
- An own copy of the CSS rule `div#button-container-right` must become `div.button-container-right`.
- The ids of the code runner box, tabs, tab panels, accordion parts, form instructions and button row, menus, list rows and
  the upload progress bar are generated or gone. Find these elements by role, label or text.
- `#content` of `ModalDialog` and `#info-field-alert` of `ButtonInfoField` are gone. The accordion `#container` is gone; use
  the test id `directive-accordion`.
- `ListView` rows without a `testId` have no test id. `FormFieldArray` rows have the test id `<arrayFieldName>_<index>`.

### CTF activity state in `@rapid-cmi5/ui`

`AuCTF` no longer uses `state.auCTF`. Copies with the same activity ID on one slide share an attempt. Lessons on one page
keep their attempts apart when each has its own Redux store. The store entry, the selectors and the actions stay and
compile, but they no longer reach a shown activity: follow it with `submitScore` and `setActivityCache` of `auProps`, and
restore progress with `getActivityCache`. Both cache callbacks need `activeTab`. A page that swaps the store of a shown
lesson must remount the lesson with a new React key. Give every activity an ID.

### Removed names

377 names are removed: 109 from the editor, 216 from `ui` and 52 from `cmi5-build-common`. The names that the packages are
made for stay, among them `RapidCmi5` and `RapidCmi5Opts`, `config`, the fields and rules that the editor uses, the course
types and their schemas, and `generateAuId`, `generateBlockId` and `flattenFolders`.

#### `@rapid-cmi5/react-editor` (109 names)

- Store: `AppThunk`, `persistor`, `RootState`, `store`.
- Project state: `addRepo`, `currentFsTypeSel`, `currentRepoAccessObjectSel`, `fsTypeLabels`, `initialState`,
  `LoadingState`, `pushCourseList`, `recalculateFileTree`, `removeRepo`, `renameCurrentCourse`, `repoManagerSlice`,
  `RepoState`, `selectCourse`, `setAllBranches`, `setAvailableRepos`, `setClipBoard`, `setCourseList`, `setCurrentBranch`,
  `setCurrentFileSystemType`, `setCurrentRepo`, `setCurrentWorkingDir`, `setFileContent`, `setLastSelectedPath`,
  `setLoadingState`, `setSelectedFile`, `showSelectProjects`, `toggleShowProject`, `unselectCourse`.
- Course state: `addASlide`, `addCourseOperation`, `AuCache`, `changeViewMode`, `courseBuilderSlice`, `CourseBuilderState`,
  `courseDataCache`, `courseOperations`, `CourseSandbox`, `courseSandboxSel`, `currentAu`, `currentAuPath`, `currentBlock`,
  `currentCourse`, `currentSlideNum`, `currentViewMode`, `deleteSlide`, `dirtyDisplay`, `displayData`,
  `expandedFileTreeNodes`, `gitViewCurrentTab`, `handleCacheChange`, `handleRepoDeletion`, `initialStateCourseBuilder`,
  `isDisplayDirty`, `isFileExplorerExpanded`, `isFileTreeOpen`, `isLessonMounted`, `isRepoViewInit`,
  `isVersionControlExpanded`, `loadCourse`, `navigateSlide`, `removeCourseAu`, `reorderLesson`, `reorderSlide`,
  `repoCache`, `RepoCache`, `RepoCourseCache`, `repoFolderChange`, `repoViewScrollTop`, `resetCourseOperations`,
  `saveSlideContent`, `scenario`, `setGitViewCurrentTab`, `setIsFileTreeOpen`, `setIsLessonMounted`,
  `setRepoViewScrollTop`, `slideDeck`, `slideDeckText`, `teamScenario`, `toggleRepoFolderChange`, `updateAuAndSlideIndex`,
  `updateAuIndex`, `updateAuPath`, `updateBlockIndex`, `updateCourseAuData`, `updateCourseData`, `updateCourseSlideData`,
  `updateDirtyDisplay`, `updateDisplayText`, `updateExpandedFileTreeNodes`, `updateScenario`, `updateTeamScenario`.
- Storage: `Course`, `FileState`, `fsType`, `initFileState`, `RepoAccessObject`.
- Options context: `RapidCmi5OptsProvider`, `useRapidCmi5Opts`.
- Desktop bridge types: `PtyApi`, `PtyDataPayload`, `PtyErrorPayload`, `PtyExitPayload`, `PtyStartOptions`,
  `UserSettingsApi`.
- Icons: `useMDStyleIcons`.

#### `@rapid-cmi5/ui` (218 names)

**Lists, bookmarks and app shell**

- Paging and filters: `PaginationListView`, `PaginationListViewProps`, `pageListStyleProps`, `PaginationFiltersContext`,
  `PaginationFiltersContextProvider`, `pageProperty`, `rowsPerPageProperty`, `visibilityProperty`, `LooseObject`,
  `getCpeFiltersTooltips`, `inputFilterType`, `SortButton`, `TablePaginationUi`, `TablePaginationProps`.
- Filter constants: `paginationFiltersConfig`, `defaultUndefinedOptionLabel`, `defaultSortByOptions`,
  `defaultStatusSortByOptions`, `defaultSortOrderOptions`, `defaultDescription`, `defaultName`, `defaultAuthor`,
  `defaultCpeFilters`, `defaultSearch`, `defaultSortBy`, `defaultStatusSortBy`, `defaultMetadataTags`,
  `defaultSortOrder`, `ascSortOrder`, `authoredByMeFilter`, `forceAuthoredByMeFilter`, `uuidFilter`,
  `defaultInputFilters`, `defaultStatusedInputFilters`, `defaultUntaggedInputFilters`,
  `defaultUntaggedStatusedInputFilters`, `defaultHiddenFilterValues`.
- Bookmarks: `Bookmarks`, `BookmarksContextProvider`, `bookmarksSlice`, `bookmarksReducer`, `tBookmarkNotification`,
  `tBookmarkState`, `tBookmarkFormData`, `appendBookmarkMetaData`, `clearAllFormData`, `clearBookmarks`,
  `clearBookmarkMeta`, `clearBookmarkMetaData`, `clearFormData`, `popBookmark`, `popToBookmark`, `pushBookmark`,
  `saveFormData`, `setHasModal`, `hasModal`, `shouldShowBookmarks`, `bookmarkCue`, `bookmarkFormData`,
  `bookmarkGlobalData`, `nextBookmark`.
- Selection and action rows: `SelectWrapper`, `MultipleSelectWrapper`, `sxSelectButtonprops`, `ActionRow`,
  `ActionRowProps`, `actionRowDateHeader`, `actionRowSortableColumns`, `actionRowStatusSortableColumns`, `RowStatus`,
  `useSetCacheSelections`.
- Shell parts: `CrudModals`, `CrudModalProps`, `AppHeaderDashboardMenu`, `DashboardIcon`, `AppLogo`, `drawerClosedWidth`,
  `drawerOpenWidth`, `iconPaddingLeft`, `logoMarginTop`, `logoMarginBottom`, `navMenuDirection`, `setBreadCrumbLeft`,
  `setPlugins`, `breadCrumbLeft`, `plugins`, `AppMenuConfigItem`.
- Utilities: `sortAlphabetical`, `sortAlphabeticalByName`, `debugColorWarning`, `debugLogWarning`, `debugLogObj`, `delay`.

**Lesson content, files and environments**

- Editor controls: `BackgroundColorTrigger`, `InsertLineReturnButton`.
- Markdown and quiz: `AuMarkDownSlide`, `ReviewAnswers`, `PotentialAnswerType`.
- CTF: `getCurrentCTFAnswer`, `getCurrentCTFAnswers`, `setSelectAllCTFAnswer` (also gone from `ctfSlice.actions`).
- MDX plugins: `SlideAnimationData`, `defaultAutoGraderData`, `defaultAUData`, `defaultScenarioContent`,
  `AdmonitionDirectiveNode`, `AdmonitionDirectiveEditorProps`, `useHasAnimDirective`, `onAnimDirectiveDelete$`,
  `onAnimationUnwrapped$`, `insertCodeMirror$`, `COMMON_STATE_CONFIG_EXTENSIONS`, `insertFootnoteDefinition$`,
  `ApplyFxHandler`, `applyFx$`, `DEFAULT_SHAPE`, `DEFAULT_GRID_CELL`, `imageTextKeys$`, `getVirtualElement`,
  `$convertPreElement`, `activeTab$`, `getDirectiveBlockShadow`.
- Markdown import and export: `importMarkdownToLexical`, `MdastExtensions`, `MarkdownParseOptions`, `MdastExtension`,
  `SyntaxExtension`, `MarkdownParseError`, `assertValidYamlFrontmatter`, `ToMarkdownOptions`.
- Inputs: `LinkTab`, `FileSaveDialog`, `saveFileModalId`, `FileImportDialog`, `importFileModalId`, `getIsValidExport`,
  `downloadFile`, `formatFileName`, `jsonFileType`, `fileTypeText`, `fileTypeCSV`, `fileTypeTSV`, `getIsCSVFile`,
  `getIsTSVFile`.
- Environments: `FrontendEnvironment`, `EnvironmentState`, `environmentReducer`, `selectReceivedSharedRequest`,
  `selectApiUrl`, `selectEventKey`, `selectWardenEventKey`, `selectDeploymentKey`, `setReceivedSharedRequest`, `setApiUrl`,
  `setEventKey`, `setWardenEventKey`, `setDeploymentKey`.

**Validation rules**

- Error constants: `INTEGER_ERROR`, `NUMBER_ERROR`, `LOWER_CASE_ERROR`, `NO_SPECIAL_CHARACTERS_ERROR`, `minPort`, `maxPort`.
- Bases: `LABEL_NAME_BASE`, `LONG_NAME_BASE`, `INTEGER_BASE`, `LATITUDE_BASE`, `LONGITUDE_BASE`, `URL_BASE`.
- Required and dependent fields: `REQUIRED_ENTRY_OF`, `NEITHER_OR_BOTH_GROUP`.
- Names, email and hosts: `LONG_NAME_GROUP`, `LONG_NAME_GROUP_OPT`, `DOMAIN_NAME_GROUP`, `EMAIL_GROUP`, `HOST_NAME_GROUP`.
- Numbers: `INTEGER_GROUP`, `POS_INTEGER_GROUP`, `POS_INTEGER_GROUP_OPT`, `getIntegerWithUnitsValidation`,
  `getOptIntegerWithUnitsValidation`, `NUMBER_GROUP`, `testMinMaxFields`, `PORT_GROUP`,
  `RESOURCE_QUANTITY_WITH_MINIMUM_GROUP`.
- Text formats: `JSON_GROUP`, `YAML_GROUP`, `REGEX_GROUP`, `HHMMSS_TIME_GROUP`, `UNIQUE_ARRAY_STRING_GROUP`,
  `METADATA_GROUP`, `DATA_TEXT_GROUP_OPT`.
- Locations and addresses: `LATITUDE_LONGITUDE_GROUP`, `oneOfAddressFieldsErrorMessage`, `OneOfAddressFields`,
  `LatitudeOneOfAddressFields`, `LongitudeOneOfAddressFields`, `IP_GROUP`.
- URLs and UUIDs: `URL_GROUP`, `URL_GROUP_OPT`, `HTTPS_URL_GROUP`, `UUID_GROUP_OPTIONS`, `UUID_ONLY_ONE_FROM_GROUP`.
- Keys, certificates and product names: `ACCESS_KEY_GROUP`, `ACCESS_KEY_SECRET_GROUP`, `AMAZON_MACHINE_ID_GROUP`,
  `AMAZON_MACHINE_ID_GROUP_OPT`, `CERTIFICATE_SUBJECT_GROUP`, `CPE_LANGUAGE_GROUP`, `CPE_FIELD_GROUP`.
- Containers, DNS and DHCP: `CONTAINER_TAG_GROUP`, `DNS_ZONE_DOMAIN_NAME_GROUP`, `DNS_RECORD_NAME_GROUP`,
  `DNS_RECORD_DATA_GROUP`, `DNS_TAG_GROUP`, `RANGE_SPEC_REGISTRIES_GROUP`, `DHCP_CONFIG_GROUP`.
- Forms: `getMenuOptions`.

#### `@rapid-cmi5/cmi5-build-common` (52 names)

- KSAT tree helpers: `KSATActivitySkills`, `KSATCompetency`, `KSATResponse`, `KSATScale`, `KSATScaleLevel`, `KSATSkill`,
  `KSATSkillSelection`, `KSATSkillTag`, `KSATSkillTreeNode`, `buildSkillTree`, `calculateSkillLevel`, `flattenSkillTree`,
  `isLeafSkill`, `isTopLevelSkill`, `searchSkills`.
- Validators per type: `validateCTFContent`, `validateCodeRunnerContent`, `validateDownloadFilesContent`,
  `validateQuizContent`, `validateScenarioContent`. `validateDirectiveContent` stays.
- Activity state: `ACTIVITY_STATUS_STORE_ID`, `ActivityPassingPayload`, `ActivityScoringParams`, `SLIDE_ACTIVITY_TYPES`,
  `SlideActivityStatusState`.
- Contract type aliases: `Cmi5AuMappingApi`, `Cmi5AuMappingCreate`, `Cmi5AuMappingUpdate`, `PaginatedScenariosResponse`,
  `ScenarioQuery`, `ExecuteCodeBodyApi`, `ExecuteCodeResponseApi`, `LanguagesResponseApi`, `QuestionBankApiCreate`.
- Player handlers: `GetAutoGraderProgressHandler`, `GetCmi5QuizProgressHandler`, `SetAutoGraderProgressHandler`,
  `SetCmi5QuizProgressHandler`.
- Code runner: `CodeRunnerLanguageEnum`, `CodeRunnerLanguageOptions`, `CodeRunnerLanguageVersions`.
- Other aliases and option lists: `AutoGraderEvent`, `AutoGraderEventData`, `AutoGraderEventResult`, `BaseActivity`,
  `BasicCFTResponse`, `CTFQuizOption`, `QuizContentSchema`, `completionOptions`, `blockPaddingOptions`,
  `contentWidthOptions`, `defaultAlignmentOptions`.
