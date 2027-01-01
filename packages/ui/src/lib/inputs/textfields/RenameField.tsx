import { Box, FormHelperText, Popover, Stack } from '@mui/material';
import { Check, X } from 'lucide-react';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { useOpenDialog } from '../../modals/openDialogs';
import { ignoreUntilReleased, isInputMethodKey } from '../../utility/keyboard';
import { menuLayout } from '../../styles/theme/workspace';
import { ToolButton } from '../buttons/ToolButton';

interface RenameFieldProps {
  anchor: HTMLElement;
  label: string;
  value: string;
  onClose: (name?: string) => void;
  showSave?: boolean;
  requireConfirmation?: boolean;
  /** An empty name is refused with a message. */
  required?: boolean;
}

/** Keeps typing outside the slide editor while covering the original title. */
export function RenameField({
  anchor,
  label,
  value,
  onClose,
  showSave,
  requireConfirmation,
  required,
}: RenameFieldProps) {
  useOpenDialog(true);
  const input = useRef<HTMLInputElement>(null);
  const [width, setWidth] = useState(
    () => anchor.getBoundingClientRect().width,
  );
  useLayoutEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() =>
      setWidth(anchor.getBoundingClientRect().width),
    );
    observer.observe(anchor);
    return () => observer.disconnect();
  }, [anchor]);
  const messageId = useId();
  const closed = useRef(false);
  const [isMissing, setIsMissing] = useState(false);
  const finish = (save: boolean) => {
    if (closed.current) return;
    closed.current = true;
    const name = input.current?.value;
    const isRefused = required && !name?.trim();
    onClose(save && !isRefused && name !== value ? name : undefined);
  };
  const confirm = () => {
    if (required && !input.current?.value.trim()) {
      setIsMissing(true);
      input.current?.focus();
    } else finish(true);
  };
  const { fontFamily, fontSize, fontWeight, lineHeight, letterSpacing } =
    getComputedStyle(anchor);
  return (
    <Popover
      open
      anchorEl={anchor}
      anchorOrigin={{ vertical: 'center', horizontal: 'left' }}
      transformOrigin={{ vertical: 'center', horizontal: 'left' }}
      marginThreshold={menuLayout.rowInset}
      elevation={0}
      transitionDuration={0}
      slotProps={{
        backdrop: {
          // The second press on the pencil lands on the newly mounted backdrop.
          onMouseDown: (event) => {
            if (event.detail > 1) event.preventDefault();
          },
        },
        paper: {
          sx: {
            width,
            outline: 'var(--rc-focus-width) solid var(--rc-focus)',
          },
        },
        transition: {
          onEntered: () => {
            input.current?.focus();
            input.current?.select();
          },
        },
      }}
      onClose={(event: MouseEvent | KeyboardEvent, reason) => {
        if (reason === 'escapeKeyDown') finish(false);
        else if (event.detail < 2) finish(!requireConfirmation);
      }}
    >
      <Stack
        direction="row"
        alignItems="center"
        data-testid="renamer"
        onMouseDown={(event) => {
          // A mouse press on the action must not dismiss the field before the click.
          if (event.target !== input.current) event.preventDefault();
        }}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget))
            finish(!requireConfirmation);
        }}
        onKeyDown={(event) => {
          if (event.target !== input.current) {
            if (event.key === 'Enter') ignoreUntilReleased(event.nativeEvent);
            return;
          }
          if (isInputMethodKey(event.nativeEvent)) {
            event.stopPropagation();
            return;
          }
          if (event.key === 'Enter') {
            event.preventDefault();
            if (!event.repeat) {
              ignoreUntilReleased(event.nativeEvent);
              confirm();
            }
          }
        }}
      >
        <Box
          component="input"
          ref={input}
          aria-label={label}
          aria-invalid={isMissing}
          aria-describedby={isMissing ? messageId : undefined}
          defaultValue={value}
          onChange={() => setIsMissing(false)}
          sx={{
            fontFamily,
            fontSize,
            fontWeight,
            lineHeight,
            letterSpacing,
            minWidth: 0,
            width: '100%',
            px: 0,
            py: 0.5,
            border: 0,
            outline: 'none',
            color: 'text.primary',
            bgcolor: 'background.paper',
          }}
        />
        {!showSave && (
          <ToolButton
            compact
            Icon={X}
            label="Clear"
            onClick={() => {
              const field = input.current;
              if (field) {
                field.value = '';
                field.focus();
              }
            }}
          />
        )}
        {showSave && (
          <ToolButton
            compact
            Icon={Check}
            label="Save name"
            onClick={confirm}
          />
        )}
      </Stack>
      {isMissing && (
        <FormHelperText
          id={messageId}
          role="alert"
          error
          sx={{ mx: 1, mt: 0, mb: 0.5 }}
        >
          Enter a name.
        </FormHelperText>
      )}
    </Popover>
  );
}
