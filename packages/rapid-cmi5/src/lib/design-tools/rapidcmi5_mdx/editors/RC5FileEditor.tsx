import { useLeaveStep } from '../../../app/leaveStep';
import { ViewModeEnum } from '../../../state/dialogs/CourseBuilderTypes';
import { Box } from '@mui/material';
import ViewFile from '../../course-builder/GitViewer/Components/SelectedRepo/ViewFile';
import { currentFsTypeSel } from '../../../state/store/repoManagerReducer';
import { useContext } from 'react';
import { useSelector } from 'react-redux';
import { GitContext } from '../../../state/session/GitContext';
import FileSystemLoader from './components/FileSystemLoader';

export default function RC5FileEditor() {
  const leave = useLeaveStep();
  const currentFsType = useSelector(currentFsTypeSel);
  const { isFsLoaded, isGitLoaded } = useContext(GitContext);

  return (
    <Box
      sx={{
        height: '100%',
        minHeight: 0,
        position: 'relative',
        overflow: 'auto',
      }}
    >
      <FileSystemLoader
        isFileSystemLoaded={isFsLoaded}
        isGitLoaded={isGitLoaded}
        currentFsType={currentFsType}
      />
      <ViewFile onBack={() => leave(ViewModeEnum.Designer)} />
    </Box>
  );
}
