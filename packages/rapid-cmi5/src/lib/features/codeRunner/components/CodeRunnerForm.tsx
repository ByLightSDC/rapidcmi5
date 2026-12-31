import { useContext } from 'react';
import { createPortal } from 'react-dom';
import { SquareCode } from 'lucide-react';
import { Controller, UseFormReturn } from 'react-hook-form';
import { toTitleCase } from '../../../shared/forms/formUtils';
import Grid from '@mui/material/Grid2';
import MenuItem from '@mui/material/MenuItem';
import * as yup from 'yup';

import { Alert, SxProps } from '@mui/material';
import {
  CodeRunnerContent,
  OuterStyle,
  moveOnCriteriaOptions,
  RC5ActivityTypeEnum,
} from '@rapid-cmi5/cmi5-build-common';
import {
  ActivityCard,
  controlSizes,
  ActivityHeader,
  ActivityBody,
  ActivityTitle,
  ActivityFields,
  ActivityText,
  BlockPropertiesContext,
  FormCrudType,
  REQUIRED_ENTRY,
  FormStateType,
  FormControlTextField,
  FormControlMonacoField,
  FormControlSelectField,
  FormControlUIProvider,
  MiniForm,
  getErrorMessage,
  useCodeRunnerApi,
} from '@rapid-cmi5/ui';
import { featureFlagShouldShowKSATs } from '../../../featureFlags';
import { KSATsFieldGroup } from '../../ksats/components/KSATsFieldGroup';

