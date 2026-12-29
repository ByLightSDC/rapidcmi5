import { Alert } from '@mui/material';
import { useState } from 'react';

export default function LabSettingsNotice({ consoleTab = false }) {
  const [dismissed, setDismissed] = useState(false);
  if (dismissed) return null;
  return (
    <Alert
      role="status"
      severity="warning"
      onClose={() => setDismissed(true)}
      sx={{ position: 'fixed', bottom: 16, left: 16, zIndex: 'snackbar' }}
    >
      The lab settings could not be loaded. The player is using default
      settings.{' '}
      {consoleTab
        ? 'If the console does not open, open it again from the lesson.'
        : 'If the lab does not open, launch the unit again from the LMS.'}
    </Alert>
  );
}
