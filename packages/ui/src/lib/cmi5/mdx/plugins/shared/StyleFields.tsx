import { fieldLayout } from '../../../../styles/theme/workspace';
import { Box, Paper, Slider, Stack, TextField } from '@mui/material';
import {
  MuiColorInput,
  MuiColorInputButton,
  type MuiColorButtonProps,
} from 'mui-color-input';
import { useCallback, type ReactNode } from 'react';
import { PanelTitle } from '../../../../layout/PanelTitle';

export function StylePanels({ children }: { children: ReactNode }) {
  return (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: {
          xs: 'minmax(0, 1fr)',
          md: 'repeat(2, minmax(0, 1fr))',
        },
        gap: 2,
        pb: 1,
      }}
    >
      {children}
    </Box>
  );
}

export function StylePanel({
  title,
  children,
  wide,
}: {
  title: string;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <Paper
      variant="outlined"
      sx={{ p: 2, gridColumn: wide ? '1 / -1' : undefined }}
    >
      <Stack spacing={2} useFlexGap>
        <PanelTitle variant="form" title={title} />
        {children}
      </Stack>
    </Paper>
  );
}

export function StyleColor({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const ColorButton = useCallback(
    (props: MuiColorButtonProps) => (
      <MuiColorInputButton
        {...props}
        aria-label={`Choose ${label.toLowerCase()}`}
      />
    ),
    [label],
  );
  return (
    <MuiColorInput
      label={label}
      size="small"
      Adornment={ColorButton}
      format="hex"
      value={value}
      onChange={onChange}
      isAlphaHidden
      fullWidth
    />
  );
}

export function StyleNumber({
  label,
  name,
  value,
  min,
  max,
  step = 1,
  initialFocus,
  onChange,
  limitInput = true,
  parse = Number,
}: {
  label: string;
  name?: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  initialFocus?: boolean;
  onChange: (value: number) => void;
  limitInput?: boolean;
  parse?: (text: string, min: number, max: number) => number;
}) {
  const range = { min, max, step };
  return (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)',
        gap: 2,
        alignItems: 'end',
      }}
    >
      <Box
        sx={{
          minHeight: fieldLayout.height,
          display: 'flex',
          alignItems: 'center',
        }}
      >
        <Slider
          size="small"
          aria-label={label}
          value={value}
          {...range}
          onChange={(_, next) => {
            if (typeof next === 'number') onChange(next);
          }}
        />
      </Box>
      <TextField
        data-dialog-focus={initialFocus}
        label={label}
        name={name}
        type="number"
        size="small"
        fullWidth
        value={value}
        slotProps={{
          htmlInput: {
            ...(limitInput ? range : {}),
          },
        }}
        onChange={(event) => {
          const next = parse(event.target.value, min, max);
          if (!Number.isNaN(next)) onChange(next);
        }}
      />
    </Box>
  );
}
