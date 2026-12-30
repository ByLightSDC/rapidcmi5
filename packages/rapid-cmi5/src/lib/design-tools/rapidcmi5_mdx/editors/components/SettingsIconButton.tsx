import { EditorIcon } from '@rapid-cmi5/ui';
import { Pencil } from 'lucide-react';
import { IconButton, Tooltip } from '@mui/material';
import { tooltipStyle } from '../../styles/styles';

/**
 * Editor Settings
 * @param param0
 * @returns
 */
function SettingsIconButton({
  tooltipText,
  onConfigure,
}: {
  tooltipText?: string;
  onConfigure: () => void;
}) {
  return (
    <IconButton aria-label="configure" onClick={onConfigure}>
      <Tooltip arrow title={tooltipText} {...tooltipStyle}>
        <EditorIcon as={Pencil} />
      </Tooltip>
    </IconButton>
  );
}
export default SettingsIconButton;
