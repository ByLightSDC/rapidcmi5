import {
  forwardRef,
  type ComponentType,
  type KeyboardEventHandler,
  type ReactNode,
} from 'react';
import Box from '@mui/material/Box';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import { iconSize, useTransitionDuration } from './shellLayout';

interface ToolButtonProps {
  /** The accessible name, which does not change with the pressed state. */
  label: string;
  /** What the tooltip says when it has more to say than the name. */
  hint?: string;
  Icon: ComponentType<{ size?: number | string }>;
  onClick: () => void;
  /** Leave it out for a button that is not a toggle. */
  pressed?: boolean;
  disabled?: boolean;
  /** The action is running, so a second press does nothing. */
  busy?: boolean;
  badge?: ReactNode;
  tooltipPlacement?: 'right' | 'bottom';
  tabIndex?: number;
  onFocus?: () => void;
  onKeyDown?: KeyboardEventHandler<HTMLButtonElement>;
}

/**
 * An icon button of the shell. A button that cannot be used now stays in the
 * focus order, so that it can still be found and focus is not lost.
 */
export const ToolButton = forwardRef<HTMLButtonElement, ToolButtonProps>(
  function ToolButton(
    {
      label,
      hint = label,
      Icon,
      onClick,
      pressed,
      disabled = false,
      busy = false,
      badge,
      tooltipPlacement = 'bottom',
      tabIndex,
      onFocus,
      onKeyDown,
    },
    ref,
  ) {
    const duration = useTransitionDuration();
    const inactive = disabled || busy;
    return (
      <Tooltip
        arrow
        title={hint}
        placement={tooltipPlacement}
        slotProps={duration === 0 ? { transition: { timeout: 0 } } : undefined}
      >
        <IconButton
          ref={ref}
          aria-label={label}
          aria-pressed={pressed}
          aria-disabled={inactive || undefined}
          aria-busy={busy || undefined}
          disableRipple
          tabIndex={tabIndex}
          onFocus={onFocus}
          onKeyDown={onKeyDown}
          onClick={() => {
            if (!inactive) onClick();
          }}
          sx={{
            position: 'relative',
            flex: 'none',
            borderRadius: 'var(--rc-control-radius)',
            color: pressed ? 'var(--rc-link)' : 'var(--rc-text)',
            backgroundColor: pressed ? 'var(--rc-selected)' : 'transparent',
            '&:hover': {
              color: 'var(--rc-link)',
              backgroundColor: pressed
                ? 'var(--rc-selected)'
                : 'var(--rc-tint)',
            },
            '&[aria-disabled="true"]': {
              color: 'var(--rc-inactive)',
              cursor: busy ? 'progress' : 'default',
            },
            // The bar marks the pressed tool by shape, not by colour alone.
            '&[aria-pressed="true"]::before': {
              content: '""',
              position: 'absolute',
              insetBlock: 'var(--rc-gap)',
              insetInlineStart: 0,
              borderInlineStart: 'var(--rc-focus-width) solid currentColor',
            },
            '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
          }}
        >
          <Icon size={iconSize} />
          {badge && (
            <Box
              component="span"
              aria-hidden="true"
              sx={{
                position: 'absolute',
                insetBlockStart: 0,
                insetInlineEnd: 0,
                minWidth: '1.4em',
                paddingInline: '0.3em',
                borderRadius: 'var(--rc-control-radius)',
                backgroundColor: 'var(--rc-action)',
                color: 'var(--rc-action-text)',
                typography: 'caption',
                fontSize: '0.6875rem',
                lineHeight: 1.4,
                textAlign: 'center',
              }}
            >
              {badge}
            </Box>
          )}
        </IconButton>
      </Tooltip>
    );
  },
);
