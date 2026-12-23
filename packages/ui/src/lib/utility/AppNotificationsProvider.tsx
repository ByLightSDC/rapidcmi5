import Portal from '@mui/material/Portal';
import Snackbar, { SnackbarProps } from '@mui/material/Snackbar';
import { NotificationsProvider } from '@toolpad/core';
import { ReactNode } from 'react';

/**
 * An open dialog hides the rest of the page from screen readers, including the
 * app root. Each notification is therefore added to the body when it appears,
 * after the dialog has hidden what was there, so that it is still announced.
 */
function BodySnackbar(props: SnackbarProps) {
  return (
    <Portal>
      <Snackbar {...props} />
    </Portal>
  );
}

/**
 * Mounts the notifications that useToaster shows, once for a whole app.
 */
export function AppNotificationsProvider({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <NotificationsProvider
      slots={{ snackbar: BodySnackbar }}
      slotProps={{
        snackbar: {
          anchorOrigin: { vertical: 'bottom', horizontal: 'right' },
        },
      }}
    >
      {children}
    </NotificationsProvider>
  );
}
