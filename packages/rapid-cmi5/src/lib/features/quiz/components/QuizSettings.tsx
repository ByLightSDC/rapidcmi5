import { UseFormReturn } from 'react-hook-form';
import { MenuItem } from '@mui/material';
import Grid from '@mui/material/Grid2';

import {
  moveOnCriteriaOptions,
  RC5ActivityTypeEnum,
} from '@rapid-cmi5/cmi5-build-common';
import {
  FormControlIntegerField,
  FormControlSelectField,
  FormControlTextField,
  FormCrudType,
  FormStateType,
} from '@rapid-cmi5/ui';
import { featureFlagShouldShowKSATs } from '../../../featureFlags';
import { toTitleCase } from '../../../shared/forms/formUtils';
import LrsHeaderWithDetails from '../../../shared/forms/LrsStatementHelper';
import { KSATsFieldGroup } from '../../ksats/components/KSATsFieldGroup';

interface QuizSettingsProps {
  activityType: RC5ActivityTypeEnum;
  crudType: FormCrudType;
  errors: FormStateType['errors'];
  formMethods: UseFormReturn;
  passingScoreError?: string;
}

export function QuizSettings({
  activityType,
  crudType,
  errors,
  formMethods,
  passingScoreError,
}: QuizSettingsProps) {
  const { control } = formMethods;
  const readOnly = crudType === FormCrudType.view;
  return (
    <Grid container spacing={2}>
      <Grid size={{ xs: 12, sm: 5 }}>
        <FormControlTextField
          control={control}
          placeholder="Activity Id"
          name={'cmi5QuizId'}
          label="Activity Id"
          error={Boolean(errors?.cmi5QuizId)}
          helperText={
            errors?.cmi5QuizId?.message ??
            "Changing this id starts learners' attempts again."
          }
          readOnly={readOnly}
          required
        />
      </Grid>
      <Grid size={{ xs: 12, sm: 3 }}>
        <FormControlIntegerField
          {...formMethods}
          control={control}
          error={Boolean(passingScoreError)}
          helperText={passingScoreError}
          name={'passingScore'}
          label="Passing %"
          readOnly={readOnly}
          required
        />
      </Grid>
      <Grid size={{ xs: 12, sm: 4 }}>
        <FormControlSelectField
          control={control}
          name={'moveOnCriteria'}
          required
          label="Move On Criteria"
          error={Boolean(errors?.moveOnCriteria)}
          helperText={errors?.moveOnCriteria?.message}
          readOnly={readOnly}
        >
          {moveOnCriteriaOptions.map((item) => (
            <MenuItem key={item} value={item}>
              {toTitleCase(item)}
            </MenuItem>
          ))}
        </FormControlSelectField>
      </Grid>

      {featureFlagShouldShowKSATs && (
        <Grid size={12}>
          <KSATsFieldGroup formMethods={formMethods} crudType={crudType} />
        </Grid>
      )}
      <Grid size={12}>
        <LrsHeaderWithDetails activityType={activityType} />
      </Grid>
    </Grid>
  );
}
