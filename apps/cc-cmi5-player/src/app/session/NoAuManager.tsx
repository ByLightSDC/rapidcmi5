import { useEffect, useState } from 'react';

import { useOverrideConfigs } from '../hooks/useOverrideConfig';
import { config, debugLog } from '@rapid-cmi5/ui';

import CourseModals from '../components/CourseModals';
import LabSettingsNotice from '../components/LabSettingsNotice';
import { LaunchScreen } from '../components/LaunchScreen';
import ScenarioConsoleTab from '../components/scenario/ScenarioConsoleTab';
import { useCMI5Session } from '../hooks/useCMI5Session';
import { checkForDevMode } from '../utils/DevMode';
import { useDispatch, useSelector } from 'react-redux';
import { auJsonSel, setIsConfigInitialized } from '../redux/auReducer';
import { useAuContent } from '../hooks/useAuContent';
import { refreshLoggingConfig } from '../debug';
import { authToken, isAuthenticated } from '@rapid-cmi5/keycloak';

enum NoAuManagerState {
  waiting = 'Loading...',
  loadingContent = 'Loading Content...',
  loadingOverrides = 'Loading Config...',
  authenticating = 'Authenticating...',
  authenticatingSSO = 'Authenticating via SSO...',
  loadingScenario = 'Loading Scenario...',
  ready = 'Ready',
  error = 'Error',
}

/**
 * Stand-in AUManager When Console is opened in a 2nd Tab
 * @returns
 */
function NoAuManager() {
  const [noAuManagerState, setNoAuManagerState] = useState(
    NoAuManagerState.waiting,
  );
  const [loadingMessage, setLoadingMessage] = useState('');
  const auJson = useSelector(auJsonSel);
  const token = useSelector(authToken);
  const dispatch = useDispatch();

  const {
    acceptClassScenarios,
    initializeCmi5WithRange,
    initializeSessionCmi5,
    testCmi5,
    isCmi5RangeConnectionComplete,
    isSessionConnected,
    isInitSessionCmi5Complete,
    cmi5ErrorMessage,
  } = useCMI5Session({ ownsScenarios: true });

  const { isOverridesLoaded, loadOverrides, usingDefaults } =
    useOverrideConfigs();
  const { isContentLoaded, contentErrorMessage, loadContent } = useAuContent();

  const auHasScenario =
    auJson.rangeosScenarioUUID || auJson.rangeosScenarioName ? true : false;
  const auHasTeamScenario = auJson.teamSSOEnabled ? true : false;

  /**
   * UE Manages Session State
   */
  useEffect(() => {
    if (noAuManagerState !== NoAuManagerState.ready) {
      debugLog('[NoAU] state', noAuManagerState);
    }

    if (cmi5ErrorMessage) {
      // This window records no slide progress, so it has its own text.
      setLoadingMessage(
        'This console could not be connected. Close this window and open the console again from the lesson.',
      );
      setNoAuManagerState(NoAuManagerState.error);
      return;
    }

    if (noAuManagerState === NoAuManagerState.waiting) {
      loadContent();
      setNoAuManagerState(NoAuManagerState.loadingContent);
      return;
    } else if (noAuManagerState === NoAuManagerState.loadingContent) {
      if (isContentLoaded) {
        debugLog('auHasScenario ' + auHasScenario, auJson.rangeosScenarioName);
        debugLog('auHasTeamScenario ', auJson.teamSSOEnabled);

        if (auHasScenario) {
          config.CMI5_SSO_ENABLED = false;
        } else if (auHasTeamScenario) {
          config.CMI5_SSO_ENABLED = true;
        } else {
          config.CMI5_SSO_ENABLED = false;
        }
        //flag config file is finalized with all env variables needed
        if (!config.CMI5_SSO_ENABLED) {
          debugLog('[AU] basic auth configured', 'auth');
        } else {
          debugLog('[AU] waiting for SSO token', 'auth');
        }

        if (checkForDevMode()) {
          debugLog('[NoAU] test mode');
          testCmi5(true);
        } else {
          initializeSessionCmi5();
        }
        setNoAuManagerState(NoAuManagerState.authenticating);
      }
      if (contentErrorMessage) {
        setLoadingMessage(
          'The console could not open the lesson files. Close this window and open the console again from the lesson.',
        );
        setNoAuManagerState(NoAuManagerState.error);
      }
      return;
    } else if (noAuManagerState === NoAuManagerState.authenticating) {
      if (checkForDevMode() || isInitSessionCmi5Complete) {
        loadOverrides('./cfg.json');
        setNoAuManagerState(NoAuManagerState.loadingOverrides);
      }
      return;
    } else if (noAuManagerState === NoAuManagerState.loadingOverrides) {
      if (isOverridesLoaded) {
        // Refresh logging configuration after overrides are applied
        refreshLoggingConfig();
        //this kicks off SSO token retrieval if needed, but also signals to the rest of the app that config is finalized and content can be rendered
        dispatch(setIsConfigInitialized(true));
        if (config.CMI5_SSO_ENABLED) {
          setNoAuManagerState(NoAuManagerState.authenticatingSSO);
        } else {
          setNoAuManagerState(NoAuManagerState.loadingScenario);
        }
      }
      return;
    } else if (noAuManagerState === NoAuManagerState.authenticatingSSO) {
      if (token) {
        debugLog('token set, continue to scenario');
        setNoAuManagerState(NoAuManagerState.loadingScenario);
      }
    } else if (noAuManagerState === NoAuManagerState.loadingScenario) {
      if (checkForDevMode() || isCmi5RangeConnectionComplete) {
        debugLog('[NoAU] CMI5 connection complete');
        setNoAuManagerState(NoAuManagerState.ready);
      } else {
        // we may need to check more than once
        initializeCmi5WithRange(false, auHasScenario);
      }
      return;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isAuthenticated,
    isContentLoaded,
    isOverridesLoaded,
    isCmi5RangeConnectionComplete,
    contentErrorMessage,
    auJson,
    isInitSessionCmi5Complete,
    cmi5ErrorMessage,
    noAuManagerState,
    token,
  ]);

  return (
    <>
      {noAuManagerState !== NoAuManagerState.ready && (
        <LaunchScreen
          consoleTab
          connected={isSessionConnected}
          error={
            noAuManagerState === NoAuManagerState.error
              ? loadingMessage
              : undefined
          }
        />
      )}
      {usingDefaults && noAuManagerState === NoAuManagerState.ready && (
        <LabSettingsNotice consoleTab />
      )}
      <CourseModals onClassScenarios={acceptClassScenarios} />
      {noAuManagerState === NoAuManagerState.ready && <ScenarioConsoleTab />}
    </>
  );
}

export default NoAuManager;
