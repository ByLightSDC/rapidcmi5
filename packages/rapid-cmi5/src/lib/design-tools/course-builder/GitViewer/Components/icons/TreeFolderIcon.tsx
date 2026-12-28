import { useFileStep } from '../../../../../app/leaveStep';
import { DragEvent } from 'react';
import { useToaster } from '@rapid-cmi5/ui';

/** MUI */
import { Box, IconButton, Tooltip, Typography } from '@mui/material';
import FolderOpen from '@mui/icons-material/FolderOpen';
import Folder from '@mui/icons-material/Folder';
import { useContextMenu } from '../../hooks/useContextMenu';
import FileContextMenu from '../../modals/FileContextMenu';
import { INode } from 'react-accessible-treeview/dist/TreeView/types';
import { IFlatMetadata } from 'react-accessible-treeview/dist/TreeView/utils';
import CreateNewFolder from '@mui/icons-material/CreateNewFolder';
import NoteAdd from '@mui/icons-material/NoteAdd';
import PopupInput from '../../modals/PopupInput';
import { usePopup } from '../../hooks/usePopup';
import { tooltipStyle } from '../../../../rapidcmi5_mdx/styles/styles';

/**
 * Icons
 */

interface FolderIconProps {
  isOpen: boolean;
  isReadOnly?: boolean;
  element: INode<IFlatMetadata>;
  currentRepo: string | null;
  currentLesson?: string;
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
        justifyContent: 'space-between', //makes action icons align far right
        width: '100%',
        height: '24px', //no other way to trim vertical padding on folder icons
        // A touch screen gets the taller buttons of the theme, so the row grows with them.
        '@media (pointer: coarse)': { height: '44px' },
        color: 'text.hint',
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
          padding: 0,
        }}
      >
        {isOpen ? <FolderOpen /> : <Folder />}
        <Typography sx={{ fontSize: '13px', padding: '0px' }}>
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
        <Box sx={{ display: 'flex', gap: 1 }}>
          <IconButton
            sx={{
              '&:focus': { outline: 'none' },
              minWidth: 32,
              minHeight: 24,
            }}
            size="small"
            onKeyDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              handleOpenPopup(e, 'dir');
            }}
            color="primary"
          >
            <Tooltip arrow title="Create Folder" {...tooltipStyle}>
              <CreateNewFolder />
            </Tooltip>
          </IconButton>
          <IconButton
            sx={{
              '&:focus': { outline: 'none' },
              minWidth: 32,
              minHeight: 24,
            }}
            size="small"
            onKeyDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              handleOpenPopup(e, 'file');
            }}
            color="secondary"
          >
            <Tooltip arrow title="Create File" {...tooltipStyle}>
              <NoteAdd />
            </Tooltip>
          </IconButton>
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
