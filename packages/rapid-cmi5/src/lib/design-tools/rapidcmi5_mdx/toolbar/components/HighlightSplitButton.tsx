import { useState } from 'react';
import { activeEditor$, Cell } from '@mdxeditor/editor';
import { useCellValue, usePublisher } from '@mdxeditor/gurx';
import { $getSelection, $isRangeSelection } from 'lexical';
import {
  $getSelectionStyleValueForProperty,
  $patchStyleText,
} from '@lexical/selection';

import { ColorSelectionPopover, HIGHLIGHT_PRESET_COLORS } from '@rapid-cmi5/ui';
import { ToolButton } from '@rapid-cmi5/ui';
import { Highlighter } from 'lucide-react';

export const DEFAULT_HIGHLIGHT = '#FFFF00';
export const highlightColorLast$ = Cell<string>('');

export function HighlightSplitButton({
  onDismiss,
  single = false,
}: {
  onDismiss?: () => void;
  single?: boolean;
}) {
  const editor = useCellValue(activeEditor$);
  const lastColor = useCellValue(highlightColorLast$);
  const publishLastColor = usePublisher(highlightColorLast$);

  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);
  const disabled = !editor;

  // highlight a selection of text by setting the text's background color
  const applyHighlight = (color: string | null) => {
    if (!editor) return;
    editor.update(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) return;
      const prop = 'background-color';
      if (color) {
        const current = $getSelectionStyleValueForProperty(selection, prop, '');
        const same = (current || '').toLowerCase() === color.toLowerCase();
        $patchStyleText(selection, { [prop]: same ? null : color });
      } else {
        $patchStyleText(selection, { [prop]: null });
      }
    });
  };

  const handleMainClick = () => {
    applyHighlight(lastColor || DEFAULT_HIGHLIGHT);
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
    applyHighlight(c);
  };

  const onClear = () => {
    publishLastColor('');
    applyHighlight(null);
  };

  return (
    <>
      <ToolButton
        Icon={Highlighter}
        swatch={lastColor}
        hint={'Text Background Color ' + lastColor}
        label="Apply Text Background Color"
        onClick={single ? handleMainClick : openPicker}
        aria-haspopup={single ? undefined : 'dialog'}
        aria-expanded={single ? undefined : Boolean(anchorEl)}
        disabled={disabled}
      />
      {!single && (
        <ColorSelectionPopover
          anchorEl={anchorEl}
          onClose={closePicker}
          lastColor={lastColor || DEFAULT_HIGHLIGHT}
          palette={HIGHLIGHT_PRESET_COLORS}
          onPickColor={onPickColor}
          onClear={onClear}
          noneLabel="No highlight"
        />
      )}
    </>
  );
}
