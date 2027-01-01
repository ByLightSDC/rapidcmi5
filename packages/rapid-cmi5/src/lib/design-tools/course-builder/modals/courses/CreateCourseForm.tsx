import {
  controlSizes,
  FileUpload,
  FieldLabel,
  FormControlTextField,
  FormControlUIProvider,
  FormCrudType,
  FormStateType,
  MiniForm,
  ModalDialog,
} from '@rapid-cmi5/ui';
import * as yup from 'yup';

import { Info } from 'lucide-react';

import { createCourseModalId } from '../../../../state/dialogs/constants';
import { CommonAppModalState } from '@rapid-cmi5/ui';

import { Alert, Box, Button, IconButton, Tooltip } from '@mui/material';
import Grid from '@mui/material/Grid2';

import { UseFormReturn } from 'react-hook-form';

import {
  DESCRIPTION_GROUP_OPT,
  NAME_GROUP,
  STARTS_WITH_HTTPS_GROUP,
} from '@rapid-cmi5/ui';
import { CreateCourseType } from '../../../../state/dialogs/CourseBuilderApiTypes';
import { useContext, useMemo, useState } from 'react';
import { newCourseId, withUuid } from '../../../../shared/courseId';
import { GitContext } from '../../../../state/session/GitContext';
import { RC5Context } from '../../../../state/course/RC5Context';

export function CreateCourseForm({
  defaultData,
  modalObj,
  handleCloseModal,
  handleModalAction,
}: {
  defaultData: CreateCourseType;
  modalObj: CommonAppModalState;
  shouldOpenRepoSelectAfterClone?: boolean;
  handleCloseModal: () => void;
  handleModalAction: (
    modalId: string,
    buttonAction: number,
    data?: CreateCourseType,
  ) => void;
}) {
  const { handleCreateCourse } = useContext(GitContext);
  const { canLeaveFields, setCourseStart } = useContext(RC5Context);

  const [advanced, setAdvanced] = useState(false);
  const [initial] = useState(() => ({
    ...defaultData,
    courseId: newCourseId(),
  }));
  const createCourseWithUUID = async (req: CreateCourseType) => {
    req.courseId = withUuid(req.courseId.trim());
    const request = modalObj.meta?.courseRequest;
    if (typeof request === 'string' && !req.zipFile)
      setCourseStart?.({ id: req.courseId, lesson: req.firstAuName, request });
    try {
      await handleCreateCourse(req, () =>
        canLeaveFields(modalObj.meta?.leftFields),
      );
    } catch (error) {
      setCourseStart?.(undefined);
      throw error;
    }
  };

  const validationSchema = useMemo(() => {
    return yup.object().shape({
      courseName: NAME_GROUP,
      courseDescription: DESCRIPTION_GROUP_OPT,
      courseId: STARTS_WITH_HTTPS_GROUP(),
      firstAuName: yup.mixed().when('zipFile', {
        is: (file: File | undefined) => !!file,
        then: (schema) => yup.string().optional(),
        otherwise: () => NAME_GROUP,
      }),
      zipFile: yup
        .mixed()
        .test('is-zip', 'Must be a .zip file', (value) =>
          value
            ? value instanceof File &&
              value.name?.toLowerCase().endsWith('.zip')
            : true,
        ),
    });
  }, []);

  const onCancel = () => {
    handleCloseModal();
  };

  const onClose = () => {
    handleCloseModal();
  };

  const onResponse = (isSuccess: boolean, data: CreateCourseType) => {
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
    const { control, watch, setValue } = formMethods;
    const { errors } = formState;
    const isUploading = watch('zipFile');
    const showOptions =
      advanced ||
      Boolean(errors?.courseId || errors?.courseDescription || errors?.zipFile);

    const defaultLessonField = !isUploading && (
      <Grid size={12}>
        <FormControlTextField
          control={control}
          error={Boolean(errors?.firstAuName)}
          helperText={
            errors?.firstAuName?.message ??
            'To add another lesson later, choose Add lesson.'
          }
          name="firstAuName"
          required
          label="Name of First Lesson"
          submitOnEnter
        />
      </Grid>
    );

    const zipUploadField = (
      <Grid size={12}>
        <Box sx={{ display: 'flex', alignItems: 'center' }}>
          <FieldLabel>Import a course</FieldLabel>
          <Tooltip title="Import a cmi5 course from a .zip file made with a supported version of RapidCMI5.">
            <IconButton size="small" aria-label="About importing a course">
              <Info size={controlSizes.smallIcon} />
            </IconButton>
          </Tooltip>
        </Box>
        <FileUpload
          buttonEmphasis={false}
          buttonTitle="Import..."
          dataCache={[]}
          fileTypes=".zip"
          isUploading={false}
          noFileSelectedMessage="Import from a cmi5 .zip file"
          onFileSelected={(file: File, selected: boolean) => {
            if (selected && file instanceof File) {
              setValue('zipFile', file, { shouldValidate: true });
            } else {
              setValue('zipFile', undefined, { shouldValidate: true });
            }
          }}
        />
        {errors?.zipFile && (
          <Alert severity="error">{errors.zipFile.message}</Alert>
        )}
      </Grid>
    );

    return (
      <>
        <Grid size={12}>
          <FormControlTextField
            control={control}
            error={Boolean(errors?.courseName)}
            helperText={errors?.courseName?.message}
            name="courseName"
            required
            label="Course Name"
            submitOnEnter
          />
        </Grid>
        {defaultLessonField}
        <Grid size={12}>
          <Button
            aria-expanded={showOptions}
            onClick={() => setAdvanced(!advanced)}
          >
            Advanced
          </Button>
        </Grid>
        <Grid
          container
          size={12}
          spacing={2}
          sx={{ display: showOptions ? 'flex' : 'none' }}
        >
          <Grid size={12}>
            <FormControlTextField
              control={control}
              error={Boolean(errors?.courseId)}
              helperText={
                errors?.courseId?.message ??
                'A unique ID is ready for you. Change it only if you need a different ID.'
              }
              name="courseId"
              required
              label="Course ID"
              submitOnEnter
            />
          </Grid>
          <Grid size={12}>
            <FormControlTextField
              control={control}
              error={Boolean(errors?.courseDescription)}
              helperText={errors?.courseDescription?.message}
              name="courseDescription"
              label="Description"
            />
          </Grid>
          {zipUploadField}
        </Grid>
      </>
    );
  };

  return (
    <ModalDialog
      inset
      title="New course"
      testId={createCourseModalId}
      buttons={[]}
      dialogProps={{
        open: modalObj.type === createCourseModalId,
      }}
      maxWidth="xs"
    >
      <FormControlUIProvider>
        <MiniForm
          dataCache={initial}
          crudType={FormCrudType.create}
          doAction={createCourseWithUUID}
          getFormFields={getFormFields}
          instructions=""
          submitButtonText="Create"
          successToasterMessage="Course Created Successfully"
          onClose={onClose}
          onCancel={onCancel}
          onResponse={onResponse}
          validationSchema={validationSchema}
        />
      </FormControlUIProvider>
    </ModalDialog>
  );
}

export default CreateCourseForm;
