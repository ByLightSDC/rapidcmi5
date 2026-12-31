import Portal from '@mui/material/Portal';
import Snackbar, { SnackbarProps } from '@mui/material/Snackbar';
import { NotificationsProvider } from '@toolpad/core';
import { ReactNode } from 'react';
import { styled } from '@mui/material/styles';
import { controlSizes } from '../styles/theme/controls';
import { learnerLayout } from '../styles/theme/learner';
import { productTokens } from '../styles/theme/tokens';
import { messageLayout as layout } from '../styles/theme/workspace';

const Message = styled(Snackbar)(({ theme }) => {
  const mode = theme.palette.mode;
  const colors = productTokens.surface[mode];
  const side = productTokens.space.page;
  const available = `calc(100vw - ${2 * side}px)`;
  const bottom = `var(--rc-message-bottom, ${side}px)`;
  return {
    '&&': {
      bottom,
      left: 'auto',
      right: side,
      width: 'max-content',
      maxWidth: available,
      [`@media ${learnerLayout.phoneWindow}`]: { width: available },
    },
    [`@media ${learnerLayout.lowWindow}`]: {
      'body:has([data-full-page-lab]) &&': {
        top:
          learnerLayout.lab.lowHeaderHeight +
          learnerLayout.lab.lowTabsHeight +
          productTokens.space.small,
        bottom: 'auto',
      },
    },
    // A menu hides its parent dialog from screen readers while the dialog stays open.
    // A dialog that is a page of its own leaves the usual place free.
    'body:has([aria-modal="true"]:not(.MuiModal-hidden *, [data-full-page])) &&':
      {
        top: side,
        bottom: 'auto',
      },
    '& .MuiBadge-root': { minWidth: 0 },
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
      maxHeight: `calc(100dvh - ${bottom} - ${side}px)`,
      overflowY: 'auto',
    },
    '&& .MuiAlert-action .MuiIconButton-root, && .MuiSnackbarContent-action .MuiIconButton-root':
      {
        minWidth: controlSizes.compact,
        minHeight: controlSizes.compact,
        width: controlSizes.compact,
        height: controlSizes.compact,
        padding: 0,
        borderRadius: productTokens.radius.control,
        color: `color-mix(in srgb, ${colors.canvas} 75%, transparent)`,
        '& .MuiSvgIcon-root': { fontSize: controlSizes.smallIcon },
        '&:hover, &:focus-visible': {
          color: colors.canvas,
          backgroundColor: `color-mix(in srgb, ${colors.canvas} 14%, transparent)`,
        },
        '@media (pointer: coarse)': {
          minWidth: controlSizes.touch,
          minHeight: controlSizes.touch,
        },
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
          anchorOrigin: { vertical: 'bottom', horizontal: 'right' },
        },
      }}
    >
      {children}
    </NotificationsProvider>
  );
}
