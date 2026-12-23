import { Alert, AlertTitle, Button, Stack } from '@mui/material';

import { FolderPermissionError } from '../../services/storage/folderStore';
import type { FolderTrouble } from '../../services/storage/pickedFolders';

export interface FolderTroubleNoticeProps {
  trouble: FolderTrouble;
  onGrant: () => void;
  onDownload: () => void;
}

/** Tells the author that the open project cannot be saved to its folder now. */
export default function FolderTroubleNotice({
  trouble,
  onGrant,
  onDownload,
}: FolderTroubleNoticeProps) {
  const canGrant = trouble instanceof FolderPermissionError;
  return (
    <Alert severity="error" data-testid="folder-trouble-notice">
      <AlertTitle>Your changes are not in the project folder yet</AlertTitle>
      {trouble.message}
      {canGrant && ' Allow it, then save again.'}
      <Stack direction="row" sx={{ gap: 1, mt: 1 }}>
        {canGrant && (
          <Button size="small" variant="contained" onClick={onGrant}>
            Grant access
          </Button>
        )}
        <Button size="small" variant="outlined" onClick={onDownload}>
          Download my latest edits
        </Button>
      </Stack>
    </Alert>
  );
}
