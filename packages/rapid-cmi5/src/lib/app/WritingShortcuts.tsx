import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { dialogLayout, ModalDialog } from '@rapid-cmi5/ui';

const shortcuts = [
  ['New block menu', '/ on a blank line'],
  ['Insert a tip', '/tip + Enter'],
  ['Heading', '## + Space'],
  ['List', '- or * + Space'],
  ['Bold or italic', 'Ctrl / ⌘ + B or I'],
  ['Insert link', 'Ctrl / ⌘ + K'],
  ['New line inside callout', 'Shift + Enter'],
  ['Paste as plain text', 'Ctrl / ⌘ + Shift + V'],
  ['Undo', 'Ctrl / ⌘ + Z'],
];

export function WritingShortcuts({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  return (
    <ModalDialog
      compact
      title="Writing shortcuts"
      onDismiss={onClose}
      buttons={['Done']}
      handleAction={onClose}
      dialogProps={{ open, onClose }}
    >
      <Box component="dl" sx={{ px: 3, my: 0 }}>
        {shortcuts.map(([action, keys]) => (
          <Box
            key={action}
            sx={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: 1,
              justifyContent: 'space-between',
              py: 0.75,
            }}
          >
            <Typography component="dt" variant="body2">
              {action}
            </Typography>
            <Typography component="dd" variant="body2" color="text.secondary">
              <Box component="kbd" sx={dialogLayout.shortcut}>
                {keys}
              </Box>
            </Typography>
          </Box>
        ))}
      </Box>
    </ModalDialog>
  );
}
