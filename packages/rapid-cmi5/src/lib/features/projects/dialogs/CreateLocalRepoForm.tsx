/* eslint-disable react/jsx-no-useless-fragment */
import {
  FormControlPassword,
  FormControlTextField,
  FormControlUIProvider,
  FormStateType,
  MiniForm,
  ModalDialog,
  ViewExpander,
} from '@rapid-cmi5/ui';
import * as yup from 'yup';

import { CommonAppModalState } from '@rapid-cmi5/ui';

import Grid from '@mui/material/Grid2';

import { UseFormReturn } from 'react-hook-form';
import { GitUserConfig } from '@rapid-cmi5/cmi5-build-common';

import { GIT_URL_GROUP, NAME_GROUP } from '@rapid-cmi5/ui';
import { MutableRefObject, useContext, useEffect, useRef } from 'react';
import { Alert, Typography } from '@mui/material';

import CheckIcon from '@mui/icons-material/Check';
import ReportProblemIcon from '@mui/icons-material/ReportProblem';
import { createLocalRepoModalId } from '../../../state/dialogs/constants';
import { CreateLocalRepoType } from '../../../state/dialogs/CourseBuilderApiTypes';
import { GitContext } from '../../../state/session/GitContext';
import { useRapidCmi5Opts } from '../../../state/session/RapidCmi5OptsContext';
import { useAccountOfTypedUrl } from '../../../services/git/savedAccounts';
import {
  TypedAuthor,
  typedFields,
  useProposedAuthor,
} from './useProposedAuthor';

const validationSchema = yup.object().shape({
  repoDirName: NAME_GROUP,
  repoRemoteUrl: GIT_URL_GROUP(false),
  repoBranch: NAME_GROUP,
  authorName: NAME_GROUP,
  authorEmail: NAME_GROUP,
});

function CreateLocalRepoFields({
  author,
  formMethods,
  formState,
  typedAuthor,
}: {
  author: GitUserConfig;
  formMethods: UseFormReturn;
  formState: FormStateType;
  typedAuthor: MutableRefObject<TypedAuthor>;
}) {
  useProposedAuthor(formMethods, author, typedAuthor);
  const { control, getValues, setValue, watch } = formMethods;
  const { errors } = formState;
  const { userAuth } = useRapidCmi5Opts();
  const leaveUrl = useAccountOfTypedUrl(formMethods, userAuth?.gitAccounts);

  /**
   * Defaults the repo name based on a valid repo url (if not already filled in)
   */
  const watchRepoUrl = watch('repoRemoteUrl');

  const repoUrlError = errors.repoRemoteUrl;
  useEffect(() => {
    const urlError = Boolean(repoUrlError);
    const repoName = getValues('repoDirName') || '';
    if (
      !urlError &&
      watchRepoUrl &&
      watchRepoUrl.endsWith('.git') && // to prevent timing issue between typed change and error change
      repoName.length === 0
    ) {
      const lastSlash = watchRepoUrl.lastIndexOf('/');
      const defaultName = watchRepoUrl
        .substring(lastSlash + 1)
        .replace('.git', '');
      setValue('repoDirName', defaultName, { shouldValidate: true });
    }
  }, [watchRepoUrl, repoUrlError, getValues, setValue]);

  const hasRequiredErrors = Boolean(
    errors?.repoUsername ||
      errors?.repoPassword ||
      errors?.authorName ||
      errors?.authorEmail,
  );

  return (
    <>
      <Grid size={6}>
        <FormControlTextField
          control={control}
          error={Boolean(errors?.repoDirName)}
          helperText={errors?.repoDirName?.message}
          name="repoDirName"
          required
          label="New Project Name"
          readOnly={false}
        />
      </Grid>
      <Grid size={6}>
        <FormControlTextField
          control={control}
          error={Boolean(errors?.repoBranch)}
          helperText={errors?.repoBranch?.message}
          name="repoBranch"
          required
          label="Remote Branch"
          readOnly={false}
        />
      </Grid>
      <ViewExpander
        rightMenuChildren={
          hasRequiredErrors ? (
            <ReportProblemIcon color="error" fontSize="medium" />
          ) : (
            <CheckIcon color="success" fontSize="medium" />
          )
        }
        title="Git Credentials"
        defaultIsExpanded={false}
      >
        <>
          <Grid size={12}>
            <Typography variant="caption">
              Git Configuration for Tracking Changes
            </Typography>
          </Grid>

          <Grid size={6}>
            <FormControlTextField
              control={control}
              error={Boolean(errors?.authorName)}
              helperText={errors?.authorName?.message}
              name="authorName"
              required
              label="Author Name"
              placeholder="FirstName LastName"
              readOnly={false}
            />
          </Grid>
          <Grid size={6}>
            <FormControlTextField
              control={control}
              error={Boolean(errors?.authorEmail)}
              helperText={errors?.authorEmail?.message}
              name="authorEmail"
              required
              label="Email"
              placeholder="user@gmail.com"
              readOnly={false}
            />
          </Grid>
          <Grid size={{ xs: 12, sm: 6 }}>
            <FormControlTextField
              control={control}
              error={Boolean(errors?.repoUsername)}
              helperText={errors?.repoUsername?.message}
              name="repoUsername"
              autoComplete="username"
              label="User Name"
              placeholder="user.name"
              readOnly={false}
            />
          </Grid>

          <Grid size={{ xs: 12, sm: 6 }}>
            <FormControlPassword
              control={control}
              error={Boolean(errors?.repoPassword)}
              helperText={errors?.repoPassword?.message}
              name="repoPassword"
              label="Password"
              placeholder="Access token"
              readOnly={false}
            />
          </Grid>
          <Grid size={12}>
            <FormControlTextField
              control={control}
              error={Boolean(errors?.repoRemoteUrl)}
              helperText={errors?.repoRemoteUrl?.message}
              name="repoRemoteUrl"
              onBlur={leaveUrl}
              label="Remote Repository URL"
              multiline={true}
              placeholder="https://mycourserepo.git"
              readOnly={false}
              data-testid=""
            />
          </Grid>
          <Alert severity="info">
            Author name and email are required to commit changes locally.
            <br />
            User Name, Password, and Remote Repository URL are required in order
            to push changes remotely. You can change these later.
          </Alert>
        </>
      </ViewExpander>
    </>
  );
}

