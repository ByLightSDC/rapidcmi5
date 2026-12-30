/*
  This form exists so that we may still allow a user to manually type
  in a scenario to use if not connected to the range API.
*/
import type { FieldErrors, Control } from 'react-hook-form';
import { FormControlTextField } from '@rapid-cmi5/ui';
import { Stack } from '@mui/material';

export default function ManualScenarioForm({
  errors,
  readOnly,
  control,
}: {
  errors: FieldErrors;
  control: Control;
  readOnly: boolean;
}) {
  const nameError = errors.name?.message;
  const uuidError = errors.uuid?.message;

  return (
    <Stack gap={2}>
      <FormControlTextField
        readOnly={readOnly}
        control={control}
        name={'name'}
        required
        label="Scenario Name"
        error={Boolean(errors?.name)}
        helperText={typeof nameError === 'string' ? nameError : undefined}
      />

      <FormControlTextField
        readOnly={readOnly}
        control={control}
        name={'uuid'}
        required
        label="Scenario UUID"
        error={Boolean(errors?.uuid)}
        helperText={typeof uuidError === 'string' ? uuidError : undefined}
      />
    </Stack>
  );
}
