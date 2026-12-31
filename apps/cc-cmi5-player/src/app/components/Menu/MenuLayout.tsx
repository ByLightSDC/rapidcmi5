import {
  ReactNode,
  RefObject,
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
import {
  auJsonSel,
  courseAUProgressSel,
  courseDataSel,
} from '../../redux/auReducer';
import { activeTabSel, setActiveTab } from '../../redux/navigationReducer';
import { cmi5Instance } from '../../session/cmi5';
import ExitSlide from '../ExitSlide';
import {
  FramePlacesContext,
  InFrame,
  type SlideEntry,
  LessonFrame,
  lessonEntries,
  useSlideFocus,
  CourseLogo,
  useReadingSettings,
} from '@rapid-cmi5/ui/reader';
import RC5Player from '../player/RC5Player';
import { IndividualGraderProvider } from '../scenario/IndividualGraders';
import ScenarioWrapper from '../scenario/ScenarioWrapper';
import {
  LabDockContext,
  mainWindow,
  type LabDock,
} from '../scenario/lab/LabDock';
import { LabWindows } from '../scenario/lab/LabWindows';
import { TeamScenarioContextProvider } from '../team-consoles/TeamScenarioContext';
import AutograderButton from './AutograderButton';
import BuildInfoButton from './BuildInfoButton';
import StudentInfoButton from './StudentInfoButton';

const ignoreCovered = () => undefined;

/** Hands the place beside the slide to the lab windows. */
function LessonDock({
  slot,
  setWanted,
  hidden,
  setHidden,
  children,
}: Omit<LabDock, 'setCovered'> & {
  children: ReactNode;
}) {
  const setCovered =
    useContext(FramePlacesContext)?.setCovered ?? ignoreCovered;
  const dock = useMemo(
    () => ({ slot, setWanted, setCovered, hidden, setHidden }),
    [slot, setWanted, setCovered, hidden, setHidden],
  );
  return (
    <LabDockContext.Provider value={dock}>{children}</LabDockContext.Provider>
  );
}

/** The exit page as the main landmark, which takes the focus as a slide does. */
function ExitPage({
  index,
  slides,
  action,
  requestExit,
  onNavigationChange,
}: {
  index: number;
  slides: SlideEntry[];
  action: RefObject<HTMLButtonElement>;
  requestExit: boolean;
  onNavigationChange: (allowed: boolean) => void;
}) {
  const main = useRef<HTMLElement>(null);
  const dispatch = useDispatch();
  const { logoPath } = useCoursePresentation();
  useSlideFocus(index, requestExit ? action : main);
  return (
    <Box
      component="main"
      data-reading-column
      id="main-content"
      ref={main}
      tabIndex={-1}
      sx={{
        height: '100%',
        containerType: 'inline-size',
        '&:focus': { outline: 'none' },
      }}
    >
      <ExitSlide
        slides={slides}
        exitRef={action}
        onNavigationChange={onNavigationChange}
        logo={<CourseLogo path={logoPath} />}
        onSelect={(index) => dispatch(setActiveTab(index))}
      />
    </Box>
  );
}

export default function MenuLayout() {
  const currentTheme = useTheme();
  const reading = useReadingSettings();
  const dispatch = useDispatch();
  const { logoPath, rc5Theme } = useCoursePresentation();
  const auJson = useSelector(auJsonSel);
  const courseTitle = useSelector(courseDataSel)?.courseTitle;

  const activeTab = useSelector(activeTabSel);
  const unit = useSelector(courseAUProgressSel);
  const slides = lessonEntries(auJson?.slides, unit);
  const exitAction = useRef<HTMLButtonElement>(null);
  const [requestExit, setRequestExit] = useState(false);
  useEffect(() => {
    if (activeTab !== slides.length) setRequestExit(false);
  }, [activeTab, slides.length]);
  const [canNavigate, setCanNavigate] = useState(true);
  const delivery = useDeliveryStatus();
  const { toolbar: saveText, isWarning } = statusText[delivery];
  const slideRef = useRef<HTMLDivElement>(null);
  const [dockSlot, setDockSlot] = useState<HTMLElement | null>(null);
  const [isDockWanted, setIsDockWanted] = useState(false);
  const [hiddenWindows, setHiddenWindows] = useState<string[]>([]);

  useCMI5Session();

  useEffect(() => {
    dispatch(setIconColor(currentTheme.button.iconColor));
    dispatch(
      setDividerColor(
        currentTheme.input.outlineColor || currentTheme.palette.divider,
      ),
    );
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
        {canNavigate && (
          <AutograderButton
            onSelect={(index) => dispatch(setActiveTab(index))}
          />
        )}
      </InFrame>
      {activeTab === auJson?.slides?.length ? (
        <ExitPage
          index={activeTab}
          slides={slides}
          action={exitAction}
          requestExit={requestExit}
          onNavigationChange={setCanNavigate}
        />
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
      <LessonFrame
        lesson={auJson}
        rc5Theme={rc5Theme}
        logoPath={logoPath}
        courseTitle={courseTitle}
        reading={reading}
        slides={slides}
        activeIndex={activeTab}
        canNavigate={canNavigate}
        progress={unit?.progress?.auProgress ?? 0}
        onSelect={(index, destination) => {
          if (!canNavigate && index < slides.length) return;
          if (destination === 'exit' && exitAction.current) {
            exitAction.current.focus();
            return;
          }
          setRequestExit(destination === 'exit');
          dispatch(setActiveTab(index));
        }}
        infoTools={
          <>
            <StudentInfoButton />
            <BuildInfoButton />
          </>
        }
        saveStatus={saveText ? { text: saveText, isWarning } : undefined}
        // A test says so on every slide and on the exit page.
        visitNotice={
          delivery === 'testMode' ? statusText.testMode.exit : undefined
        }
        contentRef={slideRef}
        dock={
          isDockWanted || hiddenWindows.length > 0
            ? {
                label: 'Lab',
                isOpen: isDockWanted && !hiddenWindows.includes(mainWindow),
                hasHidden: hiddenWindows.length > 0,
                onOpenChange: (open) =>
                  setHiddenWindows(open ? [] : [mainWindow]),
                slotRef: setDockSlot,
              }
            : undefined
        }
      >
        <LessonDock
          slot={dockSlot}
          setWanted={setIsDockWanted}
          hidden={hiddenWindows}
          setHidden={setHiddenWindows}
        >
          {config.CMI5_SSO_ENABLED ? (
            <TeamScenarioContextProvider isEnabled={true}>
              {lesson}
            </TeamScenarioContextProvider>
          ) : (
            <ScenarioWrapper>{lesson}</ScenarioWrapper>
          )}
        </LessonDock>
      </LessonFrame>
    </ApiProviders>
  );
}
