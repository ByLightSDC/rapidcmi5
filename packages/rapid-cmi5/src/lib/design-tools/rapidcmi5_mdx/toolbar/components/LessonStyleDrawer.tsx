import {
  toolDrawer,
  toolPaper,
  EditorIcon,
  PanelTitle,
  ToolButton,
  propertiesLayout,
} from '@rapid-cmi5/ui';
import { Ellipsis, Pin, PinOff, X } from 'lucide-react';
import { useContext, useEffect, useMemo, useState } from 'react';

import {
  Drawer,
  Slider,
  ToggleButton,
  ToggleButtonGroup,
  Stack,
  Typography,
} from '@mui/material';

/* MUI */
import Grid from '@mui/material/Grid2';

import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { useCellValue, usePublisher } from '@mdxeditor/gurx';

import { drawerMode$, DRAWER_TYPE, stylesShowSeq$ } from './drawers';

import { useSelector } from 'react-redux';

import { useDrawerAutoHide } from './useDrawerAutoHide';

import {
  BlockPaddingEnum,
  ContentWidthEnum,
  DefaultAlignmentEnum,
} from '@rapid-cmi5/cmi5-build-common';
import {
  blockPaddingDescriptions,
  contentWidthDescriptions,
  defaultAlignmentLabels,
} from '../../drawers/constants';
import { RC5Context } from '../../../../state/course/RC5Context';
import { courseDataCache } from '../../../../state/store/courseBuilderReducer';

/**
 * Apply styles globally
 */
