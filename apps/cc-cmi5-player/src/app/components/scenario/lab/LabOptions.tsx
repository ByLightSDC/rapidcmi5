import { controlSizes } from '@rapid-cmi5/ui';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  type KeyboardEventHandler,
  type RefObject,
} from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { LabTextButton, type LabIcon } from './LabButton';

export interface LabOption {
  label: string;
  Icon: LabIcon;
  run: () => void;
  /** It stays in the list and in the focus order, but does nothing now. */
  disabled?: boolean;
}

interface LabOptionsProps {
  options: LabOption[];
  /** The button that opens and closes the list. */
  button: RefObject<HTMLButtonElement>;
  onClose: () => void;
  onKeyDown: KeyboardEventHandler<HTMLElement>;
}

/**
 * The open list of options. It is drawn inside the frame and not on the page,
 * because only the frame is visible in full screen and in a tab of its own.
 */
export function LabOptions({
  options,
  button,
  onClose,
  onKeyDown,
}: LabOptionsProps) {
  const list = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });

  useEffect(() => {
    const element = list.current;
    if (!element) return undefined;
    element.querySelector('button')?.focus();
    const page = element.ownerDocument;
    const leave = (event: Event) => {
      const path = event.composedPath();
      const inside =
        path.includes(element) ||
        (button.current !== null && path.includes(button.current));
      if (!inside) close.current();
    };
    // The console can stop these events, so they are read on their way in.
    page.addEventListener('pointerdown', leave, true);
    page.addEventListener('focusin', leave, true);
    return () => {
      page.removeEventListener('pointerdown', leave, true);
      page.removeEventListener('focusin', leave, true);
    };
  }, [button]);

  // An option can go away while it has the focus, and that sends no blur event.
  const held = useRef<Element | null>(null);
  useLayoutEffect(() => {
    if (held.current?.isConnected !== false) return;
    button.current?.focus();
    onClose();
  });

  return (
    <Box
      ref={list}
      role="group"
      aria-label="Console options"
      // A click on the text keeps the focus here, so that Escape still works.
      tabIndex={-1}
      onKeyDown={onKeyDown}
      onFocus={(event) => {
        held.current = event.target;
      }}
      onBlur={() => {
        held.current = null;
      }}
      sx={{
        position: 'absolute',
        top: (theme) => theme.spacing(6),
        right: 'var(--rc-gap)',
        zIndex: 4,
        display: 'flex',
        flexDirection: 'column',
        width: 'max-content',
        maxWidth: (theme) =>
          `min(${theme.spacing(35)}, calc(100% - 2 * var(--rc-gap)))`,
        maxHeight: (theme) => `calc(100% - ${theme.spacing(7)})`,
        overflow: 'auto',
        padding: 0.75,
        border: 1,
        borderColor: 'divider',
        borderRadius: 1.5,
        backgroundColor: 'background.paper',
        boxShadow: 8,
        outline: 'none',
      }}
    >
      {options.map(({ label, Icon, run, disabled = false }) => (
        <LabTextButton
          key={label}
          aria-disabled={disabled || undefined}
          onClick={() => {
            if (disabled) return;
            // The action may send the focus on, so it comes back here first.
            button.current?.focus();
            onClose();
            run();
          }}
          sx={{
            justifyContent: 'flex-start',
            gap: 1.5,
            fontWeight: 500,
            textAlign: 'start',
            '&[aria-disabled="true"], &[aria-disabled="true"]:hover': {
              color: 'text.secondary',
              backgroundColor: 'transparent',
              cursor: 'default',
              opacity: 0.7,
            },
          }}
        >
          <Icon size={controlSizes.smallIcon} />
          {label}
        </LabTextButton>
      ))}
      <Typography
        variant="body2"
        sx={{
          marginTop: 0.75,
          paddingInline: 1,
          paddingBlock: 1,
          borderTop: 1,
          borderColor: 'divider',
          color: 'text.secondary',
        }}
      >
        To leave the console by keyboard, press Ctrl+Alt+Shift.
      </Typography>
    </Box>
  );
}
