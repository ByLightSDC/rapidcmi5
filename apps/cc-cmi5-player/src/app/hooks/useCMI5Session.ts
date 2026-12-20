import { normalizeRangeData } from '../utils/rangeData';
import { httpStatus } from '../utils/httpStatus';
import { useDispatch, useSelector } from 'react-redux';
import axios, { AxiosError } from 'axios';
import Cmi5 from '@xapi/cmi5';
import { debugLog } from '../debug';

import { sendRangeosAuthVerb } from '../utils/LmsStatementManager';
import {
  auSessionInitializedSel,
  classIdSel,
  rangeConsoleDataAttemptsSel,
  rangeDataAttemptsSel,
  rangeDataSel,
  setClassId,
  setIsRangeDataRetryPending,
  setIsSessionInitialized,
  setRangeConsoleData,
  setRangeConsoleDataAttempts,
  setRangeConsoleDataError,
  setRangeData,
  setRangeDataAttempts,
  setRangeDataError,
  setScenarioAccessIssue,
} from '../redux/auReducer';
import { rangeDataType } from '../types/AuState';
import { classifyAccessError } from '../utils/accessErrors';

import {
  InitScenarioResponse,
  ScenarioConsolesResponse,
} from '../types/SlideState';
import { config, useToaster } from '@rapid-cmi5/ui';
import { cmi5Instance } from '../session/cmi5';
import { storeClassId } from '../session/classRegistration';
import { useCallback, useEffect, useRef, useState } from 'react';
import { setModal } from '@rapid-cmi5/ui';
import { classPromptModalId } from '../components/CourseModals';
import { checkForDevMode } from '../utils/DevMode';
import { setAuthToken } from '@rapid-cmi5/keycloak';
import { queryHooksConfig } from '@rangeos-nx/frontend/clients/hooks';

type sessionState = {
  authToken: string;
  initializedDate: Date;
  fetchUrl: string;
};

export const numRetries = 5;
export const retryDelay = 20000;
// A deployment request that never settles would otherwise block the unit.
const scenarioRequestTimeoutMs = 120_000;
const featureFlagSkipClassPromptIfCached = true;

/**
 * CMI5 Plugin Instance
 * Initialized CMI5
 * @returns
 */
