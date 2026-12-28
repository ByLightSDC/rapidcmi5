import {
  FormControlCheckboxField,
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

import { Box } from '@mui/material';
import Grid from '@mui/material/Grid2';

import { UseFormReturn } from 'react-hook-form';
import { GitUserConfig } from '@rapid-cmi5/cmi5-build-common';

import { GIT_URL_GROUP, NAME_GROUP } from '@rapid-cmi5/ui';
import { MutableRefObject, useContext, useEffect, useRef } from 'react';

import CheckIcon from '@mui/icons-material/Check';
import ReportProblemIcon from '@mui/icons-material/ReportProblem';
import { cloneRepoModalId } from '../../../state/dialogs/constants';
import { CreateCloneType } from '../../../state/dialogs/CourseBuilderApiTypes';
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
  repoRemoteUrl: GIT_URL_GROUP(),
  repoBranch: NAME_GROUP,
  repoUsername: NAME_GROUP,
  repoPassword: NAME_GROUP,
  authorName: NAME_GROUP,
  authorEmail: NAME_GROUP,
});

function CloneRepoFields({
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
      <Grid size={8}>
        <FormControlTextField
          control={control}
          error={Boolean(errors?.repoRemoteUrl)}
          helperText={errors?.repoRemoteUrl?.message}
          name="repoRemoteUrl"
          onBlur={leaveUrl}
          required
          label="Remote Repository URL"
          multiline={false}
          readOnly={false}
        />
      </Grid>
      <Grid size={4}>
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

      <Grid size={12}>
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
          <Grid size={{ xs: 12, sm: 6 }}>
            <FormControlTextField
              control={control}
              error={Boolean(errors?.repoUsername)}
              helperText={errors?.repoUsername?.message}
              name="repoUsername"
              autoComplete="username"
              required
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
              required
              label="Password"
              placeholder="personal access token"
              readOnly={false}
            />
          </Grid>
          <Grid size={{ xs: 12, sm: 6 }}>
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
          <Grid size={{ xs: 12, sm: 6 }}>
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
          <Grid size={12}>
            <Box sx={{ display: 'flex', flexDirection: 'column' }}>
              <FormControlCheckboxField
                control={control}
                name="shallowClone"
                label="Shallow Clone"
                infoText="This improves performance for large repos by cloning only
                the most recent history"
              />
            </Box>
          </Grid>
        </>
      </ViewExpander>
    </>
  );
}

export function CloneRepoForm({
  defaultData,
  modalObj,
  handleCloseModal,
  handleModalAction,
}: {
  defaultData: CreateCloneType;
  modalObj: CommonAppModalState;
  handleCloseModal: () => void;
  handleModalAction: (
    modalId: string,
    buttonAction: number,
    data?: CreateCloneType,
  ) => void;
}) {
  const { handleCloneRepo } = useContext(GitContext);
  const typedAuthor = useRef<TypedAuthor>({});
  const onCancel = () => {
    handleCloseModal();
  };

  const onClose = () => {
    handleCloseModal();
  };

  const onResponse = (isSuccess: boolean, data: CreateCloneType) => {
    if (isSuccess) {
      handleModalAction(modalObj.type, 1, data);
    }
  };

  return (
    <ModalDialog
      testId={cloneRepoModalId}
      buttons={[]}
      dialogProps={{
        open: modalObj.type === cloneRepoModalId,
      }}
      maxWidth="sm"
    >
      <FormControlUIProvider>
        <MiniForm
          // A form without other edits takes this again when the sign-in changes.
          dataCache={{ ...defaultData, ...typedAuthor.current }}
          doAction={(req: CreateCloneType) =>
            handleCloneRepo(req, typedFields(typedAuthor.current))
          }
          formTitle="Clone Repository"
          getFormFields={(formMethods, formState) => (
            <CloneRepoFields
              author={defaultData}
              formMethods={formMethods}
              formState={formState}
              typedAuthor={typedAuthor}
            />
          )}
          instructions=""
          submitButtonText="Clone"
          successToasterMessage="Repository Cloned Successfully"
          onClose={onClose}
          onCancel={onCancel}
          onResponse={onResponse}
          validationSchema={validationSchema}
        />
      </FormControlUIProvider>
    </ModalDialog>
  );
}

export default CloneRepoForm;
