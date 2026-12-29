import {
  FormControlTextField,
  FormControlUIProvider,
  FormStateType,
  MiniForm,
  ModalDialog,
  CommonAppModalState,
  useToaster,
} from '@rapid-cmi5/ui';
import * as yup from 'yup';

import Grid from '@mui/material/Grid2';

import { UseFormReturn } from 'react-hook-form';
import { NAME_GROUP_OPT } from '@rapid-cmi5/ui';
import { DownloadCmi5Type } from '../../../../state/dialogs/CourseBuilderApiTypes';
import { useContext } from 'react';
import { GitContext } from '../../../../state/session/GitContext';
import { CourseProblems } from './CourseProblems';
import { downloadCmi5ZipModalId } from '../../../../state/dialogs/constants';

/** A longer list would not fit in the notification. */
const MAX_LISTED_SLIDES = 5;

export function DownloadCmi5ZipForm({
  defaultData,
  modalObj,
  handleCloseModal,
  handleModalAction,
}: {
  defaultData: DownloadCmi5Type;
  modalObj: CommonAppModalState;
  handleCloseModal: () => void;
  handleModalAction: (
    modalId: string,
    buttonAction: number,
    data?: DownloadCmi5Type,
  ) => void;
}) {
  const { handleDownloadCmi5Zip } = useContext(GitContext);
  const displayToaster = useToaster();

  const validationSchema = yup.object().shape({
    username: NAME_GROUP_OPT,
  });

  const onCancel = () => {
    handleCloseModal();
  };

  const onClose = () => {
    handleCloseModal();
  };

  const exportCourse = async (data: DownloadCmi5Type) => {
    const missingSlides: string[] = [];
    const outcome = await handleDownloadCmi5Zip(data, (message) =>
      missingSlides.push(message),
    );
    // The form treats every resolved action as a success, so a completed export is announced here.
    if (outcome === 'canceled') return;
    if (missingSlides.length === 0) {
      displayToaster({ message: 'Download Succeeded', severity: 'success' });
    } else {
      const listed = missingSlides.slice(0, MAX_LISTED_SLIDES);
      const others = missingSlides.length - listed.length;
      displayToaster({
        message: [
          'The package was downloaded, but slides are missing.',
          ...listed,
          ...(others > 0
            ? [`Slides with the same problem: ${others} more.`]
            : []),
        ].join('\n'),
        severity: 'warning',
        // The author needs time to note the files, and can close the message.
        autoHideDuration: 60_000,
      });
    }
    handleModalAction(modalObj.type, 1, data);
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
    const { control } = formMethods;
    const { errors } = formState;

    return (
      <>
        <Grid size={6} sx={{ marginTop: '8px' }}>
          <FormControlTextField
            control={control}
            error={Boolean(errors?.zipName)}
            helperText={errors?.zipName?.message}
            name="zipName"
            required
            label="Zip Name"
            readOnly={false}
          />
        </Grid>
        <CourseProblems />
      </>
    );
  };

  return (
    <ModalDialog
      testId={downloadCmi5ZipModalId}
      buttons={[]}
      dialogProps={{
        open: modalObj.type === downloadCmi5ZipModalId,
      }}
      maxWidth="sm"
    >
      <FormControlUIProvider>
        <MiniForm
          dataCache={defaultData}
          doAction={exportCourse}
          formTitle="Publish Course"
          getFormFields={pullFormFields}
          instructions="Download a CMI5 zip file containing all of the lessons in this course. The downloaded file can be uploaded to a RangeOS LMS course activity."
          submitButtonText="Download"
          onClose={onClose}
          onCancel={onCancel}
          validationSchema={validationSchema}
        />
      </FormControlUIProvider>
    </ModalDialog>
  );
}

export default DownloadCmi5ZipForm;