export const CodeRunnerForm = ({
  blockKey,
  contextMenu,
  crudType,
  defaultFormData,
  deleteButton,
  innerSx,
  outerSx,
  outerStyle,
  onSave,
}: {
  blockKey?: string;
  contextMenu?: JSX.Element;
  crudType: FormCrudType;
  defaultFormData: CodeRunnerContent;
  deleteButton?: JSX.Element;
  handleCloseModal?: () => void;
  innerSx?: SxProps;
  outerSx?: SxProps;
  outerStyle?: OuterStyle;
  onSave: (activity: RC5ActivityTypeEnum, data: CodeRunnerContent) => void;
}) => {
  const pane = useContext(BlockPropertiesContext);
  const target = blockKey && pane?.selected === blockKey ? pane.target : null;
  const { getLanguages } = useCodeRunnerApi();

  const { error, data: runTimes } = getLanguages();

  const validationSchema = yup.object().shape({
    ksats: yup.array().of(
      yup.object().optional().shape({
        element_identifier: REQUIRED_ENTRY,
      }),
    ),
  });

  const onSaveAction = (data: CodeRunnerContent) => {
    if (onSave) {
      onSave(RC5ActivityTypeEnum.codeRunner, data);
    }
  };

  const getFormFields = (
    formMethods: UseFormReturn,
    formState: FormStateType,
  ): JSX.Element => {
    const { control, setValue, watch } = formMethods;
    const { errors } = formState;

    const selectedLanguage = watch('programmingLanguage');
    const availableVersions: string[] = runTimes?.body[selectedLanguage] ?? [];

    const handleLanguageChange = () => {
      setValue('languageVersion', '', { shouldDirty: true });
    };

    const runtime = (
      <Grid container spacing={2} sx={{ paddingTop: 1 }}>
        <Grid size={12}>
          <FormControlSelectField
            control={control}
            name={'moveOnCriteria'}
            required
            label="Move On Criteria"
            error={Boolean(errors?.moveOnCriteria)}
            helperText={errors?.moveOnCriteria?.message}
            readOnly={crudType === FormCrudType.view}
          >
            {moveOnCriteriaOptions.map((item) => (
              <MenuItem key={item} value={item}>
                {toTitleCase(item)}
              </MenuItem>
            ))}
          </FormControlSelectField>
        </Grid>

        {runTimes ? (
          <>
            <Grid size={12}>
              <FormControlSelectField
                control={control}
                name={'programmingLanguage'}
                label="Programming Language"
                error={Boolean(errors?.programmingLanguage)}
                helperText={errors?.programmingLanguage?.message}
                readOnly={crudType === FormCrudType.view}
                onSelect={handleLanguageChange}
              >
                {Object.keys(runTimes.body).map((item) => (
                  <MenuItem key={item} value={item}>
                    {item}
                  </MenuItem>
                ))}
              </FormControlSelectField>
            </Grid>

            <Grid size={12}>
              <FormControlSelectField
                control={control}
                name={'languageVersion'}
                label="Version"
                error={Boolean(errors?.languageVersion)}
                helperText={errors?.languageVersion?.message}
                readOnly={crudType === FormCrudType.view}
                shouldDisableSelection={!selectedLanguage}
              >
                {availableVersions.map((version) => (
                  <MenuItem key={version} value={version}>
                    {version}
                  </MenuItem>
                ))}
              </FormControlSelectField>
            </Grid>
          </>
        ) : (
          <>
            <Grid size={12}>
              <FormControlTextField
                control={control}
                name={'programmingLanguage'}
                label="Programming Language"
                error={Boolean(errors?.programmingLanguage)}
                helperText={errors?.programmingLanguage?.message}
                readOnly={crudType === FormCrudType.view}
              />
            </Grid>

            <Grid size={12}>
              <FormControlTextField
                control={control}
                name={'languageVersion'}
                label="Version"
                error={Boolean(errors?.languageVersion)}
                helperText={errors?.languageVersion?.message}
                readOnly={crudType === FormCrudType.view}
              />
            </Grid>
          </>
        )}
      </Grid>
    );
    const readOnly = crudType === FormCrudType.view;
    return (
      <ActivityCard>
        <ActivityHeader
          label="Code Runner settings"
          kind={
            selectedLanguage
              ? `Code Runner · ${selectedLanguage}`
              : 'Code Runner'
          }
          Icon={SquareCode}
          tools={
            contextMenu || deleteButton ? (
              <>
                {contextMenu}
                {deleteButton}
              </>
            ) : undefined
          }
          hasError={Boolean(
            errors?.moveOnCriteria ||
              errors?.programmingLanguage ||
              errors?.languageVersion ||
              (featureFlagShouldShowKSATs && errors?.ksats),
          )}
        >
          {target
            ? createPortal(<ActivityFields>{runtime}</ActivityFields>, target)
            : runtime}
          {featureFlagShouldShowKSATs && (
            <KSATsFieldGroup formMethods={formMethods} crudType={crudType} />
          )}
        </ActivityHeader>
        <ActivityBody sx={{ pt: 1 }}>
          <ActivityTitle
            defaultTitle="Code Runner"
            control={control}
            readOnly={readOnly}
          />
          <Controller
            control={control}
            name="description"
            render={({ field }) => (
              <ActivityText
                label="Instructions"
                name={field.name}
                variant="instructions"
                disabled={readOnly}
                value={field.value ?? ''}
                inputRef={field.ref}
                onBlur={field.onBlur}
                onChange={field.onChange}
                maxRows={12}
              />
            )}
          />
          {error && <Alert severity="error">{getErrorMessage(error)}</Alert>}
          <FormControlMonacoField
            control={control}
            name="student"
            label="Starter code"
            language={selectedLanguage ?? 'javascript'}
            height={4 * controlSizes.codeLine}
            readOnly={readOnly}
          />
          <FormControlMonacoField
            control={control}
            name="evaluator"
            label="Evaluator"
            language={selectedLanguage ?? 'javascript'}
            height={3 * controlSizes.codeLine}
            readOnly={readOnly}
          />
        </ActivityBody>
      </ActivityCard>
    );
  };

  return (
    <FormControlUIProvider>
      <MiniForm
        activity
        outerSx={outerSx}
        outerStyle={outerStyle}
        dataCache={defaultFormData}
        doAction={onSaveAction}
        formSxProps={innerSx ?? {}}
        getFormFields={getFormFields}
        loadingButtonText="Saving"
        shouldAutoSave={true}
        shouldCheckIsDirty={true}
        shouldDisplaySave={false}
        showPaper={false}
        submitButtonText="Save"
        validationSchema={validationSchema}
      />
    </FormControlUIProvider>
  );
};
