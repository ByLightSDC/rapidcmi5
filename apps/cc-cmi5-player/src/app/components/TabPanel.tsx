import { ReactNode, useEffect, useRef, useState } from 'react';
import Tabs from '@mui/material/Tabs';
import Tab from '@mui/material/Tab';

import { Check } from 'lucide-react';
import { useDispatch, useSelector } from 'react-redux';
import { auJsonSel, courseAUProgressSel } from '../redux/auReducer';
import { activeTabSel, setActiveTab } from '../redux/navigationReducer';
import ProgressBar from './ProgressBar';
import { Box, Stack, Tooltip, Typography, useTheme } from '@mui/material';
import { useTabStyles } from './useTabStyles';
import CloseIcon from '@mui/icons-material/Close';
import LogoutIcon from '@mui/icons-material/Logout';
import { useCoursePresentation } from '@rapid-cmi5/ui';
import { TOOLTIP_ENTER_DELAY, TOOLTIP_ENTER_NEXT_DELAY } from './Menu/shared';

// Inactive slide titles are clamped to this many lines; the active slide
// always shows its full title.
const MAX_INACTIVE_TITLE_LINES = 2;

interface SlideTabLabelProps {
  position: number;
  title: string;
  isActive: boolean;
  color: string;
  statusIcon: ReactNode;
}

/**
 * Slide nav label. Long titles are clamped with an ellipsis (CSS only, so the
 * full text stays in the DOM for screen readers and tests) and the full title
 * is offered in a tooltip — but only when it is actually truncated.
 */
function SlideTabLabel({
  position,
  title,
  isActive,
  color,
  statusIcon,
}: SlideTabLabelProps) {
  const titleRef = useRef<HTMLSpanElement>(null);
  const [isTooltipOpen, setIsTooltipOpen] = useState(false);

  const handleTooltipOpen = () => {
    const el = titleRef.current;
    if (el && el.scrollHeight > el.clientHeight) setIsTooltipOpen(true);
  };

  return (
    <Tooltip
      title={title}
      placement="right"
      describeChild
      open={isTooltipOpen}
      onOpen={handleTooltipOpen}
      onClose={() => setIsTooltipOpen(false)}
      enterDelay={TOOLTIP_ENTER_DELAY}
      enterNextDelay={TOOLTIP_ENTER_NEXT_DELAY}
    >
      <Stack
        direction="row"
        sx={{
          position: 'relative',
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          minHeight: '24px',
          gap: 1.5,
        }}
      >
        {/* The leading slot holds the page number. Once the page is passed or
            failed, the mark for that takes the number's place. */}
        <Box
          aria-hidden={statusIcon ? undefined : true}
          sx={{
            flexShrink: 0,
            width: '20px',
            display: 'flex',
            justifyContent: 'center',
            fontSize: '13px',
            fontWeight: 500,
            color: color,
          }}
        >
          {statusIcon ? statusIcon : position}
        </Box>
        <Typography
          ref={titleRef}
          component="span"
          color={color}
          sx={{
            flexGrow: 1,
            minWidth: 0,
            fontSize: '14px',
            fontWeight: isActive ? 600 : 400,
            lineHeight: 1.3,
            overflowWrap: 'anywhere',
            ...(!isActive && {
              display: '-webkit-box',
              WebkitBoxOrient: 'vertical',
              WebkitLineClamp: MAX_INACTIVE_TITLE_LINES,
              overflow: 'hidden',
            }),
          }}
          align="left"
        >
          {title}
        </Typography>
      </Stack>
    </Tooltip>
  );
}

