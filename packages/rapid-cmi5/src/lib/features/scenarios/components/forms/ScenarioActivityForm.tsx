import { FlaskConical } from 'lucide-react';
import { UseFormReturn } from 'react-hook-form';
import {
  ActivityHeader,
  ActivityBody,
  ActivityCard,
  debugLogError,
  FormControlSelectField,
  FormControlTextField,
  FormControlUIProvider,
  FormCrudType,
  FormStateType,
  PanelTitle,
  MiniForm,
  NAME_GROUP_OPT,
} from '@rapid-cmi5/ui';
import {
  ToggleButtonGroup,
  ToggleButton,
  MenuItem,
  SxProps,
  Typography,
} from '@mui/material';

import * as yup from 'yup';
import {
  moveOnCriteriaOptions,
  OuterStyle,
  RC5ActivityTypeEnum,
  ScenarioContent,
} from '@rapid-cmi5/cmi5-build-common';

import LrsHeaderWithDetails from '../../../../shared/forms/LrsStatementHelper';
import { toTitleCase } from '../../../../shared/forms/formUtils';
import { useEffect, useMemo } from 'react';

import { ScenarioSelectorField } from './ScenarioSelectorField';

import {
  getActivityForDeploymentType,
  getScenarioDeploymentType,
  labAudience,
  ScenarioDeploymentType,
  teamDirectiveName,
} from './scenarioDeploymentType';
import { classId, labUuid } from '../../../activityValidation';

const scenarioTypeOptions = [
  {
    type: ScenarioDeploymentType.Individual,
    description: 'Each student gets a separate lab when they start the lesson.',
    signIn: 'Basic Auth',
  },
  {
    type: ScenarioDeploymentType.Class,
    description:
      'The instructor starts the lab from Classes. Students enter the class ID at launch.',
    signIn: 'Basic Auth',
  },
  {
    type: ScenarioDeploymentType.Team,
    description:
      'The instructor starts the lab from Manage Ranges. The team shares the consoles.',
    signIn: 'SSO',
  },
];

function ScenarioActivityFields({
  tools,
  formMethods,
  formState,
  isReadOnly,
  isSavedAsTeam,
}: {
  tools?: JSX.Element;
  formMethods: UseFormReturn;
  formState: FormStateType;
  isReadOnly: boolean;
  isSavedAsTeam: boolean;
}) {
  const { control, getValues, setValue, trigger, watch } = formMethods;
  const { errors } = formState;
  const scenarioType: ScenarioDeploymentType | undefined =
    watch('scenarioType');
  const watchPromptClass = watch('promptClass');
  const scenarioName = watch('name');
  const scenarioUuid = watch('uuid');
  const selectedOption = scenarioTypeOptions.find(
    (option) => option.type === scenarioType,
  );

  useEffect(() => {
    if (watchPromptClass) {
      trigger('defaultClassId').catch((err) => debugLogError(err));
    }
  }, [trigger, watchPromptClass]);

  useEffect(() => {
    if (!isSavedAsTeam) return;
    // The saved team exercise has no class. The form usually gets that content
    // back, but it skips it when the author typed again meanwhile, and the
    // hidden class would return with the next class deployment.
    for (const name of ['promptClassId', 'defaultClassId']) {
      if (getValues(name)) setValue(name, undefined);
    }
  }, [getValues, isSavedAsTeam, setValue]);

  const onSelectType = (type: ScenarioDeploymentType) => {
    setValue('scenarioType', type, { shouldDirty: true });
    setValue('promptClass', type === ScenarioDeploymentType.Class, {
      shouldDirty: true,
    });
  };

  return (
    <ActivityCard>
      <ActivityHeader
        Icon={FlaskConical}
        kind={
          selectedOption ? `Lab · ${labAudience[selectedOption.type]}` : 'Lab'
        }
        label="Lab settings"
        tools={tools}
        hasError={Boolean(errors?.moveOnCriteria)}
      >
        <Typography variant="body2" color="text.secondary">
          Choose how students access the lab in RangeOS.
        </Typography>
        {selectedOption && (
          <>
            <PanelTitle
              compact
              title={`${labAudience[selectedOption.type]} settings`}
            />
            <Typography variant="body2" color="text.secondary">
              Sign-in uses {selectedOption.signIn}.
            </Typography>
            <FormControlSelectField
              control={control}
              name={'moveOnCriteria'}
              required
              label="Move On Criteria"
              error={Boolean(errors?.moveOnCriteria)}
              helperText={errors?.moveOnCriteria?.message}
              readOnly={isReadOnly}
            >
              {moveOnCriteriaOptions.map((item) => (
                <MenuItem key={item} value={item}>
                  {toTitleCase(item)}
                </MenuItem>
              ))}
            </FormControlSelectField>

            <LrsHeaderWithDetails
              activityType={getActivityForDeploymentType(selectedOption.type)}
            />
          </>
        )}
      </ActivityHeader>
      <ActivityBody sx={{ pt: 1 }}>
        <ToggleButtonGroup
          exclusive
          size="small"
          aria-label="Deployment type"
          value={scenarioType ?? null}
          disabled={isReadOnly}
          sx={{ alignSelf: 'flex-start', maxWidth: '100%' }}
        >
          {scenarioTypeOptions.map(({ type }) => {
            const selected = scenarioType === type;
            const label = labAudience[type];
            return (
              <ToggleButton
                key={type}
                value={type}
                id={`scenario-type-${type}-${selected ? 'selected' : 'select'}`}
                data-testid={`scenario-type-${type}`}
                data-selected={selected}
                aria-label={selected ? label : `Select ${label}`}
                onClick={selected ? undefined : () => onSelectType(type)}
              >
                {label}
              </ToggleButton>
            );
          })}
        </ToggleButtonGroup>
        <Typography variant="body2" color="text.secondary">
          {selectedOption?.description ?? 'Choose who will use this lab.'}
        </Typography>
        {selectedOption && (
          <>
            <ScenarioSelectorField
              control={control}
              readOnly={isReadOnly}
              errors={errors}
              setValue={setValue}
              trigger={trigger}
              scenarioUuid={scenarioUuid}
              scenarioName={scenarioName}
            />

            {scenarioType === ScenarioDeploymentType.Class && (
              <FormControlTextField
                control={control}
                error={Boolean(errors?.defaultClassId)}
                helperText={errors?.defaultClassId?.message}
                name="defaultClassId"
                label="Class ID"
                required
                readOnly={isReadOnly}
              />
            )}
          </>
        )}
      </ActivityBody>
    </ActivityCard>
  );
}

