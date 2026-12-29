/* eslint-disable react/jsx-no-useless-fragment */

import { ButtonCopyText, modal, setModal } from '@rapid-cmi5/ui';
import { useDispatch, useSelector } from 'react-redux';
import {
  deleteCourseModalId,
  deleteLessonModalId,
  deleteRepoModalId,
  leaveFieldModalId,
  saveCourseFileBeforeModalId,
  saveCourseFileModalId,
  warningModalId,
} from '../state/dialogs/constants';
import { defaultCommitData, ModalDialog } from '@rapid-cmi5/ui';
import { RC5Context } from '../state/course/RC5Context';
import { useContext, useEffect, useMemo, useState } from 'react';
import { Alert, Box, TextField, Typography } from '@mui/material';
import { GitContext } from '../state/session/GitContext';
import {
  AuthorError,
  SavedCourseHiddenError,
} from '../services/course/authorError';
import { useAccountOfProject } from '../services/git/savedAccounts';
import { useRapidCmi5Opts } from '../state/session/RapidCmi5OptsContext';

import { RootState } from '../state/store/store';
import { RepoState } from '../state/store/repoManagerReducer';
import {
  type BlockPlace,
  updateDirtyDisplay,
} from '../state/store/courseBuilderReducer';
import SaveCourseForm from '../design-tools/course-builder/modals/courses/SaveCourseForm';
import { SuperSaveFormType } from '../state/dialogs/CourseBuilderApiTypes';
import SelectGitDialogs from '../design-tools/course-builder/modals/git/SelectGitDialogs';
import { SignInLookupDialog } from './SignInLookupDialog';

