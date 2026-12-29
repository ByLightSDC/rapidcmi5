import {
  ModalDialog,
  FormControlTextField,
  FormControlUIProvider,
  FormStateType,
  MiniForm,
  FormControlCheckboxField,
  FormControlPassword,
  CommonAppModalState,
  NAME_GROUP_OPT,
  useToaster,
} from '@rapid-cmi5/ui';
import Grid from '@mui/material/Grid2';

import { Alert } from '@mui/material';
import * as yup from 'yup';

import { UseFormReturn } from 'react-hook-form';
import { MessageType } from '../../../../state/dialogs/CourseBuilderTypes';
import { SuperSaveFormType } from '../../../../state/dialogs/CourseBuilderApiTypes';

import {
  cacheWarning,
  saveCourseFileModalId,
  unsavedFieldMessage,
} from '../../../../state/dialogs/constants';
import {
  currentRepoAccessObjectSel,
  fsType,
} from '../../../../state/store/repoManagerReducer';
import { SavedCourseHiddenError } from '../../../../services/course/authorError';
import { slidesLeftOutMessage } from '../../../../services/course/messages';
import { getFsInstance } from '../../../../services/storage/gitFsInstance';
import { hasFieldChanges } from '../../../../services/storage/unsavedText';
import { useContext, useEffect, useRef, useState } from 'react';
import { GitContext } from '../../../../state/session/GitContext';
import { statusNotReadAfterSaveMessage } from '../../../../state/session/constants';
import { useDispatch, useSelector } from 'react-redux';
import {
  errorMessage,
  SlideChangedError,
  StagingNotConfirmedError,
} from '../../../../services/git/gitErrors';
import type { Destination } from '../../../../services/git/destinations';
import { useDestination } from '../../../../services/git/savedAccounts';
import { RC5Context } from '../../../../state/course/RC5Context';
import {
  courseOperations,
  hasRefusedSave,
  filesLeftToStage,
  hasUnfinishedSave,
  keepSavedSlides,
  setFilesLeftToStage,
  updateDirtyDisplay,
} from '../../../../state/store/courseBuilderReducer';

/** What the author can go on to after a save that closes the open slide. */
const leavingActions: unknown[] = [
  MessageType.navigate,
  MessageType.changeCourse,
  MessageType.createCourse,
];

