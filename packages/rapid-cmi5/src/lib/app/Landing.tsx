import '@mdxeditor/editor/style.css';

import { useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import Box from '@mui/material/Box';
import { setModal } from '@rapid-cmi5/ui';
import SelectProjectHomePage from '../features/projects/SelectProject';
import { ViewModeEnum } from '../state/dialogs/CourseBuilderTypes';
import {
  changeViewMode,
  currentViewMode,
} from '../state/store/courseBuilderReducer';
import { useShellHost } from './HostOptionsContext';
import { FileStepProvider, useCloseProject } from './leaveStep';
import { ProjectWorkspace } from './ProjectWorkspace';
import { StartHeader } from './StartHeader';

/** The start screen, or the open project in its frame. */
export function Landing() {
  return (
    <FileStepProvider>
      <Editor />
    </FileStepProvider>
  );
}

function Editor() {
  const dispatch = useDispatch();
  const viewMode = useSelector(currentViewMode);
  const host = useShellHost();
  const closeProject = useCloseProject();

  // The app starts without an open project and without a dialog.
  useEffect(() => {
    dispatch(changeViewMode(ViewModeEnum.RepoSelector));
    dispatch(setModal({ type: '', id: '', name: '' }));
  }, [dispatch]);

  if (viewMode !== ViewModeEnum.RepoSelector) {
    return <ProjectWorkspace closeProject={closeProject} />;
  }
  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        width: '100%',
        height: '100%',
      }}
    >
      <StartHeader {...host} />
      <Box data-skip-target tabIndex={-1} sx={{ flex: 1, minHeight: 0 }}>
        <SelectProjectHomePage />
      </Box>
    </Box>
  );
}

export default Landing;
