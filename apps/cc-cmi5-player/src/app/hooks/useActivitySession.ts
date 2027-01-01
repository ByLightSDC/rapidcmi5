import { httpStatus } from '../utils/httpStatus';
import {
  CTFState,
  CTFStateKey,
  QuizState,
} from '@rapid-cmi5/cmi5-build-common';
import { debugLogError } from '../debug';
import { useDispatch } from 'react-redux';
import { RootState, store } from '../redux/store';
import {
  setAllAutoGraderUUIDs,
  setEntireCTFState,
  setEntireQuizState,
  setQuizAnswers,
  setQuizCurrentQuestion,
} from '../redux/activitySessionReducer';
import {
  getAutoGradersProgress,
  getCTFProgress,
  getQuizProgress,
  hasUnsavedQuizAnswers,
  setAutoGradersProgress,
  setCTFProgress,
  setQuizProgress,
} from '../utils/Cmi5Helpers';

/**
 * Allows the caching of activity related information
 * A frontend layer for caching current state and a network layer for hydrating inital values
 */

export const useActivitySession = (
  isTestMode: boolean,
  onAnswersNotSaved?: () => void,
) => {
  const dispatch = useDispatch();

  const handleGetCTFProgress = async (state: CTFStateKey) => {
    const cacheKey = `${state.slideNumber}/${state.ctfId}`;
    const getCached = () =>
      (store.getState() as RootState).activitySession.ctfCache[cacheKey];

    const cachedResult = getCached();
    if (cachedResult) return cachedResult;

    try {
      const response = await getCTFProgress(state, { rejectFailure: true });
      // A slow read can end after the learner has opened the slide again and
      // answered. Those answers are newer.
      if (!getCached()) {
        dispatch(setEntireCTFState({ key: cacheKey, value: response }));
      }
      return response;
    } catch (error) {
      debugLogError('Could not get CTF progress', {
        status: httpStatus(error),
      });
      // A test launch stores nothing, so it always begins without answers.
      if (!isTestMode) throw error;
      return null;
    }
  };

  const handleSetCTFProgress = async (state: CTFState) => {
    const cacheKey = `${state.slideNumber}/${state.ctfId}`;
    dispatch(setEntireCTFState({ key: cacheKey, value: state }));

    try {
      await setCTFProgress(state);
    } catch (error) {
      debugLogError('Could not set CTF progress', {
        status: httpStatus(error),
      });
    }
  };

  // This allows us to retrieve quiz state from either redux or through
  // network call if not yet cached
  const handleGetQuizProgress = async (quizState: QuizState) => {
    const quizKey = `${quizState.slideNumber}/${quizState.quizId}`;

    const currentState = store.getState() as RootState;
    const cachedResult = currentState.activitySession.quizCache[quizKey];

    if (cachedResult) {
      // Answers that could not be stored are sent again when the quiz is opened.
      if (hasUnsavedQuizAnswers(quizState))
        handleSetQuizProgress({ ...quizState, ...cachedResult });
      return cachedResult;
    }

    try {
      const response = await getQuizProgress(quizState, {
        rejectFailure: true,
      });
      // A slow read can end after the learner has opened the slide again and
      // answered. Those answers are newer.
      const newer = (store.getState() as RootState).activitySession.quizCache[
        quizKey
      ]?.answers;
      if (!newer?.length) {
        dispatch(setEntireQuizState({ key: quizKey, value: response }));
      }
      return response;
    } catch (e) {
      debugLogError('Could not get quiz content', { status: httpStatus(e) });
      // A test launch stores nothing, so it always begins without answers.
      if (!isTestMode) throw e;
      return quizState;
    }
  };

  const handleSetQuizProgress = async (quizState: QuizState) => {
    const quizKey = `${quizState.slideNumber}/${quizState.quizId}`;

    // update redux first
    if (quizState.answers) {
      dispatch(setQuizAnswers({ key: quizKey, answers: quizState.answers }));
    }
    if (quizState.currentQuestion !== undefined) {
      dispatch(
        setQuizCurrentQuestion({
          key: quizKey,
          currentQuestion: quizState.currentQuestion,
        }),
      );
    }
    // update the LRS
    try {
      await setQuizProgress(quizState);
      if (!isTestMode && hasUnsavedQuizAnswers(quizState))
        onAnswersNotSaved?.();
    } catch (e) {
      debugLogError('Could not set quiz content', { status: httpStatus(e) });
    }
  };

  // This allows us to retrieve quiz state from either redux or through
  // network call if not yet cached
  const handleGetAutoGraderProgress = async () => {
    const currentState = store.getState() as RootState;
    const cachedResult = currentState.activitySession.autoGraderCache;

    if (cachedResult) {
      return new Set(cachedResult);
    }

    if (isTestMode) return new Set<string>();
    const response = await getAutoGradersProgress();
    dispatch(setAllAutoGraderUUIDs([...response]));
    return new Set(
      (store.getState() as RootState).activitySession.autoGraderCache,
    );
  };

  const handleSetSetAuoGraderProgress = async (
    uuid: string,
    name?: string,
    activityId?: string,
  ) => {
    const completed = isTestMode
      ? [uuid]
      : await setAutoGradersProgress(uuid, name, activityId);
    dispatch(setAllAutoGraderUUIDs([...completed]));
  };

  return {
    handleGetCTFProgress,
    handleSetCTFProgress,
    handleGetQuizProgress,
    handleSetQuizProgress,
    handleGetAutoGraderProgress,
    handleSetSetAuoGraderProgress,
  };
};
