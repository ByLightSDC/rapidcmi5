import { useContext, useMemo, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import {
  rangeConsoleDataAttemptsSel,
  rangeConsoleDataErrorSel,
  rangeDataAttemptsSel,
  rangeDataErrorSel,
  scenarioAccessIssueSel,
  setRangeConsoleDataAttempts,
  setRangeDataAttempts,
} from '../../redux/auReducer';
import { ScenarioUpdatesContext } from './ScenarioUpdatesContext';
import { ScenarioActivityIdContext } from './console/ConsoleContext';
import ScenarioAccessAlert from './ScenarioAccessAlert';

/* MUI */
import {
  CircularProgress,
  Alert,
  AlertTitle,
  Box,
  Divider,
  IconButton,
  ListItemIcon,
  Stack,
  SxProps,
  Tabs,
  Tooltip,
  Typography,
} from '@mui/material';

/* Icons*/
import AccessTimeIcon from '@mui/icons-material/AccessTime';
import AssignmentIndIcon from '@mui/icons-material/AssignmentInd';
import AutoModeIcon from '@mui/icons-material/AutoMode';
import ReplayIcon from '@mui/icons-material/Replay';
import TerminalIcon from '@mui/icons-material/Terminal';

import {
  confirmDeleteButtonText,
  debugRangeId,
  debugScenarioId,
  deletePrompt,
  deleteTitle,
} from './constants';
import RangeResources from './list-views/RangeResources';
import ScenarioModals from './ScenarioModals';
import TimeClock from './TimeClock';
import { numRetries } from '../../hooks/useCMI5Session';
import { classChangeModalId } from '../CourseModals';
import ScenarioProgress from './ScenarioProgress';
import { useIndividualGraders } from './IndividualGraders';
import {
  scenarioActivityId,
  useScenarioScore,
} from './hooks/useAutoGraderProgress';
import {
  DeployedScenario,
  DeployedScenarioDetailStatusEnum,
} from '@rangeos-nx/frontend/clients/devops-api';
import {
  queryKeyRangeResourceContainers,
  getScenarioStatusIcon,
  Topic,
} from '@rangeos-nx/frontend/clients/hooks';
import {
  AuContextProps,
  OuterStyle,
  ScenarioContent,
} from '@rapid-cmi5/cmi5-build-common';
import {
  ButtonMainUi,
  setModal,
  ButtonMinorUi,
  OverflowTypography,
  TabMainUi,
  maxFormWidths,
  useLessonThemeStyles,
  useCoursePresentation,
} from '@rapid-cmi5/ui';

/**
 * Slide that displays a Deployed Scenario status, VMs, Containers, and provides Consoles access
 * Requires ScenarioWrapper at the top of
 * @returns
 */
function ScenarioConsoles({
  auProps,
  content,
  innerSx,
  outerSx,
  outerStyle,
}: {
  auProps: Partial<AuContextProps>;
  content: ScenarioContent;
  innerSx?: SxProps;
  outerSx?: SxProps;
  outerStyle?: OuterStyle;
}) {
  const dispatch = useDispatch();
  const rangeDataError = useSelector(rangeDataErrorSel);
  const rangeConsoleDataError = useSelector(rangeConsoleDataErrorSel);
  const numRangeDataAttempts = useSelector(rangeDataAttemptsSel);
  const numRangeConsoleDataAttempts = useSelector(rangeConsoleDataAttemptsSel);
  const accessIssue = useSelector(scenarioAccessIssueSel);
  const [currentTab, setCurrentTab] = useState(0);

  const { rangeId, scenarioId } = useContext(ScenarioUpdatesContext);

  //REF debug scnearioId
  // const rangeId = debugRangeId;
  // const scenarioId = debugScenarioId;

  /* Lesson Theme */
  const { rc5Theme } = useCoursePresentation();
  const { outerActivitySxWithConstrainedWidth } = useLessonThemeStyles(
    rc5Theme,
    maxFormWidths.scenarioPlayback,
  );

  /**
   * REF UE debug
   */
  // useEffect(() => {
  //   console.log('scenarioId', scenarioId);
  //   console.log('rangeDataError', rangeDataError);
  //   console.log('numRangeDataAttempts', '' + numRangeDataAttempts + '/5');
  //   console.log('rangeConsoleDataError', rangeConsoleDataError);
  //   console.log(
  //     'numRangeConsoleDataAttempts',
  //     '' + numRangeConsoleDataAttempts + '/5',
  //   );
  // }, [
  //   rangeDataError,
  //   numRangeDataAttempts,
  //   numRangeDataAttempts,
  //   rangeConsoleDataError,
  //   scenarioId,
  // ]);

  const handleChangeTab = (event: React.SyntheticEvent, newValue: number) => {
    setCurrentTab(newValue);
  };

  const {
    finishedTaskUUIDs,
    labProgress,
    autoGraders,
    allCompleted,
    scoringInLesson,
    agsLoaded,
    agsError,
    retryAutoGraders,
  } = useIndividualGraders();
  const activityId = scenarioActivityId(content);
  useScenarioScore(
    !scoringInLesson &&
      Boolean(auProps.isAuthenticated || auProps.isTestMode) &&
      agsLoaded &&
      (allCompleted || autoGraders.length === 0),
    autoGraders.length,
    content,
    auProps.submitScore,
  );

  return (
    <Box
      id="scenario-activity"
      className="paper-activity"
      sx={{
        //REF backgroundColor: 'background.default',
        ...outerSx,
      }}
      {...outerStyle}
    >
      <Box sx={{ ...innerSx }}>
        <Typography color="text.primary" variant="caption">
          Scenario
        </Typography>

        {accessIssue && (
          <ScenarioAccessAlert
            issue={{ ...accessIssue, scenarioName: content?.name }}
          />
        )}

        {!accessIssue &&
          (!rangeDataError || numRangeDataAttempts < numRetries) &&
          (!rangeConsoleDataError ||
            numRangeConsoleDataAttempts < numRetries) &&
          !scenarioId && (
            // A spinner beside the words shows that work is going on; role
            // "status" has a screen reader announce it.
            <Box
              role="status"
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 1.5,
                paddingTop: '6px',
              }}
            >
              <CircularProgress size={16} thickness={5} />
              <Typography color="text.secondary" variant="body2">
                Loading the scenario...
              </Typography>
            </Box>
          )}

        {!accessIssue &&
          rangeDataError &&
          numRangeDataAttempts === numRetries && (
            <Alert
              sx={{ backgroundColor: 'transparent', borderStyle: 'none' }}
              severity="error"
            >
              <AlertTitle>{rangeDataError}</AlertTitle>
              <ButtonMainUi
                startIcon={<ReplayIcon />}
                onClick={() => {
                  dispatch(setRangeDataAttempts(-1));
                }}
              >
                Try Again
              </ButtonMainUi>
              <br />
              <br />
              <ButtonMainUi
                startIcon={<AssignmentIndIcon />}
                onClick={() => {
                  dispatch(
                    setModal({
                      type: classChangeModalId,
                      id: '',
                      name: '',
                    }),
                  );
                }}
              >
                Change ClassRoom
              </ButtonMainUi>
            </Alert>
          )}
        {!accessIssue &&
          !rangeDataError &&
          rangeConsoleDataError &&
          numRangeConsoleDataAttempts === numRetries && (
            <Alert
              sx={{ backgroundColor: 'transparent', borderStyle: 'none' }}
              severity="error"
            >
              <AlertTitle>{rangeConsoleDataError}</AlertTitle>
              <ButtonMinorUi
                onClick={() => {
                  // -1 tells useCMI5Session to reset the attempt count and retry
                  dispatch(setRangeConsoleDataAttempts(-1));
                }}
              >
                Try Again
              </ButtonMinorUi>
            </Alert>
          )}
        {scenarioId && !accessIssue && (
          <>
            <ScenarioStatus
              currentTab={currentTab}
              handleChangeTab={handleChangeTab}
              slideContent={content}
            />
            <Divider sx={{ margin: 1, marginLeft: 0 }} />
            {agsError && (
              <Alert
                sx={{ backgroundColor: 'transparent', borderStyle: 'none' }}
                severity="error"
              >
                <AlertTitle>{agsError}</AlertTitle>
                <ButtonMinorUi
                  startIcon={<ReplayIcon />}
                  onClick={retryAutoGraders}
                >
                  Try Again
                </ButtonMinorUi>
              </Alert>
            )}
            {currentTab === 0 && (
              <ScenarioActivityIdContext.Provider value={activityId}>
                <RangeResources />
                <RangeResources
                  queryKey={queryKeyRangeResourceContainers}
                  title="Containers"
                  topic={Topic.ResourceContainer}
                />
              </ScenarioActivityIdContext.Provider>
            )}
            {currentTab === 1 && autoGraders.length > 0 && (
              <ScenarioProgress
                autoGraders={autoGraders}
                labProgress={labProgress}
                finishedTasks={finishedTaskUUIDs}
              />
            )}
            {currentTab === 1 && agsLoaded && autoGraders.length === 0 && (
              <Alert
                severity="info"
                sx={{
                  backgroundColor: 'transparent',
                  borderStyle: 'none',
                  width: 'auto',
                  height: '48px',
                }}
              >
                No AutoGraders Found
              </Alert>
            )}
          </>
        )}
      </Box>
    </Box>
  );
}

