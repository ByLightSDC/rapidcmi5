import { Popover } from '@mui/material';
import { useState } from 'react';
import { TextFieldMainUi } from '../../../../inputs/textfields/textfields';
import { useOpenDialog } from '../../../../modals/openDialogs';

interface SectionNameProps {
  /** The button that opened the window. */
  anchor: HTMLElement;
  label: string;
  value: string;
  /** Called once, with the name to keep or without one after Escape. */
  onClose: (name?: string) => void;
}

/** A small window for the name of a section, which starts selected. */
export function SectionName({
  anchor,
  label,
  value,
  onClose,
}: SectionNameProps) {
  const [name, setName] = useState(value);
  useOpenDialog(true);

  return (
    <Popover
      open
      anchorEl={anchor}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
      slotProps={{
        transition: {
          onEntering: (window: HTMLElement) =>
            window.querySelector('input')?.select(),
        },
      }}
      onKeyDownCapture={(event) => {
        // The Enter that opened the window can still be held.
        if (event.key === 'Enter' && event.repeat) event.stopPropagation();
      }}
      onClose={(event: MouseEvent | KeyboardEvent, reason) => {
        if (reason === 'escapeKeyDown') onClose();
        // The second click of a double click on the button lands beside the window.
        else if (event.detail < 2) onClose(name);
      }}
    >
      <TextFieldMainUi
        autoFocus
        label={label}
        defaultValue={value}
        onChange={setName}
        onEnter={onClose}
      />
    </Popover>
  );
}
