import IconButton from '@mui/material/IconButton';
import KeyboardArrowLeftIcon from '@mui/icons-material/KeyboardArrowLeft';
import KeyboardArrowRightIcon from '@mui/icons-material/KeyboardArrowRight';
import VerticalSplitIcon from '@mui/icons-material/VerticalSplit';
import ReorderIcon from '@mui/icons-material/Reorder';
import { alpha, Box, Stack, Tooltip, useTheme } from '@mui/material';
import StudentInfoButton from './StudentInfoButton';
import AutograderButton from './AutograderButton';
import BuildInfoButton from './BuildInfoButton';
import ThemeSwitch from './ThemeSwitch';
import SaveStatus from '../SaveStatus';
import { TOOLTIP_ENTER_DELAY, TOOLTIP_ENTER_NEXT_DELAY } from './shared';

interface LessonToolbarProps {
  isMenuDrawerOpen: boolean;
  isSplitPanelShown: boolean;
  onDrawerOpen: () => void;
  onDrawerClose: () => void;
  onSplitOn: () => void;
  onSplitOff: () => void;
}

export default function LessonToolbar({
  isMenuDrawerOpen,
  isSplitPanelShown,
  onDrawerOpen,
  onDrawerClose,
  onSplitOn,
  onSplitOff,
}: LessonToolbarProps) {
  const { button, palette } = useTheme();

  return (
    <Stack
      role="toolbar"
      aria-label="Lesson Options"
      direction="row"
      sx={{
        position: 'absolute',
        zIndex: (theme) => theme.zIndex.appBar + 1,
        // The toolbar floats over the slide. Blur what scrolls underneath so page
        // text does not show through the icons, and draw a line under it.
        backgroundColor: alpha(palette.background.paper, 0.85),
        backdropFilter: 'blur(8px)',
        borderBottom: `1px solid ${palette.divider}`,
        width: '100%',
        containerType: 'inline-size',
        display: 'flex',
        alignItems: 'center',
      }}
    >
      <Tooltip
        title={isMenuDrawerOpen ? 'Collapse Navigation' : 'Open Navigation'}
        enterDelay={TOOLTIP_ENTER_DELAY}
        enterNextDelay={TOOLTIP_ENTER_NEXT_DELAY}
      >
        <IconButton
          aria-label={
            isMenuDrawerOpen ? 'Collapse Navigation' : 'Open Navigation'
          }
          size="small"
          sx={{ color: button.iconColor }}
          onClick={() => (isMenuDrawerOpen ? onDrawerClose() : onDrawerOpen())}
        >
          {isMenuDrawerOpen ? (
            <KeyboardArrowLeftIcon color="inherit" />
          ) : (
            <KeyboardArrowRightIcon color="inherit" />
          )}
        </IconButton>
      </Tooltip>

      <Tooltip
        title="Turn Split Screen On"
        enterDelay={TOOLTIP_ENTER_DELAY}
        enterNextDelay={TOOLTIP_ENTER_NEXT_DELAY}
      >
        <IconButton
          aria-label="Turn Split Screen On"
          sx={{ color: button.iconColor }}
          disabled={isSplitPanelShown}
          onClick={() => (isSplitPanelShown ? onSplitOff() : onSplitOn())}
        >
          <VerticalSplitIcon color="inherit" />
        </IconButton>
      </Tooltip>

      <Tooltip
        title="Turn Split Screen Off"
        enterDelay={TOOLTIP_ENTER_DELAY}
        enterNextDelay={TOOLTIP_ENTER_NEXT_DELAY}
      >
        <IconButton
          aria-label="Turn Split Screen Off"
          sx={{ color: button.iconColor }}
          disabled={!isSplitPanelShown}
          onClick={() => (isSplitPanelShown ? onSplitOff() : onSplitOn())}
        >
          <ReorderIcon color="inherit" />
        </IconButton>
      </Tooltip>
      <AutograderButton />
      <StudentInfoButton color={button.iconColor} />
      <ThemeSwitch />
      <BuildInfoButton color={button.iconColor} />
      <Box
        id="error-portal"
        sx={{
          flexGrow: 1,
        }}
      />
      <SaveStatus isListOpen={isMenuDrawerOpen} />
    </Stack>
  );
}
