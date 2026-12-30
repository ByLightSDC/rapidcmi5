import type { ReactNode } from 'react';
import Box from '@mui/material/Box';
import { ReducedMotionTheme } from './ReducedMotionTheme';
import { ModalDialog } from '@rapid-cmi5/ui';

interface BackupDialogFrameProps {
  title: string;
  testId: string;
  buttons: string[];
  disabledButtons?: string[];
  /** Turns off the last button, which is the main action. */
  disableSubmit?: boolean;
  onButton: (button: string) => void;
  /** Called for Escape. */
  onEscape?: () => void;
  children: ReactNode;
}

/**
 * The shared dialog of the backup screens. It is open for as long as it is
 * mounted, and gives the focus back to its opener when it goes.
 */
export function BackupDialogFrame({
  title,
  testId,
  buttons,
  disabledButtons,
  disableSubmit,
  onButton,
  onEscape,
  children,
}: BackupDialogFrameProps) {
  return (
    <ReducedMotionTheme>
      <ModalDialog
        testId={testId}
        title={title}
        buttons={buttons}
        hideCloseButton={!onEscape}
        disabledButtons={disabledButtons}
        disableSubmit={disableSubmit}
        // The shared dialog cuts off what does not fit, such as at a high zoom.
        sxProps={{ overflowY: 'auto' }}
        dialogProps={{
          open: true,
          fullWidth: true,
          // A click beside the dialog does not close it, so no choice is lost.
          onClose: (_event, reason) => {
            if (reason === 'escapeKeyDown') onEscape?.();
          },
        }}
        handleAction={(index) => onButton(buttons[index])}
      >
        <Box
          sx={{
            display: 'flex',
            flexDirection: 'column',
            gap: 2,
            pt: 1,
            overflowWrap: 'anywhere',
          }}
        >
          {children}
        </Box>
      </ModalDialog>
    </ReducedMotionTheme>
  );
}
