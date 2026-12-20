import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Box, Container, useTheme } from '@mui/material';
import { useSelector } from 'react-redux';
import { GitContext } from '../../course-builder/GitViewer/session/GitContext';
import DocumentationDialog from './Dialogs/DocumentationDialog';
import RepositoryCompatibilityDialog from './Dialogs/RepositoryCompatibilityDialog';
import { useRC5Prompts } from '../modals/useRC5Prompts';
import { RepoState } from '../../../redux/repoManagerReducer';
import { RootState } from '../../../redux/store';
import WebAppSelection from './Components/WebAppSelection';
import ElectronAppSelection from './Components/ElectronSelection';
import CloneLoadingOverlay from './Components/LoadingOverlay';
import { HiddenHeader, useToaster } from '@rapid-cmi5/ui';
import { DirMeta } from '@rapid-cmi5/cmi5-build-common';
import { CustomTheme } from '../styles/createPalette';
import {
  errorMessage,
  hasErrorName,
} from '../../course-builder/GitViewer/utils/gitErrors';
import { StepTimeoutError } from '../../course-builder/GitViewer/utils/withTimeout';
import type {
  RepositoryCompatibilityWarning,
  RepositoryEnvironment,
} from '../../course-builder/GitViewer/utils/repositoryCompatibility';

interface OptionDocumentation {
  title: string;
  content: string;
}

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
    isElectron,
    deleteRecentProject,
  } = useContext(GitContext);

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

  const handleOpenLocalFolder = async (id?: string) => {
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
  };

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

  const handleOpenRecentProject = async (id: string) => {
    try {
      await openLocalRepo(id, warnAboutRepositoryCompatibility);

      displayToaster({
        message: 'Repository opened successfully.',
        severity: 'success',
        autoHideDuration: 3000,
      });
    } catch (e) {
      if (hasErrorName(e, 'AbortError')) return;
      // A stall says nothing about the folder itself — keep it in recents
      if (e instanceof StepTimeoutError) {
        console.error(e);
        displayToaster({
          message: `Open repository failed: ${e.message}`,
          severity: 'error',
          autoHideDuration: 10000,
        });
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
  };

  const handleOpenSandbox = async () => {
    if (isSandboxLaunching) return;
    setIsSandboxLaunching(true);
    try {
      await openSandbox();
    } catch (error: unknown) {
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
      <Box
        sx={{
          height: '100vh',
          width: '100%',
          background: theme.gradients.backgroundRadial,
          position: 'relative',
          overflow: 'auto',
        }}
      >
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
              onCloneRepo={promptCloneRepo}
              onCreateRepo={promptCreateLocalRepo}
              onOpenLocalFolder={handleOpenLocalFolder}
              onOpenRecentProject={handleOpenRecentProject}
            />
          ) : (
            <WebAppSelection
              onOpenSandbox={handleOpenSandbox}
              isSandboxLaunching={isSandboxLaunching}
              recentProjects={recentProjects}
              onShowDocumentation={handleShowDocumentation}
              onCloneRepo={promptCloneRepo}
              onCreateRepo={promptCreateLocalRepo}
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
