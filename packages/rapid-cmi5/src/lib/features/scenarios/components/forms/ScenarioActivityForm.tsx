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
  META_LABEL_GROUP,
  MiniForm,
  NAME_GROUP_OPT,
  UUID_GROUP,
} from '@rapid-cmi5/ui';
import {
  ToggleButtonGroup,
  ToggleButton,
  Tooltip,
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
  ScenarioDeploymentType,
  teamDirectiveName,
} from './scenarioDeploymentType';
import { NO_CLASS_ID_ERROR } from '../../labProblems';

const scenarioTypeOptions: {
  type: ScenarioDeploymentType;
  title: string;
  description: string;
  deployedBy: string;
  signIn: string;
  label: string;
}[] = [
  {
    type: ScenarioDeploymentType.Individual,
    title: 'Individual Training',
    description:
      'Each student gets their own copy of the scenario, deployed automatically when they launch the lesson.',
    deployedBy: 'Automatic, at launch',
    signIn: 'Basic Auth',
    label: 'Individual',
  },
  {
    type: ScenarioDeploymentType.Class,
    title: 'Class Deployment',
    description:
      'Before class, the instructor deploys the scenario from Classes. Students enter the class ID at launch.',
    deployedBy: 'Instructor, from Classes',
    signIn: 'Basic Auth',
    label: 'Class',
  },
  {
    type: ScenarioDeploymentType.Team,
    title: 'Team Exercise',
    description:
      'The instructor deploys the scenario from Manage Ranges. Team members share access to its consoles.',
    deployedBy: 'Instructor, from Manage Ranges',
    signIn: 'SSO',
    label: 'Team',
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
        kind={selectedOption ? `Lab · ${selectedOption.label}` : 'Lab'}
        label="Lab settings"
        tools={tools}
        hasError={Boolean(errors?.moveOnCriteria)}
      >
        <Typography variant="body2" color="text.secondary">
          Choose how students access the lab in RangeOS.
        </Typography>
        {selectedOption && (
          <>
            <PanelTitle compact title={`${selectedOption.title} Settings`} />
            <Typography variant="body2" color="text.secondary">
              {selectedOption.description} Sign-in uses {selectedOption.signIn}.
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
          {scenarioTypeOptions.map(
            ({ type, title, label, description, deployedBy, signIn }) => {
              const selected = scenarioType === type;
              return (
                <Tooltip
                  key={type}
                  title={`${description} ${deployedBy}. Sign-in uses ${signIn}.`}
                  describeChild
                >
                  <ToggleButton
                    value={type}
                    id={`scenario-type-${type}-${selected ? 'selected' : 'select'}`}
                    data-testid={`scenario-type-${type}`}
                    data-selected={selected}
                    aria-label={selected ? title : `Select ${title}`}
                    onClick={selected ? undefined : () => onSelectType(type)}
                  >
                    {label}
                  </ToggleButton>
                </Tooltip>
              );
            },
          )}
        </ToggleButtonGroup>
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
                label="Class Id"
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
    uuid: UUID_GROUP,
    name: NAME_GROUP_OPT,
    defaultClassId: yup.string().when('promptClass', {
      is: true,
      then: () => META_LABEL_GROUP.required(NO_CLASS_ID_ERROR),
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
