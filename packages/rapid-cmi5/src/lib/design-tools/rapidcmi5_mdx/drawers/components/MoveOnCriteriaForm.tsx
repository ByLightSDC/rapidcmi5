import { commitChangesModalId } from '../../../../state/dialogs/constants';

/* MUI */
import MenuItem from '@mui/material/MenuItem';
import Grid from '@mui/material/Grid2';
import Typography from '@mui/material/Typography';
import TextField from '@mui/material/TextField';

import * as yup from 'yup';
import React from 'react';
import {
  DEFAULT_SLIDE_DWELL_SECONDS,
  MoveOnCriteriaEnum,
} from '@rapid-cmi5/cmi5-build-common';
import { ModalDialog, FormControlUIProvider, MiniForm } from '@rapid-cmi5/ui';

import {
  defaultMoveOn,
  lessonMoveOnOptions,
  type LessonRule,
} from '../../../../services/course/moveOnCriteria';

const descriptions = new Map<string, string>([
  [
    defaultMoveOn,
    'The lesson is satisfied when all content is completed or passed.',
  ],
  [
    MoveOnCriteriaEnum.Completed,
    'The Assignable Unit (AU) is satisfied when all content is completed.',
  ],
  [
    MoveOnCriteriaEnum.Passed,
    'The Assignable Unit (AU) is satisfied when all content is passed.',
  ],
  [
    MoveOnCriteriaEnum.CompletedAndPassed,
    'The Assignable Unit (AU) is satisfied when all content is completed and passed.',
  ],
  [
    MoveOnCriteriaEnum.NotApplicable,
    'The lesson is satisfied without any condition.',
  ],
]);

export function MoveOnCriteriaForm({
  handleCloseModal,
  handleModalAction,
  currentMoveOn,
  currentSlideDwellSeconds,
}: {
  handleCloseModal: () => void;
  /** An absent choice leaves both stored fields untouched. */
  handleModalAction: (
    moveOn: LessonRule | undefined,
    label: string,
    slideDwellSeconds: number,
  ) => void;
  currentMoveOn: string;
  currentSlideDwellSeconds?: number;
}) {
  const [choice, setChoice] = React.useState<string>();
  const shownRule = choice ?? currentMoveOn;
  const option = lessonMoveOnOptions.find(({ value }) => value === shownRule);
  const [slideDwellSeconds, setSlideDwellSeconds] = React.useState(
    String(currentSlideDwellSeconds ?? DEFAULT_SLIDE_DWELL_SECONDS),
  );
  const parsedDwellSeconds = Number(slideDwellSeconds);
  const isDwellValid =
    slideDwellSeconds.trim() !== '' &&
    Number.isInteger(parsedDwellSeconds) &&
    parsedDwellSeconds >= 0;

  const validationSchema = yup.object().shape({
    //
  });

  const onClose = () => {
    handleCloseModal();
  };

  const onCancel = () => {
    handleCloseModal();
  };

  const onResponse = (isSuccess: boolean) => {
    if (isSuccess && isDwellValid) {
      handleModalAction(
        choice === undefined ? undefined : option?.rule,
        option?.label ?? shownRule,
        parsedDwellSeconds,
      );
    }
  };

  const getFormFields = (): JSX.Element => {
    return (
      <>
        <Grid size={12}>
          <TextField
            select
            fullWidth
            size="small"
            label="Move On Criteria"
            value={shownRule}
            onChange={(event) => setChoice(event.target.value)}
          >
            {!option && (
              <MenuItem disabled value={shownRule}>
                {shownRule}
              </MenuItem>
            )}
            {/* Choosing the displayed rule also replaces an old field. */}
            {lessonMoveOnOptions.map(({ value, label }) => (
              <MenuItem
                key={value}
                value={value}
                onClick={() => setChoice(value)}
              >
                {label}
              </MenuItem>
            ))}
          </TextField>
          {option && (
            <Typography variant="body2">
              {descriptions.get(option.rule)}
            </Typography>
          )}
        </Grid>
        <Grid size={12}>
          <TextField
            label="Slide dwell time (seconds)"
            type="number"
            size="small"
            fullWidth
            value={slideDwellSeconds}
            onChange={(e) => setSlideDwellSeconds(e.target.value)}
            error={!isDwellValid}
            helperText={
              isDwellValid
                ? 'A slide without activities is credited when the learner scrolls to its bottom or stays on it this long. 0 credits it as soon as it is viewed.'
                : 'Enter a whole number of seconds, 0 or more.'
            }
            slotProps={{ htmlInput: { min: 0, step: 1 } }}
          />
        </Grid>
      </>
    );
  };

  return (
    <ModalDialog
      inset
      title="Set Move On Criteria"
      testId={commitChangesModalId}
      buttons={[]}
      dialogProps={{
        open: true,
      }}
      maxWidth="sm"
    >
      <FormControlUIProvider>
        <MiniForm
          dataCache={{}}
          // doAction={handleCommit}
          getFormFields={getFormFields}
          instructions=""
          submitButtonText="Save"
          failToasterMessage="Set MoveOn Criteria for AU Failed"
          //successToasterMessage="Changes Set Successfully"
          onClose={onClose}
          onCancel={onCancel}
          onResponse={onResponse}
          validationSchema={validationSchema}
        />
      </FormControlUIProvider>
    </ModalDialog>
  );
}
