import { CircularProgress, Tooltip, useTheme } from '@mui/material';

import { useSelector } from 'react-redux';

/** Icons */
import SaveIcon from '@mui/icons-material/Save';

import { useContext } from 'react';
import { GitContext } from '../../../../state/session/GitContext';
import {
  isDisplayDirty,
  isFirstSaveNeeded,
} from '../../../../state/store/courseBuilderReducer';
import { useRC5Prompts } from '../../../../state/dialogs/useRC5Prompts';
import { RC5Context } from '../../../../state/course/RC5Context';
import { MessageType } from '../../../../state/dialogs/CourseBuilderTypes';
import { useIsSlideEditPending } from '../../editors/useDebouncedDirtyFlag';
import { MUIButtonWithTooltip } from './MUIButtonWithTooltip';

/**
 * Save Button
 * saves changes to slide
 * blinks to communicate pending changes
 * @returns
 */
export const SaveSlideButton = () => {
  const { isGitLoaded } = useContext(GitContext);
  const isDirty = useSelector(isDisplayDirty);
  const needsFirstSave = useSelector(isFirstSaveNeeded);
  const pending = useIsSlideEditPending();
  const canSave = pending || isDirty || needsFirstSave;
  const { promptSaveCourseFile } = useRC5Prompts();
  const { saveSlide } = useContext(RC5Context);
  const theme = useTheme();
  return isGitLoaded ? (
    <MUIButtonWithTooltip
      className={isDirty ? 'blink-animation' : undefined}
      disabled={!canSave}
      sx={{
        boxShadow: isDirty ? '0 0 0 3px rgba(234, 147, 16, .50)' : undefined,
      }}
      title="Save Files"
      aria-label="save files"
      onClick={() => {
        if (!saveSlide(true)) return;
        promptSaveCourseFile(undefined, undefined, {
          notify: MessageType.remountLesson,
        });
      }}
    >
      <SaveIcon
        color="inherit"
        style={{
          fill: !canSave
            ? theme.palette.action.disabled
            : theme.palette.primary.main,
        }}
      />
    </MUIButtonWithTooltip>
  ) : (
    <Tooltip title="Initializing Git repository - save functionality will be enabled soon.">
      <CircularProgress size="1.5rem" />
    </Tooltip>
  );
};
