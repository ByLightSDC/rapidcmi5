import { DRAWER_WIDTH } from '../ContentLayout';
import TabPanel from '../TabPanel';
import Drawer from '@mui/material/Drawer';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Panel, PanelGroup, PanelResizeHandle } from 'react-resizable-panels';
import { Box, useTheme } from '@mui/material';
import { auJsonSel } from '../../redux/auReducer';
import { activeTabSel } from '../../redux/navigationReducer';
import { useDispatch, useSelector } from 'react-redux';
import RC5Player from '../player/RC5Player';
import ExitSlide from '../ExitSlide';
import { IndividualGraderProvider } from '../scenario/IndividualGraders';
import { LabDockContext } from '../scenario/lab/LabDock';
import { LabWindows } from '../scenario/lab/LabWindows';
import ScenarioWrapper from '../scenario/ScenarioWrapper';
import { TeamScenarioContextProvider } from '../team-consoles/TeamScenarioContext';
import { useCMI5Session } from '../../hooks/useCMI5Session';
import {
  config,
  dividerColor,
  setDividerColor,
  setIconColor,
  maxSlideWidth$,
  ApiProviders,
} from '@rapid-cmi5/ui';
import { SaveStatusAbove } from '../SaveStatus';
import LessonToolbar from './LessonToolbar';
import SkipLink from './SkipLink';
import { cmi5Instance } from '../../session/cmi5';

const dockDivider = 'lab-dock-divider';

/** The dock begins as low as the slide, which stands below the lesson toolbar. */
const TOOLBAR_HEIGHT = 41;

