import { useId, useState, type ReactNode } from 'react';
import { Stack, TextField, Typography, styled } from '@mui/material';
import { SlidersHorizontal, type LucideIcon } from 'lucide-react';
import { Controller, type Control } from 'react-hook-form';

import { ToolButton } from '../inputs/buttons/ToolButton';
import { learnerLayout } from '../styles/theme/learner';
import { activity } from '../styles/theme/editorActivities';
import { controlSizes } from '../styles/theme/controls';
import { productTokens } from '../styles/theme/tokens';

const { font } = productTokens;

export const ActivityCard = styled('div')({
  overflow: 'hidden',
  border: 'thin solid var(--rc-divider)',
  borderRadius: 'var(--rc-panel-radius)',
  backgroundColor: 'var(--rc-canvas)',
  boxShadow: 'var(--rc-shadow)',
});

/** Keep labels attached to their original inputs, including selects and number fields. */
export const ActivityFields = styled('div')(({ theme }) => ({
  minWidth: 0,
  color: 'var(--rc-text)',
  '& .MuiTextField-root': { marginBlock: 0, minWidth: 0 },
  '& .MuiInputLabel-root': {
    position: 'relative',
    transform: 'none',
    maxWidth: '100%',
    marginBottom: theme.spacing(0.75),
    fontSize: font.size.tip,
    fontWeight: font.buttonWeight,
    color: 'var(--rc-heading)',
  },
  '& .MuiOutlinedInput-root': {
    minHeight: controlSizes.target,
    '& .MuiOutlinedInput-input:not(.MuiSelect-select,textarea)': {
      padding: theme.spacing(1.5, 1.75),
      fontSize: controlSizes.actionText,
    },
    '&.MuiInputBase-multiline': {
      padding: theme.spacing(1.5, 1.75),
      fontSize: controlSizes.actionText,
    },
    borderRadius: 'var(--rc-control-radius)',
    backgroundColor: 'var(--rc-field)',
    '&:not(.Mui-focused, .Mui-error, :hover) fieldset': {
      borderColor: 'var(--rc-divider)',
    },
    '& .MuiSelect-select': { fontSize: font.size.tip },
    '& legend': { display: 'none' },
    '& fieldset': { top: 0 },
  },
  '& .MuiFormHelperText-root': { marginInline: 0 },
}));

export const ActivityBody = styled(ActivityFields)(({ theme }) => ({
  display: 'flex',
  flexDirection: 'column',
  gap: theme.spacing(2),
  padding: 'var(--rc-panel-pad) var(--rc-page-pad)',
  [theme.breakpoints.down('sm')]: { padding: 'var(--rc-row)' },
}));

