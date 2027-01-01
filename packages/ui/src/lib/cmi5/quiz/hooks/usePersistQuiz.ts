import { useEffect, useRef } from 'react';
import { debounce } from 'lodash';
import { RC5ActivityTypeEnum } from '@rapid-cmi5/cmi5-build-common';
import type {
  AnswerType,
  QuizState,
  SetActivityCacheHandler,
} from '@rapid-cmi5/cmi5-build-common';
import type { MutableRefObject } from 'react';
import { useSaveWhenHidden } from '../../hooks/useSaveWhenHidden';

type UsePersistQuizOptions = {
  /**
   * Says that the quiz on the page may replace what is stored: it was read and is
   * shown, nothing is stored, or the learner has entered something.
   */
  readyToPersist: MutableRefObject<boolean>;
  /** The slide on which the learner has answered the quiz. */
  answeredOn: MutableRefObject<number | undefined>;
  setActivityCache?: SetActivityCacheHandler | null;
  currentQuestion?: number;
  allAnswers: AnswerType[];
  quizId: string;
  activeTab?: number;
};

type PersistSnapshot = Omit<
  UsePersistQuizOptions,
  'readyToPersist' | 'answeredOn'
>;

/** Saves the quiz as it is on the page, with the question number unless told otherwise. */
function saveProgress(
  {
    setActivityCache,
    quizId,
    activeTab,
    currentQuestion,
    allAnswers,
  }: PersistSnapshot,
  isReady: boolean,
  place: Pick<QuizState, 'currentQuestion'> = { currentQuestion },
) {
  if (!setActivityCache || !isReady || activeTab === undefined) return;

  const state: QuizState = {
    quizId,
    slideNumber: activeTab,
    answers: allAnswers,
    ...place,
  };
  setActivityCache(RC5ActivityTypeEnum.quiz, state);
}

/** Returns a function that saves answers at once that still wait to be saved. */
export function usePersistQuizProgress({
  readyToPersist,
  answeredOn,
  setActivityCache,
  currentQuestion,
  allAnswers,
  quizId,
  activeTab,
}: UsePersistQuizOptions): () => void {
  const pendingAnswerSave = useRef<ReturnType<typeof debounce> | null>(null);
  const latest = useRef<PersistSnapshot>({
    setActivityCache,
    currentQuestion,
    allAnswers,
    quizId,
    activeTab,
  });
  latest.current = {
    setActivityCache,
    currentQuestion,
    allAnswers,
    quizId,
    activeTab,
  };

  useEffect(() => {
    if (!readyToPersist.current) return;

    // Only the answers, because a question number that arrives late would replace the
    // one of a newer save.
    const saveAnswers = debounce(() => {
      pendingAnswerSave.current = null;
      saveProgress(latest.current, readyToPersist.current, {});
    }, 5000);

    pendingAnswerSave.current = saveAnswers;
    saveAnswers();
    return () => {
      saveAnswers.cancel();
      if (pendingAnswerSave.current === saveAnswers) {
        pendingAnswerSave.current = null;
      }
    };
  }, [activeTab, allAnswers, quizId, readyToPersist]);

  useEffect(() => {
    // Moving between questions is an explicit save point. Cancel any pending
    // answer-only write and persist the complete latest state immediately.
    pendingAnswerSave.current?.cancel();
    pendingAnswerSave.current = null;
    saveProgress(latest.current, readyToPersist.current);
    // Another handler alone changes nothing that has to be saved.
  }, [activeTab, currentQuestion, quizId, readyToPersist]);

  useEffect(
    () => () => saveProgress(latest.current, readyToPersist.current),
    [readyToPersist],
  );

  // The save that waits stays, because this one can fail or be cut off.
  const saveNow = () => {
    if (pendingAnswerSave.current && answeredOn.current === activeTab)
      saveProgress(latest.current, readyToPersist.current, {});
  };
  useSaveWhenHidden(saveNow);
  return saveNow;
}
