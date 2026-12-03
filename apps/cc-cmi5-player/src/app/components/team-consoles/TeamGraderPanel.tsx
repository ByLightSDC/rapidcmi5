import { useContext, useEffect, useState } from 'react';
import { Alert, Button, Typography } from '@mui/material';
import { ScenarioContent } from '@rapid-cmi5/cmi5-build-common';
import {
  AutoGraderMetadata,
  DeployedAutoGrader,
  Topic,
} from '@rangeos-nx/frontend/clients/hooks';
import {
  isScenarioAccessIssue,
  ScenarioAccessIssue,
} from '../../utils/accessErrors';
import ScenarioAccessAlert from '../scenario/ScenarioAccessAlert';
import ScenarioProgress from '../scenario/ScenarioProgress';
import { compareAutoGraders } from '../scenario/compareAutoGraders';
import { TeamScenarioContext } from './TeamScenarioContext';
import TeamAutoGraderUpdates from './queries/TeamAutoGraderUpdates';

export default function TeamGraderPanel({
  content,
}: {
  content: ScenarioContent;
}) {
  const {
    liveUpdatesEnabled = true,
    getScenario,
    loadScenario,
    getUpdates,
    getInitialized,
    setUpdate,
    setUpdates,
  } = useContext(TeamScenarioContext);
  const [attempt, setAttempt] = useState(0);
  const [issue, setIssue] = useState<ScenarioAccessIssue | null>(null);
  const [failed, setFailed] = useState(false);
  const [scenario, setScenario] = useState(() =>
    getScenario(content.uuid, content.name),
  );
  useEffect(() => {
    if (scenario) return;
    let active = true;
    setIssue(null);
    setFailed(false);
    async function resolve() {
      try {
        await loadScenario(
          content.uuid,
          content.name,
          content.rc5id || 'missing',
        );
        if (!active) return;
        const found = getScenario(content.uuid, content.name);
        if (found) setScenario(found);
        else setIssue({ kind: 'notAvailable', scenarioName: content.name });
      } catch (error) {
        if (!active) return;
        if (isScenarioAccessIssue(error)) setIssue(error);
        else setFailed(true);
      }
    }
    void resolve();
    return () => {
      active = false;
    };
  }, [attempt, scenario, content, loadScenario, getScenario]);

  const scenarioId = scenario?.deployedScenarioId;
  if (!scenarioId || !scenario) {
    if (issue || failed)
      return (
        <>
          {issue ? (
            <ScenarioAccessAlert issue={issue} />
          ) : (
            <Alert severity="error">Could not load this exercise.</Alert>
          )}
          <Button onClick={() => setAttempt((value) => value + 1)}>
            Try again
          </Button>
        </>
      );
    return <Typography role="status">Loading exercise…</Typography>;
  }
  const rows: DeployedAutoGrader[] = Object.values(
    getUpdates(scenarioId, Topic.ResourceAutoGrader),
  );
  const tasks = rows
    .map(({ uuid, autograder }) => {
      const meta = (autograder.metadata as AutoGraderMetadata | undefined)
        ?.rangeOsUI?.quizQuestion;
      return {
        uuid,
        name: autograder.name || '',
        questionId: meta?.questionId,
        question: meta?.question || '',
      };
    })
    .sort(compareAutoGraders);
  const completed = new Set(
    rows.filter((row) => row.result?.success).map((row) => row.uuid),
  );
  return (
    <>
      {liveUpdatesEnabled && (
        <TeamAutoGraderUpdates
          rangeId={scenario.rangeId}
          scenarioId={scenarioId}
          setUpdate={setUpdate}
          setUpdates={setUpdates}
        />
      )}
      {tasks.length ? (
        <ScenarioProgress
          autoGraders={tasks}
          failedTasks={
            new Set(
              rows
                .filter((row) => row.result?.success === false)
                .map((row) => row.uuid),
            )
          }
          finishedTasks={completed}
          labProgress={Math.round((100 * completed.size) / tasks.length)}
        />
      ) : (
        getInitialized(scenarioId, Topic.ResourceAutoGrader) && (
          <Typography>
            No autograders are configured for this exercise.
          </Typography>
        )
      )}
    </>
  );
}
