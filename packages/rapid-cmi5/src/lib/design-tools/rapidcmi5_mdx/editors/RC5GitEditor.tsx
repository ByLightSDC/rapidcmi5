import { useContext } from 'react';
import { olderMergeMessage } from '../../../services/git/pullMessages';
import { errorMessage } from '../../../services/git/gitErrors';
import { useDispatch, useSelector } from 'react-redux';
import { AppDispatch } from '../../../state/store/store';
import {
  currentFsTypeSel,
  setCurrentWorkingDir,
} from '../../../state/store/repoManagerReducer';

/* MUI */
import { Alert, Badge, Box, Button, Divider, Typography } from '@mui/material';
import { Stack } from '@mui/system';

/* Icons **/
import AddIcon from '@mui/icons-material/Add';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';

import { GitContext } from '../../../state/session/GitContext';

import GitLogs from '../../course-builder/GitViewer/Components/GitActions/GitLogs';
import { gitViewCurrentTab } from '../../../state/store/courseBuilderReducer';
import GitFileStatus from '../../course-builder/GitViewer/Components/GitActions/GitFileStatus';
import { useRC5Prompts } from '../../../state/dialogs/useRC5Prompts';
import FileSystemLoader from './components/FileSystemLoader';
import { useToaster, ButtonMinorUi } from '@rapid-cmi5/ui';

/**
 * Rapid CMI5 Git Editor
 * @returns
 */
