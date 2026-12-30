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

import { ColorSelectionPopover, TEXT_PRESET_COLORS } from '@rapid-cmi5/ui';
import { ToolButton } from '@rapid-cmi5/ui';
import { Baseline, ChevronDown } from 'lucide-react';

export const textColorLast$ = Cell<string>('');

/**
 * Displays two buttons:
 * A normal-sized button to set the color of text, and a smaller button to open
 * a popover for color selection.
 * @constructor
 */
export function ColorTextSplitButton({
  onDismiss,
}: {
  onDismiss?: () => void;
}) {
  const editor = useCellValue(activeEditor$);
  const lastColor = useCellValue(textColorLast$);
  const publishLastColor = usePublisher(textColorLast$);

  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);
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

  const closePicker = () => {
    setAnchorEl(null);
    onDismiss?.();
  };

  const onPickColor = (c: string) => {
    publishLastColor(c);
    applyColor(c);
  };

  const onClear = () => {
    applyColor(null);
  };

  return (
    <>
      <ToolButton
        Icon={Baseline}
        label="Apply Text Color"
        swatch={lastColor}
        hint={lastColor ? 'Apply Text Color ' + lastColor : 'Select Text Color'}
        aria-haspopup={lastColor ? undefined : 'dialog'}
        onClick={lastColor ? handleMainClick : openPicker}
        disabled={disabled}
      />
      <ToolButton
        Icon={ChevronDown}
        label="Select Text Color"
        onClick={openPicker}
        aria-haspopup="dialog"
        disabled={disabled}
      />

      <ColorSelectionPopover
        anchorEl={anchorEl}
        onClose={closePicker}
        lastColor={lastColor || TEXT_PRESET_COLORS[0]}
        palette={TEXT_PRESET_COLORS}
        onPickColor={onPickColor}
        onClear={onClear}
        noneLabel="No color"
      />
    </>
  );
}
