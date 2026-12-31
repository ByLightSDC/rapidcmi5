import { useRef, useState } from 'react';
import { Popover, TextField, Stack } from '@mui/material';
import { Check } from 'lucide-react';
import { ToolButton, ignoreUntilReleased } from '@rapid-cmi5/ui';
import type { ILessonNode } from '../../../../state/course/lessonNode';

export function Renamer({
  anchor,
  element,
  onClose,
  onSave,
}: {
  anchor: HTMLElement;
  element: ILessonNode | null;
  onClose: () => void;
  onSave: (name: string, element: ILessonNode) => void;
}) {
  const field = useRef<HTMLInputElement>(null);
  const [newName, setNewName] = useState(element?.name ?? '');
  const [missingName, setMissingName] = useState(false);
  const save = () => {
    if (!newName.trim()) {
      setMissingName(true);
      field.current?.focus();
      return;
    }
    if (element) onSave(newName, element);
    onClose();
  };
  return (
    <Popover
      open
      anchorEl={anchor}
      slotProps={{
        transition: {
          onEntered: () => {
            field.current?.focus();
            field.current?.select();
          },
        },
      }}
      onClose={onClose}
      anchorOrigin={{ vertical: 'center', horizontal: 'right' }}
    >
      <Stack
        direction="row"
        alignItems="center"
        data-testid="renamer"
        sx={{ p: 1 }}
      >
        <TextField
          inputRef={field}
          size="small"
          label="Name"
          value={newName}
          error={missingName}
          helperText={missingName && 'Enter a name.'}
          slotProps={{ formHelperText: { role: 'alert' } }}
          onChange={(event) => {
            setNewName(event.target.value);
            if (event.target.value.trim()) setMissingName(false);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
              event.preventDefault();
              ignoreUntilReleased(event.nativeEvent);
              save();
            }
          }}
        />
        <ToolButton
          Icon={Check}
          label="Save name"
          onClick={save}
          onKeyDown={(event) => {
            if (event.key === 'Enter') ignoreUntilReleased(event.nativeEvent);
          }}
        />
      </Stack>
    </Popover>
  );
}