export function LessonStyleDrawer() {
  useLexicalComposerContext(); // Ensures we are inside a Lexical editor context
  const drawerMode = useCellValue(drawerMode$);
  const changeViewMode = usePublisher(drawerMode$);
  const courseData = useSelector(courseDataCache);

  const { changeCourseTheme } = useContext(RC5Context);
  const courseTheme = courseData?.courseTheme;

  const [contentWidth, setContentWidth] = useState<ContentWidthEnum>(
    ContentWidthEnum.None,
  );
  const [blockPadding, setBlockPadding] = useState<BlockPaddingEnum>(
    BlockPaddingEnum.None,
  );
  const [customPadding, setCustomPadding] = useState<number>(16);
  const [defaultAlignment, setDefaultAlignment] =
    useState<DefaultAlignmentEnum>(DefaultAlignmentEnum.Left);

  const [defaultActivityAlignment, setDefaultActivityAlignment] =
    useState<DefaultAlignmentEnum>(DefaultAlignmentEnum.Center);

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

  const handleSetContentWidth = (val: ContentWidthEnum) => {
    setContentWidth(val);
    changeCourseTheme({ ...courseTheme, contentWidth: val });
  };

  const handleSetBlockPadding = (val: BlockPaddingEnum) => {
    setBlockPadding(val);
    changeCourseTheme({ ...courseTheme, blockPadding: val });
  };

  const handleSetCustomPadding = (val: number) => {
    setCustomPadding(val);
    changeCourseTheme({ ...courseTheme, blockPaddingCustomValue: val });
  };

  const handleSetDefaultAlignment = (val: DefaultAlignmentEnum) => {
    setDefaultAlignment(val);
    changeCourseTheme({ ...courseTheme, defaultAlignment: val });
  };

  const handleSetDefaultActivityAlignment = (val: DefaultAlignmentEnum) => {
    setDefaultActivityAlignment(val);
    changeCourseTheme({ ...courseTheme, defaultActivityAlignment: val });
  };

  useEffect(() => {
    if (courseTheme) {
      setContentWidth(courseTheme.contentWidth || ContentWidthEnum.None);
      setBlockPadding(courseTheme.blockPadding || BlockPaddingEnum.None);
      setCustomPadding(courseTheme.blockPaddingCustomValue ?? 16);
      setDefaultAlignment(
        courseTheme.defaultAlignment || DefaultAlignmentEnum.Left,
      );
      setDefaultActivityAlignment(
        courseTheme.defaultActivityAlignment || DefaultAlignmentEnum.Center,
      );
    }
  }, [courseTheme]);

  return (
    <Drawer
      anchor="right"
      open={effectiveOpen}
      variant="persistent" // Stay open while user clicks elsewhere
      onClose={handleClose}
      sx={toolDrawer(effectiveOpen)}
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
        <Grid container>
          {/* Content Width */}
          <Grid size={12}>
            <Typography
              component="h3"
              sx={{ ...propertiesLayout.fieldLabel, mb: 1 }}
            >
              Content Width
            </Typography>
            <ToggleButtonGroup
              value={contentWidth}
              exclusive
              onChange={(_, val) => {
                if (val !== null) {
                  handleSetContentWidth(val);
                }
              }}
              size="small"
              fullWidth
            >
              <ToggleButton value={ContentWidthEnum.None}>None</ToggleButton>
              <ToggleButton value={ContentWidthEnum.Small}>S</ToggleButton>
              <ToggleButton value={ContentWidthEnum.Medium}>M</ToggleButton>
              <ToggleButton value={ContentWidthEnum.Large}>L</ToggleButton>
            </ToggleButtonGroup>
            <Typography variant="body2" sx={{ mt: 0.5 }}>
              {contentWidthDescriptions.get(contentWidth)}
            </Typography>
          </Grid>

          {/* Block Padding */}
          <Grid size={12} sx={{ mt: 2.5 }}>
            <Typography
              component="h3"
              sx={{ ...propertiesLayout.fieldLabel, mb: 1 }}
            >
              Block Padding
            </Typography>
            <ToggleButtonGroup
              value={blockPadding}
              exclusive
              onChange={(_, val) => {
                if (val !== null) handleSetBlockPadding(val);
              }}
              size="small"
              fullWidth
            >
              <ToggleButton value={BlockPaddingEnum.None}>None</ToggleButton>
              <ToggleButton value={BlockPaddingEnum.Small}>S</ToggleButton>
              <ToggleButton value={BlockPaddingEnum.Medium}>M</ToggleButton>
              <ToggleButton value={BlockPaddingEnum.Large}>L</ToggleButton>
              <ToggleButton
                value={BlockPaddingEnum.Custom}
                aria-label="Custom padding"
              >
                <EditorIcon as={Ellipsis} small />
              </ToggleButton>
            </ToggleButtonGroup>
            <Typography variant="body2" sx={{ mt: 0.5 }}>
              {blockPaddingDescriptions.get(blockPadding)}
            </Typography>
            {blockPadding === BlockPaddingEnum.Custom && (
              <>
                <Typography variant="body2" sx={{ mt: 1 }}>
                  Top and Bottom
                </Typography>
                <Grid container alignItems="center" spacing={2}>
                  <Grid size={9}>
                    <Slider
                      value={customPadding}
                      onChange={(_, val) =>
                        handleSetCustomPadding(val as number)
                      }
                      min={0}
                      max={64}
                      step={4}
                    />
                  </Grid>
                  <Grid size={3}>
                    <Typography variant="body2" textAlign="center">
                      {customPadding}
                    </Typography>
                  </Grid>
                </Grid>
              </>
            )}
          </Grid>

          {/* Default Alignment */}
          <Grid size={12} sx={{ mt: 2.5 }}>
            <Typography
              component="h3"
              sx={{ ...propertiesLayout.fieldLabel, mb: 1 }}
            >
              Text Alignment
            </Typography>
            <ToggleButtonGroup
              value={defaultAlignment}
              exclusive
              onChange={(_, val) => {
                handleSetDefaultAlignment(val as DefaultAlignmentEnum);
              }}
              size="small"
              fullWidth
            >
              <ToggleButton value={DefaultAlignmentEnum.Left}>
                Left
              </ToggleButton>
              <ToggleButton value={DefaultAlignmentEnum.Center}>
                Center
              </ToggleButton>
              <ToggleButton value={DefaultAlignmentEnum.Right}>
                Right
              </ToggleButton>
            </ToggleButtonGroup>
            <Typography variant="body2" sx={{ mt: 0.5 }}>
              {defaultAlignmentLabels.get(defaultAlignment) ?? 'Left'} align
              text
            </Typography>
          </Grid>
          {/* Default Activity Alignment */}
          <Grid size={12} sx={{ mt: 2.5 }}>
            <Typography
              component="h3"
              sx={{ ...propertiesLayout.fieldLabel, mb: 1 }}
            >
              Activity Alignment
            </Typography>
            <ToggleButtonGroup
              value={defaultActivityAlignment}
              exclusive
              onChange={(_, val) => {
                handleSetDefaultActivityAlignment(val as DefaultAlignmentEnum);
              }}
              size="small"
              fullWidth
            >
              <ToggleButton value={DefaultAlignmentEnum.Left}>
                Left
              </ToggleButton>
              <ToggleButton value={DefaultAlignmentEnum.Center}>
                Center
              </ToggleButton>
              <ToggleButton value={DefaultAlignmentEnum.Right}>
                Right
              </ToggleButton>
            </ToggleButtonGroup>
            <Typography variant="body2" sx={{ mt: 0.5 }}>
              {defaultAlignmentLabels.get(defaultActivityAlignment) ?? 'Center'}{' '}
              align activities
            </Typography>
          </Grid>
        </Grid>
      </Stack>
    </Drawer>
  );
}
