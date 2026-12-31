import { ExportButton } from '../design-tools/rapidcmi5_mdx/toolbar/components/ExportButton';
import { useContext, useEffect, useMemo, useState } from 'react';
import { useSelector } from 'react-redux';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import { debugLogError, useToaster } from '@rapid-cmi5/ui';
import { FileDrawer } from '../design-tools/rapidcmi5_mdx/drawers/FileDrawer';
import { GitDrawer } from '../design-tools/rapidcmi5_mdx/drawers/GitDrawer';
import { LessonDrawer } from '../design-tools/rapidcmi5_mdx/drawers/LessonDrawer';
import RC5FileEditor from '../design-tools/rapidcmi5_mdx/editors/RC5FileEditor';
import RC5GitEditor from '../design-tools/rapidcmi5_mdx/editors/RC5GitEditor';
import RC5VisualEditor from '../design-tools/rapidcmi5_mdx/editors/RC5VisualEditor';
import { useSaveShortcut } from '../design-tools/rapidcmi5_mdx/editors/useSaveShortcut';
import { CourseSettings } from '../design-tools/rapidcmi5_mdx/plugins/properties/CourseSettings';
import { ChangesScreen } from '../features/changes/ChangesScreen';
import FolderTroubleNotice from '../features/projects/FolderTroubleNotice';
import { tutorialName } from '../features/projects/useRecentProjects';
import { sandBoxName } from '../services/course/messages';
import StorageLostNotice from '../features/projects/StorageLostNotice';
import {
  openReviewMessage,
  outdatedReviewMessage,
} from '../services/git/pullMessages';
import { detectIsElectron } from '../services/storage/gitFsInstance';
import { fsType, getRepoPath } from '../services/storage/repository';
import { hasUnsavedText, unsavedFile } from '../services/storage/unsavedText';
import { CurrentLessonAssetsContextProvider } from '../state/course/LessonAssetsContext';
import { RC5Context } from '../state/course/RC5Context';
import { ViewModeEnum } from '../state/dialogs/CourseBuilderTypes';
import { useRC5Prompts } from '../state/dialogs/useRC5Prompts';
import { GitContext } from '../state/session/GitContext';
import { useKeepText } from '../state/session/useKeepText';
import {
  courseHiddenMessage,
  isDisplayDirty,
  hasPendingStage,
  isFirstSaveNeeded,
  isSavingCourse,
  currentViewMode,
} from '../state/store/courseBuilderReducer';
import { currentRepoAccessObjectSel } from '../state/store/repoManagerReducer';
import { useShellHost } from './HostOptionsContext';
import type {
  CloseRisk,
  EditorActions,
  ProjectDestination,
} from './hostOptions';
import { useFileStep, useLeaveStep } from './leaveStep';
import { describeProject } from './projectLocationText';
import { gitIndicator } from './Rail';
import { useCourseMenu } from './useCourseMenu';
import { WorkspaceFrame } from './WorkspaceFrame';
import { hasDeveloperTools, type PanelTool } from './workspaceTools';

const viewOf: Record<PanelTool, ViewModeEnum> = {
  outline: ViewModeEnum.Designer,
  files: ViewModeEnum.CodeEditor,
  changes: ViewModeEnum.Changes,
  'source-control': ViewModeEnum.GitEditor,
};

const toolOf: Partial<Record<ViewModeEnum, PanelTool>> = {
  [ViewModeEnum.CodeEditor]: 'files',
  [ViewModeEnum.Changes]: 'changes',
  [ViewModeEnum.GitEditor]: 'source-control',
};

const closeRisk = (): CloseRisk =>
  hasUnsavedText()
    ? { safe: false, what: 'The project has changes that are not saved.' }
    : { safe: true };

