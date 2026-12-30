import { forwardRef, type ComponentType } from 'react';
import { controlSizes, learnerLayout } from '@rapid-cmi5/ui';
import Button, { type ButtonProps } from '@mui/material/Button';
import Tooltip from '@mui/material/Tooltip';

export type LabIcon = ComponentType<{ size?: number | string }>;

/** A window too low for the full bars, such as a phone on its side. */
export const lowWindow = '@media (max-height: 550px)';

/** A window with no room for the tasks and the console, such as one at 400 % zoom. */
export const shortWindow = `@media ${learnerLayout.shortWindow}`;

/** The bars measure themselves, because the frame can be narrow in a wide window. */
export const barContainer = {
  containerName: 'lab-bar',
  containerType: 'inline-size',
} as const;
export const smallBar = '@container lab-bar (max-width: 479.95px)';

/** A quiet button of the lab window, with a text. */
export const LabTextButton = forwardRef<HTMLButtonElement, ButtonProps>(
  function LabTextButton({ sx, ...props }, ref) {
    return (
      <Button
        ref={ref}
        type="button"
        variant="text"
        disableRipple
        {...props}
        sx={[
          {
            flex: 'none',
            minWidth: controlSizes.target,
            minHeight: controlSizes.target,
            gap: 1,
            paddingInline: 1,
            paddingBlock: 0.5,
            typography: 'body2',
            fontSize: controlSizes.actionText,
            lineHeight: controlSizes.leading,
            letterSpacing: controlSizes.tracking,
            fontWeight: 600,
            color: 'text.primary',
            ...(props.variant !== 'outlined' && {
              '&:hover': {
                color: 'primary.main',
                backgroundColor: 'action.hover',
              },
            }),
            // The bars cut off what lies outside them, so the ring is drawn inside.
            '&.Mui-focusVisible': { outlineOffset: -2 },
            '& svg': { flex: 'none', strokeWidth: controlSizes.stroke },
            '@media (pointer: coarse)': {
              minWidth: controlSizes.touch,
              minHeight: controlSizes.touch,
            },
            '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
          },
          ...(Array.isArray(sx) ? sx : [sx]),
        ]}
      />
    );
  },
);

interface LabIconButtonProps extends Omit<ButtonProps, 'children'> {
  label: string;
  Icon: LabIcon;
}

/** An icon button whose name is also its tooltip. */
export const LabIconButton = forwardRef<HTMLButtonElement, LabIconButtonProps>(
  function LabIconButton({ label, Icon, ...props }, ref) {
    return (
      <Tooltip
        title={label}
        // A tooltip on the page would be missing in full screen and in another tab.
        slotProps={{ popper: { disablePortal: true } }}
      >
        <LabTextButton ref={ref} aria-label={label} {...props}>
          <Icon size={controlSizes.headerIcon} />
        </LabTextButton>
      </Tooltip>
    );
  },
);
