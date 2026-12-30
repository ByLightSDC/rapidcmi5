/* eslint-disable react/jsx-no-useless-fragment */
import {
  CommonAppModalState,
  FormControlCheckboxField,
  FormControlPassword,
  FormControlTextField,
  FormControlUIProvider,
  FormStateType,
  MiniForm,
  ModalDialog,
  NAME_GROUP_OPT,
} from '@rapid-cmi5/ui';
import * as yup from 'yup';

import Grid from '@mui/material/Grid2';

import { UseFormReturn } from 'react-hook-form';
import { useContext, useRef } from 'react';
import { gitPullModalId } from '../../../../state/dialogs/constants';
import { PullType } from '../../../../state/dialogs/CourseBuilderApiTypes';
import { useRapidCmi5Opts } from '../../../../state/session/RapidCmi5OptsContext';
import FormHelperText from '@mui/material/FormHelperText';
import {
  inSourceControlLabel,
  sourceControlHelp,
} from '../../../../services/git/pullMessages';
import { GitContext } from '../../../../state/session/GitContext';
import type { Destination } from '../../../../services/git/destinations';
import { useDestination } from '../../../../services/git/savedAccounts';

export function PullForm({
  defaultData,
  destination: openedDestination,
  modalObj,
  handleCloseModal,
  handleModalAction,
}: {
  defaultData: PullType;
  /** Where the project goes when the dialog is opened, once that is known. */
  destination?: Destination;
  modalObj: CommonAppModalState;
  handleCloseModal: () => void;
  handleModalAction: (
    modalId: string,
    buttonAction: number,
    data?: PullType,
  ) => void;
}) {
  const { developerTools } = useRapidCmi5Opts();
  const { handlePull } = useContext(GitContext);
  const form = useRef<UseFormReturn>();
  const { destinationNotice, runWithDestination } = useDestination(
    openedDestination,
    () => {
      form.current?.setValue('repoUsername', '');
      form.current?.setValue('repoPassword', '');
    },
  );

  const validationSchema = yup.object().shape({
    username: NAME_GROUP_OPT,
  });

  const onCancel = () => {
    handleCloseModal();
  };

  const onClose = () => {
    handleCloseModal();
  };

  const onResponse = (isSuccess: boolean, data: PullType) => {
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
  const pullFormFields = (
    formMethods: UseFormReturn,
    formState: FormStateType,
  ): JSX.Element => {
    form.current = formMethods;
    const { control } = formMethods;
    const { errors } = formState;
    return (
      <>
        <Grid size={6}>
          <FormControlTextField
            control={control}
            error={Boolean(errors?.repoUsername)}
            helperText={errors?.repoUsername?.message}
            name="repoUsername"
            autoComplete="username"
            required
            label="User Name"
            readOnly={false}
          />
        </Grid>
        <Grid size={6}>
          <FormControlPassword
            control={control}
            error={Boolean(errors?.repoPassword)}
            helperText={errors?.repoPassword?.message}
            name="repoPassword"
            required
            label="Password"
            readOnly={false}
          />
        </Grid>

        <Grid size={6}>
          <FormControlCheckboxField
            control={control}
            error={errors?.allowConflicts}
            label={inSourceControlLabel}
            name="allowConflicts"
            boxSxProps={{ height: 'auto' }}
          />
          {developerTools === false && (
            <FormHelperText>{sourceControlHelp}</FormHelperText>
          )}
        </Grid>
        <Grid size={6}>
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
      title="Pull Git Repo"
      testId={gitPullModalId}
      buttons={[]}
      dialogProps={{
        open: modalObj.type === gitPullModalId,
      }}
      maxWidth="sm"
    >
      <FormControlUIProvider>
        <MiniForm
          dataCache={defaultData}
          doAction={(req: PullType) =>
            runWithDestination((destination) =>
              handlePull({ ...req, destination }),
            )
          }
          getFormFields={pullFormFields}
          instructions={destinationNotice}
          submitButtonText="Pull"
          onClose={onClose}
          onCancel={onCancel}
          onResponse={onResponse}
          validationSchema={validationSchema}
        />
      </FormControlUIProvider>
    </ModalDialog>
  );
}

export default PullForm;