/** Where the open project lives. The desktop app tells the full path a moment later. */
function useDestination(name: string): ProjectDestination {
  const repo = useSelector(currentRepoAccessObjectSel);
  const isDesktop = detectIsElectron();
  const [found, setFound] = useState({ name: '', path: '' });

  useEffect(() => {
    if (!isDesktop || !name) return undefined;
    let isCurrent = true;
    window.fsApi.projectLocation(name).then(
      ({ path }) => {
        if (isCurrent) setFound({ name, path });
      },
      // Only the line with the path is left out then.
      (error: unknown) =>
        debugLogError(`Could not read where ${name} is: ${error}`),
    );
    return () => {
      isCurrent = false;
    };
  }, [isDesktop, name]);

  if (repo?.fileSystemType === fsType.inBrowser) return { kind: 'browser' };
  if (!isDesktop) return { kind: 'folder', folderName: name };
  const fullPath = found.name === name ? found.path : '';
  return { kind: 'desktop', folderName: name, fullPath };
}

/** The open project in the frame, with the tools and editors of today inside it. */
export function ProjectWorkspace({
  closeProject,
}: Pick<EditorActions, 'closeProject'>) {
  const host = useShellHost();
  const leave = useLeaveStep();
  const course = useCourseMenu();
  const askFile = useFileStep();
  const { promptDeleteRepo, promptGitConfig, promptSaveCourseFile } =
    useRC5Prompts();
  const { copyText, downloadText } = useKeepText();
  const { editorRevision, lessonSlides, getUnsavedFieldMessage } =
    useContext(RC5Context);
  const {
    currentCourse,
    currentRepo,
    storageEnd,
    folderTrouble,
    folderAccess,
    restoreAccess,
    isRepoConnectedToRemote,
    noPushConfirmed,
    pullReview,
    unpushedCommits,
  } = useContext(GitContext);
  const repo = useSelector(currentRepoAccessObjectSel);
  const hiddenMessage = useSelector(courseHiddenMessage);
  // Text typed without a slide would have no file to go to.
  const hasNoSlide =
    !!currentCourse && !hiddenMessage && lessonSlides.length === 0;
  const name = currentRepo ?? '';
  const destination = useDestination(name);
  const displayName =
    destination.kind === 'browser' && name === sandBoxName
      ? tutorialName
      : name;

  // The start screen and its focused project row have left the page.
  useEffect(() => {
    if (document.activeElement === document.body) {
      document
        .querySelector<HTMLElement>('[data-skip-target]')
        ?.focus({ preventScroll: true });
    }
  }, []);

  const activeTool = toolOf[useSelector(currentViewMode)] ?? 'outline';
  // A refused draft lives only in its mounted field. Keep it while the
  // author visits Changes to finish a pull that prevents saving.
  const waitingField = activeTool === 'changes' && getUnsavedFieldMessage();
  const dirty = useSelector(isDisplayDirty);
  const retry = useSelector(hasPendingStage);
  const firstSave = useSelector(isFirstSaveNeeded);
  const saving = useSelector(isSavingCourse);
  const notify = useToaster();
  // The slide toolbar handles its own shortcut, including drafts in nested fields.
  useSaveShortcut(
    activeTool === 'outline' && !hasNoSlide
      ? undefined
      : () => {
          if (activeTool === 'files' && unsavedFile()) void askFile('save');
          else if (!saving) {
            if (dirty || retry || firstSave) promptSaveCourseFile();
            else notify({ message: 'No changes to save', severity: 'info' });
          }
        },
  );
  // Switching tools unmounts the outline while the course stays open.
  const outline = useMemo(
    () => ({
      key: JSON.stringify([name, currentCourse?.basePath]),
      expansion: { current: undefined },
    }),
    [name, currentCourse?.basePath],
  );
  const [panelOpen, setPanelOpen] = useState(true);
  // The panel opens with the view, which waits for the author's answer.
  const [wanted, setWanted] = useState<PanelTool>();
  if (wanted === activeTool) {
    setWanted(undefined);
    setPanelOpen(true);
  }

  const showTool = (tool: PanelTool) => {
    setWanted(tool);
    return leave(viewOf[tool]);
  };

  const panels: Record<PanelTool, JSX.Element | null> = {
    outline: <LessonDrawer key={outline.key} expansion={outline.expansion} />,
    files: <FileDrawer />,
    changes: (
      <ChangesScreen
        openDeveloperSettings={
          hasDeveloperTools(host)
            ? undefined
            : () => host.settings.open('developer-tools')
        }
      />
    ),
    'source-control': <GitDrawer />,
  };
  const editors: Record<PanelTool, JSX.Element | null> = {
    outline: hasNoSlide ? (
      <>
        <CourseSettings />
        <Alert severity="info">
          There is no slide to edit. Add a slide, choose one in another lesson
          or course, or check RC5.yaml in Project Files.
        </Alert>
      </>
    ) : (
      // Only the visual editor uses the assets of the open lesson.
      <CurrentLessonAssetsContextProvider>
        <RC5VisualEditor key={editorRevision} />
      </CurrentLessonAssetsContextProvider>
    ),
    files: <RC5FileEditor />,
    changes: null,
    'source-control': <RC5GitEditor />,
  };

  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        width: '100%',
        height: '100%',
        minHeight: 0,
      }}
    >
      {/* In a low window the notice scrolls, so that the frame keeps its half. */}
      <Box sx={{ flex: 'none', maxHeight: '50%', overflowY: 'auto' }}>
        {storageEnd === 'lost' && (
          <StorageLostNotice
            reason="lost"
            onCopy={copyText}
            onDownload={downloadText}
          />
        )}
        {folderTrouble && !storageEnd && (
          <FolderTroubleNotice
            trouble={folderTrouble}
            access={folderAccess}
            onGrant={restoreAccess}
            onDownload={downloadText}
          />
        )}
        {waitingField && <Alert severity="warning">{waitingField}</Alert>}
        {pullReview.status !== 'none' && activeTool !== 'changes' && (
          <Alert
            severity="warning"
            action={
              <Button
                size="small"
                color="inherit"
                onClick={() => showTool('changes')}
              >
                Open Changes
              </Button>
            }
          >
            {pullReview.status === 'outdated' && !pullReview.isHalfway
              ? outdatedReviewMessage
              : openReviewMessage}
          </Alert>
        )}
      </Box>
      <Box sx={{ flex: 1, minHeight: 0 }}>
        <WorkspaceFrame
          host={host}
          projectId={repo ? getRepoPath(repo) : ''}
          project={describeProject(displayName, destination)}
          backupAction={null}
          closeProject={closeProject}
          closeRisk={closeRisk}
          actions={{
            course,
            onRecentProjects: () => leave(ViewModeEnum.RepoSelector),
            onCloseProject: closeProject,
            onProjectSettings: promptGitConfig,
            onDeleteProject: async () => {
              if (currentRepo && (await askFile())) {
                promptDeleteRepo(currentRepo);
              }
            },
          }}
          git={gitIndicator({
            isRepoConnectedToRemote,
            noPushConfirmed,
            unpushedCommits,
          })}
          exportAction={
            activeTool === 'outline' &&
            currentCourse?.basePath &&
            !hiddenMessage ? (
              <ExportButton />
            ) : null
          }
          activeTool={activeTool}
          panelOpen={panelOpen}
          onShowTool={showTool}
          onHidePanel={() => {
            setWanted(undefined);
            setPanelOpen(false);
          }}
          panel={panels[activeTool]}
        >
          {(activeTool === 'outline' || waitingField) && (
            <Box sx={{ display: waitingField ? 'none' : 'contents' }}>
              {editors.outline}
            </Box>
          )}
          {activeTool !== 'outline' && editors[activeTool]}
        </WorkspaceFrame>
      </Box>
    </Box>
  );
}
