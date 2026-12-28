import { useDispatch, useSelector } from 'react-redux';
import { modal, setModal, useRangeClient, useToaster } from '@rapid-cmi5/ui';

/* Branded */
import {
  defaultCloneRepoData,
  defaultCommitData,
  defaultCreateCourseData,
  defaultCreateLessonData,
  defaultGitConfigData,
  ModalDialog,
} from '@rapid-cmi5/ui';
import { useContext, useEffect, useState } from 'react';
import { Box } from '@mui/system';
import { TextField, Alert } from '@mui/material';

import { RC5Context } from '../../../../state/course/RC5Context';
import { useCourseData } from '../../../../state/course/useCourseData';
import {
  createCourseModalId,
  cloneRepoModalId,
  createNewLessonModalId,
  createLocalRepoModalId,
  commitChangesModalId,
  revertCommitModalId,
  gitPullModalId,
  downloadCmi5ZipModalId,
  setGitConfigModalId,
  gitPushModalId,
  testInPlayerModalId,
} from '../../../../state/dialogs/constants';
import { basename } from 'path-browserify';
import { GitContext } from '../../../../state/session/GitContext';
import { errorMessage } from '../../../../services/git/gitErrors';
import { useAccountOfProject } from '../../../../services/git/savedAccounts';
import { SignInLookupDialog } from '../../../../app/SignInLookupDialog';
import { slugifyPath } from '../../../../services/course/useCourseOperationsUtils';
import CreateCourseForm from '../courses/CreateCourseForm';
import CreateLessonForm from '../courses/CreateLessonForm';
import DownloadCmi5ZipForm from '../courses/DownloadCmi5ZipForm';
import TestInPlayerDialog from '../courses/cmi5PlayerTests/TestInPlayerDialog';
import CloneRepoForm from '../../../../features/projects/dialogs/CloneRepoForm';
import CommitForm from './CommitForm';
import CreateLocalRepoForm from '../../../../features/projects/dialogs/CreateLocalRepoForm';
import GitConfigForm from './GitConfigForm';
import PullForm from './PullForm';
import PushForm from './PushForm';
import { RepoState } from '../../../../state/store/repoManagerReducer';
import { RootState } from '../../../../state/store/store';
import { useRapidCmi5Opts } from '../../../../state/session/RapidCmi5OptsContext';

/**
 * Select Repo, Course, AU
 * @returns
 */
