import { EditorIcon, ignoreUntilReleased } from '@rapid-cmi5/ui';
import { Check, ClipboardPaste, Copy, Pencil, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import {
  Menu,
  ListItemIcon,
  MenuItem,
  TextField,
  IconButton,
  Box,
  Typography,
} from '@mui/material';
import { IFlatMetadata } from 'react-accessible-treeview/dist/TreeView/utils';
import { INode } from 'react-accessible-treeview';

/** A row that asks something is no menu item until it has its answer. */
const rowInEdit = {
  display: 'flex',
  alignItems: 'center',
  px: 2,
  py: 0.75,
  outline: 'none',
};

/** A held Enter would also answer what the row asks next. */
const holdEnter = (event: React.KeyboardEvent) => {
  if (event.key === 'Enter') ignoreUntilReleased(event.nativeEvent);
};

interface FileContextMenuProps {
  anchorEl: HTMLElement | null;
  onClose: () => void;
  element: INode<IFlatMetadata>;
  onRename: (newName: string, element: INode<IFlatMetadata>) => void;
  onDelete: (element: INode<IFlatMetadata>) => void;
  onCopy: (element: INode<IFlatMetadata>) => void;
  onPaste: (element: INode<IFlatMetadata>) => void;
}

const FileContextMenu: React.FC<FileContextMenuProps> = ({
  anchorEl,
  onClose,
  element,
  onRename,
  onCopy,
  onPaste,
  onDelete,
}) => {
  const [isRenaming, setIsRenaming] = useState(false);
  const [newName, setNewName] = useState(element.name);
  const [isDeleting, setIsDeleting] = useState(false);

  const handleRenameSubmit = () => {
    onRename(newName, element);
    setIsRenaming(false);
    onClose();
  };

  const handleCopy = (element: INode<IFlatMetadata>) => {
    onCopy(element);
    onClose();
  };

  const handlePaste = (element: INode<IFlatMetadata>) => {
    onPaste(element);
    onClose();
  };

  const handleDelete = (element: INode<IFlatMetadata>) => {
    onDelete(element);
    setIsDeleting(false);
    onClose();
  };

  return (
    <Menu
      open={Boolean(anchorEl)}
      anchorEl={anchorEl}
      onClose={onClose}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
      transformOrigin={{ vertical: 'top', horizontal: 'left' }}
      PaperProps={{
        onClick: (e: React.MouseEvent<HTMLDivElement, MouseEvent>) =>
          e.stopPropagation(),
        // Only Escape goes on, because the menu closes on it.
        onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => {
          if (e.key !== 'Escape') e.stopPropagation();
        },
      }}
    >
      {isRenaming ? (
        <Box component="li" role="none" tabIndex={-1} sx={rowInEdit}>
          <TextField
            size="small"
            value={newName}
            slotProps={{ htmlInput: { 'aria-label': 'Name' } }}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') return;
              e.stopPropagation();
              if (e.key === 'Enter') {
                // The button that opened the menu can get the focus back while the key is
                // still down, and the rest of the key press would click it.
                e.preventDefault();
                ignoreUntilReleased(e.nativeEvent);
                handleRenameSubmit();
              }
            }}
            autoFocus
          />
          <IconButton
            sx={{ '&:focus': { outline: 'none' } }}
            size="small"
            aria-label="Save name"
            onKeyDown={holdEnter}
            onClick={handleRenameSubmit}
          >
            <EditorIcon as={Check} small data-testid="CheckIcon" />
          </IconButton>
        </Box>
      ) : (
        <MenuItem onKeyDown={holdEnter} onClick={() => setIsRenaming(true)}>
          <ListItemIcon>
            <EditorIcon as={Pencil} small data-testid="EditIcon" />
          </ListItemIcon>
          Rename "{element.name}"
        </MenuItem>
      )}
      <MenuItem onClick={() => handleCopy(element)}>
        <ListItemIcon>
          <EditorIcon as={Copy} small />
        </ListItemIcon>
        Copy
      </MenuItem>
      {/* Only a folder can take a copy. */}
      {element.isBranch && (
        <MenuItem onClick={() => handlePaste(element)}>
          <ListItemIcon>
            <EditorIcon as={ClipboardPaste} small />
          </ListItemIcon>
          Paste
        </MenuItem>
      )}
      {isDeleting ? (
        <Box component="li" role="none" tabIndex={-1} sx={rowInEdit}>
          <Box
            display="flex"
            alignItems="center"
            gap={1}
            // The menu would close on Tab, which leads from one answer to the other.
            onKeyDown={(e) => {
              if (e.key === 'Tab') e.stopPropagation();
            }}
          >
            <Typography variant="body2">Delete "{element.name}"?</Typography>
            <IconButton
              sx={{ '&:focus': { outline: 'none' } }}
              size="small"
              aria-label="Delete"
              onClick={() => handleDelete(element)}
              color="error"
            >
              <EditorIcon as={Check} small data-testid="CheckIcon" />
            </IconButton>
            <IconButton
              size="small"
              aria-label="Cancel"
              autoFocus
              onClick={() => setIsDeleting(false)}
            >
              <EditorIcon as={X} small />
            </IconButton>
          </Box>
        </Box>
      ) : (
        <MenuItem onKeyDown={holdEnter} onClick={() => setIsDeleting(true)}>
          <ListItemIcon>
            <EditorIcon as={Trash2} small data-testid="DeleteIcon" />
          </ListItemIcon>
          Delete "{element.name}"
        </MenuItem>
      )}
    </Menu>
  );
};

export default FileContextMenu;
