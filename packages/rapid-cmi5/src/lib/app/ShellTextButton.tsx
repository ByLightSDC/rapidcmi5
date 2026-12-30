import { forwardRef } from 'react';
import Button, { type ButtonProps } from '@mui/material/Button';
import { controlSizes, productTokens } from '@rapid-cmi5/ui';

/** A quiet button with a text, for the header rows and the popovers of the shell. */
export const ShellTextButton = forwardRef<HTMLButtonElement, ButtonProps>(
  function ShellTextButton({ sx, ...props }, ref) {
    return (
      <Button
        ref={ref}
        type="button"
        variant="text"
        disableRipple
        {...props}
        sx={[
          {
            // The text can shrink away, but never the target. Popovers open outside
            // the scope of the CSS variables, so the sizes come from the tokens.
            minWidth: productTokens.minHeight.control,
            '@media (pointer: coarse)': {
              minWidth: productTokens.minHeight.touch,
              minHeight: productTokens.minHeight.touch,
            },
            gap: 1,
            paddingInline: 1,
            fontSize: controlSizes.actionText,
            fontWeight: 500,
            letterSpacing: controlSizes.tracking,
            lineHeight: controlSizes.leading,
            color: 'text.primary',
            '&:hover': {
              color: 'primary.main',
              backgroundColor: 'action.hover',
            },
            '& svg': { flex: 'none' },
            '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
          },
          ...(Array.isArray(sx) ? sx : [sx]),
        ]}
      />
    );
  },
);
