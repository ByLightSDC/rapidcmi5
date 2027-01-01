import { useCallback, useEffect, useRef, useState } from 'react';
import { flagAccuracy } from './ctfReducer';
import { debounce } from 'lodash';
import { RC5ActivityTypeEnum } from '@rapid-cmi5/cmi5-build-common';
import type {
  AnswerType,
  CTFState,
  GetActivityCacheHandler,
  SetActivityCacheHandler,
} from '@rapid-cmi5/cmi5-build-common';
import { debugLogError } from '../../utility/logger';
import { useSaveWhenHidden } from '../hooks/useSaveWhenHidden';

type UseCTFCacheOptions = {
  activeTab?: number;
  answers: Record<string, AnswerType>;
  ctfId: string;
  currentQuestion: number;
  grades: Record<string, 0 | 1>;
  questionCount: number;
  score: number;
  submitted: boolean;
  getActivityCache?: GetActivityCacheHandler | null;
  setActivityCache?: SetActivityCacheHandler | null;
  hydrate: (state: CTFState) => void;
};

type CacheSnapshot = Omit<UseCTFCacheOptions, 'getActivityCache' | 'hydrate'>;

function isValidCTFState(
  state: unknown,
  ctfId: string,
  slideNumber: number,
  questionCount: number,
): state is CTFState {
  if (!state || typeof state !== 'object') return false;

  const progress = state as Partial<CTFState>;
  return (
    progress.ctfId === ctfId &&
    progress.slideNumber === slideNumber &&
    Number.isInteger(progress.currentQuestion) &&
    progress.currentQuestion !== undefined &&
    progress.currentQuestion >= 0 &&
    (questionCount === 0 || progress.currentQuestion < questionCount) &&
    !!progress.answers &&
    typeof progress.answers === 'object' &&
    !!progress.grades &&
    typeof progress.grades === 'object' &&
    typeof progress.score === 'number' &&
    typeof progress.submitted === 'boolean'
  );
}

/** Says that nothing is stored, or an attempt without any answer. */
function holdsNoAnswer(state: unknown): boolean {
  if (!state) return true;
  const { answers } = state as Partial<CTFState>;
  return (
    !!answers &&
    typeof answers === 'object' &&
    Object.keys(answers).length === 0
  );
}

function toCTFState(snapshot: CacheSnapshot): CTFState | null {
  if (snapshot.activeTab === undefined) return null;

  return {
    ctfId: snapshot.ctfId,
    slideNumber: snapshot.activeTab,
    currentQuestion: snapshot.currentQuestion,
    answers: snapshot.answers,
    grades: snapshot.grades,
    score: snapshot.score,
    submitted: snapshot.submitted,
  };
}

/** Attempts whose stored answers could not be shown since the page was loaded. */
const failedReads = new Set<string>();

/** A read that has ended. */
type EndedRead = {
  key: string;
  /** Without a handler nothing was read. */
  hadCache: boolean;
  /** The activity shows what is stored, or no answer is stored. */
  isKnown: boolean;
  /** Saving goes on at the times that began while the read was open. */
  keepsTimes: boolean;
  reopened?: CTFState;
};

/**
 * Loads and saves an attempt. Stored answers that could not be read, or that do not
 * fit the questions, are kept until the learner answers or resets.
 */
