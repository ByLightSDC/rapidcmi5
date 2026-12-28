import { useContext, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import {
  auJsonSel,
  isRangeDataRetryPendingSel,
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
import { Alert, AlertTitle, Box, SxProps } from '@mui/material';

/* Icons*/
import AssignmentIndIcon from '@mui/icons-material/AssignmentInd';
import ReplayIcon from '@mui/icons-material/Replay';
import { Cloud } from 'lucide-react';

import RangeResources from './list-views/RangeResources';
import { numRetries } from '../../hooks/useCMI5Session';
import { classChangeModalId } from '../CourseModals';
import ScenarioProgress from './ScenarioProgress';
import { useIndividualGraders } from './IndividualGraders';
import {
  scenarioActivityId,
  useScenarioScore,
} from './hooks/useAutoGraderProgress';
import type { DeployedScenario } from '@rapid-cmi5/range-api-client';
import { Topic } from '@rapid-cmi5/range-data-access';
import {
  LabCard,
  LabFailure,
  LabHead,
  LabLoading,
  LabName,
  LabTabs,
} from './lab/LabCard';
import { scenarioState } from './lab/labStates';
import {
  AuContextProps,
  OuterStyle,
  ScenarioContent,
} from '@rapid-cmi5/cmi5-build-common';
import { ButtonMainUi, setModal } from '@rapid-cmi5/ui';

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
  const isRangeDataRetryPending = useSelector(isRangeDataRetryPendingSel);
  const attempts = useSelector(rangeDataAttemptsSel);
  const lastRetry = isRangeDataRetryPending && attempts === numRetries;
  const numRangeConsoleDataAttempts = useSelector(rangeConsoleDataAttemptsSel);
  const isCredentialRetryPending = numRangeConsoleDataAttempts > 0;
  const loadingMessage = isCredentialRetryPending
    ? `Retrying... ${numRangeConsoleDataAttempts}/${numRetries}`
    : lastRetry
      ? rangeDataError || `Retrying... ${attempts}/${numRetries}`
      : 'Loading the scenario...';
  const accessIssue = useSelector(scenarioAccessIssueSel);
  const [currentTab, setCurrentTab] = useState(0);

  const { scenarioId, getUpdates, isAccessPending, loads, progress } =
    useContext(ScenarioUpdatesContext);

  const isWaiting =
    !accessIssue &&
    (!rangeDataError || isRangeDataRetryPending) &&
    !rangeConsoleDataError &&
    (!scenarioId || isCredentialRetryPending);
  // The player starts a lab only for a lesson that names one in its setup. The
  // setup is loaded before the lesson is drawn, so without it none will come.
  const { rangeosScenarioUUID, rangeosScenarioName, teamSSOEnabled } =
    useSelector(auJsonSel);
  const cannotRun =
    isWaiting &&
    !isRangeDataRetryPending &&
    !isCredentialRetryPending &&
    !rangeosScenarioUUID &&
    !rangeosScenarioName;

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

  const isOpen = Boolean(scenarioId) && !accessIssue;
  const labs: Partial<DeployedScenario>[] = isOpen
    ? Object.values(getUpdates(Topic.ResourceScenario))
    : [];
  const lab = labs[0];
  const labLoad = isOpen ? loads[Topic.ResourceScenario] : undefined;
  // A refused request is expected until the learner is in the team of the lab.
  const failedLoad =
    !lab && !isAccessPending && labLoad?.state === 'failed'
      ? labLoad
      : undefined;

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
      <LabCard
        Icon={Cloud}
        overline="Scenario"
        sx={innerSx}
        header={
          lab ? (
            <LabHead
              name={lab.name || content.name}
              state={scenarioState(lab, progress)}
              startedAt={lab.dateCreated}
              testId="scenario-header"
              dotTestId="scenario-status-icon"
              status={lab.status}
            />
          ) : (
            <LabName name={content.name} />
          )
        }
      >
        {accessIssue && (
          <ScenarioAccessAlert
            issue={{ ...accessIssue, scenarioName: content?.name }}
          />
        )}

        {cannotRun && (
          <ScenarioAccessAlert
            issue={{
              kind: teamSSOEnabled ? 'individualWithTeam' : 'noIndividualLab',
              scenarioName: content.name,
            }}
          />
        )}

        {isWaiting && !cannotRun && (
          <LabLoading isRead>{loadingMessage}</LabLoading>
        )}

        {!accessIssue && rangeDataError && !isRangeDataRetryPending && (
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
          !isCredentialRetryPending && (
            <LabFailure
              onRetry={() => {
                // -1 tells useCMI5Session to reset the attempt count and retry
                dispatch(setRangeConsoleDataAttempts(-1));
              }}
            >
              {rangeConsoleDataError}
            </LabFailure>
          )}
        {isOpen && (
          <>
            {lab && (
              <LabTabs
                tab={currentTab}
                onChange={setCurrentTab}
                tasks={
                  agsLoaded && !agsError
                    ? {
                        done: autoGraders.filter(({ uuid }) =>
                          finishedTaskUUIDs.has(uuid),
                        ).length,
                        total: autoGraders.length,
                      }
                    : undefined
                }
              />
            )}
            {!lab && !failedLoad && (
              <div data-testid="scenario-loading">
                <LabLoading>Loading...</LabLoading>
              </div>
            )}
            {failedLoad && (
              <LabFailure onRetry={failedLoad.retry}>
                Could not load the lab.
              </LabFailure>
            )}
            {agsError && (
              <LabFailure onRetry={retryAutoGraders}>{agsError}</LabFailure>
            )}
            {currentTab === 0 && !failedLoad && (
              <ScenarioActivityIdContext.Provider value={activityId}>
                <RangeResources />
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
      </LabCard>
    </Box>
  );
}

export default ScenarioConsoles;
