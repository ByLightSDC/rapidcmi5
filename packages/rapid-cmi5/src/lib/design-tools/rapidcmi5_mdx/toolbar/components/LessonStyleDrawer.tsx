import {
  pinnedToolDrawer,
  toolDrawer,
  toolPaper,
  PanelTitle,
  ToolButton,
  propertiesLayout,
} from '@rapid-cmi5/ui';
import { Pin, PinOff, X } from 'lucide-react';
import { useMemo } from 'react';

import { Drawer, Stack, Typography } from '@mui/material';

import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { useCellValue, usePublisher } from '@mdxeditor/gurx';

import { drawerMode$, DRAWER_TYPE, stylesShowSeq$ } from './drawers';

import { useDrawerAutoHide } from './useDrawerAutoHide';

import { CourseAppearance } from './CourseAppearance';

export function LessonStyleDrawer({
  hasRoom,
}: {
  /** Whether the slide keeps its width when the pinned drawer stands beside it. */
  hasRoom: boolean;
}) {
  useLexicalComposerContext(); // Ensures we are inside a Lexical editor context
  const drawerMode = useCellValue(drawerMode$);
  const changeViewMode = usePublisher(drawerMode$);
  const isOpen = useMemo(() => {
    return drawerMode === DRAWER_TYPE.STYLES;
  }, [drawerMode]);

  const showSeq = useCellValue(stylesShowSeq$);

  const handleClose = () => {
    changeViewMode(DRAWER_TYPE.NONE);
  };

  const {
    autoHide,
    toggleAutoHide,
    handleMouseEnter,
    handleMouseLeave,
    effectiveOpen,
  } = useDrawerAutoHide('styles', isOpen, showSeq);

  return (
    <Drawer
      anchor="right"
      open={effectiveOpen}
      variant="persistent" // Stay open while user clicks elsewhere
      onClose={handleClose}
      sx={
        effectiveOpen && !autoHide && hasRoom
          ? pinnedToolDrawer
          : toolDrawer(effectiveOpen)
      }
      PaperProps={{
        onMouseEnter: handleMouseEnter,
        onMouseLeave: handleMouseLeave,
        sx: toolPaper,
      }}
    >
      <Stack
        id="lesson-styles"
        spacing={1}
        sx={{
          paddingTop: propertiesLayout.top + 'px',
          paddingRight: propertiesLayout.end + 'px',
          paddingBottom: propertiesLayout.bottom + 'px',
          paddingLeft: propertiesLayout.start + 'px',
        }}
      >
        <PanelTitle
          variant="properties"
          title="Course appearance"
          actions={
            <ToolButton
              compact
              Icon={autoHide ? PinOff : Pin}
              pressed={!autoHide}
              label={
                autoHide ? 'Pin course appearance' : 'Unpin course appearance'
              }
              onClick={toggleAutoHide}
            />
          }
          hideButton={
            <ToolButton
              compact
              Icon={X}
              label="Close Course Appearance"
              onClick={handleClose}
            />
          }
        />
        <Typography variant="body2">
          These settings apply to every slide in the course.
        </Typography>
        <CourseAppearance />
      </Stack>
    </Drawer>
  );
}