/** Settings stay mounted so that closing them never unregisters a pending field. */
export function ActivityHeader({
  label,
  Icon,
  kind,
  actions,
  summary,
  closedNotice,
  tools,
  hasError,
  children,
}: {
  label: string;
  Icon: LucideIcon;
  kind?: string;
  actions?: ReactNode;
  summary?: ReactNode;
  closedNotice?: ReactNode;
  tools?: ReactNode;
  hasError?: boolean;
  children: ReactNode;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  if (hasError && !open) setOpen(true);
  return (
    <>
      <Stack
        direction="row"
        alignItems="center"
        flexWrap="wrap"
        gap={1}
        sx={{
          px: { xs: 1, sm: actions ? 2 : 3 },
          pt: actions ? 1 : 2,
          pb: actions ? 1 : 0,
          bgcolor: actions ? 'var(--rc-tint)' : undefined,
          borderBottom: actions ? 'thin solid var(--rc-selected)' : undefined,
          color: 'var(--rc-link)',
          '& .MuiButton-root': { color: 'var(--rc-link)' },
          '& .MuiButton-outlined': {
            backgroundColor: 'var(--rc-canvas)',
            borderColor: 'var(--rc-selected)',
          },
        }}
      >
        {kind && (
          <Stack direction="row" alignItems="center" gap={1}>
            <Icon size={controlSizes.icon} />
            <Typography variant="body2" fontWeight={font.buttonWeight}>
              {kind}
            </Typography>
          </Stack>
        )}
        {actions}
        <Stack direction="row" alignItems="center" gap={1} ml="auto">
          {summary && (
            <Typography
              variant="body2"
              color="text.primary"
              sx={{ fontSize: learnerLayout.detailText }}
            >
              {summary}
            </Typography>
          )}
          <ToolButton
            name="activity-settings"
            Icon={SlidersHorizontal}
            label={label}
            aria-expanded={open}
            aria-controls={id}
            disabled={hasError}
            keepFocusable
            onClick={() => setOpen(!open)}
          />
        </Stack>
      </Stack>
      {!open && closedNotice}
      <div id={id} hidden={!open}>
        <ActivityBody>
          {tools && (
            <Stack
              direction="row"
              flexWrap="wrap"
              justifyContent="flex-end"
              alignItems="center"
              gap={1}
            >
              <Typography variant="body2">Block tools</Typography>
              {tools}
            </Stack>
          )}
          {children}
        </ActivityBody>
      </div>
    </>
  );
}

export function ActivityText({
  label,
  name,
  value,
  onChange,
  onBlur,
  onClearDefault,
  inputRef,
  disabled,
  required,
  message,
  deferMessage,
  placeholder,
  variant,
  maxRows,
}: {
  label: string;
  name: string;
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  onClearDefault?: () => void;
  inputRef?: React.Ref<HTMLInputElement>;
  disabled?: boolean;
  required?: boolean;
  message?: string;
  deferMessage?: boolean;
  placeholder?: string;
  variant: 'title' | 'question' | 'instructions' | 'option';
  maxRows?: number;
}) {
  const heading = variant === 'title' || variant === 'question';
  return (
    <TextField
      variant="standard"
      fullWidth
      autoComplete="off"
      inputRef={inputRef}
      placeholder={placeholder ?? label}
      name={name}
      value={value}
      multiline
      maxRows={maxRows}
      disabled={disabled}
      required={required}
      error={Boolean(message) && !deferMessage}
      // Reserve the line before blur so the mouse stays over the pressed button.
      helperText={deferMessage && message ? ' ' : message}
      onChange={(event) => onChange(event.target.value)}
      onBlur={onBlur}
      onKeyDownCapture={(event) => {
        if (event.key === 'Backspace' || event.key === 'Delete')
          onClearDefault?.();
        if (variant === 'title' && event.key === 'Enter')
          event.preventDefault();
      }}
      slotProps={{
        input: { disableUnderline: true },
        htmlInput: {
          'aria-label': label,
          'data-testid': 'field-' + name,
          spellCheck: false,
        },
      }}
      sx={{
        // The error must fit without moving the next button during a click.
        ...(variant === 'option' && {
          minHeight: controlSizes.target,
          justifyContent: 'center',
          '& .MuiFormHelperText-root': {
            mt: 0,
            lineHeight: controlSizes.leading,
          },
        }),
        '&& .MuiInput-root': {
          m: 0,
          p: 0,
          typography: variant === 'option' ? 'body2' : 'body1',
          color: heading ? 'var(--rc-heading)' : 'var(--rc-text)',
          ...(heading && {
            fontFamily: font.heading,
            fontWeight: font.headingWeight,
            fontSize: variant === 'title' ? font.size.l : font.size.m,
            lineHeight: 1.4,
          }),
          ...(variant !== 'option' && {
            '&.Mui-focused': {
              outline: 'var(--rc-focus-width) solid var(--rc-focus)',
              outlineOffset: productTokens.focusWidth,
              borderRadius: 'var(--rc-control-radius)',
            },
          }),
        },
        '& .MuiInput-input': { p: 0, lineHeight: 'inherit', height: 'auto' },
      }}
    />
  );
}

export function ActivityTitle({
  defaultTitle,
  control,
  readOnly,
}: {
  control: Control;
  readOnly: boolean;
  /** The exact title that a new activity is stored with. */
  defaultTitle?: string;
}) {
  const [typedTitle, setTypedTitle] = useState<string>();
  return (
    <Controller
      name="title"
      control={control}
      render={({ field }) => {
        const showPlaceholder =
          defaultTitle &&
          typedTitle !== field.value &&
          field.value === defaultTitle;
        return (
          <ActivityText
            name={field.name}
            onChange={(value) => {
              const title = value.replace(/[\r\n]/g, '');
              setTypedTitle(title);
              field.onChange(title);
            }}
            onBlur={field.onBlur}
            onClearDefault={
              showPlaceholder ? () => field.onChange('') : undefined
            }
            inputRef={field.ref}
            value={showPlaceholder ? '' : (field.value ?? '')}
            disabled={readOnly}
            label="Title"
            variant="title"
          />
        );
      }}
    />
  );
}

export function ActivityAnswer({
  correct,
  children,
}: {
  correct: boolean;
  children: ReactNode;
}) {
  return (
    <Stack
      direction="row"
      alignItems="center"
      gap={0.5}
      sx={{
        px: 0.5,
        minHeight: activity.optionHeight,
        '&:focus-within': {
          outline: 'var(--rc-focus-width) solid var(--rc-focus)',
          outlineOffset: productTokens.focusWidth,
        },
        mb: 1,
        minWidth: 0,
        border: 1,
        borderRadius: 'var(--rc-control-radius)',
        borderColor: correct ? 'var(--rc-success)' : 'var(--rc-divider)',
        bgcolor: correct ? 'var(--rc-success-fill)' : undefined,
        '& .MuiTypography-caption': { whiteSpace: 'nowrap', flexShrink: 0 },
        '& .Mui-checked': { color: 'var(--rc-success)' },
      }}
    >
      {children}
    </Stack>
  );
}
