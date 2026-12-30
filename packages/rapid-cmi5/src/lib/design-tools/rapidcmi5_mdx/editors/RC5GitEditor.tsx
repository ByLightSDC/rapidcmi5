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
import { Alert, Box, Button, Divider, Typography } from '@mui/material';
import { Stack } from '@mui/system';

import {
  ArrowDown,
  ArrowUp,
  GitCommitHorizontal,
  GitMerge,
} from 'lucide-react';

import { GitContext } from '../../../state/session/GitContext';

import GitLogs from '../../course-builder/GitViewer/Components/GitActions/GitLogs';
import { gitViewCurrentTab } from '../../../state/store/courseBuilderReducer';
import GitFileStatus from '../../course-builder/GitViewer/Components/GitActions/GitFileStatus';
import { useRC5Prompts } from '../../../state/dialogs/useRC5Prompts';
import FileSystemLoader from './components/FileSystemLoader';
import { useToaster, ButtonMinorUi, ToolbarButton } from '@rapid-cmi5/ui';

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
          <Stack direction="row" alignItems="center" gap={1} flexWrap="wrap">
            {isInMerge ? (
              <ToolbarButton
                Icon={GitMerge}
                label="Merge Changes"
                variant="tinted"
                onClick={() =>
                  handleResolveMerge().catch((error) =>
                    showError(
                      errorMessage(error, 'Could not finish the merge.'),
                    ),
                  )
                }
                disabled={isStatusStale || !isFsLoaded}
              />
            ) : (
              <ToolbarButton
                Icon={GitCommitHorizontal}
                label="Commit Changes"
                variant="tinted"
                disabled={!canCommit || !isFsLoaded}
                onClick={() => promptCommit()}
              />
            )}
            {numStaged > 0 && (
              <Typography variant="body2">{numStaged} staged</Typography>
            )}
            <ToolbarButton
              Icon={ArrowUp}
              label="Push to Remote"
              variant="outlined"
              disabled={!canPush || !isRepoConnectedToRemote || !isFsLoaded}
              onClick={promptPush}
            />
            {isRepoConnectedToRemote && (
              <Typography variant="body2">
                {noPushConfirmed
                  ? 'No push confirmed yet'
                  : `${unpushedCommits ?? '?'} to push`}
              </Typography>
            )}
            <ToolbarButton
              Icon={ArrowDown}
              label="Pull from Remote"
              variant="outlined"
              disabled={!isRepoConnectedToRemote || !isFsLoaded}
              onClick={promptPull}
            />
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
