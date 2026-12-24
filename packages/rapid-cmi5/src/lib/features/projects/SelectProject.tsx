import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Box, Container, Stack, useTheme } from '@mui/material';
import { useSelector } from 'react-redux';
import { GitContext } from '../../state/session/GitContext';
import DocumentationDialog from './dialogs/DocumentationDialog';
import RepositoryCompatibilityDialog from './dialogs/RepositoryCompatibilityDialog';
import { useRC5Prompts } from '../../state/dialogs/useRC5Prompts';
import { RepoState } from '../../state/store/repoManagerReducer';
import { RootState } from '../../state/store/store';
import WebAppSelection from './components/WebAppSelection';
import ElectronAppSelection from './components/ElectronSelection';
import CloneLoadingOverlay from './components/LoadingOverlay';
import ConfirmFolderDialog from './dialogs/ConfirmFolderDialog';
import type { ChosenFolder } from '../../services/storage/pickedFolders';
import FolderProblemPanel, {
  FolderProblemPanelProps,
} from './FolderProblemPanel';
import StorageHeldPanel from './StorageHeldPanel';
import StorageLostNotice from './StorageLostNotice';
import { HiddenHeader, useToaster } from '@rapid-cmi5/ui';
import { DirMeta } from '@rapid-cmi5/cmi5-build-common';
import { CustomTheme } from '../../design-tools/rapidcmi5_mdx/styles/createPalette';
import { errorMessage, hasErrorName } from '../../services/git/gitErrors';
import {
  FolderPermissionError,
  FolderUnavailableError,
} from '../../services/storage/folderStore';
import { projectRefusalMessage } from '../../services/storage/projectRefusal';
import { StepTimeoutError } from '../../services/storage/withTimeout';
import {
  StorageAccessError,
  StorageHeldError,
} from '../../services/storage/writerLock';
import { useKeepText } from '../../state/session/useKeepText';
import { isDisplayDirty } from '../../state/store/courseBuilderReducer';
import type {
  RepositoryCompatibilityWarning,
  RepositoryEnvironment,
} from '../../services/storage/repositoryCompatibility';

interface OptionDocumentation {
  title: string;
  content: string;
}

type Opening =
  | { type: 'sandbox' }
  | { type: 'folder' }
  | { type: 'recent'; id: string };

const stillHeldMessage = 'The other tab still has it open.';
const chooseAgainMessage =
  'This tab can open project folders now. Choose the project again.';

