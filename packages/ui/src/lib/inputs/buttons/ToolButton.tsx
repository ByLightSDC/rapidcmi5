import { forwardRef, type ComponentType, type ReactNode } from 'react';
import Box from '@mui/material/Box';
import Button, { type ButtonProps } from '@mui/material/Button';
import IconButton, { type IconButtonProps } from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import useMediaQuery from '@mui/material/useMediaQuery';
import { controlSizes as size } from '../../styles/theme/controls';
import { productTokens } from '../../styles/theme/tokens';

type Icon = ComponentType<{ size?: number | string }>;

interface Action {
  label: string;
  hint?: string;
  pressed?: boolean;
}

type ToolButtonProps = Action &
  Omit<IconButtonProps, 'size' | 'children' | 'sx'> & {
    Icon: Icon;
    compact?: boolean;
    busy?: boolean;
    badge?: ReactNode;
    tooltipPlacement?: 'right' | 'bottom' | 'top' | 'left';
    /** Keep unavailable tools in the keyboard order of a roving toolbar. */
    keepFocusable?: boolean;
  };

const interaction = {
  flex: 'none',
  borderRadius: 'var(--rc-control-radius)',
  '&[aria-pressed="true"]': {
    color: 'var(--rc-link)',
    backgroundColor: 'var(--rc-selected)',
  },
  '&&:focus-visible': {
    outline: `${size.focus}px solid var(--rc-focus)`,
    outlineOffset: productTokens.focusWidth,
  },
  '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
} as const;

/** A named icon action for a rail, a toolbar or a compact row. */
export const ToolButton = forwardRef<HTMLButtonElement, ToolButtonProps>(
  function ToolButton(
    {
      label,
      hint = label,
      Icon,
      pressed,
      disabled,
      busy,
      badge,
      compact,
      keepFocusable,
      tooltipPlacement = 'bottom',
      onClick,
      ...props
    },
    ref,
  ) {
    const reduced = useMediaQuery('(prefers-reduced-motion: reduce)', {
      noSsr: true,
    });
    const inactive = disabled || busy;
    const target = compact ? size.compact : size.target;
    const button = (
      <IconButton
        {...props}
        ref={ref}
        aria-label={label}
        aria-pressed={pressed}
        aria-disabled={inactive || undefined}
        aria-busy={busy || undefined}
        disabled={inactive && !keepFocusable}
        disableRipple
        onClick={inactive ? undefined : onClick}
        sx={{
          ...interaction,
          minWidth: target,
          minHeight: target,
          p: 0,
          '@media (pointer: coarse)': {
            minWidth: size.touch,
            minHeight: size.touch,
          },
          color: 'var(--rc-text)',
          '&:hover': {
            color: 'var(--rc-link)',
            backgroundColor: 'var(--rc-tint)',
          },
          '&[aria-disabled="true"]': {
            color: 'var(--rc-inactive)',
            cursor: busy ? 'progress' : 'default',
          },
          '&[aria-pressed="true"]::before': {
            content: '""',
            position: 'absolute',
            insetBlock: 'var(--rc-gap)',
            insetInlineStart: 0,
            borderInlineStart: 'var(--rc-focus-width) solid currentColor',
          },
        }}
      >
        <Icon size={compact ? size.smallIcon : size.icon} />
        {badge && (
          <Box
            component="span"
            aria-hidden="true"
            sx={{
              position: 'absolute',
              insetBlockStart: 0,
              insetInlineEnd: 0,
              px: 0.5,
              borderRadius: 'var(--rc-control-radius)',
              bgcolor: 'var(--rc-action)',
              color: 'var(--rc-action-text)',
              typography: 'caption',
              fontSize: size.badgeText,
            }}
          >
            {badge}
          </Box>
        )}
      </IconButton>
    );
    return (
      <Tooltip
        disableInteractive
        describeChild
        arrow
        title={hint}
        placement={tooltipPlacement}
        slotProps={reduced ? { transition: { timeout: 0 } } : undefined}
      >
        {inactive && !keepFocusable ? (
          <Box component="span" sx={{ display: 'inline-flex', flex: 'none' }}>
            {button}
          </Box>
        ) : (
          button
        )}
      </Tooltip>
    );
  },
);

type ToolbarButtonProps = Action &
  Omit<ButtonProps, 'size' | 'sx'> & {
    Icon: Icon;
    iconOnly?: boolean;
    emphasized?: boolean;
  };

/** A labelled action that keeps its accessible name when the row narrows. */
export const ToolbarButton = forwardRef<HTMLButtonElement, ToolbarButtonProps>(
  function ToolbarButton(
    {
      label,
      hint = label,
      Icon,
      pressed,
      iconOnly,
      emphasized,
      children,
      variant = 'text',
      ...props
    },
    ref,
  ) {
    const button = (
      <Button
        {...props}
        ref={ref}
        variant={variant}
        disableRipple
        aria-label={label}
        aria-pressed={pressed}
        sx={{
          ...interaction,
          minWidth: size.target,
          minHeight: size.target,
          '@media (pointer: coarse)': {
            minWidth: size.touch,
            minHeight: size.touch,
          },
          gap: 1,
          px: iconOnly ? 0 : 1.5,
          py: 0,
          whiteSpace: 'nowrap',
          fontSize:
            variant === 'text' ? productTokens.font.size.tip : size.actionText,
          ...(variant === 'text' && {
            color: emphasized ? 'var(--rc-link)' : 'var(--rc-text)',
            '&:hover': { bgcolor: 'var(--rc-tint)' },
          }),
          ...(variant === 'outlined' && {
            borderColor: emphasized ? 'var(--rc-link)' : 'var(--rc-divider)',
            color: 'var(--rc-heading)',
            ...(emphasized && { bgcolor: 'var(--rc-selected)' }),
          }),
        }}
      >
        <Icon size={size.icon} />
        {!iconOnly && (children ?? label)}
      </Button>
    );
    return (
      <Tooltip title={hint} arrow disableInteractive describeChild>
        {props.disabled ? (
          <Box component="span" sx={{ display: 'inline-flex', flex: 'none' }}>
            {button}
          </Box>
        ) : (
          button
        )}
      </Tooltip>
    );
  },
);
