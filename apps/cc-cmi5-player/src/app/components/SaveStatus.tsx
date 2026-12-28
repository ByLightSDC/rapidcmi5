import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import { Box, Stack, type SxProps, Typography } from '@mui/material';

import { useContext } from 'react';
import { statusText, useDeliveryStatus } from '../delivery/deliveryStatus';
import { LabDockContext } from './scenario/lab/LabDock';

/** Beside an open slide list, a window up to this width has no room in the toolbar. */
const narrowWindow = '@media (max-width: 700px)';

/** Screen readers still find the text. */
const outOfSight = { position: 'absolute', clipPath: 'inset(50%)' };

/** The text is cut after its last line, so each one begins with what matters. */
const lines = (count: number) => ({
  display: '-webkit-box',
  WebkitBoxOrient: 'vertical',
  WebkitLineClamp: count,
  overflow: 'hidden',
  fontSize: '13px',
  lineHeight: '18px',
});

function StatusIcon({ isWarning }: { isWarning?: boolean }) {
  const sx = {
    fontSize: '18px',
    flexShrink: 0,
    marginLeft: 'auto',
    // The last free place is above the "On this page" button.
    '@container (max-width: 18px)': { alignSelf: 'flex-start' },
  };
  return isWarning ? (
    <WarningAmberIcon color="warning" sx={sx} />
  ) : (
    <CheckCircleOutlineIcon color="success" sx={sx} />
  );
}

/**
 * Tells the learner in the toolbar when progress is not confirmed. It is empty
 * while saving works. It only fills what the controls leave free, up to the
 * "On this page" button of the slide, and never adds to the height of the
 * toolbar. The slide therefore stays where it is, and so does its end, which
 * must be in sight for the slide to count as read.
 */
export default function SaveStatus({ isListOpen }: { isListOpen: boolean }) {
  const { toolbar: text, isWarning } = statusText[useDeliveryStatus()];
  const isDocked = useContext(LabDockContext).slot !== null;
  const besideList: SxProps = isDocked
    ? { '& > *': outOfSight }
    : isListOpen
      ? { [narrowWindow]: { '& > *': outOfSight } }
      : {};

  return (
    <Box
      sx={{
        position: 'relative',
        alignSelf: 'stretch',
        // The room before it is for the messages while the unit is loaded.
        flex: text ? '99 1 0' : 'none',
        minWidth: 0,
      }}
    >
      <Stack
        direction="row"
        sx={{
          position: 'absolute',
          top: 0,
          bottom: 0,
          left: 0,
          right: '64px',
          containerType: 'inline-size',
          alignItems: 'center',
          gap: '6px',
          color: 'text.primary',
          ...besideList,
        }}
      >
        {text && <StatusIcon isWarning={isWarning} />}
        {/* The region is on the page before its text, so a change can be announced. */}
        <Typography
          role="status"
          sx={{
            ...lines(2),
            // Only the icon fits on a small phone.
            '@container (max-width: 104px)': outOfSight,
          }}
        >
          {text}
        </Typography>
      </Stack>
    </Box>
  );
}

/**
 * The same notice in the free space above the slide list, for a window in which
 * the open list leaves no room in the toolbar, or above a docked console. It is
 * only for the eye, because the text in the toolbar is still there for screen
 * readers.
 */
export function SaveStatusAbove({ place }: { place: 'list' | 'dock' }) {
  const isDock = place === 'dock';
  const { toolbar: text, isWarning } = statusText[useDeliveryStatus()];
  if (!text) return null;

  return (
    <Stack
      aria-hidden
      data-testid={`save-status-above-${place}`}
      direction="row"
      sx={{
        display: isDock ? 'flex' : 'none',
        [narrowWindow]: { display: 'flex' },
        position: 'absolute',
        zIndex: 51,
        top: 0,
        left: 0,
        width: '100%',
        height: isDock ? '40px' : '20px',
        boxSizing: 'border-box',
        paddingX: 1,
        alignItems: 'center',
        gap: '6px',
        color: 'text.primary',
      }}
    >
      <StatusIcon isWarning={isWarning} />
      <Typography sx={{ ...lines(isDock ? 2 : 1), flexGrow: 1 }}>
        {text}
      </Typography>
    </Stack>
  );
}