/**
 * Single form for all scenario activities. The selected deployment type
 * decides which directive (:::scenario or :::consoles) the data is saved to.
 */
export const ScenarioActivityForm = ({
  contextMenu,
  crudType,
  defaultFormData,
  directiveName,
  innerSx,
  outerSx,
  outerStyle,
  onSave,
}: {
  contextMenu?: JSX.Element;
  crudType: FormCrudType;
  defaultFormData: ScenarioContent;
  directiveName: string;
  innerSx?: SxProps;
  outerSx?: SxProps;
  outerStyle?: OuterStyle;
  onSave: (activity: RC5ActivityTypeEnum, data: ScenarioContent) => void;
}) => {
  const isReadOnly = crudType === FormCrudType.view;

  // scenarioType is form-only state, stripped before saving
  // memoized so MiniForm does not reset the form on every render
  const formData = useMemo(
    () => ({
      ...defaultFormData,
      scenarioType: getScenarioDeploymentType(directiveName, defaultFormData),
    }),
    [defaultFormData, directiveName],
  );

  const validationSchema = yup.object().shape({
    uuid: labUuid,
    name: NAME_GROUP_OPT,
    defaultClassId: yup.string().when('promptClass', {
      is: true,
      then: () => classId,
      otherwise: (schema) => schema.nullable().optional(),
    }),
  });

  const onSaveAction = (data: typeof formData) => {
    const { scenarioType, ...content } = data;
    if (!scenarioType) return;

    if (scenarioType === ScenarioDeploymentType.Team) {
      delete content.promptClass;
      delete content.promptClassId;
      delete content.defaultClassId;
    } else {
      content.promptClass = scenarioType === ScenarioDeploymentType.Class;
      if (!content.promptClass) {
        delete content.defaultClassId;
      }
    }
    onSave(getActivityForDeploymentType(scenarioType), content);
  };

  const getFormFields = (
    formMethods: UseFormReturn,
    formState: FormStateType,
  ) => (
    <ScenarioActivityFields
      tools={contextMenu}
      formMethods={formMethods}
      formState={formState}
      isReadOnly={isReadOnly}
      isSavedAsTeam={directiveName === teamDirectiveName}
    />
  );

  return (
    <FormControlUIProvider>
      <MiniForm
        activity
        outerSx={outerSx}
        outerStyle={outerStyle}
        dataCache={formData}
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
