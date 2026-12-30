import { useCallback, useState } from 'react';

import { Palette } from 'lucide-react';
import { controlSizes } from '../../../../styles/theme/controls';
import { colourExtremes } from '../../../../styles/theme/namedColours';
import { HIGHLIGHT_PRESET_COLORS } from '../../constants/colors';
import { ColorSelectionPopover } from '../../../../colors/ColorSelectionPopover';
import { IconButton, Tooltip } from '@mui/material';

export default function ColorPickerButton({
  onColorPicked,
  defaultColor = colourExtremes[1],
  disabled,
  openCallback,
}: {
  onColorPicked?: (color: string | null) => void;
  defaultColor?: string;
  disabled?: boolean;
  openCallback: (isOpen: boolean) => void;
}) {
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);

  const openPicker = useCallback((e: React.MouseEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setAnchorEl(e.currentTarget);
    openCallback(true);
  }, []);

  const closePicker = useCallback(() => {
    setAnchorEl(null);
    openCallback(false);
  }, []);

  const onPickColor = useCallback(
    (c: string) => {
      if (onColorPicked) {
        onColorPicked(c);
      }
    },
    [onColorPicked],
  );

  const onClear = useCallback(() => {
    if (onColorPicked) {
      onColorPicked(null);
    }
  }, [onColorPicked]);

  return (
    <>
      <Tooltip title="Background Color">
        <IconButton
          tabIndex={-1}
          aria-label="split"
          size={'small'}
          color="primary"
          onClick={openPicker}
        >
          <Palette aria-hidden size={controlSizes.icon} />
        </IconButton>
      </Tooltip>
      <ColorSelectionPopover
        anchorEl={anchorEl}
        onClose={closePicker}
        lastColor={defaultColor || ''}
        palette={HIGHLIGHT_PRESET_COLORS}
        onPickColor={onPickColor}
        onClear={onClear}
        noneLabel="No background color"
      />
    </>
  );
}
