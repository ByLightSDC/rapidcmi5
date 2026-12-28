import { Alert, AlertTitle, Button, Stack } from '@mui/material';

const texts = {
  'handed-over': {
    severity: 'info',
    title: 'This project moved to another tab',
    message:
      'The other tab asked for it, and there was nothing left to save here. To work in this tab again, open the project here again.',
  },
  lost: {
    severity: 'error',
    title: 'This tab can no longer save',
    message:
      'Another page took over the project storage, so nothing more is saved from this tab. Keep your text with the buttons here, then open the project again from Recent projects.',
  },
} as const;

export interface StorageLostNoticeProps {
  reason: keyof typeof texts;
  onCopy?: () => void;
  onDownload?: () => void;
}

/** Tells the author that this tab no longer writes the project. */
export default function StorageLostNotice({
  reason,
  onCopy,
  onDownload,
}: StorageLostNoticeProps) {
  const { severity, title, message } = texts[reason];
  return (
    <Alert severity={severity} data-testid="storage-lost-notice">
      <AlertTitle>{title}</AlertTitle>
      {message}
      {(onCopy || onDownload) && (
        <Stack direction="row" sx={{ gap: 1, mt: 1 }}>
          {onCopy && (
            <Button size="small" variant="outlined" onClick={onCopy}>
              Copy text
            </Button>
          )}
          {onDownload && (
            <Button size="small" variant="outlined" onClick={onDownload}>
              Download text
            </Button>
          )}
        </Stack>
      )}
    </Alert>
  );
}