export default function TabPanel() {
  const auJson = useSelector(auJsonSel);
  const { logoPath } = useCoursePresentation();

  const dispatch = useDispatch();
  const activeTab = useSelector(activeTabSel);
  const courseAUProgress = useSelector(courseAUProgressSel);
  const currentTheme = useTheme();

  // Track whether the Exit tab in the list is currently visible in the scroll container.
  // Only show the pinned Exit button at the bottom when the real one has scrolled out of view.
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const exitTabRef = useRef<HTMLDivElement>(null);
  const [isExitTabVisible, setIsExitTabVisible] = useState(true);

  const iconDimension = '20px';

  const tabClicked = (_: React.SyntheticEvent, newValue: number) => {
    dispatch(setActiveTab(newValue));
  };

  // Helper function to get slide status based on courseAUProgress
  const getSlideStatus = (slideIndex: number) => {
    const slideGuid =
      courseAUProgress?.courseStructure.slides[slideIndex]?.slideGuid;
    if (!slideGuid || !courseAUProgress?.progress?.slideStatus) {
      return { viewed: false, completed: false, passed: false, failed: false };
    }

    const slideStatus = courseAUProgress.progress.slideStatus[slideGuid];

    const status = {
      viewed: slideStatus?.viewed || false,
      completed: slideStatus?.completed || false,
      passed: slideStatus?.passed || false,
      failed: slideStatus?.failed || false,
    };

    return status;
  };

  // Helper function to get status icon for accessibility
  const getSlideStatusIcon = (slideIndex: number) => {
    const status = getSlideStatus(slideIndex);

    if (status.failed) {
      return (
        <Box
          sx={{
            borderRadius: '12px',
            height: iconDimension,
            width: iconDimension,
            // A coloured disc with a contrasting mark reads on a light or a dark panel.
            backgroundColor: currentTheme.nav.shouldColorTabIndicator
              ? currentTheme.palette.error.main
              : currentTheme.nav.deselectedTabText,
          }}
        >
          <CloseIcon
            sx={{
              color: currentTheme.nav.shouldColorTabIndicator
                ? currentTheme.palette.error.contrastText
                : currentTheme.palette.primary.contrastText,
              fontSize: iconDimension,
              height: iconDimension,
              width: iconDimension,
            }}
          />
        </Box>
      );
    } else if (status.passed && !status.failed) {
      return (
        <Box
          sx={{
            borderRadius: '12px',
            height: iconDimension,
            width: iconDimension,
            backgroundColor: currentTheme.nav.shouldColorTabIndicator
              ? currentTheme.palette.success.main
              : currentTheme.nav.deselectedTabText,
          }}
        >
          <Check
            style={{
              color: currentTheme.nav.shouldColorTabIndicator
                ? currentTheme.palette.success.contrastText
                : currentTheme.palette.primary.contrastText,
              fontSize: iconDimension,
              height: iconDimension,
              width: iconDimension,
            }}
          />
        </Box>
      );
    }
    return null; // No icon for incomplete slides
  };

  const {
    baseTabStyle,
    baseTabsStyle,
    selectedTextIconColor,
    deselectedTextIconColor,
  } = useTabStyles(activeTab, getSlideStatus);

  const isExitActive = activeTab === auJson?.slides?.length;

  useEffect(() => {
    const scrollContainer = scrollContainerRef.current;
    const exitEl = exitTabRef.current;
    if (!scrollContainer || !exitEl) return;

    const observer = new IntersectionObserver(
      ([entry]) => setIsExitTabVisible(entry.isIntersecting),
      { root: scrollContainer, threshold: 0.5 },
    );
    observer.observe(exitEl);
    return () => observer.disconnect();
  }, [auJson?.slides?.length]);

  useEffect(() => {
    //REF
  }, [currentTheme.palette.mode]);

  return (
    <Box
      sx={{
        maxWidth: '260px',
        width: '100%',
        height: '100vh',
        //left panel background
        bgcolor: currentTheme.nav.tabPanel,
        boxSizing: 'border-box',
        borderRight: `1px solid ${currentTheme.nav.deselectedTabBorder}`,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
      }}
    >
      {/* Header — fixed, never scrolls: the logo. The default logo is the mark
          with the product name beside it, drawn as one image. */}
      <Box
        sx={{
          zIndex: 50,
          flexShrink: 0,
          width: '100%',
          boxSizing: 'border-box',
          padding: '20px 20px 4px 20px',
        }}
      >
        {logoPath && (
          <img
            alt="Course or Logo"
            style={{
              display: 'block',
              height: '32px',
              maxWidth: '100%',
              objectFit: 'contain',
              objectPosition: 'left',
            }}
            src={logoPath}
          />
        )}
      </Box>
      {/* Progress bar — fixed, never scrolls */}
      <Box sx={{ flexShrink: 0, width: '100%' }}>
        <ProgressBar
          fillColor={currentTheme.nav.progressBarFill}
          sxProps={{
            borderRadius: 2,
            height: 4,
            backgroundColor: currentTheme.nav.progressBar,
          }}
          textProps={{ color: currentTheme.nav.deselectedTabText }}
        />
      </Box>
      {/* Slide list — scrolls when there are many slides */}
      <Box
        ref={scrollContainerRef}
        sx={{ flex: 1, minHeight: 0, width: '100%', overflowY: 'auto' }}
      >
        {/* A small label over the list: the name of the lesson the pages belong to. */}
        <Typography
          component="div"
          sx={{
            padding: '8px 20px 8px 20px',
            fontSize: '11px',
            fontWeight: 600,
            lineHeight: 1.4,
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
            color: currentTheme.nav.deselectedTabText,
          }}
        >
          {auJson?.auName ? auJson.auName : 'In this lesson'}
        </Typography>
        <Tabs
          data-testid="player-slide-nav"
          orientation="vertical"
          variant="scrollable"
          value={activeTab}
          onChange={tabClicked}
          scrollButtons={false}
          aria-label="Slide Navigation Menu"
          sx={baseTabsStyle}
          textColor="inherit"
        >
          {auJson?.slides?.map((slide, index) => (
            <Tab
              data-testid={`player-slide-tab-${index}`}
              sx={baseTabStyle}
              key={index}
              label={
                <SlideTabLabel
                  position={index + 1}
                  title={slide.slideTitle}
                  isActive={index === activeTab}
                  color={
                    index === activeTab
                      ? selectedTextIconColor
                      : deselectedTextIconColor
                  }
                  statusIcon={getSlideStatusIcon(index)}
                />
              }
            />
          ))}
          {/* Exit tab in its natural position at the end of the list */}
          <Tab
            data-testid="player-exit-tab"
            ref={exitTabRef}
            value={auJson?.slides?.length ?? 0}
            sx={baseTabStyle}
            label={
              <Typography
                component="span"
                color={
                  isExitActive ? selectedTextIconColor : deselectedTextIconColor
                }
                sx={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 1.5,
                  fontSize: '14px',
                  fontWeight: 600,
                }}
                align="left"
              >
                {/* The door icon sits in the slot the page numbers use. */}
                <LogoutIcon sx={{ width: '20px', fontSize: '18px' }} />
                Exit
              </Typography>
            }
          />
        </Tabs>
      </Box>
      {/* Pinned Exit — only appears when the real Exit tab has scrolled out of view */}
      {!isExitTabVisible && (
        <Box
          // The class gives this copy the fill of a current tab, to go with its text.
          className={isExitActive ? 'Mui-selected' : undefined}
          onClick={() => dispatch(setActiveTab(auJson?.slides?.length ?? 0))}
          sx={{ ...baseTabStyle, borderRadius: '6px', cursor: 'pointer' }}
        >
          {/* Change typography to mimic tabs */}
          <Typography
            component="span"
            align="left"
            color={
              isExitActive ? selectedTextIconColor : deselectedTextIconColor
            }
            sx={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              gap: 1.5,
              padding: '10px 12px',
              fontSize: '14px',
              fontWeight: 600,
            }}
          >
            <LogoutIcon sx={{ width: '20px', fontSize: '18px' }} />
            Exit
          </Typography>
        </Box>
      )}
    </Box>
  );
}
