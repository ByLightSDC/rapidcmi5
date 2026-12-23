import { Alert, AlertTitle, Button, Stack, Typography } from '@mui/material';

import {
  FolderPermissionError,
  KeptFileError,
} from '../../services/storage/folderStore';
import type { FolderTrouble } from '../../services/storage/pickedFolders';
import type { FolderAccess } from '../../state/session/useStorageOwnership';

export interface FolderTroubleNoticeProps {
  trouble: FolderTrouble;
  access: FolderAccess;
  onGrant: () => void;
  onDownload: () => void;
}

/** Tells the author what is wrong with the folder of the open project. */
export default function FolderTroubleNotice({
  trouble,
  access,
  onGrant,
  onDownload,
}: FolderTroubleNoticeProps) {
  const canGrant = trouble instanceof FolderPermissionError;
  return (
    <Alert severity="error" data-testid="folder-trouble-notice">
      <AlertTitle>
        {trouble instanceof KeptFileError
          ? 'Some files were not moved with their folder'
          : 'Your changes are not in the project folder yet'}
      </AlertTitle>
      {trouble.message}
      {canGrant && ' Allow it, then save again.'}
      {canGrant && access === 'refused' && (
        <Typography variant="body2" sx={{ mt: 1 }}>
          Access was not granted. Try again, or allow file editing for this site
          in the settings of the browser.
        </Typography>
      )}
      <Stack direction="row" sx={{ gap: 1, mt: 1 }}>
        {canGrant && (
          <Button
            size="small"
            variant="contained"
            disabled={access === 'asking'}
            onClick={onGrant}
          >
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
