import { EditorIcon, ignoreUntilReleased } from '@rapid-cmi5/ui';
import { Check, ClipboardPaste, Copy, Pencil, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import {
  Menu,
  MenuItem,
  TextField,
  IconButton,
  Box,
  Typography,
} from '@mui/material';
import { IFlatMetadata } from 'react-accessible-treeview/dist/TreeView/utils';
import { INode } from 'react-accessible-treeview';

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
        onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) =>
          e.stopPropagation(),
      }}
    >
      {/* Rename Option */}
      <MenuItem
        onClick={(e) => e.stopPropagation()} // Prevent click propagation
      >
        {isRenaming ? (
          <TextField
            size="small"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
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
        ) : (
          `Rename "${element.name}"`
        )}
        <IconButton
          sx={{ '&:focus': { outline: 'none' } }}
          size="small"
          onKeyDown={(e) => {
            if (isRenaming && e.key === 'Enter') {
              ignoreUntilReleased(e.nativeEvent);
            }
          }}
          onClick={(e) => {
            e.stopPropagation();
            isRenaming ? handleRenameSubmit() : setIsRenaming(true);
          }}
        >
          {isRenaming ? (
            <EditorIcon as={Check} small data-testid="CheckIcon" />
          ) : (
            <EditorIcon as={Pencil} small data-testid="EditIcon" />
          )}
        </IconButton>
      </MenuItem>
      {/* Copy Option */}
      <MenuItem
        onClick={(e) => {
          e.stopPropagation();
          handleCopy(element);
        }}
      >
        Copy
        <IconButton sx={{ '&:focus': { outline: 'none' } }} size="small">
          <EditorIcon as={Copy} small />
        </IconButton>
      </MenuItem>
      {/* Paste Option (only in folder)*/}
      {element.isBranch && (
        <MenuItem
          onClick={(e) => {
            e.stopPropagation();
            handlePaste(element);
          }}
        >
          Paste
          <IconButton sx={{ '&:focus': { outline: 'none' } }} size="small">
            <EditorIcon as={ClipboardPaste} small />
          </IconButton>
        </MenuItem>
      )}
      {/* Delete Confirmation */}
      <MenuItem
        onClick={(e) => e.stopPropagation()} // Prevent click propagation
      >
        {isDeleting ? (
          <Box display="flex" alignItems="center" gap={1}>
            <Typography variant="body2">Delete "{element.name}"?</Typography>
            <IconButton
              sx={{ '&:focus': { outline: 'none' } }}
              size="small"
              onClick={(e) => {
                e.stopPropagation();
                handleDelete(element);
              }}
              color="error"
            >
              <EditorIcon as={Check} small data-testid="CheckIcon" />
            </IconButton>
            <IconButton
              sx={{ '&:focus': { outline: 'none' } }}
              size="small"
              onClick={(e) => {
                e.stopPropagation();
                setIsDeleting(false);
              }}
            >
              <EditorIcon as={X} small />
            </IconButton>
          </Box>
        ) : (
          <>
            Delete "{element.name}"
            <IconButton
              size="small"
              onClick={(e) => {
                e.stopPropagation();
                setIsDeleting(true);
              }}
            >
              <EditorIcon as={Trash2} small data-testid="DeleteIcon" />
            </IconButton>
          </>
        )}
      </MenuItem>
    </Menu>
  );
};

export default FileContextMenu;
