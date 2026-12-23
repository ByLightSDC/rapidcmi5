import { useId } from 'react';
import Popover from '@mui/material/Popover';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useTransitionDuration, type ControlId } from './shellLayout';
import { ShellTextButton } from './ShellTextButton';

/** An action that did not happen, so the author is still where they were. */
export interface ActionFailure {
  /** The control that started it, where the message shows. */
  at: ControlId;
  message: string;
  /** Closes the message and keeps the project as it is. */
  onStay: () => void;
  onRetry?: () => void;
  onDownloadLatestEdits?: () => void;
}

/** Says at the control why its action failed, and what the author can do now. */
export function FailureNotice({
  failure,
  anchorOf,
}: {
  failure: ActionFailure;
  anchorOf: (id: ControlId) => HTMLElement | null;
}) {
  const id = useId();
  const duration = useTransitionDuration();
  return (
    <Popover
      open
      anchorEl={() => anchorOf(failure.at)}
      onClose={failure.onStay}
      transitionDuration={duration}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
      slotProps={{
        paper: { role: 'alertdialog', 'aria-labelledby': `${id}-message` },
      }}
    >
      <Stack sx={{ padding: 2, gap: 1, maxWidth: 360 }}>
        <Typography
          id={`${id}-message`}
          variant="body2"
          sx={{ color: 'error.main', overflowWrap: 'anywhere' }}
        >
          {failure.message}
        </Typography>
        <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1 }}>
          {failure.onRetry && (
            <ShellTextButton onClick={failure.onRetry}>Retry</ShellTextButton>
          )}
          <ShellTextButton onClick={failure.onStay}>Stay</ShellTextButton>
          {failure.onDownloadLatestEdits && (
            <ShellTextButton onClick={failure.onDownloadLatestEdits}>
              Download my latest edits
            </ShellTextButton>
          )}
        </Stack>
      </Stack>
    </Popover>
  );
}
