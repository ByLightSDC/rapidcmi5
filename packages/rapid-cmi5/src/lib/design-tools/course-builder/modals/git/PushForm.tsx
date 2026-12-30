import {
  FormControlCheckboxField,
  FormControlPassword,
  FormControlTextField,
  FormControlUIProvider,
  FormStateType,
  MiniForm,
  ModalDialog,
} from '@rapid-cmi5/ui';
import * as yup from 'yup';

import { CommonAppModalState } from '@rapid-cmi5/ui';

import { Typography } from '@mui/material';

import { UseFormReturn } from 'react-hook-form';

import { NAME_GROUP_OPT } from '@rapid-cmi5/ui';
import { useContext, useRef } from 'react';

import Grid from '@mui/material/Grid2';
import { gitPushModalId } from '../../../../state/dialogs/constants';
import { PushType } from '../../../../state/dialogs/CourseBuilderApiTypes';
import { GitContext } from '../../../../state/session/GitContext';
import type { Destination } from '../../../../services/git/destinations';
import { useDestination } from '../../../../services/git/savedAccounts';

export function PushForm({
  defaultData,
  destination: openedDestination,
  modalObj,
  handleCloseModal,
  handleModalAction,
}: {
  defaultData: PushType;
  /** Where the project goes when the dialog is opened, once that is known. */
  destination?: Destination;
  modalObj: CommonAppModalState;
  handleCloseModal: () => void;
  handleModalAction: (
    modalId: string,
    buttonAction: number,
    data?: PushType,
  ) => void;
}) {
  const { handlePushRepo } = useContext(GitContext);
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

  const onResponse = (isSuccess: boolean, data: PushType) => {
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
  const pushFormFields = (
    formMethods: UseFormReturn,
    formState: FormStateType,
  ): JSX.Element => {
    form.current = formMethods;
    const { control, watch } = formMethods;
    const { errors } = formState;
    const isForceChecked = watch('force');

    return (
      <>
        <Grid size={12}>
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
        <Grid size={12}>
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

        <Grid size={12}>
          <FormControlCheckboxField
            control={control}
            name="force"
            error={errors?.force}
            label="Force push"
          />
          {isForceChecked && (
            <Typography
              variant="body2"
              color="warning.main"
              sx={{ mt: 1, ml: 4 }}
            >
              <span aria-hidden="true">⚠️</span> Warning: Force push will
              overwrite remote history. This cannot be undone and may affect
              other collaborators.
            </Typography>
          )}
        </Grid>
      </>
    );
  };

  return (
    <ModalDialog
      testId={gitPushModalId}
      buttons={[]}
      dialogProps={{
        open: modalObj.type === gitPushModalId,
      }}
      compact
    >
      <FormControlUIProvider>
        <MiniForm
          formWidth="100%"
          formSxProps={{ margin: 0 }}
          showPaper={false}
          dataCache={defaultData}
          doAction={(req: PushType) =>
            runWithDestination((destination) =>
              handlePushRepo({ ...req, destination }),
            )
          }
          formTitle="Push to remote"
          getFormFields={pushFormFields}
          instructions={destinationNotice}
          submitButtonText="Push"
          successToasterMessage="Changes pushed"
          onClose={onClose}
          onCancel={onCancel}
          onResponse={onResponse}
          validationSchema={validationSchema}
        />
      </FormControlUIProvider>
    </ModalDialog>
  );
}

export default PushForm;
