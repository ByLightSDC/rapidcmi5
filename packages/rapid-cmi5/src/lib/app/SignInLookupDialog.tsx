import { Box, CircularProgress } from '@mui/material';
import { ModalDialog } from '@rapid-cmi5/ui';

/**
 * Stands in for a dialog that waits for its sign-in. It covers the editor from
 * the moment that the author asks for the action, so that nothing can change
 * between then and the dialog.
 */
export function SignInLookupDialog({
  title,
  onCancel,
}: {
  title?: string;
  onCancel: () => void;
}) {
  return (
    <ModalDialog
      testId="sign-in-lookup"
      buttons={['Cancel']}
      dialogProps={{
        fullWidth: true,
        open: true,
        onClose: (_event, reason) => {
          if (reason === 'escapeKeyDown') onCancel();
        },
      }}
      message="Looking for a saved sign-in…"
      title={title}
      handleAction={onCancel}
    >
      <Box sx={{ display: 'flex', justifyContent: 'center', paddingTop: 2 }}>
        <CircularProgress size={24} aria-label="Looking for a saved sign-in" />
      </Box>
    </ModalDialog>
  );
}
