import { useState } from 'react';
import {
  activeEditor$,
  Cell,
  useCellValue,
  usePublisher,
} from '@mdxeditor/editor';
import { $getSelection, $isRangeSelection } from 'lexical';
import {
  $getSelectionStyleValueForProperty,
  $patchStyleText,
} from '@lexical/selection';

import FormatColorTextIcon from '@mui/icons-material/FormatColorText';
import ArrowDropDownIcon from '@mui/icons-material/ArrowDropDown';
import { ColorSelectionPopover, TEXT_PRESET_COLORS } from '@rapid-cmi5/ui';
import { MUIButtonWithTooltip } from './MUIButtonWithTooltip';

const DEFAULT_COLOR = '#FFFFFF';
export const textColorLast$ = Cell<string>(DEFAULT_COLOR);
export const buttonWithTooltipStyle = {
  width: '10px',
  minWidth: 0,
  padding: 0,
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  lineHeight: 1,
};

/**
 * Displays two buttons:
 * A normal-sized button to set the color of text, and a smaller button to open
 * a popover for color selection.
 * @constructor
 */
export function ColorTextSplitButton() {
  const editor = useCellValue(activeEditor$);
  const lastColor = useCellValue(textColorLast$);
  const publishLastColor = usePublisher(textColorLast$);

  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);
  const [showDefaultIcon, setShowDefaultIcon] = useState(false);
  const disabled = !editor;

  // set the color of a selection of text
  const applyColor = (color: string | null) => {
    if (!editor) return;
    editor.update(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) return;

      if (color) {
        const current = $getSelectionStyleValueForProperty(
          selection,
          'color',
          '',
        );
        const same = (current || '').toLowerCase() === color.toLowerCase();
        $patchStyleText(selection, { color: same ? null : color });
      } else {
        $patchStyleText(selection, { color: null });
      }
    });
  };

  const handleMainClick = () => {
    applyColor(lastColor);
  };

  const openPicker = (e: React.MouseEvent<HTMLElement>) => {
    setAnchorEl(e.currentTarget);
  };

  const closePicker = () => setAnchorEl(null);

  const onPickColor = (c: string) => {
    publishLastColor(c);
    setShowDefaultIcon(false);
    applyColor(c);
  };

  const onClear = () => {
    setShowDefaultIcon(true);
    applyColor(null);
  };

  return (
    <>
      <MUIButtonWithTooltip
        title="Apply Text Color"
        onClick={handleMainClick}
        disabled={disabled}
        sx={{
          '& svg': {
            stroke: 'grey', // resolves issue where some text isnt readable against background
            strokeWidth: 1,
          },
          marginRight: '-4px',
        }}
      >
        <FormatColorTextIcon
          fontSize="small"
          style={showDefaultIcon ? undefined : { color: lastColor }}
        />
      </MUIButtonWithTooltip>

      <MUIButtonWithTooltip
        title="Select Text Color"
        onClick={openPicker}
        disabled={disabled}
        sx={{
          width: '12px',
          minWidth: 0,
          padding: '8px',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          lineHeight: 1,
          height: '12px',
          marginTop: '10px',
        }}
      >
        <ArrowDropDownIcon fontSize="medium" />
      </MUIButtonWithTooltip>

      <ColorSelectionPopover
        anchorEl={anchorEl}
        onClose={closePicker}
        lastColor={lastColor}
        palette={TEXT_PRESET_COLORS}
        onPickColor={onPickColor}
        onClear={onClear}
        noneLabel="No color"
      />
    </>
  );
}