export function useCTFCache(options: UseCTFCacheOptions): {
  /** Stored answers are kept that the activity does not show. */
  keepsStored: boolean;
} {
  const {
    activeTab,
    ctfId,
    getActivityCache,
    hydrate,
    questionCount,
    setActivityCache,
  } = options;
  const cacheKey = activeTab === undefined ? null : `${activeTab}/${ctfId}`;
  const hasCache = !!getActivityCache;
  const [endedRead, setEndedRead] = useState<EndedRead | null>(null);
  const pendingAnswerSave = useRef<ReturnType<typeof debounce> | null>(null);
  const latest = useRef<CacheSnapshot>(options);
  latest.current = options;

  // Every answer, score and reset makes a new object, and a change of question does not.
  const opened = useRef({ key: cacheKey, answers: options.answers });
  const isSaveDue = useRef(false);
  if (opened.current.key !== cacheKey) {
    opened.current = { key: cacheKey, answers: options.answers };
  }
  const hasActed = options.answers !== opened.current.answers;
  const acted = useRef(hasActed);
  acted.current = hasActed;

  const hasEnded = cacheKey !== null && endedRead?.key === cacheKey;
  const keepsStored = hasEnded && !endedRead.isKnown && !hasActed;
  // The effects look this up, because the first letter of an answer must not save it
  // before the five seconds are over.
  const canSave = useRef(false);
  // Reopening a corrected attempt is local until the learner acts.
  const reopened = endedRead?.reopened;
  canSave.current =
    hasEnded &&
    (!reopened ||
      options.submitted ||
      options.answers !== reopened.answers ||
      options.grades !== reopened.grades) &&
    (hasActed || (endedRead.isKnown && endedRead.hadCache === hasCache));
  // After a failed read, what the learner enters during the next one is saved at the
  // usual times, but not before that read has ended or the learner leaves.
  const isAnsweredInRetry = useRef(false);
  isAnsweredInRetry.current =
    !hasEnded && hasActed && cacheKey !== null && failedReads.has(cacheKey);
  const saveCycle = endedRead?.keepsTimes ? null : endedRead;

  const write = useCallback(() => {
    const state = toCTFState(latest.current);
    if (state) {
      latest.current.setActivityCache?.(RC5ActivityTypeEnum.ctf, state);
    }
  }, []);
  const save = useCallback(() => {
    if (canSave.current) write();
    else isSaveDue.current = true;
  }, [write]);
  const failedKey = useRef<string | null>(null);

  useEffect(() => {
    const key = `${activeTab}/${ctfId}`;
    // The lesson passes a new handler whenever it is drawn. After a failed read
    // another one could put the stored answers over those of the learner.
    if (failedKey.current === key) return;
    failedKey.current = null;
    setEndedRead(null);
    if (activeTab === undefined) return;

    let cancelled = false;
    const load = async () => {
      let isKnown = false;
      let isHydrated = false;
      let reopened: CTFState | undefined;
      try {
        const progress = getActivityCache
          ? await getActivityCache(RC5ActivityTypeEnum.ctf, {
              ctfId,
              slideNumber: activeTab,
            })
          : null;

        if (cancelled) return;
        const isEmpty = holdsNoAnswer(progress);
        const isShown = isValidCTFState(
          progress,
          ctfId,
          activeTab,
          questionCount,
        );
        // What was entered during the read stays when the record is empty, and after a
        // failed read also when it holds answers.
        const keepsEntered =
          isAnsweredInRetry.current || (isEmpty && acted.current);
        if (isShown && !keepsEntered) {
          const correct = Object.values(progress.grades).filter(
            (grade) => grade === 1,
          ).length;
          if (
            progress.submitted &&
            progress.score < flagAccuracy(correct, questionCount)
          ) {
            reopened = { ...progress, submitted: false };
          }
          hydrate(reopened ?? progress);
          isHydrated = true;
        }
        isKnown = isShown || isEmpty;
      } catch (error) {
        if (!cancelled) debugLogError(`Could not get CTF state: ${error}`);
      } finally {
        if (!cancelled) {
          const keepsTimes = !isHydrated && isAnsweredInRetry.current;
          if (!isKnown) failedKey.current = key;
          // While the learner's own answers stay, a lesson that is drawn again must not
          // show the stored ones either.
          if (!isKnown || keepsTimes) failedReads.add(key);
          else if (getActivityCache) failedReads.delete(key);
          setEndedRead({
            key,
            hadCache: !!getActivityCache,
            isKnown,
            keepsTimes,
            reopened,
          });
        }
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [activeTab, ctfId, getActivityCache, hydrate, questionCount]);

  useEffect(() => {
    if (!setActivityCache) return;
    if (!canSave.current && !isAnsweredInRetry.current) return;

    const saveAnswers = debounce(() => {
      pendingAnswerSave.current = null;
      save();
    }, 5000);

    pendingAnswerSave.current = saveAnswers;
    saveAnswers();
    return () => {
      saveAnswers.cancel();
      if (pendingAnswerSave.current === saveAnswers) {
        pendingAnswerSave.current = null;
      }
    };
  }, [cacheKey, save, saveCycle, options.answers, setActivityCache]);

  useEffect(() => {
    if (!setActivityCache) return;
    if (!canSave.current && !isAnsweredInRetry.current) return;

    pendingAnswerSave.current?.cancel();
    pendingAnswerSave.current = null;
    save();
  }, [
    cacheKey,
    save,
    saveCycle,
    options.currentQuestion,
    options.grades,
    options.score,
    options.submitted,
    setActivityCache,
  ]);

  useEffect(() => {
    if (endedRead?.keepsTimes && isSaveDue.current) save();
  }, [endedRead, save]);

  useEffect(() => {
    return () => {
      pendingAnswerSave.current?.cancel();
      if (canSave.current || isAnsweredInRetry.current) write();
    };
  }, [write]);

  useSaveWhenHidden(() => {
    if (pendingAnswerSave.current && acted.current) save();
  });

  return { keepsStored };
}
