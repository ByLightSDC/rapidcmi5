import { swatch } from '../styles/theme/selection';
import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { Popover, Box, IconButton, Tooltip, Divider } from '@mui/material';
import { MuiColorInput } from 'mui-color-input';

/**
 * A color square on which to click
 * @param color
 * @param size
 * @constructor
 */
function Swatch({
  color,
  size = swatch.size,
}: {
  color: string;
  size?: number;
}) {
  return (
    <span
      aria-hidden
      style={{
        display: 'inline-block',
        width: size,
        height: size,
        borderRadius: swatch.radius,
        border: swatch.border,
        background: color,
        boxSizing: 'border-box',
      }}
    />
  );
}

/**
 * A square to click on for no color, i.e. NONE
 * @param size
 * @constructor
 */
function NoneSwatch({ size = swatch.size }: { size?: number }) {
  return (
    <span
      aria-hidden
      style={{
        position: 'relative',
        display: 'inline-block',
        width: size,
        height: size,
        borderRadius: swatch.radius,
        border: swatch.border,
        background: swatch.empty,
        boxSizing: 'border-box',
        overflow: 'hidden',
      }}
    >
      <span
        style={{
          position: 'absolute',
          inset: 0,
          background: swatch.slash,
        }}
      />
    </span>
  );
}

/**
 * Returns true if the string is a valid hex number else false.
 * @param v
 */
const isValidHex = (v: string) => /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v || '');

export type ColorSelectionPopoverProps = {
  anchorEl: HTMLElement | null;
  onClose: () => void;
  lastColor: string;
  palette: readonly string[];
  onPickColor: (color: string) => void;
  onClear: () => void;
  noneLabel?: string;
  widthPx?: number;
};

/** Use the free space next to the block while keeping the picker near the button. */
function usePickerPosition(anchor: HTMLElement | null) {
  const [paper, setPaper] = useState<HTMLDivElement | null>(null);
  const [position, setPosition] = useState<{ top: number; left: number }>();
  useLayoutEffect(() => {
    const block = anchor?.closest('[data-block-surface], table');
    if (!block || !anchor || !paper) {
      setPosition(undefined);
      return;
    }
    const place = () => {
      const { offsetWidth: width, offsetHeight: height } = paper;
      const box = block.getBoundingClientRect();
      const button = anchor.getBoundingClientRect();
      const gap = swatch.gap;
      const edge = swatch.margin;
      const top = Math.max(
        edge,
        Math.min(button.top, window.innerHeight - height - edge),
      );
      const left = Math.max(
        edge,
        Math.min(button.left, window.innerWidth - width - edge),
      );
      if (box.right + gap + width + edge <= window.innerWidth)
        setPosition({ top, left: box.right + gap });
      else if (box.left >= gap + width + edge)
        setPosition({ top, left: box.left - width - gap });
      else if (box.bottom + gap + height + edge <= window.innerHeight)
        setPosition({ top: box.bottom + gap, left });
      else if (box.top >= gap + height + edge)
        setPosition({ top: box.top - height - gap, left });
      else setPosition(undefined);
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(paper);
    observer.observe(block);
    window.addEventListener('resize', place);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', place);
    };
  }, [anchor, paper]);
  return { position, setPaper };
}

/**
 * Displays a popover for choosing a color from a swatch.
 * A color picker is provided, as well, if the user wishes to choose a color not
 * included in the swatch.
 * @param anchorEl
 * @param onClose
 * @param lastColor
 * @param palette
 * @param onPickColor
 * @param onClear
 * @param noneLabel
 * @param widthPx
 * @constructor
 */
export function ColorSelectionPopover({
  anchorEl,
  onClose,
  lastColor,
  palette,
  onPickColor,
  onClear,
  noneLabel = 'None',
  widthPx = 260,
}: ColorSelectionPopoverProps) {
  const open = Boolean(anchorEl);
  const { position, setPaper } = usePickerPosition(anchorEl);

  // just in case the array of colors that was passed in has duplicates,
  // deduplicate to avoid duplicate key warnings at runtime
  const COLORS = useMemo(
    () => Array.from(new Set(palette.map((c) => c.toLowerCase()))),
    [palette],
  );

  const [pickerColor, setPickerColor] = useState(lastColor);

  useEffect(() => {
    if (open) setPickerColor(lastColor);
  }, [open, lastColor]);

  // create a grid of the color palette
  const grid = (colors: string[], offset = 0) => (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: swatch.columns,
        gap: 1,
      }}
    >
      {colors.map((c, i) => (
        <IconButton
          key={offset + i}
          aria-pressed={c === lastColor.toLowerCase()}
          size="small"
          onClick={() => {
            onPickColor(c);
            onClose(); // close only on swatch click (not on picker typing)
          }}
          sx={{
            p: 0,
            borderRadius: 1,
            border:
              c === lastColor.toLowerCase() ? swatch.selected : swatch.border,
          }}
          aria-label={`Pick ${c}`}
        >
          <Swatch color={c} />
        </IconButton>
      ))}
    </Box>
  );

  return (
    <Popover
      open={open}
      anchorReference={position ? 'anchorPosition' : 'anchorEl'}
      anchorPosition={position}
      slotProps={{ paper: { ref: setPaper } }}
      marginThreshold={swatch.margin}
      anchorEl={anchorEl}
      onClose={onClose}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
    >
      <Box sx={{ p: 1.25, maxWidth: widthPx }}>
        {/* Row 1: None + first colors */}
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: swatch.columns,
            gap: 1,
            mb: 1,
          }}
        >
          <Tooltip arrow title={noneLabel}>
            <IconButton
              size="small"
              onClick={() => {
                onClear();
                onClose();
              }}
              sx={{
                p: 0,
                borderRadius: 1,
                border: swatch.border,
              }}
              aria-label={`${noneLabel} (clear)`}
            >
              <NoneSwatch />
            </IconButton>
          </Tooltip>

          {grid(COLORS.slice(0, 8)).props.children}
        </Box>

        {/* Remaining swatches */}
        {grid(COLORS.slice(8), 8)}

        <Divider sx={{ my: 1 }} />

        {/* Color Picker (does NOT close popover) */}
        <MuiColorInput
          format="hex"
          value={pickerColor}
          onChange={(value) => {
            setPickerColor(value);
            if (!isValidHex(value)) return;
            onPickColor(value);
          }}
          isAlphaHidden
          sx={{ width: '100%' }}
        />
      </Box>
    </Popover>
  );
}
