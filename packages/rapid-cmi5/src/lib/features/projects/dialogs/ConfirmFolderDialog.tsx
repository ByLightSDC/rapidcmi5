import { Box, Typography } from '@mui/material';
import { ModalDialog } from '@rapid-cmi5/ui';
import type { ChosenFolder } from '../../../services/storage/pickedFolders';

interface ConfirmFolderDialogProps {
  folder: ChosenFolder | null;
  onClose: (proceed: boolean) => void;
}

export default function ConfirmFolderDialog({
  folder,
  onClose,
}: ConfirmFolderDialogProps) {
  return (
    <ModalDialog
      testId="confirm-folder-dialog"
      title="Is this the project?"
      buttons={['Cancel', 'Use this folder']}
      dialogProps={{
        open: folder !== null,
        onClose: () => onClose(false),
        fullWidth: true,
      }}
      handleAction={(index) => onClose(index === 1)}
    >
      <Box sx={{ px: 3, pb: 2 }}>
        <Typography paragraph>
          RapidCMI5 cannot tell whether “{folder?.name}” is the folder of this
          project. Nothing was changed in it.
        </Typography>
        {folder?.courses.length ? (
          <>
            <Typography>It has these courses:</Typography>
            <Box component="ul" sx={{ pl: 3, my: 1 }}>
              {folder.courses.map((course) => (
                <li key={course}>{course}</li>
              ))}
            </Box>
          </>
        ) : (
          <Typography>It has no courses.</Typography>
        )}
      </Box>
    </ModalDialog>
  );
}
