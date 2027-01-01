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

import { CreateLessonType } from '../../../../state/dialogs/CourseBuilderApiTypes';
import { slugifyPath } from '../../../../services/course/useCourseOperationsUtils';
import { UNIQUE_NAME_GROUP } from '@rapid-cmi5/ui';
import { createNewLessonModalId } from '../../../../state/dialogs/constants';

export function CreateLessonForm({
  defaultData,
  modalObj,
  handleCloseModal,
  handleModalAction,
  onCreateLesson,
}: {
  defaultData: CreateLessonType;
  modalObj: CommonAppModalState;
  handleCloseModal: () => void;
  handleModalAction: (
    modalId: string,
    buttonAction: number,
    data?: CreateLessonType,
  ) => void;
  onCreateLesson: (req: CreateLessonType) => void;
}) {
  const validationSchema = yup.object().shape({
    auName: UNIQUE_NAME_GROUP(
      'existingAuNames',
      'A lesson with this name already exists',
    ).test(
      // Every lesson folder is in the course folder, so this covers all blocks.
      'is-unique-folder',
      'A lesson with a similar name already exists in this course',
      function (value) {
        const folders: string[] = this.parent.existingAuFolders ?? [];
        return !value || !folders.includes(slugifyPath(value).toLowerCase());
      },
    ),
    // courseName: auto-filled in - readOnly
    // existingAuNames: sibling list read by UNIQUE_NAME_GROUP - not validated
    // existingAuFolders: list read by the folder test - not validated
  });

  const onCancel = () => {
    handleCloseModal();
  };

  const onClose = () => {
    handleCloseModal();
  };

  const onResponse = (isSuccess: boolean, data: CreateLessonType) => {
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
            error={Boolean(errors?.auName)}
            sxProps={{
              '& .MuiFormHelperText-root': { overflowWrap: 'anywhere' },
            }}
            helperText={
              errors?.auName?.message ??
              `This lesson will be added to ${defaultData.courseName}.`
            }
            name="auName"
            required
            label="Lesson Name"
            readOnly={false}
            submitOnEnter
          />
        </Grid>
      </>
    );
  };

  return (
    <ModalDialog
      inset
      title="New lesson"
      testId={createNewLessonModalId}
      buttons={[]}
      dialogProps={{
        open: modalObj.type === createNewLessonModalId,
      }}
      maxWidth="xs"
    >
      <FormControlUIProvider>
        <MiniForm
          dataCache={defaultData}
          doAction={onCreateLesson}
          getFormFields={getFormFields}
          crudType={FormCrudType.create}
          submitButtonText="Create"
          successToasterMessage="Lesson created."
          onClose={onClose}
          onCancel={onCancel}
          onResponse={onResponse}
          validationSchema={validationSchema}
        />
      </FormControlUIProvider>
    </ModalDialog>
  );
}

export default CreateLessonForm;
