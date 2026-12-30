import {
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Box, useTheme } from '@mui/material';
import { useDispatch, useSelector } from 'react-redux';
import {
  ApiProviders,
  config,
  maxSlideWidth$,
  setDividerColor,
  setIconColor,
  useCoursePresentation,
} from '@rapid-cmi5/ui';
import { statusText, useDeliveryStatus } from '../../delivery/deliveryStatus';
import { useCMI5Session } from '../../hooks/useCMI5Session';
import { auJsonSel, courseAUProgressSel } from '../../redux/auReducer';
import { activeTabSel, setActiveTab } from '../../redux/navigationReducer';
import { cmi5Instance } from '../../session/cmi5';
import ExitSlide from '../ExitSlide';
import { FramePlacesContext, InFrame } from '../frame/FramePlaces';
import type { SlideEntry } from '../frame/ContentsList';
import PlayerFrame from '../frame/PlayerFrame';
import { useSlideFocus } from '../frame/useSlideFocus';
import RC5Player from '../player/RC5Player';
import { IndividualGraderProvider } from '../scenario/IndividualGraders';
import ScenarioWrapper from '../scenario/ScenarioWrapper';
import { LabDockContext } from '../scenario/lab/LabDock';
import { LabWindows } from '../scenario/lab/LabWindows';
import { TeamScenarioContextProvider } from '../team-consoles/TeamScenarioContext';
import AutograderButton from './AutograderButton';
import BuildInfoButton from './BuildInfoButton';
import CourseLogo from './CourseLogo';
import StudentInfoButton from './StudentInfoButton';
import ThemeSwitch from './ThemeSwitch';

const ignoreCovered = () => undefined;

/** Hands the place beside the slide to the lab windows. */
function LessonDock({
  slot,
  setWanted,
  children,
}: {
  slot: HTMLElement | null;
  setWanted: (wanted: boolean) => void;
  children: ReactNode;
}) {
  const setCovered =
    useContext(FramePlacesContext)?.setCovered ?? ignoreCovered;
  const dock = useMemo(
    () => ({ slot, setWanted, setCovered }),
    [slot, setWanted, setCovered],
  );
  return (
    <LabDockContext.Provider value={dock}>{children}</LabDockContext.Provider>
  );
}

/** The exit page as the main landmark, which takes the focus as a slide does. */
function ExitPage({ index, slides }: { index: number; slides: SlideEntry[] }) {
  const main = useRef<HTMLElement>(null);
  useSlideFocus(index, main);
  return (
    <Box
      component="main"
      id="main-content"
      ref={main}
      tabIndex={-1}
      sx={{ height: '100%', '&:focus': { outline: 'none' } }}
    >
      <ExitSlide slides={slides} />
    </Box>
  );
}

/** The slides for the list. A slide that was failed stays marked as failed. */
function useSlideEntries() {
  const slides = useSelector(auJsonSel)?.slides;
  const unit = useSelector(courseAUProgressSel);
  return (slides ?? []).map(({ slideTitle }, index) => {
    const guid = unit?.courseStructure.slides[index]?.slideGuid;
    const status = guid ? unit?.progress?.slideStatus?.[guid] : undefined;
    const result = (): SlideEntry['result'] => {
      if (status?.failed) return 'failed';
      if (status?.passed) return 'passed';
      if (status?.completed) return 'completed';
      if (status?.viewed) return 'viewed';
      return undefined;
    };
    return { title: slideTitle, result: result() };
  });
}

export default function MenuLayout() {
  const currentTheme = useTheme();
  const dispatch = useDispatch();
  const { logoPath } = useCoursePresentation();
  const auJson = useSelector(auJsonSel);
  const progress = useSelector(courseAUProgressSel)?.progress?.auProgress;
  const activeTab = useSelector(activeTabSel);
  const slides = useSlideEntries();
  const delivery = useDeliveryStatus();
  const { toolbar: saveText, isWarning } = statusText[delivery];
  const slideRef = useRef<HTMLDivElement>(null);
  const [dockSlot, setDockSlot] = useState<HTMLElement | null>(null);
  const [isDockWanted, setIsDockWanted] = useState(false);
  const [isDockHidden, setIsDockHidden] = useState(false);
  const setWanted = useCallback((wanted: boolean) => {
    setIsDockWanted(wanted);
    // A console that the learner asks for is shown, also when the place was hidden.
    setIsDockHidden(false);
  }, []);

  useCMI5Session();

  useEffect(() => {
    dispatch(setIconColor(currentTheme.button.iconColor));
    dispatch(setDividerColor(currentTheme.input.outlineColor || 'grey'));
  }, [currentTheme, dispatch]);

  useLayoutEffect(() => {
    const slide = slideRef.current;
    if (!slide) return undefined;
    const observer = new ResizeObserver(() => {
      maxSlideWidth$.value = slide.getBoundingClientRect().width;
    });
    observer.observe(slide);
    return () => observer.disconnect();
  }, []);

  const lesson = (
    <IndividualGraderProvider>
      <InFrame place="tools">
        <AutograderButton onSelect={(index) => dispatch(setActiveTab(index))} />
      </InFrame>
      {activeTab === auJson?.slides?.length ? (
        <ExitPage index={activeTab} slides={slides} />
      ) : (
        <RC5Player />
      )}
      <LabWindows />
    </IndividualGraderProvider>
  );

  return (
    <ApiProviders
      token={cmi5Instance.getAuthToken()}
      rangeUrl={config.DEVOPS_API_URL}
      codeRunnerUrl={config.DEVOPS_API_URL}
      cmi5Enabled={true}
    >
      {/* The frame stands around the lab, which mounts the lesson again when it arrives. */}
      <PlayerFrame
        logo={logoPath && <CourseLogo path={logoPath} />}
        lessonTitle={auJson?.auName || 'In this lesson'}
        slides={slides}
        activeIndex={activeTab}
        progress={progress ?? 0}
        onSelect={(index) => dispatch(setActiveTab(index))}
        infoTools={
          <>
            <StudentInfoButton color="inherit" />
            <ThemeSwitch />
            <BuildInfoButton color="inherit" />
          </>
        }
        saveStatus={saveText ? { text: saveText, isWarning } : undefined}
        // A test says so on every slide and on the exit page.
        visitNotice={
          delivery === 'testMode' ? statusText.testMode.exit : undefined
        }
        contentRef={slideRef}
        dock={
          isDockWanted
            ? {
                label: 'Lab',
                isOpen: !isDockHidden,
                onOpenChange: (isOpen) => setIsDockHidden(!isOpen),
                slotRef: setDockSlot,
              }
            : undefined
        }
      >
        <LessonDock slot={dockSlot} setWanted={setWanted}>
          {config.CMI5_SSO_ENABLED ? (
            <TeamScenarioContextProvider isEnabled={true}>
              {lesson}
            </TeamScenarioContextProvider>
          ) : (
            <ScenarioWrapper>{lesson}</ScenarioWrapper>
          )}
        </LessonDock>
      </PlayerFrame>
    </ApiProviders>
  );
}
