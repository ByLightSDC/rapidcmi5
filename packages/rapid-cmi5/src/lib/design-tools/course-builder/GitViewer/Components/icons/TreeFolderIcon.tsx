import { useFileStep } from '../../../../../app/leaveStep';
import { DragEvent } from 'react';
import { useToaster, ToolButton, controlSizes } from '@rapid-cmi5/ui';

/** MUI */
import { Box, Typography } from '@mui/material';
import { useContextMenu } from '../../hooks/useContextMenu';
import FileContextMenu from '../../modals/FileContextMenu';
import { INode } from 'react-accessible-treeview/dist/TreeView/types';
import { IFlatMetadata } from 'react-accessible-treeview/dist/TreeView/utils';
import PopupInput from '../../modals/PopupInput';
import { usePopup } from '../../hooks/usePopup';

import { Folder, FolderOpen, FolderPlus, FilePlus } from 'lucide-react';

interface FolderIconProps {
  isOpen: boolean;
  isReadOnly?: boolean;
  element: INode<IFlatMetadata>;
}

export const TreeFolderIcon: React.FC<FolderIconProps> = ({
  isOpen,
  isReadOnly,
  element,
}) => {
  const {
    menuAnchorEl,
    handleOpenMenu,
    handleCloseMenu,
    onDelete,
    onRename,
    onCopy,
    onPaste,
  } = useContextMenu();
  const {
    popupAnchorEl,
    popupType,
    handleOpenPopup,
    handleClosePopup,
    handleNewDir,
    handleNewFile,
  } = usePopup();

  const ask = useFileStep();
  const displayToaster = useToaster();

  const importFiles = async (files: File[]) => {
    if (!files.length || !(await ask())) return;
    for (const file of files) {
      try {
        const data = new Uint8Array(await file.arrayBuffer());
        await handleNewFile(element, file.name, data);
      } catch {
        displayToaster({
          message: `Could not import ${file.name}.`,
          severity: 'error',
        });
      }
    }
  };

  const onDragStart = (event: DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
  };

  const onDragOver = (event: DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
  };

  const onDragStop = (event: DragEvent<HTMLDivElement>) => {
    const { files } = event.dataTransfer;
    event.preventDefault();
    event.stopPropagation();
    return importFiles(Array.from(files));
  };

  return (
    <Box
      sx={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        width: '100%',
        minHeight: controlSizes.target,
      }}
      onContextMenu={(e) => {
        e.stopPropagation();
        handleOpenMenu(e, element);
      }}
      onDragEnter={(event) => {
        onDragStart(event);
      }}
      onDragOver={(event) => {
        onDragOver(event);
      }}
      onDrop={(event) => {
        return onDragStop(event);
      }}
    >
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          minWidth: 0,
        }}
      >
        {isOpen ? (
          <FolderOpen size={controlSizes.smallIcon} />
        ) : (
          <Folder size={controlSizes.smallIcon} />
        )}
        <Typography
          component="span"
          variant="body2"
          sx={{ overflowWrap: 'anywhere' }}
        >
          {element.name}
        </Typography>
      </Box>

      {!isReadOnly && (
        <FileContextMenu
          anchorEl={menuAnchorEl}
          onClose={handleCloseMenu}
          element={element}
          onDelete={onDelete}
          onRename={onRename}
          onCopy={onCopy}
          onPaste={onPaste}
        />
      )}

      {!isReadOnly && (
        <Box
          sx={{ display: 'flex' }}
          onKeyDown={(event) => event.stopPropagation()}
        >
          <ToolButton
            compact
            label="Create Folder"
            Icon={FolderPlus}
            onClick={(event) => {
              event.stopPropagation();
              handleOpenPopup(event, 'dir');
            }}
          />
          <ToolButton
            compact
            label="Create File"
            Icon={FilePlus}
            onClick={(event) => {
              event.stopPropagation();
              handleOpenPopup(event, 'file');
            }}
          />
        </Box>
      )}

      <PopupInput
        anchorEl={popupAnchorEl}
        onClose={handleClosePopup}
        onCreateFile={(name, data) => handleNewFile(element, name, data)}
        onCreateFolder={(name) => handleNewDir(element, name)}
        type={popupType || 'file'}
      />
    </Box>
  );
};
