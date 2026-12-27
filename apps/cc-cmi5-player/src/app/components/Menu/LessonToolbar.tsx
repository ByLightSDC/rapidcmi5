import IconButton from '@mui/material/IconButton';
import KeyboardArrowLeftIcon from '@mui/icons-material/KeyboardArrowLeft';
import KeyboardArrowRightIcon from '@mui/icons-material/KeyboardArrowRight';
import VerticalSplitIcon from '@mui/icons-material/VerticalSplit';
import ReorderIcon from '@mui/icons-material/Reorder';
import DarkModeIcon from '@mui/icons-material/DarkMode';
import LightModeIcon from '@mui/icons-material/LightMode';
import { alpha, Box, Stack, Switch, Tooltip, useTheme } from '@mui/material';
import { useLayoutEffect, useRef } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { setTheme, themeColor } from '@rapid-cmi5/ui';
import StudentInfoButton from './StudentInfoButton';
import AutograderButton from './AutograderButton';
import BuildInfoButton from './BuildInfoButton';
import SaveStatus from '../SaveStatus';
import { TOOLTIP_ENTER_DELAY, TOOLTIP_ENTER_NEXT_DELAY } from './shared';

/** The slide starts below a toolbar of one row, which is at most this high. */
const oneRowHeight = 40;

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
  const dispatch = useDispatch();
  const currentTheme = useSelector(themeColor);
  const { button, palette } = useTheme();
  const toolbarRef = useRef<HTMLDivElement>(null);

  // The toolbar floats over the slide. The slide moves down by this height while
  // the save status needs rows of its own, so that nothing is covered.
  useLayoutEffect(() => {
    const toolbar = toolbarRef.current;
    if (!toolbar) return;

    const { style } = document.documentElement;
    const observer = new ResizeObserver(() => {
      const extraHeight = Math.max(0, toolbar.offsetHeight - oneRowHeight);
      style.setProperty('--toolbar-extra-height', `${extraHeight}px`);
    });
    observer.observe(toolbar);
    return () => {
      observer.disconnect();
      style.removeProperty('--toolbar-extra-height');
    };
  }, []);

  return (
    <Stack
      ref={toolbarRef}
      role="toolbar"
      aria-label="Lesson Options"
      direction="row"
      sx={{
        position: 'absolute',
        top: 0,
        zIndex: (theme) => theme.zIndex.appBar + 1,
        // The toolbar floats over the slide. Blur what scrolls underneath so page
        // text does not show through the icons, and draw a line under it.
        backgroundColor: alpha(palette.background.paper, 0.85),
        backdropFilter: 'blur(8px)',
        borderBottom: `1px solid ${palette.divider}`,
        width: '100%',
        display: 'flex',
        // The save status gets a row of its own when it does not fit.
        flexWrap: 'wrap',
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
      <Tooltip
        title={
          currentTheme === 'dark'
            ? 'Switch to Light Mode'
            : 'Switch to Dark Mode'
        }
        enterDelay={TOOLTIP_ENTER_DELAY}
        enterNextDelay={TOOLTIP_ENTER_NEXT_DELAY}
      >
        <Switch
          checked={currentTheme === 'dark'}
          slotProps={{
            input: {
              'aria-label':
                currentTheme === 'dark'
                  ? 'Switch to Light Mode'
                  : 'Switch to Dark Mode',
              role: 'switch',
            },
          }}
          icon={
            <LightModeIcon
              name="Light Mode"
              fontSize="small"
              sx={{
                backgroundColor: 'background.default',
                borderRadius: '12px',
                borderStyle: 1,
              }}
              style={{ fill: button.iconColor }}
            />
          }
          checkedIcon={
            <DarkModeIcon
              name="Dark Mode"
              fontSize="small"
              sx={{
                backgroundColor: 'background.default',
                borderRadius: '12px',
                borderStyle: 1,
              }}
              style={{ fill: button.iconColor }}
            />
          }
          onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
            dispatch(setTheme(event.target.checked ? 'dark' : 'light'));
          }}
        />
      </Tooltip>

      <BuildInfoButton color={button.iconColor} />
      <Box
        id="error-portal"
        sx={{
          flexGrow: 1,
        }}
      />
      <SaveStatus />
    </Stack>
  );
}