export function CreateLocalRepoForm({
  defaultData,
  modalObj,
  shouldOpenRepoSelectAfterClone,
  handleCloseModal,
  handleModalAction,
}: {
  defaultData: CreateLocalRepoType;
  modalObj: CommonAppModalState;
  shouldOpenRepoSelectAfterClone?: boolean;
  handleCloseModal: () => void;
  handleModalAction: (
    modalId: string,
    buttonAction: number,
    data?: CreateLocalRepoType,
  ) => void;
}) {
  const { handleCreateLocalRepo } = useContext(GitContext);
  const typedAuthor = useRef<TypedAuthor>({});

  const onCancel = () => {
    handleCloseModal();
  };

  const onClose = () => {
    handleCloseModal();
  };

  const onResponse = (isSuccess: boolean, data: CreateLocalRepoType) => {
    if (isSuccess) {
      handleModalAction(modalObj.type, 1, data);
    }
  };

  return (
    <ModalDialog
      testId={createLocalRepoModalId}
      buttons={[]}
      dialogProps={{
        open: modalObj.type === createLocalRepoModalId,
      }}
      maxWidth="sm"
    >
      <FormControlUIProvider>
        <MiniForm
          // A form without other edits takes this again when the sign-in changes.
          dataCache={{ ...defaultData, ...typedAuthor.current }}
          doAction={(req: CreateLocalRepoType) =>
            handleCreateLocalRepo(req, typedFields(typedAuthor.current))
          }
          formTitle="Create Project"
          getFormFields={(formMethods, formState) => (
            <CreateLocalRepoFields
              author={defaultData}
              formMethods={formMethods}
              formState={formState}
              typedAuthor={typedAuthor}
            />
          )}
          instructions=""
          submitButtonText="Create"
          failToasterMessage="Project Creation Failed"
          successToasterMessage="Project Created Successfully"
          onClose={onClose}
          onCancel={onCancel}
          onResponse={onResponse}
          validationSchema={validationSchema}
        />
      </FormControlUIProvider>
    </ModalDialog>
  );
}

export default CreateLocalRepoForm;
