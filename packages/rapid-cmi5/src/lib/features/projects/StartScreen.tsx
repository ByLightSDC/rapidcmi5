import { useContext, useEffect, useRef, useState } from 'react';
import { Box, Container, Stack } from '@mui/material';
import { useToaster } from '@rapid-cmi5/ui';
import { useSelector } from 'react-redux';
import { errorMessage } from '../../services/git/gitErrors';
import { StorageHeldError } from '../../services/storage/writerLock';
import { useRC5Prompts } from '../../state/dialogs/useRC5Prompts';
import { GitContext } from '../../state/session/GitContext';
import { useKeepText } from '../../state/session/useKeepText';
import { isDisplayDirty } from '../../state/store/courseBuilderReducer';
import type { RootState } from '../../state/store/store';
import CloneLoadingOverlay from './LoadingOverlay';
import {
  RecentProjects,
  RecentProjectsControls,
  RecentTarget,
} from './RecentProjects';
import StorageHeldPanel from './StorageHeldPanel';
import StorageLostNotice from './StorageLostNotice';
import { Opening, TodayCalls, todayProjectHost } from './todayProjectHost';

const pageTitle = 'Recent projects · RapidCMI5';
const desktopAppUrl = 'https://github.com/ByLightSDC/rapidcmi5/releases';
const stillHeldMessage = 'The other tab still has it open.';
const chooseAgainMessage =
  'This tab can open project folders now. Choose the project again.';

const storeOf = ({ type }: Opening) =>
  type === 'sandbox' ? 'browser-store' : 'picked-folders';

function targetOf(opening: Opening): RecentTarget {
  switch (opening.type) {
    case 'sandbox':
      return { kind: 'tutorial' };
    case 'folder':
      return { kind: 'pick-folder' };
    case 'recent':
      return { kind: 'shortcut', id: opening.id };
  }
}

/**
 * The screen without an open project. It puts the notices about other tabs
 * above the recent projects, and today's forms and loading picture around them.
 */
export function StartScreen() {
  const git = useContext(GitContext);
  const {
    isElectron,
    heldStore,
    dismissHeldStore,
    storageEnd,
    acquireStore,
    takeOverStore,
  } = git;
  const displayToaster = useToaster();
  const { promptCloneRepo, promptCreateLocalRepo } = useRC5Prompts();
  const { downloadText } = useKeepText();
  const hasUnsavedCourse = useSelector(isDisplayDirty);
  const loadingState = useSelector(
    (state: RootState) => state.repoManager.loadingState,
  );
  const [isTutorialOpening, setIsTutorialOpening] = useState(false);
  const [isAsking, setIsAsking] = useState(false);
  const [heldProblem, setHeldProblem] = useState<string>();
  // What another tab kept this one from opening.
  const refusedOpening = useRef<Opening | null>(null);
  const recentProjects = useRef<RecentProjectsControls>(null);

  const latest = useRef(git);
  useEffect(() => {
    latest.current = git;
  });
  const heldBefore = useRef(heldStore);

  const [host] = useState(() => {
    const calls = (): TodayCalls => {
      const { openSandbox, ...others } = latest.current;
      // Each opening starts here, so a refusal can tell whether it is the first.
      heldBefore.current = latest.current.heldStore;
      return {
        ...others,
        openSandbox: async () => {
          setIsTutorialOpening(true);
          try {
            await openSandbox();
          } finally {
            setIsTutorialOpening(false);
          }
        },
      };
    };
    return todayProjectHost(calls, {
      isDesktop: isElectron,
      onHeld: (opening) => {
        // The panel shows the first refusal. A second one must be visible as well.
        setHeldProblem(
          heldBefore.current === storeOf(opening)
            ? stillHeldMessage
            : undefined,
        );
        refusedOpening.current = opening;
      },
    });
  });

  useEffect(() => {
    document.title = pageTitle;
  }, []);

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
    if (opening && recentProjects.current?.open(targetOf(opening))) return;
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
        recentProjects.current?.open({ kind: 'tutorial' });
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
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
        width: '100%',
        height: '100%',
      }}
    >
      {(heldStore || storageEnd) && (
        // In a low window the notices scroll, so that the list keeps its half.
        <Box sx={{ flex: 'none', maxHeight: '50%', overflowY: 'auto' }}>
          <Container sx={{ py: 2 }}>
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
            </Stack>
          </Container>
        </Box>
      )}
      <Box sx={{ flex: 1, minHeight: 0 }}>
        <RecentProjects
          controls={recentProjects}
          host={host}
          environment={
            isElectron
              ? { kind: 'desktop' }
              : {
                  kind: 'browser',
                  canPickFolder:
                    typeof window.showDirectoryPicker === 'function',
                  // Only an attempt can tell. Its row then says what went wrong.
                  storageAvailable: true,
                  sitesExpire: false,
                }
          }
          onNewProject={handleFormPrompt(promptCreateLocalRepo)}
          onClone={handleFormPrompt(promptCloneRepo)}
          // The project shows by itself, because opening it changes the view.
          onOpened={() => undefined}
          desktopAppUrl={desktopAppUrl}
          canLocate={!isElectron}
          offerTutorial={!isElectron}
          newProjectNeedsFolder
          whileOpening="refuse"
        />
      </Box>
      <CloneLoadingOverlay
        loadingVariant={loadingState}
        forceShow={isTutorialOpening}
        overrideMessage={
          isTutorialOpening ? 'Opening the tutorial...' : undefined
        }
      />
    </Box>
  );
}
