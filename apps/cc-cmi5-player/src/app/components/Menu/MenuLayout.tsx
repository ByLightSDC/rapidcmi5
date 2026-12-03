import { lazy, Suspense, useCallback } from 'react';
import { isGraderFixtureActive } from '../../dev/graderFixtureActivation';
import { DRAWER_WIDTH } from '../ContentLayout';
import TabPanel from '../TabPanel';
import Drawer from '@mui/material/Drawer';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ImperativePanelGroupHandle,
  Panel,
  PanelGroup,
  PanelResizeHandle,
} from 'react-resizable-panels';
import { Box, useTheme } from '@mui/material';
import { auJsonSel } from '../../redux/auReducer';
import { activeTabSel } from '../../redux/navigationReducer';
import { useDispatch, useSelector } from 'react-redux';
import RC5Player from '../player/RC5Player';
import ExitSlide from '../ExitSlide';
import { IndividualGraderProvider } from '../scenario/IndividualGraders';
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
import { CustomTheme } from '../../styles/createPalette';
import LessonToolbar from './LessonToolbar';
import SkipLink from './SkipLink';
import './MenuLayout.css';
import { cmi5Instance } from '../../session/cmi5';

const IndividualGraderFixture = lazy(
  () => import('../../dev/IndividualGraderFixture'),
);
const TeamGraderFixture = lazy(() => import('../../dev/TeamGraderFixture'));

export default function MenuLayout() {
  const [sidebar, setSidebar] = useState<'navigation' | 'autograders'>(
    'navigation',
  );
  const [isMenuDrawerOpen, setIsMenuDrawerOpen] = useState(true);
  const [panelHost, setPanelHost] = useState<HTMLDivElement | null>(null);
  const [isSplitPanelShown, setIsSplitPanelShown] = useState(false);
  const panelGroup = useRef<ImperativePanelGroupHandle>(null);
  const currentTheme: CustomTheme = useTheme();
  const dispatch = useDispatch();
  const auJson = useSelector(auJsonSel);
  const activeTab = useSelector(activeTabSel);
  const isExitSlide = activeTab === auJson?.slides?.length;
  const themedDividerColor = useSelector(dividerColor);
  const muiTheme = useTheme();
  const { palette } = muiTheme;
  const slideRef = useRef<HTMLDivElement>(null);

  useCMI5Session();

  const handleDrawerOpen = useCallback(() => {
    setSidebar('navigation');
    setIsMenuDrawerOpen(true);
  }, []);
  const handleDrawerClose = () => setIsMenuDrawerOpen(false);

  const handleSplitOn = () => {
    panelGroup.current?.setLayout([45, 55]);
    setIsSplitPanelShown(true);
    if (isMenuDrawerOpen) handleDrawerClose();
  };

  const handleSplitOff = () => {
    panelGroup.current?.setLayout([100, 0]);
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

  const Fixture = config.CMI5_SSO_ENABLED
    ? TeamGraderFixture
    : IndividualGraderFixture;
  const lesson = (
    <>
      <LessonToolbar
        autograders={{
          open: isMenuDrawerOpen && sidebar === 'autograders',
          panelHost,
          onOpen: () => {
            setSidebar('autograders');
            setIsMenuDrawerOpen(true);
          },
          onBack: handleDrawerOpen,
        }}
        isMenuDrawerOpen={isMenuDrawerOpen}
        isSplitPanelShown={isSplitPanelShown}
        onDrawerOpen={handleDrawerOpen}
        onDrawerClose={handleDrawerClose}
        onSplitOn={handleSplitOn}
        onSplitOff={handleSplitOff}
      />
      {isExitSlide ? <ExitSlide /> : <RC5Player />}
    </>
  );

  return (
    <ApiProviders
      token={cmi5Instance.getAuthToken()}
      rangeUrl={config.DEVOPS_API_URL}
      codeRunnerUrl={config.DEVOPS_API_URL}
      cmi5Enabled={true}
    >
      <SkipLink />
      <Drawer
        className="lesson-sidebar"
        data-open={isMenuDrawerOpen}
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
        variant="permanent"
        anchor="left"
      >
        <div
          className="lesson-sidebar-view lesson-sidebar-navigation"
          data-active={sidebar === 'navigation'}
          {...(!isMenuDrawerOpen || sidebar !== 'navigation'
            ? { inert: '' }
            : {})}
          role="navigation"
          aria-label="Slides"
        >
          <TabPanel />
        </div>
        <div
          ref={setPanelHost}
          className="lesson-sidebar-view lesson-sidebar-graders"
          data-active={sidebar === 'autograders'}
          {...(!isMenuDrawerOpen || sidebar !== 'autograders'
            ? { inert: '' }
            : {})}
        />
      </Drawer>

      <PanelGroup
        ref={panelGroup}
        direction="horizontal"
        className="lesson-panels"
      >
        <Panel defaultSize={100} minSize={5}>
          <Box
            data-testid="player-slide-content"
            ref={slideRef}
            sx={{
              backgroundColor: palette.background.paper,
              height: '100%',
              width: '100%',
              overflow: 'auto',
            }}
          >
            {isGraderFixtureActive() ? (
              <Suspense fallback={null}>
                <Fixture>{lesson}</Fixture>
              </Suspense>
            ) : !config.CMI5_SSO_ENABLED ? (
              <ScenarioWrapper>
                <IndividualGraderProvider>{lesson}</IndividualGraderProvider>
              </ScenarioWrapper>
            ) : (
              <TeamScenarioContextProvider isEnabled={true}>
                <IndividualGraderProvider>{lesson}</IndividualGraderProvider>
              </TeamScenarioContextProvider>
            )}
          </Box>
        </Panel>
        <PanelResizeHandle
          className="lesson-split-handle"
          disabled={!isSplitPanelShown}
          tabIndex={isSplitPanelShown ? 0 : -1}
          aria-hidden={!isSplitPanelShown}
          style={{
            width: isSplitPanelShown ? 4 : 0,
            backgroundColor: themedDividerColor,
          }}
        />
        <Panel defaultSize={0} minSize={0} />
      </PanelGroup>
    </ApiProviders>
  );
}
