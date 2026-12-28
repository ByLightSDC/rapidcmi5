import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useState,
  type ReactNode,
} from 'react';
import { useSelector } from 'react-redux';
import { Box, SxProps } from '@mui/material';
import { Users } from 'lucide-react';
import type { DeployedScenario } from '@rapid-cmi5/range-api-client';
import {
  queryKeyRangeResourceAutoGraders,
  Topic,
} from '@rapid-cmi5/range-data-access';
import {
  AuContextProps,
  ScenarioContent,
  OuterStyle,
} from '@rapid-cmi5/cmi5-build-common';
import {
  LabCard,
  LabFailure,
  LabHead,
  LabLoading,
  LabName,
  LabTabs,
} from '../scenario/lab/LabCard';
import type { LabLoads, ReportLoad } from '../scenario/lab/labLoads';
import { LabMachines } from '../scenario/lab/LabMachines';
import { scenarioState } from '../scenario/lab/labStates';
import ScenarioAccessAlert from '../scenario/ScenarioAccessAlert';
import RangeResources from './list-views/RangeResources';
import {
  iTeamScenarioContext,
  TeamScenarioContext,
} from './TeamScenarioContext';
import { ScenarioResources } from './types';
import TeamVMUpdates from './queries/TeamVMUpdates';
import TeamContainerUpdates from './queries/TeamContainerUpdates';
import TeamConsoleUpdates from './queries/TeamConsoleUpdates';
import {
  isScenarioAccessIssue,
  ScenarioAccessIssue,
} from '../../utils/accessErrors';
import { auJsonSel } from '../../redux/auReducer';

/**
 * Activity displays a Deployed Scenario status, VMs, Containers, and Autograders
 * provides Consoles access
 * A lesson without team sign-on has no team context, and shows the reason instead
 * @returns
 */
