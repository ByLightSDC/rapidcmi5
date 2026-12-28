import { useId } from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { ModalDialog } from '@rapid-cmi5/ui';
import type { ChangedAddress } from './settingsChecks';

/** Shows which addresses change, before data goes there. */
export function AddressReview({
  message,
  addresses,
  onCancel,
  onConfirm,
}: {
  message: string;
  addresses: ChangedAddress[];
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const titleId = useId();
  return (
    <ModalDialog
      testId="settings-address-review"
      title={<span id={titleId}>Use these addresses?</span>}
      buttons={['Cancel', 'Use addresses']}
      handleAction={(index) => (index === 1 ? onConfirm() : onCancel())}
      dialogProps={{
        open: true,
        fullWidth: true,
        'aria-labelledby': titleId,
        onClose: (_event, reason) => {
          if (reason === 'escapeKeyDown') onCancel();
        },
      }}
    >
      <Box
        sx={{
          display: 'grid',
          gap: 'var(--rc-row)',
          padding: 'var(--rc-row) var(--rc-panel-pad)',
          overflowWrap: 'anywhere',
        }}
      >
        <Typography variant="body2">{message}</Typography>
        <Box component="dl" sx={{ margin: 0 }}>
          {addresses.map(({ label, from, to }) => (
            <Box key={label} sx={{ marginBlockEnd: 'var(--rc-row)' }}>
              <Typography component="dt" variant="body2" fontWeight="bold">
                {label}
              </Typography>
              <Typography component="dd" variant="body2" sx={{ margin: 0 }}>
                New: {to || 'none'}
              </Typography>
              <Typography
                component="dd"
                variant="body2"
                sx={{ margin: 0, color: 'text.secondary' }}
              >
                Before: {from || 'none'}
              </Typography>
            </Box>
          ))}
        </Box>
      </Box>
    </ModalDialog>
  );
}