export function SaveCourseForm({
  defaultData,
  destination: openedDestination,
  modalId = saveCourseFileModalId,
  modalObj,
  handleCloseModal,
  handleModalAction,
}: {
  defaultData: SuperSaveFormType;
  /** Where the project goes when the dialog is opened, once that is known. */
  destination?: Destination;
  modalId?: string;
  modalObj: CommonAppModalState;
  handleCloseModal: () => void;
  handleModalAction: (
    modalId: string,
    buttonAction: number,
    data?: SuperSaveFormType,
    shouldStay?: boolean,
  ) => void;
}) {
  const {
    handleCommit,
    handlePushRepo,
    handleStageAll,
    isRepoConnectedToRemote,
    checkError,
  } = useContext(GitContext);
  const {
    discardLessonChanges,
    getUnsavedFieldMessage,
    getUnsavedPartMessage,
    saveCourseFile,
  } = useContext(RC5Context);

  const displayToaster = useToaster();
  const dispatch = useDispatch();
  const repo = useSelector(currentRepoAccessObjectSel);
  const courseOperationsSet = useSelector(courseOperations);
  const leftFiles = useSelector(filesLeftToStage);
  const isDiscardBlocked = useSelector(hasUnfinishedSave);
  const isSaveRefused = useSelector(hasRefusedSave);

  const [superSaveData, setSuperData] =
    useState<SuperSaveFormType>(defaultData);

  const form = useRef<UseFormReturn>();
  const { destinationNotice, runWithDestination } = useDestination(
    openedDestination,
    () => {
      setSuperData((before) => ({
        ...before,
        push: { ...before.push, repoUsername: '', repoPassword: '' },
      }));
      // The form keeps its own values while it has an edit, and its next auto
      // save would put the earlier sign-in back. Marked as an edit, so that the
      // same sign-in counts as a new one when the author enters it again.
      const edit = { shouldDirty: true };
      form.current?.setValue('push.repoUsername', '', edit);
      form.current?.setValue('push.repoPassword', '', edit);
    },
  );

  const [saveError, setSaveError] = useState<[string, string?] | null>(null);
  const [saveProgressMessage, setSaveProgressMessage] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  // A save reports its files only once, so they are kept until they are staged.
  const filesToStage = useRef<string[]>([]);
  // The author was told that another discard closes the course.
  const canCloseCourse = useRef(false);
  // Saving clears the operations before a retry, even if the author cleared the message.
  const hadChangeList = useRef(false);
  const readForm = useRef<() => Partial<SuperSaveFormType>>();
  const isOpen = modalObj.type === modalId;
  useEffect(() => {
    // Another project can be open the next time that the form is shown.
    if (isOpen) return;
    filesToStage.current = [];
    canCloseCourse.current = false;
    hadChangeList.current = false;
    setSaveError(null);
  }, [isOpen]);

  const handleFormChanges = (data: SuperSaveFormType) => {
    setSuperData(data);
  };

  // This use effect generates a standard default commit based on the files added, edited, or deleted
  useEffect(() => {
    const courseOperationsList = Object.entries(courseOperationsSet).map(
      ([filepath, operation]) =>
        'File: ' + filepath + ', Operation: ' + operation,
    );
    const defaultCommit = courseOperationsList.join('\n');
    if (defaultCommit) hadChangeList.current = true;

    setSuperData((prev) => {
      if (prev.commit.commitMessage || !defaultCommit) return prev;
      return {
        ...prev,
        commit: { ...prev.commit, commitMessage: defaultCommit },
      };
    });
  }, [courseOperationsSet]);

  /** Tells the author when a save has to wait for other work on the project. */
  const waitFor = async (otherWork: Promise<unknown> | undefined) => {
    if (!otherWork) return;
    setSaveProgressMessage('Waiting for Other Project Work...');
    await otherWork;
  };

  const handleSaveFileActions = async (whichButton: number) => {
    if (isSaving) return;
    setSaveError(null);
    let shouldStay = false;
    // The form passes a change on after a delay, and Save can come before that.
    // So a save does what the form shows at this moment. A form that is still
    // loading has no values yet.
    const choices: SuperSaveFormType = structuredClone({
      ...superSaveData,
      ...readForm.current?.(),
    });
    if (whichButton === 0) {
      setIsSaving(true);
      try {
        await discardLessonChanges(canCloseCourse.current);
      } catch (e) {
        canCloseCourse.current = e instanceof SavedCourseHiddenError;
        setSaveError([
          e instanceof Error ? e.message : 'Unable to discard the changes.',
        ]);
        return;
      } finally {
        setIsSaving(false);
      }
      dispatch(updateDirtyDisplay({ counter: 0 }));
    } else if (whichButton === 1) {
      handleCloseModal();
      return;
    } else if (whichButton === 2) {
      setIsSaving(true);
      const commit = choices.shouldAutoCommit;
      const push = choices.shouldAutoPush && isRepoConnectedToRemote;
      let step: 'save' | 'stage' | 'commit' | 'push' = 'save';
      let successMessage = 'Files Saved Locally';
      let leftOutMessage = '';
      // The steps after which the Git status could not be read.
      const unreadAfter = new Set<string>();
      // The save clears the list of changed slides that this message needs.
      const unsavedPartMessage = getUnsavedPartMessage();
      let areFilesWritten = false;
      try {
        const fs = getFsInstance();
        const browserProject =
          !fs.isElectron && repo?.fileSystemType === fsType.inBrowser;
        if (browserProject) await waitFor(fs.runningSaves);
        setSaveProgressMessage('Saving Project Files...');

        const changedFiles = await saveCourseFile();
        areFilesWritten = true;
        step = 'stage';

        setSaveProgressMessage('Staging Files...');
        filesToStage.current = [
          ...new Set([
            ...(leftFiles ?? []),
            ...filesToStage.current,
            ...changedFiles,
          ]),
        ];
        // The author can close the dialog after a failure, and a save reports
        // its files only once. So the slides wait for the next save, with the
        // text that this save wrote.
        dispatch(keepSavedSlides(filesToStage.current));

        // A fetch can hold the browser Git queue indefinitely. Leave staging
        // for an explicit retry so closing the dialog cannot commit later.
        if (browserProject && fs.runningGitWork) {
          throw new Error(
            'Your files are saved. Git is still busy in this browser. Choose Save again when it finishes to stage your changes.',
          );
        }
        try {
          const leftOut = await handleStageAll(
            false,
            filesToStage.current,
            true,
          );
          if (leftOut?.length) leftOutMessage = slidesLeftOutMessage(leftOut);
        } catch (error) {
          if (error instanceof StagingNotConfirmedError) {
            throw new Error(`Your files are saved. ${error.message}`);
          }
          // The same attempt would be refused again, so the author closes the
          // dialog, and the other files wait for the next save.
          const isSlideChanged = error instanceof SlideChangedError;
          if (isSlideChanged)
            dispatch(setFilesLeftToStage(filesToStage.current));
          const advice = isSlideChanged
            ? ''
            : ' Choose Save to stage them again.';
          throw new Error(
            `Your files are saved, but not staged in Git. ${errorMessage(error)}${advice}`,
          );
        }
        filesToStage.current = [];
        dispatch(setFilesLeftToStage([]));

        if (commit) {
          step = 'commit';
          setSaveProgressMessage('Committing Changes...');
          const { commit: commitForm } = choices;
          await handleCommit(
            commitForm.commitMessage || hadChangeList.current
              ? commitForm
              : { ...commitForm, commitMessage: 'Save course' },
            'save',
            () => unreadAfter.add('commit'),
          );
          successMessage = 'Files Saved & Committed Locally';
        }

        if (push) {
          step = 'push';
          setSaveProgressMessage('Pushing to Remote...');
          // Never log choices.push: it carries the git password/token
          await runWithDestination((destination) =>
            handlePushRepo({ ...choices.push, destination }, () =>
              unreadAfter.add('push'),
            ),
          );
          successMessage = commit
            ? 'Files Saved, Committed & Pushed to Remote'
            : 'Files Saved Locally. Only earlier commits were pushed. These edits are not committed';
        }
      } catch (e) {
        const description = {
          save: "Couldn't confirm the save.",
          stage: '',
          commit:
            "Your files are saved and staged. Couldn't confirm the commit.",
          push: commit
            ? 'Your files are saved and committed locally.'
            : 'Your files are saved locally and were not committed.',
        }[step];
        const message = errorMessage(
          e,
          'The operation could not be completed.',
        );
        const detail = [
          description,
          step === 'push' &&
            !/push/i.test(message) &&
            'Push was not confirmed.',
          (step === 'save' || step === 'stage') &&
            commit &&
            'Commit did not run.',
          step !== 'push' && push && 'Push did not run.',
          unreadAfter.size > 0 && statusNotReadAfterSaveMessage,
          leftOutMessage,
          step !== 'save' && unsavedPartMessage,
        ]
          .filter(Boolean)
          .join(' ');
        // A staging refusal already states what was saved.
        const [first, last] =
          step === 'stage' ? [message, detail] : [detail, message];
        // The files are saved without the text in the field, whatever failed.
        const fieldMessage = areFilesWritten && getUnsavedFieldMessage();
        setSaveError([
          first,
          fieldMessage
            ? `${last && last.replace(/\.?$/, '.')} ${fieldMessage}`.trim()
            : last,
        ]);
        return;
      } finally {
        setIsSaving(false);
      }
      const fieldMessage = getUnsavedFieldMessage();
      // The field closes with the slide, and its text would go with it.
      shouldStay =
        leavingActions.includes(modalObj.meta?.notify) && !!fieldMessage;
      const warning = [
        // A later step that read the status makes an earlier failure obsolete.
        unreadAfter.has(step) && statusNotReadAfterSaveMessage,
        leftOutMessage,
        unsavedPartMessage,
        fieldMessage ?? (hasFieldChanges() && unsavedFieldMessage),
      ]
        .filter(Boolean)
        .join(' ');
      displayToaster({
        message: warning ? `${successMessage}. ${warning}` : successMessage,
        severity: warning || (push && !commit) ? 'warning' : 'success',
      });
    }

    handleModalAction(modalId, whichButton, choices, shouldStay);
  };

  const validationSchema = yup.object().shape({
    username: NAME_GROUP_OPT,
  });

  /**
   * Returns form fields unique to this form
   * @param {UseFormReturn} formMethods React hook form methods
   * @param {FormStateType} formState React hook form state fields (ex. errors, isValid)
   * @return {JSX.Element} Render elements
   */
  const getFormFields = (
    formMethods: UseFormReturn,
    formState: FormStateType,
  ): JSX.Element => {
    form.current = formMethods;
    const { control, getValues, watch } = formMethods;
    const { errors } = formState;
    readForm.current = getValues;

    const theData = getValues();
    if (Object.keys(theData).length === 0) {
      return <div />;
    }

    const shouldCommit = watch('shouldAutoCommit');
    const shouldPush = watch('shouldAutoPush');
    return (
      <>
        {/* {!isRepoConnectedToRemote && (
          <>

            <Grid size={12}>
              <Alert severity="warning">
                <Stack direction="column">
                  It is highly recommended that you use Version Control to back
                  up your work.
                  <ButtonMinorUi
                    sx={{ marginTop: 1, paddingRight: 1, maxWidth: '200px' }}
                    color="warning"
                    startIcon={<AddIcon />}
                    onClick={handleAddRemoteBeforeSave}
                  >
                    Add Remote
                  </ButtonMinorUi>
                </Stack>
              </Alert>
            </Grid>
          </>
        )} */}

        <>
          {shouldCommit && (
            <Grid size={11.5}>
              <FormControlTextField
                control={control}
                error={Boolean(errors?.commit?.commitMessage)}
                helperText={errors?.commit?.commitMessage?.message}
                name="commit.commitMessage"
                required
                label="Commit Message"
                multiline={true}
                maxRows={8}
                readOnly={false}
              />
            </Grid>
          )}
          <Grid
            size={12}
            sx={{
              display: 'flex',
              flexDirection: 'row',
            }}
          >
            <FormControlCheckboxField
              control={control}
              name={'shouldAutoCommit'}
              label="Commit Changes"
              infoText={cacheWarning}
            />
            {isRepoConnectedToRemote && (
              <FormControlCheckboxField
                control={control}
                name={'shouldAutoPush'}
                label="Push to Remote"
                infoText={
                  <>
                    Push commits to the linked remote repository
                    <br />
                    <i>{destinationNotice}</i>
                  </>
                }
              />
            )}
          </Grid>
          {shouldPush && isRepoConnectedToRemote && (
            <>
              <Grid size={6}>
                <FormControlTextField
                  control={control}
                  error={Boolean(errors?.push?.repoUsername)}
                  helperText={errors?.push?.repoUsername?.message}
                  name="push.repoUsername"
                  autoComplete="username"
                  placeholder="user.name"
                  required
                  label="User Name"
                  readOnly={false}
                />
              </Grid>
              <Grid size={6}>
                <FormControlPassword
                  control={control}
                  error={Boolean(errors?.push?.repoPassword)}
                  helperText={errors?.push?.repoPassword?.message}
                  name="push.repoPassword"
                  placeholder="personal access token"
                  required
                  label="Password"
                  readOnly={false}
                />
              </Grid>
            </>
          )}
        </>

        {isDiscardBlocked && (
          <Grid size={12}>
            <Alert severity="warning">
              The last save stopped part way, so the files on disk do not match
              the course yet. Do not reload the page until a save succeeds.
              Discard is not available until then.
            </Alert>
          </Grid>
        )}

        {isSaveRefused && !isDiscardBlocked && (
          <Grid size={12}>
            <Alert severity="warning">
              The last save failed, so your changes may only be in this tab. Do
              not reload the page until a save succeeds.
            </Alert>
          </Grid>
        )}

        {isRepoConnectedToRemote === null && checkError && (
          <Grid size={12}>
            <Alert severity="warning" role="status">
              Couldn't check the remote settings. This save will stay local.
            </Alert>
          </Grid>
        )}

        {saveError && (
          <Grid size={12}>
            <Alert
              onClose={() => {
                setSaveError(null);
                setSaveProgressMessage('');
              }}
              severity="error"
            >
              <div>{saveError[0]} </div>
              {saveError[1] && <div>{saveError[1]}</div>}
            </Alert>
          </Grid>
        )}
      </>
    );
  };

  return (
    <ModalDialog
      testId={modalId}
      buttons={['Discard', 'Cancel', 'Save']}
      dialogProps={{
        fullWidth: true,
        open: modalObj.type === modalId,
      }}
      disableButtons={isSaving}
      disabledButtons={isDiscardBlocked ? ['Discard'] : []}
      handleAction={handleSaveFileActions}
      maxWidth={saveError ? 'lg' : 'sm'}
    >
      <FormControlUIProvider>
        <MiniForm
          autoSaveDebounceTime={100}
          dataCache={superSaveData}
          doAction={handleFormChanges}
          formTitle={modalObj?.meta?.title || 'Save Changes?'}
          formWidth="100%"
          getFormFields={getFormFields}
          instructions={destinationNotice}
          isOverrideSubmitting={isSaving}
          savingButtonText={saveProgressMessage}
          submitButtonText="Save"
          shouldAutoSave={true}
          shouldOverrideIsSubmitting={true}
          shouldShowAutoSaveIndicator={false}
          shouldDisplaySave={false}
          showInternalError={true}
          successToasterMessage="Saved Successfully"
          validationSchema={validationSchema}
        />
      </FormControlUIProvider>
    </ModalDialog>
  );
}

export default SaveCourseForm;
