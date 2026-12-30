import { IconButton, Tooltip } from '@mui/material';
import { EditorIcon } from '@rapid-cmi5/ui';
import { Trash2 } from 'lucide-react';
import { tooltipStyle } from '../../styles/styles';

/**
 * Editor Delete Button
 * @param param0
 * @returns
 */
function DeleteIconButton({
  tooltipText,
  onDelete,
}: {
  tooltipText?: string;
  onDelete: () => void;
}) {
  return (
    <IconButton
      aria-label="delete"
      onClick={() => {
        onDelete();
      }}
    >
      {' '}
      <Tooltip arrow title={tooltipText} {...tooltipStyle}>
        <EditorIcon as={Trash2} sx={{ color: 'primary.main' }} />
      </Tooltip>
    </IconButton>
  );
}
export default DeleteIconButton;