function TeamScenarioExercise({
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
  const team = useContext(TeamScenarioContext);

  return (
    <Box
      className="paper-activity"
      sx={{
        backgroundColor: 'background.default',
        ...outerSx,
      }}
      {...outerStyle}
    >
      {team ? (
        <ConnectedTeamScenario content={content} team={team} sx={innerSx} />
      ) : (
        <TeamCard name={content.name} sx={innerSx}>
          <TeamScenarioUnavailable scenarioName={content.name} />
        </TeamCard>
      )}
    </Box>
  );
}

export default TeamScenarioExercise;

function TeamCard({
  name,
  header = <LabName name={name} />,
  sx,
  children,
}: {
  name: string;
  header?: ReactNode;
  sx?: SxProps;
  children: ReactNode;
}) {
  return (
    <LabCard
      Icon={Users}
      overline="Team Exercise"
      header={header}
      sx={sx}
      testId="team-scenario"
    >
      {children}
    </LabCard>
  );
}

/** Tells the learner why the lesson cannot open the exercise. */
function TeamScenarioUnavailable({ scenarioName }: { scenarioName: string }) {
  // The lesson can keep these fields after the block of its individual lab was removed.
  const { rangeosScenarioUUID, rangeosScenarioName } = useSelector(auJsonSel);
  const setUpForIndividualLab = Boolean(
    rangeosScenarioUUID || rangeosScenarioName,
  );
  return (
    <ScenarioAccessAlert
      issue={{
        kind: setUpForIndividualLab ? 'teamWithIndividual' : 'noTeamSignOn',
        scenarioName,
      }}
      testId="team-scenario-access-alert"
    />
  );
}

/** What the search for an exercise found. It is empty while the search goes on. */
interface Search {
  exercise?: ScenarioResources;
  issue?: ScenarioAccessIssue;
  error?: string;
}

function ConnectedTeamScenario({
  content,
  team,
  sx,
}: {
  content: ScenarioContent;
  team: iTeamScenarioContext;
  sx?: SxProps;
}) {
  const [search, setSearch] = useState<Search>({});
  const [attempt, setAttempt] = useState(0);
  const [currentTab, setCurrentTab] = useState(0);
  const [notificationsCounter, setNotificationsCounter] = useState(0);
  const [allLoads, setAllLoads] = useState<Record<string, LabLoads>>({});

  const {
    addListener,
    getConsolesByOwner,
    getInitialized,
    getScenario,
    getUpdates,
    loadScenario,
    registerExercise,
    removeListener,
    autoGraderStatusChangeCounter,
    setUpdate,
    setUpdates,
  } = team;
  const { exercise, issue, error } = search;
  const { uuid, name } = content;
  const scenarioId = exercise?.deployedScenarioId ?? '';
  const rangeId = exercise?.rangeId ?? '';

  useLayoutEffect(() => {
    if (!scenarioId) return;
    return registerExercise(scenarioId, content.cmi5QuizId || content.uuid);
  }, [scenarioId, content.cmi5QuizId, content.uuid, registerExercise]);

  // Before the page is painted, because an exercise can be here from another slide.
  useLayoutEffect(() => {
    let isCurrent = true;
    const show = (found: Search) => {
      if (isCurrent) setSearch(found);
    };
    const find = () => getScenario(uuid, name) ?? undefined;
    const known = find();
    show({ exercise: known });
    if (!known) {
      loadScenario({ uuid, name }).then(
        () => {
          const loaded = find();
          // RangeOS hides scenarios and ranges the student can't see, so "not
          // deployed" and "no access" look the same here.
          show(
            loaded
              ? { exercise: loaded }
              : { issue: { kind: 'notAvailable', scenarioName: name } },
          );
        },
        (reason: unknown) =>
          show(
            isScenarioAccessIssue(reason)
              ? { issue: reason }
              : {
                  error:
                    typeof reason === 'string'
                      ? reason
                      : 'Could not load the exercise.',
                },
          ),
      );
    }
    return () => {
      isCurrent = false;
    };
  }, [attempt, uuid, name, getScenario, loadScenario]);

  const setLoad = useCallback<ReportLoad>(
    (topic, load) =>
      setAllLoads((before) => ({
        ...before,
        [scenarioId]: { ...before[scenarioId], [topic]: load },
      })),
    [scenarioId],
  );

  // Draws the lists again when a live update arrives.
  const notifyEvents = useCallback(
    () => setNotificationsCounter((value) => value + 1),
    [],
  );
  useEffect(() => {
    addListener(scenarioId, notifyEvents);
    return () => {
      removeListener(scenarioId);
    };
  }, [addListener, scenarioId, notifyEvents, removeListener]);

  if (!scenarioId) {
    return (
      <TeamCard name={content.name} sx={sx}>
        {issue && (
          <ScenarioAccessAlert
            issue={issue}
            testId="team-scenario-access-alert"
          />
        )}
        {error && (
          <LabFailure
            testId="team-scenario-error"
            onRetry={() => setAttempt((value) => value + 1)}
          >
            {error}
          </LabFailure>
        )}
        {!issue && !error && (
          <LabLoading isRead>Loading the exercise...</LabLoading>
        )}
      </TeamCard>
    );
  }

  const record: Partial<DeployedScenario> =
    exercise?.updatesByTopic[Topic.Scenario]?.[scenarioId] ?? {};
  // Nothing keeps this state current, so only one that is final is worth showing.
  const state = scenarioState(record);
  const isFinal = state.kind === 'ended' || state.kind === 'broken';
  const hasGraders = getInitialized(scenarioId, Topic.ResourceAutoGrader);
  const graders: { result?: { success?: boolean } }[] = Object.values(
    getUpdates(scenarioId, Topic.ResourceAutoGrader),
  );
  const updates = { rangeId, scenarioId, setLoad, setUpdate, setUpdates };

  return (
    <TeamCard
      name={content.name}
      sx={sx}
      header={
        // Present only once a deployed team scenario was found in the
        // user's ranges, which is the team "ready" signal for tests.
        <LabHead
          name={record.name || content.name}
          state={isFinal ? state : undefined}
          note="State when this page was opened"
          startedAt={record.dateCreated}
          testId="team-scenario-ready"
        />
      }
    >
      <LabTabs
        tab={currentTab}
        onChange={setCurrentTab}
        tasks={
          hasGraders
            ? {
                done: graders.filter(({ result }) => result?.success).length,
                total: graders.length,
              }
            : undefined
        }
      />
      {currentTab === 0 && (
        <LabMachines
          machines={Object.values(getUpdates(scenarioId, Topic.ResourceVM))}
          containers={Object.values(
            getUpdates(scenarioId, Topic.ResourceContainer),
          )}
          consolesOf={(ownerId) => getConsolesByOwner(scenarioId, ownerId)}
          loads={allLoads[scenarioId] ?? {}}
          rangeId={rangeId}
          scenarioId={scenarioId}
        />
      )}
      {currentTab === 1 && (
        <RangeResources
          counter={autoGraderStatusChangeCounter}
          counter2={notificationsCounter}
          getUpdates={getUpdates}
          isLoaded={hasGraders}
          scenarioId={scenarioId}
          queryKey={queryKeyRangeResourceAutoGraders}
          title="Tasks"
        />
      )}
      <TeamConsoleUpdates {...updates} />
      <TeamContainerUpdates {...updates} />
      <TeamVMUpdates {...updates} />
    </TeamCard>
  );
}
