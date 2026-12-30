import {
  File,
  FileCode,
  FileImage,
  FileMusic,
  FileText,
  FileVideo,
  RefreshCw,
} from 'lucide-react';
import { controlSizes } from '@rapid-cmi5/ui';
import { Box, Tooltip, Typography } from '@mui/material';
import { useContextMenu } from '../../hooks/useContextMenu';
import FileContextMenu from '../../modals/FileContextMenu';
import { IFlatMetadata } from 'react-accessible-treeview/dist/TreeView/utils';
import { INode } from 'react-accessible-treeview';
import { RepoState } from '../../../../../state/store/repoManagerReducer';
import { RootState } from '../../../../../state/store/store';
import { useSelector } from 'react-redux';

interface FileIconProps {
  element: INode<IFlatMetadata>;
}

export const TreeFileIcon: React.FC<FileIconProps> = ({ element }) => {
  const {
    menuAnchorEl,
    handleOpenMenu,
    handleCloseMenu,
    onDelete,
    onRename,
    onCopy,
    onPaste,
  } = useContextMenu();
  const { fileState }: RepoState = useSelector(
    (state: RootState) => state.repoManager,
  );
  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 1,
        minHeight: controlSizes.target,
      }}
      onContextMenu={(e) => {
        e.stopPropagation();
        handleOpenMenu(e, element);
      }}
    >
      {element.id === fileState.selectedCourse?.basePath && (
        <Tooltip title="Current Course" arrow>
          <RefreshCw size={controlSizes.smallIcon} />
        </Tooltip>
      )}

      <FileType filename={element.name} />
      <Typography
        component="span"
        variant="body2"
        sx={{ flex: 1, overflowWrap: 'anywhere' }}
      >
        {element.name}
      </Typography>

      {/* Reused Context Menu */}
      <FileContextMenu
        anchorEl={menuAnchorEl}
        onClose={handleCloseMenu}
        element={element}
        onDelete={onDelete}
        onRename={onRename}
        onCopy={onCopy}
        onPaste={onPaste}
      />
    </Box>
  );
};

export const FileType = ({ filename }: { filename: string }) => {
  const Icon = /\.md$/i.test(filename)
    ? FileText
    : /\.(png|jpe?g|webp|gif|svg)$/i.test(filename)
      ? FileImage
      : /\.(mp3|wav|ogg)$/i.test(filename)
        ? FileMusic
        : /\.(mp4|webm|mov)$/i.test(filename)
          ? FileVideo
          : /\.(json|ya?ml|ts|js|css|html)$/i.test(filename)
            ? FileCode
            : File;
  return <Icon size={controlSizes.smallIcon} />;
};
