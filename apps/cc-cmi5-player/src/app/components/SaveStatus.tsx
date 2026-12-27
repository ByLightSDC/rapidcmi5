import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import { Stack, Typography } from '@mui/material';

import { statusText, useDeliveryStatus } from '../delivery/deliveryStatus';

/**
 * The toolbar is as wide as the window and starts beside the slide list, so its
 * end can lie outside the page. The notice therefore ends where the slide ends,
 * and it leaves room for the "On this page" button in the corner of the slide.
 * In a very narrow slide the notice starts below that button instead.
 */
const slideWidth = 'var(--slide-panel-width, 100%)';
const noticePlace = {
  marginRight: `calc(100% - ${slideWidth})`,
  maxWidth: slideWidth,
  paddingLeft: 1,
  paddingRight: `clamp(8px, ${slideWidth} - 200px, 64px)`,
  paddingTop: `clamp(0px, 240px - ${slideWidth}, 16px)`,
};

/**
 * Tells the learner in the toolbar when progress is not confirmed. It is empty
 * while saving works. This is the one place that screen readers announce.
 */
export default function SaveStatus() {
  const { toolbar: text, isWarning } = statusText[useDeliveryStatus()];

  return (
    <Stack
      direction="row"
      sx={{
        alignItems: 'center',
        gap: 1,
        marginLeft: 'auto',
        color: 'text.primary',
        ...(text && noticePlace),
      }}
    >
      {text &&
        (isWarning ? (
          <WarningAmberIcon color="warning" fontSize="small" />
        ) : (
          <CheckCircleOutlineIcon color="success" fontSize="small" />
        ))}
      {/* The region is on the page before its text, so screen readers announce it. */}
      <Typography role="status" variant="body2">
        {text}
      </Typography>
    </Stack>
  );
}
