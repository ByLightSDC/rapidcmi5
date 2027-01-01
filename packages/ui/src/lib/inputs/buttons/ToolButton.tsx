import {
  forwardRef,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from 'react';
import Box from '@mui/material/Box';
import Button, { type ButtonProps } from '@mui/material/Button';
import IconButton, { type IconButtonProps } from '@mui/material/IconButton';
import Tooltip, { type TooltipProps } from '@mui/material/Tooltip';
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
    /** A round button is filled, for the one main action of a small area. */
    variant?: 'outline' | 'header' | 'round';
    busy?: boolean;
    badge?: ReactNode;
    swatch?: string;
    tooltipPlacement?: 'right' | 'bottom' | 'top' | 'left';
    /** Keep unavailable tools in the keyboard order of a roving toolbar. */
    keepFocusable?: boolean;
  };

const interaction = {
  flex: 'none',
  '& svg.lucide': { strokeWidth: size.stroke },
  letterSpacing: size.tracking,
  lineHeight: size.leading,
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

const filled = {
  borderRadius: '50%',
  color: 'var(--rc-action-text)',
  backgroundColor: 'var(--rc-action)',
  '&:hover': {
    color: 'var(--rc-action-text)',
    backgroundColor: 'var(--rc-action-hover)',
  },
  '&[aria-disabled="true"]': {
    color: 'var(--rc-action-text)',
    backgroundColor: 'var(--rc-action)',
    opacity: size.disabledOpacity,
  },
} as const;

// A click can move the button before the pointer sends a leave event.
function ToolHint(
  props: Pick<TooltipProps, 'title' | 'placement' | 'children'>,
) {
  const [open, setOpen] = useState(false);
  const lastClick = useRef(-1);
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)', {
    noSsr: true,
  });
  return (
    <Tooltip
      {...props}
      disableInteractive
      describeChild
      arrow
      open={open}
      onOpen={(event) => {
        // The hover delay can expire after a quick click has moved the button.
        if (event.timeStamp > lastClick.current) setOpen(true);
      }}
      onClose={() => setOpen(false)}
      onClickCapture={(event) => {
        lastClick.current = event.timeStamp;
        setOpen(false);
      }}
      slotProps={reduced ? { transition: { timeout: 0 } } : undefined}
    />
  );
}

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
      swatch,
      compact,
      variant,
      keepFocusable,
      tooltipPlacement = 'bottom',
      onClick,
      ...props
    },
    ref,
  ) {
    const inactive = disabled || busy;
    const outline = variant === 'outline';
    const round = variant === 'round';
    const target = (compact && !outline) || round ? size.compact : size.target;
    const button = (
      <IconButton
        {...props}
        ref={ref}
        aria-label={label}
        aria-pressed={pressed}
        aria-disabled={inactive || undefined}
        aria-busy={busy || undefined}
        disabled={inactive && !keepFocusable}
        onClick={inactive ? undefined : onClick}
        sx={{
          ...interaction,
          minWidth: target,
          minHeight: target,
          p: 0,
          marginBlock: outline
            ? 'calc((var(--rc-outline-height) - var(--rc-control-height)) / 2)'
            : undefined,
          '@media (pointer: coarse)': {
            minWidth: size.touch,
            minHeight: size.touch,
            marginBlock: outline ? 0 : undefined,
          },
          color: outline
            ? 'inherit'
            : variant === 'header'
              ? 'var(--rc-muted)'
              : 'var(--rc-text)',
          '&:hover': {
            color: 'var(--rc-link)',
            backgroundColor: 'var(--rc-tint)',
          },
          '&[aria-disabled="true"]': {
            color: 'var(--rc-inactive)',
            cursor: busy ? 'progress' : 'default',
          },
          ...(round && filled),
        }}
      >
        <Icon
          size={
            compact || outline || round
              ? size.smallIcon
              : variant === 'header'
                ? size.headerIcon
                : size.icon
          }
        />
        {swatch && (
          <Box
            component="span"
            aria-hidden="true"
            sx={{
              position: 'absolute',
              bottom: 'var(--rc-gap)',
              width: size.icon,
              height: 'var(--rc-gap)',
              bgcolor: swatch,
              borderRadius: 'var(--rc-control-radius)',
              boxSizing: 'border-box',
              border: 'thin solid var(--rc-field-border)',
            }}
          />
        )}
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
      <ToolHint title={hint} placement={tooltipPlacement}>
        {inactive && !keepFocusable ? (
          <Box component="span" sx={{ display: 'inline-flex', flex: 'none' }}>
            {button}
          </Box>
        ) : (
          button
        )}
      </ToolHint>
    );
  },
);

type ToolbarButtonProps = Action &
  Omit<ButtonProps, 'size' | 'sx' | 'variant'> & {
    size?: 'small' | 'medium';
    variant?: ButtonProps['variant'] | 'tinted';
    Icon: Icon;
    iconOnly?: boolean;
    iconEnd?: boolean;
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
      iconEnd,
      emphasized,
      children,
      variant = 'text',
      size: buttonSize,
      ...props
    },
    ref,
  ) {
    const small = buttonSize === 'small';
    const tinted = variant === 'tinted';
    const icon = <Icon size={small ? size.smallIcon : size.headerIcon} />;
    const content = (
      <>
        {!iconEnd && icon}
        {!iconOnly && (children ?? label)}
        {iconEnd && icon}
      </>
    );
    const button = (
      <Button
        {...props}
        ref={ref}
        variant={tinted ? 'text' : variant}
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
          px: iconOnly || small ? 0 : 1.5,
          py: 0,
          whiteSpace: 'nowrap',
          fontSize:
            variant === 'text' ? productTokens.font.size.tip : size.actionText,
          ...(variant === 'text' && {
            fontWeight: emphasized ? productTokens.font.buttonWeight : 500,
            color: emphasized ? 'var(--rc-link)' : 'var(--rc-text)',
            '&:hover': { color: 'var(--rc-link)', bgcolor: 'var(--rc-tint)' },
          }),
          ...(tinted && {
            color: 'var(--rc-link)',
            bgcolor: small ? 'transparent' : 'var(--rc-selected)',
            '&:hover': { bgcolor: small ? 'transparent' : 'var(--rc-tint)' },
            '&:hover > span': { bgcolor: 'var(--rc-tint)' },
          }),
          ...(variant === 'outlined' && {
            borderColor: emphasized ? 'var(--rc-link)' : 'var(--rc-divider)',
            color: 'var(--rc-heading)',
            ...(emphasized && { bgcolor: 'var(--rc-selected)' }),
          }),
        }}
      >
        {small ? (
          <Box
            component="span"
            sx={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 0.5,
              px: 1,
              minHeight: size.compact,
              fontSize: size.text,
              borderRadius: 'inherit',
              ...(tinted && { bgcolor: 'var(--rc-selected)' }),
            }}
          >
            {content}
          </Box>
        ) : (
          content
        )}
      </Button>
    );
    return (
      <ToolHint title={hint}>
        {props.disabled ? (
          <Box component="span" sx={{ display: 'inline-flex', flex: 'none' }}>
            {button}
          </Box>
        ) : (
          button
        )}
      </ToolHint>
    );
  },
);
