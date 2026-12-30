import { useMemo } from 'react';

/* MUI */
import { Alert } from '@mui/material';
import Box from '@mui/material/Box';

import TeamRangeResourceAutoGraderActionActionRow from './TeamRangeResourceAutoGraderActionRow';
import { compareAutoGraders } from '../../scenario/compareAutoGraders';
import AutoGraderProgressDisplay from './AutoGraderProgressDisplay';
import {
  AutoGraderMetadata,
  DeployedAutoGrader,
  Topic,
} from '@rapid-cmi5/range-data-access';
import { ListView, LoadingUi } from '@rapid-cmi5/ui';

function graderOrderFields(row: DeployedAutoGrader) {
  const metadata = row.autograder?.metadata as AutoGraderMetadata | undefined;
  return {
    questionId: metadata?.rangeOsUI?.quizQuestion?.questionId,
    name: row.autograder?.name,
    uuid: row.uuid,
  };
}

/**
 * Displays the autograders of a team exercise
 * @param {number} counter Change Counter
 * @param {number} counter2 Change Counter for Notifications
 * @param {boolean} isLoaded Whether the list of this exercise is here
 * @param {string} scenarioId Deployed scenario
 * @param {string} queryKey Query Key
 * @param {string} title Title
 * @returns
 */
export default function RangeResources({
  counter,
  counter2,
  isLoaded,
  scenarioId,
  queryKey,
  title,
  getUpdates,
}: {
  counter: number;
  counter2: number;
  isLoaded: boolean;
  scenarioId: string;
  queryKey: string;
  title: string;
  getUpdates: (
    deployedScenarioId: string,
    topic?: Topic,
  ) => { [key: string]: DeployedAutoGrader };
}) {
  const rows = useMemo(
    () =>
      Object.values(getUpdates(scenarioId, Topic.ResourceAutoGrader)).sort(
        (a, b) =>
          compareAutoGraders(graderOrderFields(a), graderOrderFields(b)),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [scenarioId, getUpdates, counter, counter2],
  );

  if (rows.length === 0) {
    return (
      <Box sx={{ margin: '12px' }}>
        {isLoaded ? (
          <Alert
            severity="info"
            sx={{
              padding: '12px',
              maxWidth: '480px',
              backgroundColor: 'transparent',
              borderColor: 'transparent',
            }}
          >
            No Autograders found
          </Alert>
        ) : (
          <LoadingUi message="Loading Autograders" />
        )}
      </Box>
    );
  }
  return (
    <div id="app-content" style={{ height: 'auto' }}>
      <Box className={'contentBox'} sx={{ paddingBottom: '0px' }} id={title}>
        <AutoGraderProgressDisplay
          deployedScenarioId={scenarioId}
          counter2={counter2}
        />
        <ListView
          testId={queryKey}
          items={rows}
          renderItem={(itemUpdate: DeployedAutoGrader, rowIndex?: number) => (
            // eslint-disable-next-line react/jsx-no-useless-fragment
            <>
              {itemUpdate && (
                <TeamRangeResourceAutoGraderActionActionRow
                  counter={counter}
                  data={itemUpdate}
                  isTitleDisplay={rowIndex === -1}
                  primaryRowTitle={title}
                  rowIndex={rowIndex}
                  scenarioId={scenarioId}
                />
              )}
            </>
          )}
          shouldShowColumnHeaders={true}
        />
      </Box>
    </div>
  );
}