export default ScenarioConsoles;

/**
 * Renders scenario name and status if scenario is not ready
 * @returns
 */
function ScenarioStatus({
  currentTab,
  handleChangeTab,
  slideContent,
}: {
  currentTab: number;
  handleChangeTab: (event: React.SyntheticEvent, newValue: number) => void;
  slideContent: ScenarioContent;
}) {
  const [isClockShowing, setIsClockShowing] = useState(false);

  const { getUpdates, rangeId, scenarioStatusChangeCounter } = useContext(
    ScenarioUpdatesContext,
  );

  const toggleClock = () => {
    setIsClockShowing(!isClockShowing);
  };

  const getScenarioStatusChild = useMemo(() => {
    let scenarioWithStatus: Partial<DeployedScenario | null> = null;

    if (debugRangeId && debugScenarioId) {
      console.log('Debugging');
      scenarioWithStatus = { status: 'Creating', message: 'Creating' };
    } else {
      const scenarios = Object.values(getUpdates(Topic.ResourceScenario));
      scenarioWithStatus = scenarios.length > 0 ? scenarios[0] : null;
    }

    // don't want to display icon when Running
    if (scenarioWithStatus) {
      const rowStatus = getScenarioStatusIcon(
        scenarioWithStatus.status,
        scenarioWithStatus.message,
        true, // show color
        true, // show hover
      );
      return (
        <Stack
          direction="row"
          // Scenario header is present once the scenario is deployed (status
          // known). `data-scenario-status` exposes the lifecycle status; the
          // status icon below (scenario-status-icon) is only shown while NOT
          // Ready, so its ABSENCE is the "ready" signal for tests.
          data-testid="scenario-header"
          data-scenario-status={scenarioWithStatus.status}
          sx={{
            padding: 0,
            position: 'relative',
          }}
        >
          <OverflowTypography
            uuid={scenarioWithStatus.uuid}
            title={scenarioWithStatus?.name || 'Unknown'}
            variant="h5"
            sxProps={{
              fontWeight: 'bold',
              paddingTop: '4px',
            }}
          />
          {scenarioWithStatus.status !==
            DeployedScenarioDetailStatusEnum.Ready && (
            <ListItemIcon
              // Present only while the scenario is provisioning / errored
              // (status !== Ready). Tests wait for this to disappear.
              data-testid="scenario-status-icon"
              sx={{
                padding: 0,
                margin: 0,
                height: '32px',
                minWidth: 0,
              }}
            >
              {rowStatus.icon}
            </ListItemIcon>
          )}
          <Stack
            direction="row"
            sx={{
              display: 'flex',
              alignItems: 'center',
              minWidth: '132px',
            }}
          >
            <IconButton
              aria-label={isClockShowing ? 'Hide Clock' : 'Show Clock'}
              onClick={toggleClock}
            >
              <Tooltip
                arrow
                enterDelay={500}
                enterNextDelay={500}
                title={isClockShowing ? 'Hide Clock' : 'Show Clock'}
                placement="bottom"
              >
                <AccessTimeIcon />
              </Tooltip>
            </IconButton>
            {isClockShowing && (
              <TimeClock startDateStr={scenarioWithStatus?.dateCreated || ''} />
            )}
          </Stack>
          <Box
            sx={{
              height: '30px',
              display: 'flex',
              flexGrow: 1,
              justifyContent: 'flex-end',
              marginLeft: '12px',
            }}
          >
            <Tabs
              orientation="horizontal"
              aria-label="Scenario Tabs"
              sx={{ marginTop: 0 }}
              value={currentTab}
              onChange={handleChangeTab}
              slotProps={{
                indicator: {
                  sx: {
                    height: 4,
                    margin: '12px',
                    marginLeft: '0px',
                    marginBottom: 1,
                  },
                },
              }}
            >
              <TabMainUi
                icon={<TerminalIcon color="inherit" fontSize="small" />}
                iconPosition="start"
                label="Consoles"
                style={{ marginBottom: 0 }}
              />
              <TabMainUi
                icon={<AutoModeIcon color="inherit" fontSize="small" />}
                iconPosition="start"
                label="AutoGraders"
                style={{ marginBottom: 0 }}
              />
            </Tabs>
          </Box>

          <ScenarioModals
            rangeIdSel={rangeId}
            confirmStopButtonText={confirmDeleteButtonText}
            stopScenarioMessage={deleteTitle}
            stopScenarioTitle={deletePrompt}
          />
        </Stack>
      );
    }
    return (
      <Box data-testid="scenario-loading">
        <OverflowTypography
          title="Loading..."
          variant="h5"
          sxProps={
            {
              //fontWeight: 'bold',
            }
          }
        />
      </Box>
    );
  }, [
    scenarioStatusChangeCounter,
    getUpdates,
    isClockShowing,
    currentTab,
    handleChangeTab,
  ]);

  // eslint-disable-next-line react/jsx-no-useless-fragment
  return <>{getScenarioStatusChild}</>;
}
