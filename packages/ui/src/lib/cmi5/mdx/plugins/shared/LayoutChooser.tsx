import type { ReactNode } from 'react';
import { Button, Stack, styled } from '@mui/material';
import Grid from '@mui/material/Grid2';
import { controlSizes } from '../../../../styles/theme/controls';

const Choice = styled(Button)({
  flexDirection: 'column',
  whiteSpace: 'normal',
  gap: 'var(--rc-gap)',
  color: 'var(--rc-text)',
  borderColor: 'var(--rc-divider)',
  '&[aria-pressed=true]': {
    backgroundColor: 'var(--rc-tint)',
    borderColor: 'var(--rc-focus)',
  },
});

export const LayoutThumbnail = styled('img')({
  maxWidth: '100%',
  height: 'auto',
  objectFit: 'contain',
});
export const LayoutPreview = styled('span')({
  display: 'flex',
  width: '100%',
  gap: 'var(--rc-gap)',
  height: controlSizes.target,
  '& > span': {
    flex: 1,
    backgroundColor: 'var(--rc-divider)',
    borderRadius: 'var(--rc-control-radius)',
  },
  '[aria-pressed=true] & > span': { backgroundColor: 'var(--rc-focus)' },
});

/** Each layout is a button with a name and an explicit selection state. */
export function LayoutChooser<Preset extends { id: string; name: string }>({
  presets,
  selected,
  onSelect,
  preview,
}: {
  presets: readonly Preset[];
  selected: Preset;
  onSelect: (preset: Preset) => void;
  preview: (preset: Preset) => ReactNode;
}) {
  return (
    <Stack role="group" aria-label="Select Layout">
      <Grid container spacing={1}>
        {presets.map((preset) => (
          <Grid size={6} key={preset.id}>
            <Choice
              variant="outlined"
              fullWidth
              aria-pressed={selected.id === preset.id}
              aria-label={preset.name}
              onClick={() => onSelect(preset)}
            >
              {preset.name}
              {preview(preset)}
            </Choice>
          </Grid>
        ))}
      </Grid>
    </Stack>
  );
}