export default function RC5Modals() {
  const modalObj = useSelector(modal);
  const dispatch = useDispatch();
  const {
    deleteLesson,
    discardLessonChanges,
    discardUnsavedFields,
    sendMessage,
  } = useContext(RC5Context);
  const [isDiscarding, setIsDiscarding] = useState(false);
  const canDiscardCourse = modalObj.meta?.canDiscardCourse === true;
  const canDiscardFields = modalObj.meta?.canDiscardFields === true;
  const {
    currentGitConfig,
    deletingCourse,
    getRemoteTarget,
    handleDeleteCourse,
    handleDeleteCurrentRepo,
  } = useContext(GitContext);
  const { userAuth: currentAuth } = useRapidCmi5Opts();
  const isSaveOpen =
    modalObj.type === saveCourseFileModalId ||
    modalObj.type === saveCourseFileBeforeModalId;
  const {
    ready: isAccountReady,
    account,
    destination,
  } = useAccountOfProject(
    isSaveOpen ? 'push' : undefined,
    currentAuth?.gitAccounts,
    getRemoteTarget,
  );

  const { currentBranch }: RepoState = useSelector(
    (state: RootState) => state.repoManager,
  );

  // cache user preferences in save form data
  const [superSaveDataCache, setSuperDataCache] = useState<Pick<
    SuperSaveFormType,
    'shouldAutoCommit' | 'shouldAutoPush'
  > | null>(null);

  // #region delete confirmation
  const [confirmationName, setConfirmationName] = useState('');
  const [hasInteracted, setHasInteracted] = useState(false);

  // Reset when modal opens
  useEffect(() => {
    if (modalObj.type === deleteRepoModalId) {
      setConfirmationName('');
      setHasInteracted(false);
    }
  }, [modalObj.type]);

  const isNameMatch =
    confirmationName.toLowerCase() === modalObj?.name?.toLowerCase();

  const forceDisableSubmit = modalObj?.meta?.confirmNameOnDelete
    ? !isNameMatch
    : false;

  // Only show error after user has started typing
  const nameConfirmedError =
    hasInteracted && !isNameMatch && confirmationName.length > 0
      ? 'You must enter name to match item ...'
      : '';

  /**
   * Format message for named delete item
   */
  const confirmMessage = (
    itemName: string,
    promptMessage: string,
    confirmNameOnDelete = false,
    confirmItemLabel = 'item name',
    permanentWarning = 'This action is permanent!',
  ) => {
    return (
      <>
        {promptMessage}
        {itemName && promptMessage.indexOf('named') >= 0 && (
          <>
            {confirmNameOnDelete ? (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'row',
                }}
              >
                <ButtonCopyText
                  label={
                    <Typography
                      color="textPrimary"
                      variant="body1"
                      sx={{
                        paddingBottom: '2px',
                        paddingRight: '4px',
                        height: 'auto',
                      }}
                    >
                      <strong>{itemName}</strong>
                    </Typography>
                  }
                  name="copy-name"
                  data-testid="copy-name"
                  text={itemName}
                  tooltip={'Copy Name'}
                  iconColor="primary"
                />
                ?
              </div>
            ) : (
              <>
                <strong>{itemName}</strong>?
              </>
            )}
          </>
        )}
        <div>
          {confirmNameOnDelete
            ? `
    Confirm ${confirmItemLabel} below...`
            : `${permanentWarning}`}
        </div>
      </>
    );
  };
  // #endregion

  /**
   * Close modal
   */
  const handleCloseModal = () => {
    // clear confirmation name in case of reopen
    setConfirmationName('');
    dispatch(setModal({ type: '', id: null, name: null }));
  };

  /**
   * Handles the warning buttons. A slide that cannot be stored offers to
   * reload the saved course, which drops the edits that block the author. A
   * field with text that its block refuses offers to drop only that text.
   */
  const handleWarningAction = async (whichButton: number) => {
    if (!canDiscardCourse || whichButton !== 0) {
      handleCloseModal();
      // This can open a warning of its own, so the question closes first.
      if (canDiscardFields && whichButton === 0) discardUnsavedFields();
      return;
    }

    setIsDiscarding(true);
    try {
      await discardLessonChanges(modalObj.meta?.canCloseCourse === true);
      dispatch(updateDirtyDisplay({ counter: 0 }));
      handleCloseModal();
    } catch (error) {
      console.error('Failed to discard course changes', error);
      dispatch(
        setModal({
          type: warningModalId,
          id: null,
          name: null,
          meta: {
            title: 'Cannot Discard Changes',
            // The same button then closes the course.
            canDiscardCourse: error instanceof SavedCourseHiddenError,
            canCloseCourse: error instanceof SavedCourseHiddenError,
            message:
              error instanceof AuthorError
                ? error.message
                : 'The saved course could not be loaded. Your changes are still open.',
          },
        }),
      );
    } finally {
      setIsDiscarding(false);
    }
  };

  const handleDeleteActions = async (
    type: string,
    whichButton: number,
    meta?: {
      lessonIndex?: number;
      openedFor?: BlockPlace;
      coursePath?: string;
    },
  ) => {
    handleCloseModal();

    if (whichButton === 0) {
      return;
    }

    if (whichButton === 1) {
      switch (type) {
        case deleteLessonModalId:
          if (meta?.lessonIndex !== undefined)
            deleteLesson(meta.lessonIndex, meta.openedFor);
          break;
        case deleteCourseModalId:
          if (meta?.coursePath) await handleDeleteCourse(meta.coursePath);
          break;
        case deleteRepoModalId:
          await handleDeleteCurrentRepo();
          break;
      }
    }

    //REF dispatch(updateDirtyDisplay({ counter: 0 }));
  };

  const handleModalResponse = (
    modalId: string,
    buttonAction: number,
    data?: SuperSaveFormType,
    shouldStay = false,
  ) => {
    if (modalId === saveCourseFileModalId) {
      // Only the switches stay here, because the form also holds a token.
      setSuperDataCache(
        data
          ? {
              shouldAutoCommit: data.shouldAutoCommit,
              shouldAutoPush: data.shouldAutoPush,
            }
          : null,
      );
    }
    handleCloseModal();
    if (modalObj.meta.notify && !shouldStay) {
      const { slide } = modalObj.meta;
      // The save that just finished can have changed the slide the author saw.
      const isSaved = buttonAction === 2;
      sendMessage({
        type: modalObj.meta.notify,
        meta:
          slide && isSaved
            ? { ...modalObj.meta, slide: { ...slide, shownText: undefined } }
            : modalObj.meta,
      });
      return;
    }
  };

  const defaultSaveData = useMemo(() => {
    const theDefaultData: SuperSaveFormType = {
      commit: {
        ...defaultCommitData,
        authorEmail: currentGitConfig?.authorEmail?.toLowerCase(),
        authorName: currentGitConfig?.authorName,
        // A project can be open without a branch, and the commit then names none.
        branch: currentBranch || '',
        commitMessage: '',
      },
      push: {
        repoUsername: account?.username || '',
        repoPassword: account?.password || '',
        branch: currentBranch || 'main',
        force: false,
      },
      shouldAutoCommit: superSaveDataCache
        ? superSaveDataCache.shouldAutoCommit
        : true,
      shouldAutoPush: superSaveDataCache
        ? superSaveDataCache.shouldAutoPush
        : true,
    };

    return theDefaultData;
  }, [
    account,
    currentGitConfig?.authorEmail,
    currentGitConfig?.authorName,
    superSaveDataCache,
    currentBranch,
  ]);

  return (
    // eslint-disable-next-line react/jsx-no-useless-fragment
    <>
      {/* delete course, which covers the editor until the deletion has settled */}
      {(deletingCourse || modalObj.type === deleteCourseModalId) && (
        <ModalDialog
          testId={deleteCourseModalId}
          buttons={['Cancel', 'Delete']}
          dialogProps={{ open: true }}
          disableButtons={!!deletingCourse}
          message={
            deletingCourse ? (
              <>
                The course <strong>{deletingCourse}</strong> is being deleted.
                You can go on when this has finished.
              </>
            ) : (
              confirmMessage(modalObj?.name || '', modalObj.meta?.message || '')
            )
          }
          specialCancelLayout="2%"
          title={
            deletingCourse ? 'Delete Course' : modalObj.meta?.title || 'Warning'
          }
          handleAction={async (whichButton) => {
            await handleDeleteActions(
              deleteCourseModalId,
              whichButton,
              modalObj.meta,
            );
          }}
          maxWidth="xs"
        />
      )}
      {modalObj.type !== '' && (
        <>
          <SelectGitDialogs />
          {isSaveOpen && !isAccountReady && (
            <SignInLookupDialog
              title={modalObj.meta?.title}
              onCancel={handleCloseModal}
            />
          )}
          {/* prompt apply changes to code editor view */}
          {modalObj.type === saveCourseFileModalId && isAccountReady && (
            <SaveCourseForm
              defaultData={defaultSaveData}
              destination={destination}
              modalObj={modalObj}
              handleCloseModal={handleCloseModal}
              handleModalAction={handleModalResponse}
            />
          )}

          {/* prompt apply changes before course settings or something that   */}
          {isAccountReady && (
            <SaveCourseForm
              defaultData={{
                ...defaultSaveData,
              }}
              destination={destination}
              modalId={saveCourseFileBeforeModalId}
              modalObj={modalObj}
              handleCloseModal={handleCloseModal}
              handleModalAction={handleModalResponse}
            />
          )}
          {/* leave a field with text that its block refuses */}
          <ModalDialog
            testId={leaveFieldModalId}
            buttons={['Leave without saving', 'Stay']}
            dialogProps={{ open: modalObj.type === leaveFieldModalId }}
            message={modalObj.meta?.message || ''}
            title={modalObj.meta?.title || 'Warning'}
            handleAction={(whichButton) =>
              handleModalResponse(
                leaveFieldModalId,
                whichButton,
                undefined,
                whichButton !== 0,
              )
            }
            maxWidth="xs"
          />
          {/* delete lesson */}
          <ModalDialog
            testId={deleteLessonModalId}
            buttons={['Cancel', 'Delete']}
            dialogProps={{
              open: modalObj.type === deleteLessonModalId,
            }}
            message={confirmMessage(
              modalObj?.name || '',
              modalObj.meta?.message || '',
            )}
            specialCancelLayout="2%"
            title={modalObj.meta?.title || 'Warning'}
            handleAction={(whichButton) =>
              handleDeleteActions(
                deleteLessonModalId,
                whichButton,
                modalObj.meta,
              )
            }
            maxWidth="xs"
          />
          {/* delete repo */}
          <ModalDialog
            testId={deleteRepoModalId}
            buttons={['Cancel', 'Delete']}
            dialogProps={{
              open: modalObj.type === deleteRepoModalId,
            }}
            disableSubmit={forceDisableSubmit}
            message={confirmMessage(
              modalObj?.name || '',
              modalObj.meta?.message || '',
              true,
              'project name',
              modalObj?.meta?.permanentWarning,
            )}
            specialCancelLayout="2%"
            title={modalObj.meta?.title || 'Warning'}
            handleAction={async (whichButton) => {
              await handleDeleteActions(
                deleteRepoModalId,
                whichButton,
                modalObj.meta,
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
                placeholder={'Type item name here...'}
                onChange={(event) => {
                  const newEntry = event.target.value;
                  setConfirmationName(newEntry);
                  if (!hasInteracted) {
                    setHasInteracted(true);
                  }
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

          {/* warning */}
          <ModalDialog
            testId={warningModalId}
            buttons={
              canDiscardCourse
                ? ['Discard all unsaved course changes', 'Ok']
                : canDiscardFields
                  ? ['Discard this text', 'Ok']
                  : ['Ok']
            }
            disableButtons={isDiscarding}
            dialogProps={{
              open: modalObj.type === warningModalId,
            }}
            message={modalObj.meta?.message || ''}
            title={modalObj.meta?.title || 'Warning'}
            handleAction={handleWarningAction}
            maxWidth={canDiscardCourse || canDiscardFields ? 'sm' : 'xs'}
          />
        </>
      )}
    </>
  );
}