export default function SelectProjectHomePage() {
  const [recentProjects, setRecentProjects] = useState<DirMeta[]>([]);
  const [isSandboxLaunching, setIsSandboxLaunching] = useState(false);
  const [docDialogOpen, setDocDialogOpen] = useState(false);

  const theme: CustomTheme = useTheme();

  const displayToaster = useToaster();

  const {
    getLocalFolders,
    openSandbox,
    openLocalRepo,
    locateLocalRepo,
    isElectron,
    deleteRecentProject,
    heldStore,
    dismissHeldStore,
    storageEnd,
    acquireStore,
    takeOverStore,
  } = useContext(GitContext);

  const { downloadText } = useKeepText();
  const hasUnsavedCourse = useSelector(isDisplayDirty);
  const [isAsking, setIsAsking] = useState(false);
  const [heldProblem, setHeldProblem] = useState<string>();
  // What another tab kept this one from opening.
  const refusedOpening = useRef<Opening | null>(null);

  const { promptCloneRepo, promptCreateLocalRepo } = useRC5Prompts();

  const { loadingState }: RepoState = useSelector(
    (state: RootState) => state.repoManager,
  );

  const [compatibilityWarning, setCompatibilityWarning] =
    useState<RepositoryEnvironment | null>(null);
  const compatibilityResponse = useRef<((proceed: boolean) => void) | null>(
    null,
  );
  const closeCompatibilityWarning = (proceed = false) => {
    compatibilityResponse.current?.(proceed);
    compatibilityResponse.current = null;
    setCompatibilityWarning(null);
  };
  useEffect(() => () => compatibilityResponse.current?.(false), []);

  const warnAboutRepositoryCompatibility: RepositoryCompatibilityWarning = (
    environment,
  ) =>
    new Promise<boolean>((resolve) => {
      compatibilityResponse.current = resolve;
      setCompatibilityWarning(environment);
    });

  const [chosenFolder, setChosenFolder] = useState<ChosenFolder | null>(null);
  const folderResponse = useRef<((proceed: boolean) => void) | null>(null);
  const closeChosenFolder = (proceed = false) => {
    folderResponse.current?.(proceed);
    folderResponse.current = null;
    setChosenFolder(null);
  };
  useEffect(() => () => folderResponse.current?.(false), []);

  const confirmFolder = (folder: ChosenFolder) =>
    new Promise<boolean>((resolve) => {
      folderResponse.current = resolve;
      setChosenFolder(folder);
    });

  // A recent project whose folder the browser did not open.
  const [folderProblem, setFolderProblem] = useState<{
    id: string;
    problem: FolderProblemPanelProps['problem'];
  } | null>(null);

  /** Tells the author when a project is one the desktop app does not open. */
  const showProjectRefusal = (error: unknown) => {
    const message = projectRefusalMessage(error);
    if (!message) return false;
    displayToaster({
      message: `Open repository failed: ${message}`,
      severity: 'error',
      autoHideDuration: 10000,
    });
    return true;
  };

  /** Handles an error that says nothing about the project itself. */
  const reportStorageAccess = (error: unknown, opening: Opening): boolean => {
    if (!(error instanceof StorageAccessError)) return false;
    if (error instanceof StorageHeldError) {
      // The panel shows this one. A second refusal must be visible as well.
      setHeldProblem(heldStore === error.store ? stillHeldMessage : undefined);
      refusedOpening.current = opening;
    } else {
      console.error(error);
      displayToaster({
        message: error.message,
        severity: 'error',
        autoHideDuration: 10000,
      });
    }
    return true;
  };

  // A second click would open a folder again while it is being opened.
  const openingProject = useRef<{ id?: string } | null>(null);
  const oneAtATime =
    <A extends [id?: string]>(open: (...args: A) => Promise<void>) =>
    async (...args: A) => {
      const [id] = args;
      if (openingProject.current) {
        if (openingProject.current.id !== id)
          displayToaster({
            message:
              'Another project is still being opened. Try again when that has ended.',
            severity: 'info',
          });
        return;
      }
      openingProject.current = { id };
      try {
        await open(...args);
      } finally {
        openingProject.current = null;
      }
    };

  const handleOpenLocalFolder = oneAtATime(async (id?: string) => {
    try {
      await openLocalRepo(id, warnAboutRepositoryCompatibility);

      displayToaster({
        message: 'Repository opened successfully.',
        severity: 'success',
        autoHideDuration: 3000,
      });
    } catch (e: unknown) {
      // We shouldn't show an error if a user aborts the folder selection
      if (e instanceof DOMException && e.name === 'AbortError') return;
      if (showProjectRefusal(e)) return;
      if (reportStorageAccess(e, { type: 'folder' })) return;

      const msg =
        e instanceof Error
          ? e.message
          : 'Failed to open repository. Please try again.';

      displayToaster({
        message: `Open repository failed: ${msg}`,
        severity: 'error',
        autoHideDuration: 8000,
      });
    }
  });

  const handleShowDocumentation = (doc: OptionDocumentation) => {
    setCurrentDoc(doc);
    setDocDialogOpen(true);
  };

  const handleCloseDocumentation = () => {
    setDocDialogOpen(false);
  };

  const [currentDoc, setCurrentDoc] = useState<OptionDocumentation | null>(
    null,
  );

  const populateRecentProjects = useCallback(async () => {
    try {
      setRecentProjects(await getLocalFolders());
    } catch (e: unknown) {
      console.error('Failed to load recent projects', e);
      displayToaster({
        message: `Could not load recent projects: ${e instanceof Error ? e.message : String(e)}`,
        severity: 'warning',
        autoHideDuration: 8000,
      });
    }
  }, [displayToaster, getLocalFolders]);

  useEffect(() => {
    void populateRecentProjects();
  }, [populateRecentProjects]);

  /**
   * Opens another folder for a recent project. When that fails, it says nothing
   * about the project, so the project stays as it was.
   */
  const handleChooseFolder = oneAtATime(async (id: string) => {
    try {
      await locateLocalRepo(
        id,
        confirmFolder,
        warnAboutRepositoryCompatibility,
      );
      reportOpened();
    } catch (e) {
      if (hasErrorName(e, 'AbortError')) return;
      if (reportStorageAccess(e, { type: 'recent', id })) return;
      reportNotOpened(e);
    }
  });

  const reportOpened = () => {
    setFolderProblem(null);
    displayToaster({
      message: 'Repository opened successfully.',
      severity: 'success',
      autoHideDuration: 3000,
    });
  };

  const reportNotOpened = (error: unknown) => {
    console.error(error);
    displayToaster({
      message: `Open repository failed: ${errorMessage(error)}`,
      severity: 'error',
      autoHideDuration: 10000,
    });
  };

  const handleOpenRecentProject = oneAtATime(async (id: string) => {
    try {
      await openLocalRepo(id, warnAboutRepositoryCompatibility);
      reportOpened();
    } catch (e) {
      if (hasErrorName(e, 'AbortError')) return;
      // The project is still there, so it stays in the list.
      if (showProjectRefusal(e)) return;
      if (reportStorageAccess(e, { type: 'recent', id })) return;
      if (
        e instanceof FolderPermissionError ||
        e instanceof FolderUnavailableError
      ) {
        setFolderProblem({ id, problem: e });
        return;
      }
      // Only the desktop app can tell that a folder is gone for good.
      if (!isElectron || e instanceof StepTimeoutError) {
        reportNotOpened(e);
        return;
      }

      const msg = errorMessage(
        e,
        e instanceof Error && e.name
          ? e.name
          : 'Failed to open repository. Removing from recents.',
      );

      await deleteRecentProject(id);
      await populateRecentProjects();
      displayToaster({
        message: `Project folder has been moved or deleted: ${msg}`,
        severity: 'error',
        autoHideDuration: 8000,
      });
    }
  });

  const handleOpenSandbox = async () => {
    if (isSandboxLaunching) return;
    setIsSandboxLaunching(true);
    try {
      await openSandbox();
    } catch (error: unknown) {
      if (reportStorageAccess(error, { type: 'sandbox' })) return;
      console.error('Failed to launch sandbox', error);
      const reason = error instanceof Error ? error.message : String(error);
      displayToaster({
        message: `Failed to launch sandbox. Please try again. Reason: ${reason}`,
        severity: 'error',
        autoHideDuration: 10000,
      });
    } finally {
      setIsSandboxLaunching(false);
    }
  };

  const showStorageError = (error: unknown) =>
    setHeldProblem(errorMessage(error));

  const announceFreeFolders = () => {
    dismissHeldStore();
    displayToaster({ message: chooseAgainMessage, severity: 'success' });
  };

  // A clone or a new project starts from its own form, which must not be sent
  // again without the author, so the store is then only made available.
  const handleTryAgain = async () => {
    if (!heldStore) return;
    const opening = refusedOpening.current;
    if (opening?.type === 'sandbox') return handleOpenSandbox();
    if (opening?.type === 'folder') return handleOpenLocalFolder();
    if (opening?.type === 'recent') return handleOpenRecentProject(opening.id);
    try {
      await acquireStore(heldStore);
      announceFreeFolders();
    } catch (error) {
      if (error instanceof StorageHeldError) setHeldProblem(stillHeldMessage);
      else showStorageError(error);
    }
  };

  const handleTakeOver = async () => {
    if (!heldStore) return;
    setHeldProblem(undefined);
    setIsAsking(true);
    try {
      const result = await takeOverStore(heldStore);
      if (result.status === 'failed') {
        setHeldProblem(result.error.detail);
      } else if (heldStore === 'browser-store') {
        dismissHeldStore();
        await handleOpenSandbox();
      } else {
        // The browser shows its folder dialogs only right after a click.
        announceFreeFolders();
      }
    } catch (error) {
      showStorageError(error);
    } finally {
      setIsAsking(false);
    }
  };

  const handleFormPrompt = (prompt: () => void) => () => {
    refusedOpening.current = null;
    setHeldProblem(undefined);
    dismissHeldStore();
    prompt();
  };

  return (
    <Box
      sx={{
        height: '100vh',
        width: '100%',
        background: theme.gradients.backgroundGradient,
        position: 'relative',
        overflow: 'auto',
      }}
    >
      <HiddenHeader header="Projects Dashboard" />
      <RepositoryCompatibilityDialog
        environment={compatibilityWarning}
        onClose={closeCompatibilityWarning}
      />
      <ConfirmFolderDialog folder={chosenFolder} onClose={closeChosenFolder} />
      <Box
        sx={{
          height: '100vh',
          width: '100%',
          background: theme.gradients.backgroundRadial,
          position: 'relative',
          overflow: 'auto',
        }}
      >
        {(heldStore || storageEnd || folderProblem) && (
          <Container sx={{ pt: 3, position: 'relative', zIndex: 1 }}>
            <Stack sx={{ gap: 2 }}>
              {storageEnd && (
                <StorageLostNotice
                  reason={storageEnd}
                  onDownload={
                    storageEnd === 'lost' && hasUnsavedCourse
                      ? downloadText
                      : undefined
                  }
                />
              )}
              {heldStore && (
                <StorageHeldPanel
                  store={heldStore}
                  isAsking={isAsking}
                  problem={heldProblem}
                  onTryAgain={handleTryAgain}
                  onTakeOver={handleTakeOver}
                  onClose={dismissHeldStore}
                />
              )}
              {folderProblem && (
                <FolderProblemPanel
                  problem={folderProblem.problem}
                  onTryAgain={() => handleOpenRecentProject(folderProblem.id)}
                  onChooseFolder={() => handleChooseFolder(folderProblem.id)}
                  onClose={() => setFolderProblem(null)}
                />
              )}
            </Stack>
          </Container>
        )}
        <Container
          sx={{
            py: 3,
            position: 'relative',
            zIndex: 1,
            display: 'flex',
            mb: 3,
          }}
        >
          {isElectron ? (
            <ElectronAppSelection
              recentProjects={recentProjects}
              onShowDocumentation={handleShowDocumentation}
              onCloneRepo={handleFormPrompt(promptCloneRepo)}
              onCreateRepo={handleFormPrompt(promptCreateLocalRepo)}
              onOpenLocalFolder={handleOpenLocalFolder}
              onOpenRecentProject={handleOpenRecentProject}
            />
          ) : (
            <WebAppSelection
              onOpenSandbox={handleOpenSandbox}
              isSandboxLaunching={isSandboxLaunching}
              recentProjects={recentProjects}
              onShowDocumentation={handleShowDocumentation}
              onCloneRepo={handleFormPrompt(promptCloneRepo)}
              onCreateRepo={handleFormPrompt(promptCreateLocalRepo)}
              onOpenLocalFolder={handleOpenLocalFolder}
              onOpenRecentProject={handleOpenRecentProject}
            />
          )}
        </Container>
        <CloneLoadingOverlay
          loadingVariant={loadingState}
          forceShow={isSandboxLaunching}
          overrideMessage={
            isSandboxLaunching ? 'Launching sandbox...' : undefined
          }
        />

        <DocumentationDialog
          open={docDialogOpen}
          onClose={handleCloseDocumentation}
          title={currentDoc?.title || ''}
          content={currentDoc?.content || ''}
        />
        <style>
          {`          
          @keyframes fadeInUp {
            from {
              opacity: 0;
              transform: translateY(30px);
            }
            to {
              opacity: 1;
              transform: translateY(0);
            }
          }
          
          @keyframes fadeInDown {
            from {
              opacity: 0;
              transform: translateY(-20px);
            }
            to {
              opacity: 1;
              transform: translateY(0);
            }
          }
        `}
        </style>
      </Box>
    </Box>
  );
}