export const useCMI5Session = ({ ownsScenarios = false } = {}) => {
  const dispatch = useDispatch();
  const classId = useSelector(classIdSel);
  const displayToaster = useToaster();
  const rangeData = useSelector(rangeDataSel);
  const savedRangeDataAttempts = useSelector(rangeDataAttemptsSel);
  const savedRangeConsoleDataAttempts = useSelector(
    rangeConsoleDataAttemptsSel,
  );
  const credentialRequest = useRef(0);
  const credentialTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const cancelCredentials = useCallback(() => {
    credentialRequest.current += 1;
    clearTimeout(credentialTimer.current);
  }, []);

  const scenarioRequest = useRef(0);
  const hasStartedRange = useRef(false);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const cancelScenarios = useCallback(() => {
    scenarioRequest.current += 1;
    clearTimeout(retryTimer.current);
    retryTimer.current = undefined;
    cancelCredentials();
    dispatch(setRangeConsoleDataAttempts(0));
  }, [cancelCredentials, dispatch]);

  useEffect(() => {
    if (!ownsScenarios) return;
    return () => {
      cancelScenarios();
      dispatch(setIsRangeDataRetryPending(false));
    };
  }, [cancelScenarios, dispatch, ownsScenarios]);

  const rangeDataAttempts = useRef<number>(0);

  const [isTestMode, setIsTestMode] = useState(checkForDevMode());
  const [cmi5ErrorMessage, setCMI5ErrorMessage] = useState('');
  const [isInitSessionCmi5Complete, setIsInitSessionCmi5Complete] =
    useState(false);
  const isCmi5RangeConnectionComplete = useSelector(auSessionInitializedSel);
  const [isAuthAccepted, setIsAuthAccepted] = useState(false);
  // Sign-on mounts the manager again after the session is connected. Only the store
  // still knows about that connection, and this mount repeats just the first step.
  const isSessionConnected =
    isInitSessionCmi5Complete &&
    (isAuthAccepted || isCmi5RangeConnectionComplete);

  /**
   * Fetches Guacamole console credentials from the DevOps API for a deployed scenario.
   *
   * Skips early if no scenarios are deployed. On success, dispatches credentials to Redux.
   * If the response is empty or missing a password, retries up to {@link numRetries} times
   * with a {@link retryDelay}ms delay between attempts. Both network errors and empty
   * responses share the same retry/error-dispatch logic.
   *
   * @param cmi5Instance - The active CMI5 instance, used for registration ID and auth token.
   * @param rangeData - Current range data; provides the deployed scenarios list.
   * @param retry - The scheduled retry number, or zero for the initial request.
   */
  const getConsoleCredentials = useCallback(
    async (cmi5Instance: Cmi5, rangeData: rangeDataType, retry = 0) => {
      cancelCredentials();
      const request = credentialRequest.current;
      if (retry === 0) {
        dispatch(setRangeConsoleDataError(''));
        dispatch(setRangeConsoleDataAttempts(0));
      }
      if (!rangeData.deployedScenarios?.length) {
        return;
      }

      const retryOrFail = (message: string) => {
        if (retry === numRetries) {
          dispatch(setRangeConsoleDataAttempts(0));
          dispatch(
            setRangeConsoleDataError(`${message}. Maximum attempts reached.`),
          );
          return;
        }
        const nextRetry = retry + 1;
        credentialTimer.current = setTimeout(
          () => getConsoleCredentials(cmi5Instance, rangeData, nextRetry),
          retryDelay,
        );
        // The retry stays pending through the delay and the request itself.
        dispatch(setRangeConsoleDataAttempts(nextRetry));
      };

      try {
        const response = await axios.get<ScenarioConsolesResponse>(
          `${config.DEVOPS_API_URL}${config.DEVOPS_API_CMI_VERSION}/registration/${
            cmi5Instance.getLaunchParameters().registration
          }/consoles`,
          {
            headers: { Authorization: `Basic ${cmi5Instance.getAuthToken()}` },
          },
        );
        if (request !== credentialRequest.current) return;
        debugLog('Console request', response);
        const credentials = Array.isArray(response.data)
          ? response.data.filter(
              (entry) => typeof entry?.password === 'string' && entry.password,
            )
          : [];
        // Older deployments omit the scenario UUID from every account.
        const hasAccount =
          credentials.length > 0 &&
          (response.data.every((entry) => !entry?.scenarioUUID) ||
            credentials.some(
              (entry) => entry.scenarioUUID === rangeData.deployedScenarios[0],
            ));
        if (!hasAccount) {
          retryOrFail('Error getting guacamole credentials (data not found)');
        } else {
          dispatch(setRangeConsoleData({ credentials }));
          dispatch(setRangeConsoleDataAttempts(0));
        }
      } catch (error) {
        if (request !== credentialRequest.current) return;
        const accessKind = classifyAccessError(error);
        if (accessKind) {
          debugLog('Console credentials denied', { status: httpStatus(error) });
          dispatch(setScenarioAccessIssue({ kind: accessKind }));
          dispatch(setRangeConsoleDataAttempts(0));
          return;
        }

        retryOrFail('Error getting guacamole credentials');
      }
    },
    [cancelCredentials, dispatch],
  );

  /**
   * Sends the RangeOS auth xAPI statement to the LRS.
   *
   * Posts a hashed authentication token as an xAPI statement, which allows the DevOps API
   * to verify that a request for a given AU ID originates from a trusted RangeOS LRS.
   * This must succeed before any scenario or console initialization can proceed.
   *
   * @throws Re-throws any error from {@link sendRangeosAuthVerb} so the caller can handle it.
   * @returns `true` on success.
   */
  const postAuAuth = async () => {
    try {
      await sendRangeosAuthVerb();
      return true;
    } catch (error) {
      debugLog('Error sending hash token statement', {
        status: httpStatus(error),
      });
      throw error;
    }
  };

  /**
   * Establishes the CMI5 session with the LRS.
   *
   * Handles the full CMI5 handshake, including page-refresh resumption via sessionStorage:
   * 1. Short-circuits to test mode if `fetch === 'test'`.
   * 2. Looks up an existing session in sessionStorage keyed by `registration + activityId`.
   *    If the stored `fetchUrl` doesn't match the current launch params, the cache is discarded.
   * 3. Attempts `cmi5Instance.initialize(cachedSession)`. If that fails, falls back to a
   *    fresh `cmi5Instance.initialize()`. A failure on both is fatal — sets `cmi5ErrorMessage`
   *    and returns early.
   * 4. Sends the `Initialized` xAPI verb to the LRS (non-fatal if this fails).
   * 5. Stores the auth token (unless SSO is enabled) and persists session data to sessionStorage
   *    so subsequent page loads can skip the fetch step. The launch continues if the storage
   *    cannot be read or written.
   * 6. Sets `isInitSessionCmi5Complete` to `true` to signal downstream state machines.
   */
  const initializeSessionCmi5 = async () => {
    setIsInitSessionCmi5Complete(false);
    const launchParams = cmi5Instance.getLaunchParameters();
    console.log('🚀 CMI5 Player Launch Parameters:', {
      fetch: launchParams.fetch,
      registration: launchParams.registration,
      activityId: launchParams.activityId,
      actor: launchParams.actor,
      endpoint: launchParams.endpoint,
    });

    if (cmi5Instance.getLaunchParameters().fetch === 'test') {
      debugLog('Cmi5 is in test mode');
      setIsTestMode(true);
      setIsInitSessionCmi5Complete(true);
      return;
    }

    // Get the session storage ID - CRITICAL FIX: Include activityId to make it unique per AU
    const sessionStorageId = `cmi5-initialize-${
      cmi5Instance.getLaunchParameters().registration
    }-${cmi5Instance.getLaunchParameters().activityId.split('/').pop()}`;
    // If AU has been initialized before, we can use the session storage data
    let cmi5InitSession: sessionState | undefined = undefined;
    try {
      const cmi5InitSessionString = sessionStorage.getItem(sessionStorageId);

      // ENHANCED LOGGING: Track session initialization for debugging
      console.log('🔍 CMI5 Session Initialization Debug:', {
        registration: launchParams.registration,
        activityId: launchParams.activityId,
        sessionStorageId,
        hasExistingSession: !!cmi5InitSessionString,
        sessionStorageKeys: Object.keys(sessionStorage).filter((key) =>
          key.startsWith('cmi5-'),
        ),
        auId: launchParams.activityId.split('/').pop(),
      });

      debugLog('Existing session id', sessionStorageId);
      debugLog('Existing session string', cmi5InitSessionString);

      if (cmi5InitSessionString !== null) {
        const cmi5InitSessionObj = JSON.parse(
          cmi5InitSessionString,
        ) as sessionState;

        const initializedDate = new Date(cmi5InitSessionObj.initializedDate);

        if (
          cmi5InitSessionObj.fetchUrl === launchParams.fetch &&
          !Number.isNaN(initializedDate.getTime())
        ) {
          cmi5InitSession = {
            authToken: cmi5InitSessionObj.authToken,
            initializedDate,
            fetchUrl: launchParams.fetch,
          };
        }
      } else {
        console.log('🆕 No existing session found, will create new session');
      }
    } catch {
      // The launch continues without the stored session. A parse error is not logged,
      // because its text can contain a part of the token.
      console.warn('Could not read the stored CMI5 session');
    }

    const pageInitializedDate = cmi5Instance.getInitializedDate();
    if (!cmi5InitSession && pageInitializedDate) {
      // Sign-on mounted the player again. The library still has the session of this page,
      // and the LMS gives the token for a new one only once.
      cmi5InitSession = {
        authToken: cmi5Instance.getAuthToken(),
        initializedDate: pageInitializedDate,
        fetchUrl: launchParams.fetch,
      };
    }

    // Try to initialize the CMI5 session with the session storage data, it might not be valid
    let initializeData:
      | Awaited<ReturnType<typeof cmi5Instance.initialize>>
      | undefined = undefined;

    console.log('🎯 Attempting CMI5 initialization:', {
      hasExistingSession: !!cmi5InitSession,
      currentActivityId: launchParams.activityId,
      registration: launchParams.registration,
    });

    try {
      if (Cmi5.isCmiAvailable) {
        console.log(
          '🔄 Calling cmi5Instance.initialize with existing session data...',
        );
        initializeData = await cmi5Instance.initialize(cmi5InitSession);
        console.log(
          '✅ CMI5 initialization with existing session succeeded:',
          initializeData,
        );
      } else {
        debugLog(
          'Cmi5 Data is not available, assuming testing, no progress will be saved',
        );
        setIsTestMode(true);
      }
    } catch (error) {
      console.warn('Could not resume CMI5 session', {
        status: httpStatus(error),
      });
      try {
        if (Cmi5.isCmiAvailable) {
          console.log(
            '🔄 Fallback: Calling cmi5Instance.initialize() without session data...',
          );
          initializeData = await cmi5Instance.initialize();
          console.log(
            '✅ CMI5 fallback initialization succeeded:',
            initializeData,
          );
        } else {
          debugLog(
            'Cmi5 Data is not available, assuming testing, no progress will be saved',
          );
          setIsTestMode(true);
        }
      } catch (error) {
        console.error('Could not initialize CMI5 session', {
          status: httpStatus(error),
        });
        const errorMsg = 'Error initializing CMI5 with new session';
        setCMI5ErrorMessage(errorMsg);
        return;
      }
    }

    debugLog('Successful CMI5 Session initialization', initializeData);
    setCMI5ErrorMessage('');

    // CRITICAL LOGGING: Track xAPI instance status
    console.log('🔍 xAPI Instance Status After Initialization:', {
      xapiExists: !!cmi5Instance.xapi,
      xapiNull: cmi5Instance.xapi === null,
      xapiUndefined: cmi5Instance.xapi === undefined,
      registration: cmi5Instance.getLaunchParameters().registration,
      activityId: cmi5Instance.getLaunchParameters().activityId,
    });

    // REF - this is where we were calling sendInitializedVer(), however the cmi5 library already does that.
    // So it was removed from here. If for some reason we stop using the library, we can place it back here. -MB
    const authToken = cmi5Instance.getAuthToken();
    if (!config.CMI5_SSO_ENABLED) {
      storeAuthToken(authToken);
    }
    const initializedDate = cmi5Instance.getInitializedDate();
    // Store this in session storage since fetch can only be done once and we need the token on page refresh
    const sessionData = {
      authToken,
      initializedDate: initializedDate.getTime(),
      activityId: cmi5Instance.getLaunchParameters().activityId, // Store the activity ID for comparison
      fetchUrl: launchParams.fetch,
    };
    console.log('💾 Storing CMI5 session data:', {
      sessionStorageId,
      authToken: authToken ? `${authToken.substring(0, 20)}...` : 'null',
      initializedDate: initializedDate.toISOString(),
      activityId: sessionData.activityId,
    });
    try {
      sessionStorage.setItem(sessionStorageId, JSON.stringify(sessionData));
    } catch {
      // The session is connected. Only a page refresh needs the stored copy.
      console.warn('Could not store the CMI5 session');
    }

    setIsInitSessionCmi5Complete(true);
  };

  /**
   * Stores auth token so API & Graph queries can use it
   * @param authToken
   */
  const storeAuthToken = (authToken: string) => {
    console.log('[useCmi5Session] storeAuthToken');
    //store in auth slice for shared components
    dispatch(setAuthToken(`Basic ${authToken}`));
    //store in hooks so it can used for API calls
    queryHooksConfig.headers.Authorization = `Basic ${authToken}`;
  };

  /**
   * Requests scenario deployment from the DevOps API.
   *
   * POSTs to `/scenarios` with the current `classId` to trigger a RangeOS scenario deployment
   * for this registration. Retries up to {@link numRetries} times with a {@link retryDelay}ms
   * delay if the response contains no deployed scenarios. A response without a range id or a
   * deployed scenario list is handled as a failed request.
   *
   * On success, dispatches the assigned `classId` to Redux, clears any existing errors,
   * and shows a success toast. Caching the class for later launches is optional.
   * On failure: dispatches the error message to Redux and retries if attempts remain.
   * Each call records whether a retry is pending, which tells the slide if the error is final.
   * The scenario slide shows that message. `cmi5ErrorMessage` is only for session failures,
   * because it stops the whole unit.
   */
  const initializeScenarios = useCallback(
    async (
      requestedClassId = classId,
      classResponse?: Partial<InitScenarioResponse>,
    ): Promise<void> => {
      if (!ownsScenarios) return;
      cancelScenarios();
      const request = scenarioRequest.current;
      const scheduleRetry = () => {
        rangeDataAttempts.current += 1;
        retryTimer.current = setTimeout(
          () => initializeScenarios(requestedClassId),
          retryDelay,
        );
        dispatch(setRangeDataAttempts(rangeDataAttempts.current));
      };
      dispatch(setScenarioAccessIssue(undefined));
      try {
        let body = classResponse;
        if (body === undefined) {
          const response =
            await axios.post<Partial<InitScenarioResponse> | null>(
              `${config.DEVOPS_API_URL}${config.DEVOPS_API_CMI_VERSION}/scenarios`,
              { classId: requestedClassId || undefined },
              {
                headers: {
                  Authorization: `Basic ${cmi5Instance.getAuthToken()}`,
                },
                timeout: scenarioRequestTimeoutMs,
              },
            );
          body = response.data ?? {};
        }

        if (request !== scenarioRequest.current) return;
        const data = normalizeRangeData(body);
        if (data.scheduledScenarios.length > 0) {
          if (rangeDataAttempts.current < numRetries) {
            dispatch(setRangeDataError(''));
            scheduleRetry();
          } else {
            const errorMessage =
              'Scenario still scheduled. Maximum attempts reached.';
            dispatch(setRangeDataError(errorMessage));
          }
        } else if (
          Array.isArray(body.deployedScenarios) &&
          body.deployedScenarios.length === 0
        ) {
          let errorMessage = `No deployed or scheduled scenarios found`;
          if (requestedClassId) {
            errorMessage = `No deployed scenarios found for Class Id ${requestedClassId}`;
          }

          if (rangeDataAttempts.current < numRetries) {
            scheduleRetry();
            errorMessage =
              errorMessage +
              '. Retrying...' +
              rangeDataAttempts.current +
              '/' +
              numRetries;
          } else {
            errorMessage = errorMessage + '. Maximum attempts reached.';
          }

          dispatch(setRangeDataError(errorMessage));
        } else if (!data.rangeId || !data.deployedScenarios[0]) {
          // The slide needs both values to show a scenario. Without them the
          // request is handled as a failed one by the catch block below.
          throw new AxiosError(
            'The scenario response has no range data',
            AxiosError.ERR_BAD_RESPONSE,
          );
        } else if (classResponse === undefined) {
          const assignedClassId =
            (typeof body.classId === 'string' && body.classId) ||
            requestedClassId ||
            '';
          storeClassId(assignedClassId);
          dispatch(setClassId(assignedClassId));
          dispatch(setRangeDataError(''));
          displayToaster({
            message: `Scenario Initialized! (classId: ${assignedClassId})`,
            severity: 'success',
          });
        }

        dispatch(setRangeData(data));
      } catch (error) {
        if (request !== scenarioRequest.current) return;
        // A denial won't change on retry. Show the access warning on the scenario
        // slide and leave cmi5ErrorMessage alone so the rest of the lesson stays usable.
        const accessKind = classifyAccessError(error);
        if (accessKind) {
          debugLog('Scenario initialization denied', {
            status: httpStatus(error),
          });
          dispatch(setScenarioAccessIssue({ kind: accessKind }));
          dispatch(setRangeDataError(''));
          return;
        }

        let errorMessage = 'Error initializing scenarios';
        if (error instanceof AxiosError) {
          console.warn('Error initializing scenarios', {
            status: httpStatus(error),
          });
          if (error.response?.data?.message) {
            errorMessage = error.response.data.message;
          }

          if (rangeDataAttempts.current < numRetries) {
            scheduleRetry();
            errorMessage =
              'Error initializing scenarios Retrying... ' +
              rangeDataAttempts.current +
              '/' +
              numRetries;
          } else {
            errorMessage = 'Maximum attempts reached. ' + errorMessage;
          }
        }

        dispatch(setRangeDataError(errorMessage));
      } finally {
        if (request === scenarioRequest.current) {
          dispatch(
            setIsRangeDataRetryPending(retryTimer.current !== undefined),
          );
        }
      }
    },
    [cancelScenarios, classId, dispatch, displayToaster, ownsScenarios],
  );

  const acceptClassScenarios = (
    data: Partial<InitScenarioResponse>,
    assignedClassId: string,
  ) => {
    if (!ownsScenarios) return;
    rangeDataAttempts.current = 0;
    dispatch(setRangeDataAttempts(0));
    dispatch(setRangeDataError(''));
    dispatch(setRangeConsoleDataError(''));
    dispatch(setRangeConsoleData({ credentials: [] }));
    dispatch(setRangeData(normalizeRangeData({})));
    initializeScenarios(assignedClassId, data);
  };

  const startScenarios = useCallback(async () => {
    const pending = initializeScenarios();
    const request = scenarioRequest.current;
    await pending;
    if (request === scenarioRequest.current) {
      dispatch(setIsSessionInitialized(true));
    }
  }, [dispatch, initializeScenarios]);

  /**
   * Connects the authenticated CMI5 session to RangeOS.
   *
   * Called after `initializeSessionCmi5` completes. Orchestrates the RangeOS side of setup:
   * 1. Calls `postAuAuth` to register the hashed token with the LRS, enabling the Range Engine
   *    to trust subsequent requests from this AU.
   * 2. Resets scenario and console retry counters.
   * 3. If the AU has a scenario:
   *    - If `shouldPromptClassId` is true and no classId is cached, opens the class prompt modal.
   *    - Otherwise calls `initializeScenarios` directly and marks the session initialized.
   * 4. If the AU has no scenario, marks the session initialized immediately.
   *
   * On error, sets `cmi5ErrorMessage` and leaves the session uninitialized. The learner is told
   * that progress is not recorded and that the unit has to be launched again from the LMS.
   * Only the first call of a page load connects. Later calls do nothing.
   *
   * @param shouldPromptClassId - Whether this AU requires a class ID before initializing scenarios.
   * @param auHasScenario - Whether this AU has an associated RangeOS scenario.
   */
  const initializeCmi5WithRange = async (
    shouldPromptClassId: boolean,
    auHasScenario: boolean,
  ) => {
    // Slide changes and the error itself run the manager effect again. Each page load
    // gets one attempt, so a later success cannot continue the startup behind an error.
    if (!ownsScenarios || hasStartedRange.current) return;
    hasStartedRange.current = true;
    cancelScenarios();
    const request = scenarioRequest.current;
    dispatch(setIsRangeDataRetryPending(false));
    debugLog('initialize CMI5 session', shouldPromptClassId);
    try {
      await postAuAuth();
      setIsAuthAccepted(true);
      if (request !== scenarioRequest.current) return;
      debugLog('has scenario', auHasScenario);
      rangeDataAttempts.current = 0;
      dispatch(setRangeDataAttempts(rangeDataAttempts.current));
      if (auHasScenario) {
        if (shouldPromptClassId) {
          debugLog('should prompt classId', classId);
          // If registration was new, class id would be empty here
          // If we don't want to annoy the user with repetitive prompts, we can skip
          if (featureFlagSkipClassPromptIfCached && classId) {
            debugLog('continue with cached class id');
            await startScenarios();
          } else {
            debugLog('prompt class id');
            dispatch(setModal({ type: classPromptModalId, id: '', name: '' }));
          }
        } else {
          debugLog('do not prompt class id');
          await startScenarios();
        }
      } else {
        debugLog('no scenario, class id skipped');
        dispatch(setIsSessionInitialized(true));
      }
    } catch (error) {
      console.error('Could not connect the CMI5 session', {
        status: httpStatus(error),
      });
      setCMI5ErrorMessage(
        'Your session could not be connected, so your progress will not be recorded. Close this unit and launch it again from the LMS.',
      );
    }
  };

  const testCmi5 = async (isTest: boolean) => {
    setIsTestMode(isTest);
  };

  useEffect(() => {
    if (!ownsScenarios || savedRangeDataAttempts !== -1) return;
    rangeDataAttempts.current = 0;
    dispatch(setRangeDataAttempts(0));
    dispatch(setIsRangeDataRetryPending(true));
    startScenarios();
  }, [ownsScenarios, savedRangeDataAttempts, dispatch, startScenarios]);

  /**
   *
   */
  useEffect(() => {
    if (!ownsScenarios || isTestMode) {
      return;
    }
    if (rangeData) {
      debugLog('UE rangeData loaded, get console creds', rangeData);
      getConsoleCredentials(cmi5Instance, rangeData);
    }
  }, [ownsScenarios, isTestMode, rangeData, getConsoleCredentials]);

  /**
   *
   */
  useEffect(() => {
    if (!ownsScenarios || isTestMode) {
      return;
    }
    if (savedRangeConsoleDataAttempts === -1 && rangeData) {
      debugLog('UE retry get console creds ');
      getConsoleCredentials(cmi5Instance, rangeData);
    }
  }, [
    ownsScenarios,
    savedRangeConsoleDataAttempts,
    getConsoleCredentials,
    rangeData,
    isTestMode,
  ]);

  return {
    acceptClassScenarios,
    initializeCmi5WithRange,
    initializeSessionCmi5,
    initializeScenarios,
    isAuthenticated: cmi5Instance?.isAuthenticated,
    isCmi5RangeConnectionComplete,
    isSessionConnected,
    setIsInitSessionCmi5Complete,
    isInitSessionCmi5Complete,
    isTestMode,
    testCmi5,
    cmi5ErrorMessage,
  };
};
