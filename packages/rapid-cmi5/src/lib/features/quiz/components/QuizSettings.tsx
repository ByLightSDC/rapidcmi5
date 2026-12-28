import { useId, useState } from 'react';
import { UseFormReturn } from 'react-hook-form';

/* MUI */
import { Button, Collapse, MenuItem } from '@mui/material';
import Grid from '@mui/material/Grid2';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';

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
  crudType: FormCrudType;
  errors: FormStateType['errors'];
  formMethods: UseFormReturn;
  passingScoreError?: string;
  title: string;
}

/**
 * Holds the fields of a quiz that are not about one question. They are closed
 * at first and open by themselves when one of them has an error.
 */
export function QuizSettings({
  crudType,
  errors,
  formMethods,
  passingScoreError,
  title,
}: QuizSettingsProps) {
  const { control } = formMethods;
  const readOnly = crudType === FormCrudType.view;
  const settingsId = useId();
  // The id and the title take any text, so they never have an error.
  const hasError = Boolean(
    passingScoreError ||
      errors?.moveOnCriteria ||
      (featureFlagShouldShowKSATs && errors?.ksats),
  );
  const [isOpen, setIsOpen] = useState(false);
  // This also keeps them open when the author tries to close them. They stay
  // open once the error is gone, because the author can still be typing.
  if (hasError && !isOpen) setIsOpen(true);

  return (
    <>
      <Button
        name="quiz-settings"
        size="small"
        color="inherit"
        aria-expanded={isOpen}
        aria-controls={settingsId}
        aria-disabled={hasError}
        endIcon={
          <ExpandMoreIcon
            sx={{ transform: isOpen ? 'rotate(180deg)' : undefined }}
          />
        }
        onClick={() => setIsOpen(!isOpen)}
        sx={{ textTransform: 'none' }}
      >
        {title}
      </Button>
      {/* The closed fields stay in the form, which checks them all the same. */}
      <Collapse in={isOpen} id={settingsId}>
        <Grid container spacing={2} sx={{ paddingTop: 1 }}>
          <Grid size={{ xs: 12, sm: 3 }}>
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
          <Grid size={{ xs: 12, sm: 4 }}>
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
          <Grid size={{ xs: 12, sm: 11 }}>
            <FormControlTextField
              control={control}
              placeholder="Title"
              name={'title'}
              label="Title"
              error={Boolean(errors?.title)}
              helperText={errors?.title?.message}
              readOnly={readOnly}
            />
          </Grid>
          {featureFlagShouldShowKSATs && (
            <Grid size={11.5}>
              <KSATsFieldGroup formMethods={formMethods} crudType={crudType} />
            </Grid>
          )}
          <Grid size={{ xs: 12, sm: 11 }}>
            <LrsHeaderWithDetails activityType={RC5ActivityTypeEnum.quiz} />
          </Grid>
        </Grid>
      </Collapse>
    </>
  );
}
