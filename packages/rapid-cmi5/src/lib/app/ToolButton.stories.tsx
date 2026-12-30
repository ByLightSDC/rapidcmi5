import { useState } from 'react';
import Stack from '@mui/material/Stack';
import { Bold, Ellipsis, Play, Undo2, Upload } from 'lucide-react';
import { ToolButton, ToolbarButton } from '@rapid-cmi5/ui';

export default { title: 'Controls/Tool buttons', component: ToolButton };

export function Actions() {
  const [pressed, setPressed] = useState(false);
  return (
    <Stack direction="row" alignItems="center" spacing={1}>
      <ToolButton
        Icon={Bold}
        label="Bold"
        pressed={pressed}
        onClick={() => setPressed(!pressed)}
      />
      <ToolButton Icon={Undo2} label="Undo" disabled />
      <ToolButton Icon={Ellipsis} label="Slide options" compact />
      <ToolbarButton Icon={Play} label="Preview" variant="outlined" />
      <ToolbarButton Icon={Upload} label="Export" variant="contained" />
    </Stack>
  );
}
