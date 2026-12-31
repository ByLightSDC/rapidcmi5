import Box from '@mui/material/Box';
import Divider from '@mui/material/Divider';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { CircleCheck } from 'lucide-react';
import { ModalDialog } from '@rapid-cmi5/ui';
import { useDispatch, useSelector } from 'react-redux';

import { auJsonSel } from '../redux/auReducer';
import { setActiveTab } from '../redux/navigationReducer';
import {
  clearUnitResult,
  unitResultSel,
} from '../redux/progressNotificationReducer';

const CONTINUE_BUTTON_INDEX = 1;

/**
 * Shown once, on the transition into a completed or passed AU, with the same
 * averaged grade the player reports to the LRS.
 */
export default function UnitResultDialog() {
  const unitResult = useSelector(unitResultSel);
  const auJson = useSelector(auJsonSel);
  const dispatch = useDispatch();

  if (!unitResult) return null;
  const passed = unitResult.outcome === 'passed';

  const handleAction = (index: number) => {
    dispatch(clearUnitResult());

    if (index === CONTINUE_BUTTON_INDEX) {
      // The synthetic exit slide always sits one past the last real slide.
      dispatch(setActiveTab(auJson?.slides?.length ?? 0));
    }
  };

  return (
    <ModalDialog
      testId="unit-result-dialog"
      inset
      onEscape={() => dispatch(clearUnitResult())}
      title={
        <Stack direction="row" sx={{ alignItems: 'center', gap: 1 }}>
          <Box
            component={CircleCheck}
            aria-hidden
            sx={{ color: passed ? 'success.main' : 'primary.main' }}
          />
          {passed ? 'Lesson passed' : 'Lesson complete'}
        </Stack>
      }
      buttons={['Keep reviewing', 'Continue to exit']}
      dialogProps={{ open: true, fullWidth: true, maxWidth: 'sm' }}
      handleAction={handleAction}
    >
      <Stack
        direction="column"
        sx={{ gap: 2.25, overflowWrap: 'anywhere' }}
        data-testid="unit-result-body"
      >
        <Typography variant="body1" color="text.primary">
          {unitResult.auTitle}
        </Typography>

        {unitResult.gradePercent !== undefined && (
          <Stack direction="column">
            <Typography
              variant="body2"
              color="text.secondary"
              sx={{ letterSpacing: '0.075rem', fontWeight: 'fontWeightBold' }}
            >
              {passed ? 'FINAL GRADE' : 'GRADE'}
            </Typography>
            <Typography
              data-testid="unit-result-grade"
              color="text.primary"
              sx={{
                fontSize: 'calc(2 * var(--rc-prose-h2))',
                fontWeight: 'fontWeightBold',
                lineHeight: 1.1,
              }}
            >
              {`${unitResult.gradePercent}%`}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {`Averaged across your ${unitResult.scoredActivityCount} scored ${
                unitResult.scoredActivityCount === 1 ? 'activity' : 'activities'
              }.`}
            </Typography>
          </Stack>
        )}

        {unitResult.activities.length > 0 && (
          <Stack direction="column">
            <Typography
              variant="body2"
              color="text.secondary"
              sx={{
                letterSpacing: '0.075rem',
                fontWeight: 'fontWeightBold',
                paddingBottom: 1,
              }}
            >
              HOW IT ADDS UP
            </Typography>
            {unitResult.activities.map((activity) => (
              <Box key={activity.id}>
                <Divider />
                <Stack
                  direction="row"
                  sx={{
                    alignItems: 'center',
                    gap: 1.5,
                    py: 1,
                  }}
                >
                  <Typography
                    variant="body2"
                    color="text.secondary"
                    sx={{ minWidth: (theme) => theme.spacing(8.25) }}
                  >
                    {activity.slideLabel}
                  </Typography>
                  <Typography
                    variant="body2"
                    color="text.primary"
                    sx={{ flexGrow: 1 }}
                  >
                    {activity.title !== activity.slideLabel && activity.title}
                  </Typography>
                  <Typography
                    variant="body2"
                    color="text.primary"
                    sx={{ fontWeight: 'fontWeightBold' }}
                  >
                    {activity.scoreLabel}
                  </Typography>
                </Stack>
              </Box>
            ))}
          </Stack>
        )}
      </Stack>
    </ModalDialog>
  );
}
