import { httpStatus } from '../utils/httpStatus';
import {
  CTFState,
  CTFStateKey,
  QuizState,
} from '@rapid-cmi5/cmi5-build-common';
import { useRef } from 'react';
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
  setAutoGradersProgress,
  setCTFProgress,
  setQuizProgress,
} from '../utils/Cmi5Helpers';

/**
 * Allows the caching of activity related information
 * A frontend layer for caching current state and a network layer for hydrating inital values
 */

export const useActivitySession = (isTestMode: boolean) => {
  const dispatch = useDispatch();
  /** The quizzes of which the newest answers may not be stored, by their cache key. */
  const unsavedQuizzes = useRef(new Set<string>());

  const handleGetCTFProgress = async (state: CTFStateKey) => {
    const cacheKey = `${state.slideNumber}/${state.ctfId}`;
    const cachedResult = (store.getState() as RootState).activitySession
      .ctfCache[cacheKey];

    if (cachedResult) return cachedResult;

    try {
      const response = await getCTFProgress(state);
      dispatch(setEntireCTFState({ key: cacheKey, value: response }));
      return response;
    } catch (error) {
      debugLogError('Could not get CTF progress', {
        status: httpStatus(error),
      });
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
      // The quiz saves these answers again when the learner leaves it.
      return unsavedQuizzes.current.has(quizKey)
        ? { ...cachedResult, isUnsaved: true }
        : cachedResult;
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
    const cached = () =>
      (store.getState() as RootState).activitySession.quizCache[quizKey];
    const sent = cached();
    unsavedQuizzes.current.add(quizKey);
    try {
      await setQuizProgress(quizState);
      if (cached() === sent) {
        unsavedQuizzes.current.delete(quizKey);
      } else {
        // This older save may have ended after a newer one and replaced it.
        unsavedQuizzes.current.add(quizKey);
      }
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
