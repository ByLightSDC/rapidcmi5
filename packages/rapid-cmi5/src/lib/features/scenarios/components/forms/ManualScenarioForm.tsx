/*
  This form exists so that we may still allow a user to manually type
  in a scenario to use if not connected to the range API.
*/
import type { FieldErrors, Control } from 'react-hook-form';
import { FormControlTextField } from '@rapid-cmi5/ui';
import Grid from '@mui/material/Grid2';
import { SCENARIO_GRID } from './formSettings';

export default function ManualScenarioForm({
  errors,
  control,
}: {
  errors: FieldErrors;
  control: Control;
}) {
  const nameError = errors.name?.message;
  const uuidError = errors.uuid?.message;

  return (
    <Grid container spacing={1}>
      <Grid size={SCENARIO_GRID.uuid}>
        <FormControlTextField
          control={control}
          name={'name'}
          required
          label="Scenario Name"
          error={Boolean(errors?.name)}
          helperText={typeof nameError === 'string' ? nameError : undefined}
        />
      </Grid>
      <Grid size={SCENARIO_GRID.uuid}>
        <FormControlTextField
          control={control}
          name={'uuid'}
          required
          label="Scenario UUID"
          error={Boolean(errors?.uuid)}
          helperText={typeof uuidError === 'string' ? uuidError : undefined}
        />
      </Grid>
    </Grid>
  );
}
