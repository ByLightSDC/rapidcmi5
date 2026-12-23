import type { ReactNode } from 'react';
import { Theme, ThemeProvider, useMediaQuery } from '@mui/material';

/** Takes the movement out of a theme. Menus and dialogs outside the page use the same theme. */
function withoutMotion(theme: Theme): Theme {
  const { components } = theme;
  return {
    ...theme,
    transitions: { ...theme.transitions, create: () => 'none' },
    components: {
      ...components,
      MuiButtonBase: {
        ...components?.MuiButtonBase,
        defaultProps: {
          ...components?.MuiButtonBase?.defaultProps,
          disableRipple: true,
        },
      },
      MuiDialog: {
        ...components?.MuiDialog,
        defaultProps: {
          ...components?.MuiDialog?.defaultProps,
          transitionDuration: 0,
        },
      },
      MuiMenu: {
        ...components?.MuiMenu,
        defaultProps: {
          ...components?.MuiMenu?.defaultProps,
          transitionDuration: 0,
        },
      },
      MuiSkeleton: {
        ...components?.MuiSkeleton,
        defaultProps: {
          ...components?.MuiSkeleton?.defaultProps,
          animation: false,
        },
      },
    },
  };
}

const keepMotion = (theme: Theme) => theme;

/** Follows the reduced motion setting of the device for everything inside it. */
export function ReducedMotionTheme({ children }: { children: ReactNode }) {
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)');
  return (
    <ThemeProvider theme={reduced ? withoutMotion : keepMotion}>
      {children}
    </ThemeProvider>
  );
}
