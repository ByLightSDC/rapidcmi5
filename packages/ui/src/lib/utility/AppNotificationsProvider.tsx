import Portal from '@mui/material/Portal';
import Snackbar, { SnackbarProps } from '@mui/material/Snackbar';
import { NotificationsProvider } from '@toolpad/core';
import { ReactNode } from 'react';
import { styled } from '@mui/material/styles';
import { productTokens } from '../styles/theme/tokens';
import { messageLayout as layout } from '../styles/theme/workspace';

const Message = styled(Snackbar)(({ theme }) => {
  const mode = theme.palette.mode;
  const colors = productTokens.surface[mode];
  return {
    '&&': {
      bottom: layout.bottom,
      left: '50%',
      right: 'auto',
      transform: 'translateX(-50%)',
      width: 'max-content',
      maxWidth: layout.maxWidth,
    },
    '& .MuiBadge-badge': { visibility: 'hidden' },
    '& .MuiAlert-root, & .MuiSnackbarContent-root': {
      alignItems: 'center',
      background: colors.heading,
      color: colors.canvas,
      boxShadow: layout.shadow[mode],
      borderRadius: layout.radius,
      border: 0,
      paddingInline: layout.inset,
      paddingBlock: 0,
      minWidth: 0,
      fontSize: layout.line,
      overflowWrap: 'anywhere',
    },
    '& .MuiAlert-message, & .MuiSnackbarContent-message': {
      paddingBlock: layout.padding,
    },
    '&& .MuiAlert-action .MuiIconButton-root, && .MuiSnackbarContent-action .MuiIconButton-root':
      {
        color: colors.canvas,
      },
    '&& .MuiAlert-icon, && .MuiAlert-action': {
      color: 'inherit',
      paddingBlock: 0,
      alignItems: 'center',
    },
  };
});

/**
 * An open dialog hides the rest of the page from screen readers, including the
 * app root. Each notification is therefore added to the body when it appears,
 * after the dialog has hidden what was there, so that it is still announced.
 */
function BodySnackbar(props: SnackbarProps) {
  return (
    <Portal>
      <Message {...props} />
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
          anchorOrigin: { vertical: 'bottom', horizontal: 'center' },
        },
      }}
    >
      {children}
    </NotificationsProvider>
  );
}
