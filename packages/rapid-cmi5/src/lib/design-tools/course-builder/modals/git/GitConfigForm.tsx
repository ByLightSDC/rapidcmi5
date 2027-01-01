/* eslint-disable react/jsx-no-useless-fragment */
import {
  FormControlPassword,
  FormControlTextField,
  FormControlUIProvider,
  FormStateType,
  GIT_URL_GROUP,
  MiniForm,
  ModalDialog,
} from '@rapid-cmi5/ui';
import * as yup from 'yup';

import { CommonAppModalState } from '@rapid-cmi5/ui';

import Grid from '@mui/material/Grid2';

import { UseFormReturn } from 'react-hook-form';

import { EMAIL_GROUP_OPT, NAME_GROUP_OPT } from '@rapid-cmi5/ui';
import { useContext } from 'react';
import { Alert, Typography } from '@mui/material';
import { setGitConfigModalId } from '../../../../state/dialogs/constants';
import type { GitConfigType } from '../../../../services/git/types';
import { checkRemoteUrl } from '../../../../features/projects/remoteUrl';
import { GitContext } from '../../../../state/session/GitContext';

export function GitConfigForm({
  defaultData,
  modalObj,
  handleCloseModal,
  handleModalAction,
}: {
  defaultData: GitConfigType;
  modalObj: CommonAppModalState;
  handleCloseModal: () => void;
  handleModalAction: (
    modalId: string,
    buttonAction: number,
    data?: GitConfigType,
  ) => void;
}) {
  const { handleGitSetConfig } = useContext(GitContext);
  const { isRepoConnectedToRemote } = useContext(GitContext);

  const validationSchema = yup.object().shape({
    remoteRepoUrl: yup.lazy((value) =>
      typeof value === 'string' &&
      value === defaultData.remoteRepoUrl &&
      'url' in checkRemoteUrl(value)
        ? yup.string().strict()
        : GIT_URL_GROUP(false).resolve({ value }),
    ),
    authorEmail: EMAIL_GROUP_OPT,
    username: NAME_GROUP_OPT,
  });

  const onCancel = () => {
    handleCloseModal();
  };

  const onClose = () => {
    handleCloseModal();
  };

  const onResponse = (isSuccess: boolean, data: GitConfigType) => {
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
          <Typography variant="caption">Commit Settings</Typography>
        </Grid>
        <Grid size={6}>
          <FormControlTextField
            control={control}
            error={Boolean(errors?.authorName)}
            helperText={errors?.authorName?.message}
            name="authorName"
            label="Author Name"
            placeholder="Alex Morgan"
            readOnly={false}
          />
        </Grid>
        <Grid size={6}>
          <FormControlTextField
            control={control}
            error={Boolean(errors?.authorEmail)}
            helperText={errors?.authorEmail?.message}
            name="authorEmail"
            label="Email"
            placeholder="name@example.com"
            readOnly={false}
          />
        </Grid>
        <Grid size={12}>
          <Typography variant="caption">Remote Repository</Typography>
        </Grid>
        <Grid size={{ xs: 12, sm: 6 }}>
          <FormControlTextField
            control={control}
            error={Boolean(errors?.username)}
            helperText={errors?.username?.message}
            name="username"
            autoComplete="username"
            label="User name"
            placeholder="user.name"
            readOnly={false}
          />
        </Grid>
        <Grid size={{ xs: 12, sm: 6 }}>
          <FormControlPassword
            control={control}
            error={Boolean(errors?.password)}
            helperText={errors?.password?.message}
            name="password"
            label="Personal access token"
            readOnly={false}
          />
        </Grid>

        <Grid size={12}>
          <FormControlTextField
            control={control}
            error={Boolean(errors?.remoteRepoUrl)}
            helperText={errors?.remoteRepoUrl?.message}
            name="remoteRepoUrl"
            label="Remote Repository URL"
            placeholder="https://example.com/course.git"
            readOnly={false}
            multiline
          />
        </Grid>
        {isRepoConnectedToRemote === null && (
          <Alert severity="warning">Couldn't check the remote settings.</Alert>
        )}
        {isRepoConnectedToRemote === false && (
          <Alert severity="warning">
            When adding a new remote, the repository MUST be blank. Please
            ensure there is no README file before you add the remote.
          </Alert>
        )}
      </>
    );
  };

  return (
    <ModalDialog
      inset
      title="Project Settings"
      testId={setGitConfigModalId}
      buttons={[]}
      dialogProps={{
        open: modalObj.type === setGitConfigModalId,
      }}
      maxWidth="sm"
    >
      <FormControlUIProvider>
        <MiniForm
          dataCache={defaultData}
          doAction={handleGitSetConfig}
          getFormFields={getFormFields}
          instructions=""
          successToasterMessage="Project settings saved"
          onClose={onClose}
          onCancel={onCancel}
          onResponse={onResponse}
          validationSchema={validationSchema}
        />
      </FormControlUIProvider>
    </ModalDialog>
  );
}

export default GitConfigForm;