export default function RC5GitEditor({ top = '0px' }: { top?: string }) {
  const dispatch = useDispatch<AppDispatch>();
  const displayToaster = useToaster();
  const currentTab = useSelector(gitViewCurrentTab);
  const currentFsType = useSelector(currentFsTypeSel);

  const {
    handleStageAll,
    handleUnstageAll,
    modifiedFiles,
    stashFiles,
    canPop,
    canPush,
    canCommit,
    gitRepoCommits,
    handleGitStashPopChanges,
    unpushedCommits,
    checkError,
    isRepoConnectedToRemote,
    noPushConfirmed,
    handleStageFile,
    handleUnStageFile,
    handleRevertFile,
    handleRemoveFile,
    numStaged,
    handleGetDiff,
    handleResolveMerge,
    isInMerge,
    hasOlderMerge,
    handleNavToFile,
    currentRepo,
    isFsLoaded,
    isGitLoaded,
    gettingRepoStatus,
    isStatusStale,
    handleReadStatus,
  } = useContext(GitContext);

  const { promptCommit, promptPull, promptPush, promptRevertToCommit } =
    useRC5Prompts();

  const showError = (message: string) =>
    displayToaster({ autoHideDuration: 8000, message, severity: 'error' });

  const handeGitStashPop = async () => {
    try {
      await handleGitStashPopChanges();
      displayToaster({
        autoHideDuration: 5000,
        message: 'Changes have been popped from stash',
        severity: 'success',
      });
    } catch (error) {
      displayToaster({
        autoHideDuration: 8000,
        message: errorMessage(error),
        severity: 'error',
      });
      return;
    }
  };

  const handeGitResetFile = async (filepath: string) => {
    try {
      await handleRevertFile(filepath);
      displayToaster({
        autoHideDuration: 5000,
        message: `${filepath} has been reverted`,
        severity: 'success',
      });
    } catch (error) {
      displayToaster({
        autoHideDuration: 8000,
        message: errorMessage(error),
        severity: 'error',
      });
      return;
    }
  };

  const handleResetToCommitHash = async (commitHash: string) => {
    try {
      if (!currentRepo) {
        throw new Error('No repo selected');
      }
      promptRevertToCommit(currentRepo, commitHash);
    } catch {
      return;
    }
  };

  return (
    <Box
      sx={{
        backgroundColor: 'background.default',
        width: '100%',
        height: '100%',
        padding: '12px',
        overflowY: 'auto',
        position: 'relative', // Important for absolute positioning of loader
      }}
    >
      {/* File System Loader Overlay */}
      <FileSystemLoader
        isFileSystemLoaded={isFsLoaded}
        isGitLoaded={isGitLoaded}
        currentFsType={currentFsType}
      />

      {currentRepo && (
        <Box
          data-testid="git-editor"
          sx={{
            marginTop: '12px',
            height: 'auto',
            pointerEvents: isFsLoaded ? 'auto' : 'none',
            opacity: isFsLoaded ? 1 : 0.5,
          }}
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              dispatch(setCurrentWorkingDir('/'));
            }
          }}
        >
          <Stack
            direction="row"
            spacing={2}
            sx={{
              width: '100%',
              display: 'flex',
              alignContent: 'center',
              marginTop: '12px',
            }}
          >
            <Stack direction="row" sx={{ position: 'relative' }}>
              {isInMerge ? (
                <ButtonMinorUi
                  onClick={() =>
                    handleResolveMerge().catch((error) =>
                      showError(
                        errorMessage(error, 'Could not finish the merge.'),
                      ),
                    )
                  }
                  disabled={isStatusStale || !isFsLoaded}
                  startIcon={<AddIcon />}
                >
                  Merge Changes
                </ButtonMinorUi>
              ) : (
                <ButtonMinorUi
                  disabled={!canCommit || !isFsLoaded}
                  onClick={() => promptCommit()}
                  startIcon={<AddIcon />}
                >
                  Commit Changes
                </ButtonMinorUi>
              )}

              <Badge
                sx={{
                  position: 'absolute',
                  right: 0,
                }}
                badgeContent={numStaged}
                slotProps={{
                  badge: {
                    sx: {
                      color: 'success.contrastText',
                      bgcolor: 'success.main',
                      borderRadius: 1,
                    },
                  },
                }}
              />
            </Stack>

            <Stack direction="row" sx={{ position: 'relative' }}>
              <ButtonMinorUi
                startIcon={<ArrowUpwardIcon />}
                disabled={!canPush || !isRepoConnectedToRemote || !isFsLoaded}
                onClick={promptPush}
              >
                Push to Remote
              </ButtonMinorUi>
              <Badge
                sx={{
                  position: 'absolute',
                  right: 0,
                }}
                badgeContent={
                  noPushConfirmed
                    ? 'No push confirmed yet'
                    : (unpushedCommits ?? '?')
                }
                slotProps={{
                  badge: {
                    sx: {
                      color: 'primary.contrastText',
                      bgcolor: 'primary.main',
                      // The text stays on one line, above its own button.
                      ...(noPushConfirmed && {
                        whiteSpace: 'nowrap',
                        transform: 'translate(0, -50%)',
                      }),
                    },
                  },
                }}
              />
            </Stack>
            <ButtonMinorUi
              startIcon={<ArrowDownwardIcon />}
              disabled={!isRepoConnectedToRemote || !isFsLoaded}
              onClick={promptPull}
            >
              Pull from Remote
            </ButtonMinorUi>
          </Stack>

          {hasOlderMerge && (
            <Alert severity="warning">{olderMergeMessage}</Alert>
          )}
          {checkError && (
            <Alert
              severity="warning"
              action={
                !isStatusStale && (
                  <Button
                    size="small"
                    color="inherit"
                    disabled={gettingRepoStatus}
                    onClick={() =>
                      handleReadStatus().catch(() =>
                        showError("Couldn't check Git status."),
                      )
                    }
                  >
                    Read Status Again
                  </Button>
                )
              }
            >
              Couldn't check Git status. {checkError}
            </Alert>
          )}
          {currentTab === 0 && (
            <GitFileStatus
              modifiedFiles={modifiedFiles}
              handleStageAll={async () => {
                await handleStageAll(true);
              }}
              handleUnstageAll={handleUnstageAll}
              handeleStageFile={handleStageFile}
              handeleUnStageFile={handleUnStageFile}
              handleRevertFile={handeGitResetFile}
              handleRemoveFile={(filepath) =>
                handleRemoveFile(filepath).catch((error: unknown) =>
                  showError(
                    errorMessage(
                      error,
                      `Could not finish removing ${filepath}.`,
                    ),
                  ),
                )
              }
              handleGetDiff={handleGetDiff}
              handleNavToFile={handleNavToFile}
              gettingRepoStatus={gettingRepoStatus}
              isStatusStale={isStatusStale}
              handleReadStatus={handleReadStatus}
            />
          )}
          {currentTab === 1 && (
            <GitLogs
              gitRepoCommits={gitRepoCommits}
              onGitReset={handleResetToCommitHash}
            />
          )}
          {currentTab === 2 && (
            <>
              <Divider sx={{ marginTop: '24px' }} />
              <Stack
                direction="row"
                spacing={2}
                sx={{ marginLeft: '12px', marginTop: '24px' }}
              >
                {!canPop && (
                  <Typography align="center">No stashes found</Typography>
                )}
                {canPop && (
                  <>
                    <Typography align="center" sx={{ paddingTop: '0px' }}>
                      1 stash found
                    </Typography>
                    <ButtonMinorUi
                      onClick={handeGitStashPop}
                      disabled={!isFsLoaded}
                    >
                      Apply Stash
                    </ButtonMinorUi>
                  </>
                )}
              </Stack>
              {canPop && (
                <GitFileStatus
                  modifiedFiles={stashFiles}
                  handleGetDiff={handleGetDiff}
                  gettingRepoStatus={gettingRepoStatus}
                />
              )}
            </>
          )}
        </Box>
      )}
    </Box>
  );
}
