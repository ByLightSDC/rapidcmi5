/* eslint-disable react/jsx-no-useless-fragment */
import {
  FormControlTextField,
  FormControlUIProvider,
  FormCrudType,
  FormStateType,
  MiniForm,
  ModalDialog,
} from '@rapid-cmi5/ui';
import * as yup from 'yup';

import { CommonAppModalState } from '@rapid-cmi5/ui';

import Grid from '@mui/material/Grid2';
import { UseFormReturn } from 'react-hook-form';

import { DESCRIPTION_GROUP, EMAIL_BASE, NAME_GROUP_OPT } from '@rapid-cmi5/ui';
import { useContext, useState } from 'react';
import { commitChangesModalId } from '../../../../state/dialogs/constants';
import { CreateCommitType } from '../../../../state/dialogs/CourseBuilderApiTypes';
import { CommitNotConfirmedError } from '../../../../services/course/authorError';
import type { Reviewed } from '../../../../services/git/commitRules';
import { GitContext } from '../../../../state/session/GitContext';

export function CommitForm({
  defaultData,
  modalObj,
  handleCloseModal,
  handleModalAction,
}: {
  defaultData: CreateCommitType;
  modalObj: CommonAppModalState;
  handleCloseModal: () => void;
  handleModalAction: (
    modalId: string,
    buttonAction: number,
    data?: CreateCommitType,
  ) => void;
}) {
  const { handleCommit } = useContext(GitContext);
  const [isUnconfirmed, setIsUnconfirmed] = useState(false);
  const listed = modalObj.meta?.reviewed;
  const reviewed: Reviewed | undefined = listed && {
    ...listed,
    files: new Map(listed.files),
  };

  const validationSchema = yup.object().shape({
    commitMessage: DESCRIPTION_GROUP,
    authorName: NAME_GROUP_OPT,
    authorEmail: yup.string().matches(EMAIL_BASE.regex, EMAIL_BASE.regexError),
  });

  const commit = async (req: CreateCommitType) => {
    try {
      await handleCommit(req, reviewed);
    } catch (error) {
      if (error instanceof CommitNotConfirmedError) setIsUnconfirmed(true);
      throw error;
    }
  };

  const onCancel = () => {
    handleCloseModal();
  };

  const onClose = () => {
    handleCloseModal();
  };

  const onResponse = (isSuccess: boolean, data: CreateCommitType) => {
    if (isSuccess) {
      handleModalAction(modalObj.type, 1, data);
    }
  };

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
    const { control } = formMethods;
    const { errors } = formState;
    return (
      <>
        <Grid size={12}>
          <FormControlTextField
            control={control}
            error={Boolean(errors?.commitMessage)}
            helperText={errors?.commitMessage?.message}
            name="commitMessage"
            required
            label="Commit Message"
            readOnly={false}
          />
        </Grid>

        <Grid size={12}>
          <FormControlTextField
            control={control}
            error={Boolean(errors?.authorEmail)}
            helperText={errors?.authorEmail?.message}
            name="authorEmail"
            label="Email"
            readOnly={false}
          />
        </Grid>
        <Grid size={12}>
          <FormControlTextField
            control={control}
            error={Boolean(errors?.authorName)}
            helperText={errors?.authorName?.message}
            name="authorName"
            label="Author Name"
            readOnly={false}
          />
        </Grid>
        <Grid size={12}>
          <FormControlTextField
            control={control}
            error={Boolean(errors?.branch)}
            helperText={errors?.branch?.message}
            name="branch"
            label="Branch"
            readOnly={true}
          />
        </Grid>
      </>
    );
  };

  return (
    <ModalDialog
      inset
      title={reviewed ? 'Commit All Changes' : 'Commit Staged Changes'}
      testId={commitChangesModalId}
      buttons={[]}
      dialogProps={{
        open: modalObj.type === commitChangesModalId,
      }}
      compact
    >
      <FormControlUIProvider>
        <MiniForm
          // The commit can be there, so this dialog can then only be closed.
          crudType={isUnconfirmed ? FormCrudType.view : FormCrudType.edit}
          formWidth="100%"
          showPaper={false}
          dataCache={defaultData}
          discardMessage={({ commitMessage }) =>
            commitMessage === defaultData.commitMessage
              ? undefined
              : 'Your commit message will be lost.'
          }
          doAction={commit}
          getFormFields={getFormFields}
          instructions={
            reviewed
              ? 'This commit includes every file listed in Changes, even files left unstaged in Source Control.'
              : ''
          }
          submitButtonText="Commit"
          successToasterMessage="Changes committed"
          onClose={onClose}
          onCancel={onCancel}
          onResponse={onResponse}
          validationSchema={validationSchema}
        />
      </FormControlUIProvider>
    </ModalDialog>
  );
}

export default CommitForm;
