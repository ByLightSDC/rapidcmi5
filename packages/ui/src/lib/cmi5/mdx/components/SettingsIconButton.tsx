import { IconButton } from '@mui/material';
import { Pencil } from 'lucide-react';
import { controlSizes } from '../../../styles/theme/controls';

/**
 * Editor Settings
 * @param param0
 * @returns
 */
function SettingsIconButton({
  onConfigure,
}: {
  onConfigure: (e: React.MouseEvent<HTMLButtonElement>) => void;
}) {
  return (
    <IconButton aria-label="configure" onClick={onConfigure}>
      <Pencil aria-hidden size={controlSizes.icon} />
    </IconButton>
  );
}
export default SettingsIconButton;
