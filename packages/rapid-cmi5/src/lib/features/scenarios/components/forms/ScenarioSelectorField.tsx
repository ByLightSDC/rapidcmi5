/*
  Reusable fields that are used for both the indvidual and team scenario forms
*/
import { Search } from 'lucide-react';
import { Box, FormHelperText, Stack, Typography } from '@mui/material';
import { ToolbarButton, debugLogError, useRangeClient } from '@rapid-cmi5/ui';
import { useState } from 'react';
import { Control, FieldErrors, UseFormReturn } from 'react-hook-form';

import { ScenarioApi } from '@rapid-cmi5/cmi5-build-common';
import { ScenarioSelectionModal } from '../modals/ScenarioSelectionModal';
import ManualScenarioForm from './ManualScenarioForm';
import { ScenarioStatusCard } from './ScenarioStatusCard';

interface ScenarioSelectorFieldProps {
  control: Control;
  readOnly: boolean;
  errors: FieldErrors;
  setValue: UseFormReturn['setValue'];
  trigger: UseFormReturn['trigger'];
  scenarioUuid: string;
  scenarioName: string;
}

export const ScenarioSelectorField = ({
  control,
  readOnly,
  errors,
  setValue,
  trigger,
  scenarioUuid,
  scenarioName,
}: ScenarioSelectorFieldProps) => {
  const { enabled: isRangeClientEnabled } = useRangeClient();
  const [isScenarioModalOpen, setIsScenarioModalOpen] = useState(false);

  const onApplyScenario = (item: ScenarioApi) => {
    if (!item) return;
    setValue('uuid', item.uuid, { shouldDirty: true });
    setValue('name', item.name, { shouldDirty: true });
    trigger('uuid').catch((err) => debugLogError(err));
    setIsScenarioModalOpen(false);
  };

  if (!isRangeClientEnabled) {
    return (
      <Stack gap={1}>
        <Typography variant="body2" color="text.secondary">
          Enter the lab name and UUID from RangeOS.
        </Typography>
        <ManualScenarioForm
          readOnly={readOnly}
          errors={errors}
          control={control}
        />
      </Stack>
    );
  }

  return (
    <Box sx={{ width: '100%', minWidth: 0 }}>
      <ToolbarButton
        disabled={readOnly}
        variant="outlined"
        label="Select Scenario"
        onClick={() => setIsScenarioModalOpen(true)}
        Icon={Search}
      />
      <ScenarioSelectionModal
        onSelect={onApplyScenario}
        onClose={() => setIsScenarioModalOpen(false)}
        open={isScenarioModalOpen}
      />
      {typeof errors.uuid?.message === 'string' ? (
        <FormHelperText role="alert" error>
          {errors.uuid.message}
        </FormHelperText>
      ) : (
        <ScenarioStatusCard
          scenarioUUID={scenarioUuid}
          scenarioName={scenarioName}
        />
      )}
    </Box>
  );
};