export function SelectGitDialogs() {
  const dispatch = useDispatch();
  const displayToaster = useToaster();
  const modalObj = useSelector(modal);
  // need to fix
  // TODO

  const { currentBranch }: RepoState = useSelector(
    (state: RootState) => state.repoManager,
  );

  const { handleCreateLesson, courseData } = useCourseData();
  const {
    currentCourse,
    currentGitConfig,
    getRemoteTarget,
    handleGitCommitReset,
  } = useContext(GitContext);
  const { userAuth: currentAuth } = useRapidCmi5Opts();
  const remoteAction =
    modalObj.type === gitPullModalId
      ? 'pull'
      : modalObj.type === gitPushModalId
        ? 'push'
        : undefined;
  const savedAccount = useAccountOfProject(
    remoteAction,
    currentAuth?.gitAccounts,
    getRemoteTarget,
  );
  const { session } = useRangeClient();

  const { sendMessage } = useContext(RC5Context);

  // Confirmation is used for things such as reverting to a commit hash
  const [confirmationName, setConfirmationName] = useState('');
  const isNameMatch =
    confirmationName.toLowerCase() ===
    modalObj?.meta?.confirmNameOnRevert?.toLowerCase();
  const forceDisableSubmit =
    modalObj?.meta?.confirmNameOnRevert !== '' ? !isNameMatch : false;
  const nameConfirmedError = isNameMatch
    ? ''
    : 'You must enter name to match item ...';

  const handleModalResponse = (modalId: string) => {
    if (modalObj.meta.notify) {
      sendMessage({
        type: modalObj.meta.notify,
        meta: modalObj.meta,
      });

      return;
    }

    switch (modalId) {
      case cloneRepoModalId:
        //after clone we end up here
        // promptSelectRepo();
        break;
      case createCourseModalId:
        break;
      case createNewLessonModalId:
        //automatically save files
        break;
    }
    dispatch(setModal({ type: '', id: null, name: null }));
  };

  /**
   * Close modal
   */
  const handleCloseModal = () => {
    if (modalObj.meta?.notify) {
      sendMessage({
        type: modalObj.meta.notify,
        meta: modalObj.meta,
      });
      return;
    }
    dispatch(setModal({ type: '', id: null, name: null }));
  };

  useEffect(() => {
    //REF
  }, [modalObj.type]);

  return (
    <div data-testid="git-modals">
      {/* prompt clone */}
      {modalObj.type === cloneRepoModalId && (
        <CloneRepoForm
          defaultData={{
            ...defaultCloneRepoData,
            authorEmail: currentAuth?.userEmail?.toLowerCase() || '',
            authorName: currentAuth?.userName || '',
            shallowClone: false,
          }}
          modalObj={modalObj}
          handleCloseModal={handleCloseModal}
          handleModalAction={handleModalResponse}
        />
      )}
      {modalObj.type === createLocalRepoModalId && (
        <CreateLocalRepoForm
          defaultData={{
            ...defaultCloneRepoData,
            repoRemoteUrl: '',
            authorEmail: currentAuth?.userEmail?.toLowerCase() || '',
            authorName: currentAuth?.userName || '',
          }}
          modalObj={modalObj}
          handleCloseModal={handleCloseModal}
          handleModalAction={handleModalResponse}
        />
      )}

      {/* prompt commit */}
      {modalObj.type === commitChangesModalId && (
        <CommitForm
          defaultData={{
            ...defaultCommitData,
            authorEmail: currentGitConfig?.authorEmail?.toLowerCase(),
            authorName: currentGitConfig?.authorName,
            branch:
              (modalObj.meta?.reviewed ?? { branch: currentBranch }).branch ||
              '',
          }}
          modalObj={modalObj}
          handleCloseModal={handleCloseModal}
          handleModalAction={handleModalResponse}
        />
      )}

      {/* Reset to Git commit hash */}
      <ModalDialog
        testId={revertCommitModalId}
        buttons={['Cancel', 'Confirm']}
        dialogProps={{
          open: modalObj.type === revertCommitModalId,
        }}
        disableSubmit={forceDisableSubmit}
        message={confirmMessage(
          modalObj.meta?.message || '',
          true,
          'by typing "Confirm"',
          modalObj?.meta?.permanentWarning,
        )}
        specialCancelLayout="2%"
        title={modalObj.meta?.title || 'Warning'}
        handleAction={(whichButton) => {
          handleCloseModal();

          if (whichButton === 0) {
            return;
          }
          handleGitCommitReset(modalObj?.meta?.commitHash).catch((error) =>
            displayToaster({
              message: errorMessage(error, 'Could not finish the revert.'),
              severity: 'error',
              autoHideDuration: 8000,
            }),
          );
        }}
        maxWidth="sm"
      >
        <Box sx={{ marginLeft: '24px', marginRight: '24px', width: '90%' }}>
          <TextField
            autoComplete="off"
            sx={{
              borderRadius: '4px',
              width: '100%',
              marginBottom: '8px',
            }}
            InputLabelProps={{ shrink: true }} // always put label above box even if empty
            InputProps={{
              sx: {
                backgroundColor: (theme) => theme.input.fill,
              },
              inputProps: {
                'data-testid': 'field-name-confirmation',
              },
            }}
            data-testid={'name-confirmation'}
            id={'name-confirmation'}
            aria-label={'Name Confirmation'}
            name={'name-confirmation'}
            value={confirmationName}
            required
            error={Boolean(nameConfirmedError)}
            helperText={nameConfirmedError}
            margin="dense"
            variant="outlined"
            fullWidth={true}
            size="small"
            spellCheck={false}
            multiline={false}
            placeholder={'Type confirm here...'}
            onChange={(event) => {
              const newEntry = event.target.value;
              setConfirmationName(newEntry);
            }}
            onKeyDown={(event) => {
              if (event.code === 'Enter') {
                // prevent enter from causing submit of form...
                event.preventDefault();
              }
            }}
          />
          <Alert sx={{ width: 'auto' }} severity="warning">
            {modalObj?.meta?.permanentWarning}
          </Alert>
        </Box>
      </ModalDialog>
      {remoteAction && !savedAccount.ready && (
        <SignInLookupDialog
          title={modalObj.meta?.title}
          onCancel={handleCloseModal}
        />
      )}
      {/* prompt pull */}
      {modalObj.type === gitPullModalId && savedAccount.ready && (
        <PullForm
          defaultData={{
            repoUsername: savedAccount.account?.username || '',
            repoPassword: savedAccount.account?.password || '',
            branch: currentBranch || '',
            allowConflicts: false,
          }}
          destination={savedAccount.destination}
          modalObj={modalObj}
          handleCloseModal={handleCloseModal}
          handleModalAction={handleModalResponse}
        />
      )}
      {modalObj.type === downloadCmi5ZipModalId && (
        <DownloadCmi5ZipForm
          defaultData={{
            zipName: `${currentCourse?.basePath || 'cmi5 '}.zip`,
          }}
          modalObj={modalObj}
          handleCloseModal={handleCloseModal}
          handleModalAction={handleModalResponse}
        />
      )}
      {/* The form belongs to one person at one service, so another one starts it again. */}
      {modalObj.type === testInPlayerModalId && (
        <TestInPlayerDialog key={session} />
      )}
      {/* prompt set config */}
      {modalObj.type === setGitConfigModalId && (
        <GitConfigForm
          defaultData={{
            ...defaultGitConfigData,
            authorEmail: currentGitConfig.authorEmail,
            authorName: currentGitConfig.authorName,
            remoteRepoUrl: currentGitConfig.remoteRepoUrl,
          }}
          modalObj={modalObj}
          handleCloseModal={handleCloseModal}
          handleModalAction={handleModalResponse}
        />
      )}
      {/* prompt push */}
      {modalObj.type === gitPushModalId && savedAccount.ready && (
        <PushForm
          defaultData={{
            repoUsername: savedAccount.account?.username || '',
            repoPassword: savedAccount.account?.password || '',
            branch: currentBranch || '',
            force: false,
          }}
          destination={savedAccount.destination}
          modalObj={modalObj}
          handleCloseModal={handleCloseModal}
          handleModalAction={handleModalResponse}
        />
      )}
      {/* prompt create course */}
      {modalObj.type === createCourseModalId && (
        <CreateCourseForm
          defaultData={defaultCreateCourseData}
          modalObj={modalObj}
          handleCloseModal={handleCloseModal}
          handleModalAction={handleModalResponse}
        />
      )}
      {/* prompt create lesson */}
      {modalObj.type === createNewLessonModalId && (
        <CreateLessonForm
          defaultData={{
            ...defaultCreateLessonData,
            courseName: modalObj.meta.courseName,
            blockName: modalObj.meta.blockName,
            coursePath: modalObj.meta.coursePath,
            existingAuNames:
              courseData?.blocks
                ?.find((block) => block.blockName === modalObj.meta.blockName)
                ?.aus?.map((au) => au.auName) ?? [],
            existingAuFolders: courseData?.blocks?.flatMap((block) =>
              block.aus.flatMap((au) =>
                [basename(au.dirPath), slugifyPath(au.auName)].map((folder) =>
                  folder.toLowerCase(),
                ),
              ),
            ),
          }}
          modalObj={modalObj}
          handleCloseModal={handleCloseModal}
          handleModalAction={handleModalResponse}
          onCreateLesson={handleCreateLesson}
        />
      )}
    </div>
  );
}

/**
 * Format message for named delete item
 */
const confirmMessage = (
  promptMessage: string,
  confirmNameOnDelete = false,
  confirmItemLabel = 'Confirm',
  permanentWarning = 'This action is permanent!',
) => {
  return (
    <>
      {promptMessage}
      <div>
        {confirmNameOnDelete
          ? `
    Confirm ${confirmItemLabel} below...`
          : `${permanentWarning}`}
      </div>
    </>
  );
};

export default SelectGitDialogs;
