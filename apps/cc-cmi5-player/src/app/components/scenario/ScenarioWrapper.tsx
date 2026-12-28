/* eslint-disable react/jsx-no-useless-fragment */
import { httpStatus } from '../../utils/httpStatus';
import { useState } from 'react';
import { useSelector } from 'react-redux';
import { sendScenarioEventVerb } from '../../utils/LmsStatementManager';
import { rangeConsoleDataSel, rangeDataSel } from '../../redux/auReducer';

// Console

import { ScenarioUpdatesContextProvider } from './ScenarioUpdatesContext';

import { routeDelim } from './ScenarioConsoleTab';
import { logger } from '../../debug';
import { ConsoleProvider } from './console/ConsoleContext';
import ScenarioAccessCheck from './ScenarioAccessCheck';

/**
 * Wraps course to persist Scenario Console State across slides
 * @returns
 */
function ScenarioWrapper({ children }: { children: any }) {
  const rangeData = useSelector(rangeDataSel);
  const { credentials } = useSelector(rangeConsoleDataSel);
  const [accessRevision, setAccessRevision] = useState(0);
  // Holds the lab whose access is settled, because the next one starts anew.
  const [settledId, setSettledId] = useState<string>();
  const rangeId = rangeData?.rangeId;
  const scenarioId = rangeData?.deployedScenarios?.[0];
  // Older deployments return a single account without a scenario UUID.
  const account =
    credentials?.find((entry) => entry.scenarioUUID === scenarioId) ??
    credentials?.[0];

  return (
    <>
      {rangeId && scenarioId ? (
        <ConsoleProvider
          isRouteRelative={true}
          routeDelim={routeDelim}
          key={scenarioId}
          guacUser={account?.username}
          guacPassword={account?.password}
          rangeId={rangeId}
          scenarioId={scenarioId}
          onScenarioEvent={async (
            eventType,
            scenarioIdParam,
            metadata,
            activityId,
          ) => {
            // Send LRS statement
            if (scenarioIdParam) {
              sendScenarioEventVerb(
                scenarioIdParam,
                eventType,
                metadata,
                activityId,
              ).catch((error) => {
                logger.warn(
                  'Failed to send scenario event',
                  { status: httpStatus(error) },
                  'lms',
                );
              });
            }
          }}
        >
          <ScenarioAccessCheck
            onAccessRestored={() => setAccessRevision((value) => value + 1)}
            onAccessSettled={() => setSettledId(scenarioId)}
            rangeId={rangeId}
            scenarioId={scenarioId}
          />
          <ScenarioUpdatesContextProvider
            key={scenarioId}
            accessRevision={accessRevision}
            filterScenarios={scenarioId}
            isAccessPending={settledId !== scenarioId}
            rangeIdSel={rangeId}
            scenarioIdSel={scenarioId}
          >
            {children}
          </ScenarioUpdatesContextProvider>
        </ConsoleProvider>
      ) : (
        children
      )}
    </>
  );
}

export default ScenarioWrapper;