export default function MenuLayout() {
  const [isMenuDrawerOpen, setIsMenuDrawerOpen] = useState(true);
  const [isSplitPanelShown, setIsSplitPanelShown] = useState(false);
  const currentTheme = useTheme();
  const dispatch = useDispatch();
  const auJson = useSelector(auJsonSel);
  const activeTab = useSelector(activeTabSel);
  const isExitSlide = activeTab === auJson?.slides?.length;
  const themedDividerColor = useSelector(dividerColor);
  const muiTheme = useTheme();
  const { palette } = muiTheme;
  const slideRef = useRef<HTMLDivElement>(null);
  const skipLinkRef = useRef<HTMLDivElement>(null);
  const slideListRef = useRef<HTMLDivElement>(null);
  const [dockSlot, setDockSlot] = useState<HTMLElement | null>(null);
  const [isDockWanted, setIsDockWanted] = useState(false);
  const setCovered = useCallback((covered: boolean) => {
    // The dock is left out, because a window in it can fill the screen.
    [
      skipLinkRef.current,
      slideListRef.current,
      slideRef.current,
      document.getElementById(dockDivider),
    ].forEach((part) => part?.toggleAttribute('inert', covered));
  }, []);
  const labDock = useMemo(
    () => ({ slot: dockSlot, setWanted: setIsDockWanted, setCovered }),
    [dockSlot, setCovered],
  );

  useCMI5Session();

  const handleDrawerOpen = () => setIsMenuDrawerOpen(true);
  const handleDrawerClose = () => setIsMenuDrawerOpen(false);

  const handleSplitOn = () => {
    setIsSplitPanelShown(true);
    if (isMenuDrawerOpen) handleDrawerClose();
  };

  const handleSplitOff = () => {
    setIsSplitPanelShown(false);
    if (!isMenuDrawerOpen) handleDrawerOpen();
  };

  useEffect(() => {
    if (currentTheme) {
      dispatch(setIconColor(currentTheme.button.iconColor));
      dispatch(setDividerColor(currentTheme.input.outlineColor || 'grey'));
    }
  }, [currentTheme, dispatch]);

  useLayoutEffect(() => {
    if (!slideRef.current) return;

    const measure = () => {
      if (slideRef.current) {
        const rect = slideRef.current.getBoundingClientRect();
        document.documentElement.style.setProperty(
          '--panel-width',
          `${rect.left}px`,
        );
        // Published for CSS that needs to centre over the slide panel itself
        // (the fixed slide-control bar). --panel-width alone is only the left
        // edge, which isn't enough once the split panel narrows the slide.
        document.documentElement.style.setProperty(
          '--slide-panel-width',
          `${rect.width}px`,
        );
        maxSlideWidth$.value = rect.width;
      }
    };

    const observer = new ResizeObserver(measure);
    observer.observe(slideRef.current);
    return () => observer.disconnect();
  }, []);

  const lesson = (
    <>
      <LessonToolbar
        isMenuDrawerOpen={isMenuDrawerOpen}
        isSplitPanelShown={isSplitPanelShown}
        onDrawerOpen={handleDrawerOpen}
        onDrawerClose={handleDrawerClose}
        onSplitOn={handleSplitOn}
        onSplitOff={handleSplitOff}
      />
      {isExitSlide ? <ExitSlide /> : <RC5Player />}
      <LabWindows />
    </>
  );

  return (
    <ApiProviders
      token={cmi5Instance.getAuthToken()}
      rangeUrl={config.DEVOPS_API_URL}
      codeRunnerUrl={config.DEVOPS_API_URL}
      cmi5Enabled={true}
    >
      <div ref={skipLinkRef}>
        <SkipLink />
      </div>
      <Drawer
        ref={slideListRef}
        sx={{
          width: isMenuDrawerOpen ? DRAWER_WIDTH : 0,
          flexShrink: 0,
          '& .MuiDrawer-paper': {
            backgroundColor: 'background.default',
            width: DRAWER_WIDTH,
            boxSizing: 'border-box',
            overflow: 'hidden',
          },
        }}
        variant="persistent"
        anchor="left"
        open={isMenuDrawerOpen}
      >
        <SaveStatusAbove place="list" />
        <div role="navigation" aria-label="Slides">
          <TabPanel />
        </div>
      </Drawer>

      {/* The lesson toolbar is as wide as this group. */}
      <PanelGroup direction="horizontal" style={{ position: 'relative' }}>
        <Panel
          id="slide"
          order={1}
          defaultSize={isDockWanted ? 55 : 45}
          minSize={5}
          // The toolbar and the outline of the slide stay beside a docked console.
          style={isDockWanted ? { position: 'relative' } : undefined}
        >
          <Box
            data-testid="player-slide-content"
            ref={slideRef}
            sx={{
              // The slide sits on the page colour; cards and panels inside it
              // use the lighter panel colour and so stand out from it.
              backgroundColor: palette.background.default,
              height: '100%',
              width: '100%',
              overflow: 'auto',
            }}
          >
            <LabDockContext.Provider value={labDock}>
              {!config.CMI5_SSO_ENABLED ? (
                <ScenarioWrapper>
                  <IndividualGraderProvider>{lesson}</IndividualGraderProvider>
                </ScenarioWrapper>
              ) : (
                <TeamScenarioContextProvider isEnabled={true}>
                  <IndividualGraderProvider>{lesson}</IndividualGraderProvider>
                </TeamScenarioContextProvider>
              )}
            </LabDockContext.Provider>
          </Box>
        </Panel>
        {isDockWanted && (
          <>
            <PanelResizeHandle
              id={dockDivider}
              aria-label="Resize the console and the lesson"
              // A mouse can hit the first pixels of the console beside it.
              hitAreaMargins={{ fine: 0, coarse: 15 }}
              style={{ width: 6, backgroundColor: themedDividerColor }}
            />
            <Panel
              id="lab"
              order={2}
              defaultSize={45}
              minSize={35}
              maxSize={60}
              style={{ position: 'relative' }}
            >
              <SaveStatusAbove place="dock" />
              <Box
                ref={setDockSlot}
                sx={{
                  boxSizing: 'border-box',
                  height: '100%',
                  paddingTop: `${TOOLBAR_HEIGHT}px`,
                  backgroundColor: 'background.paper',
                }}
              />
            </Panel>
          </>
        )}
        {isSplitPanelShown && !isDockWanted && (
          <>
            <PanelResizeHandle
              style={{ width: 4, backgroundColor: themedDividerColor }}
            />
            <Panel id="split" order={2} />
          </>
        )}
      </PanelGroup>
    </ApiProviders>
  );
}
