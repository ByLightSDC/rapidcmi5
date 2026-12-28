import { useEffect, useRef } from 'react';
import { debounce } from 'lodash';
import { RC5ActivityTypeEnum } from '@rapid-cmi5/cmi5-build-common';
import type {
  AnswerType,
  QuizState,
  SetActivityCacheHandler,
} from '@rapid-cmi5/cmi5-build-common';
import type { MutableRefObject } from 'react';

/** What the learner has done in the quiz since it was opened. */
export type QuizChanges = {
  /** The indexes of the questions that were answered or emptied. */
  answers: Set<number>;
  hasMoved: boolean;
};

type UsePersistQuizOptions = {
  /** Says that it is known what is stored, so that a new place can be saved. */
  readyToPersist: MutableRefObject<boolean>;
  changes: MutableRefObject<QuizChanges>;
  setActivityCache?: SetActivityCacheHandler | null;
  currentQuestion: number;
  allAnswers: AnswerType[];
  quizId: string;
  activeTab?: number;
};

type PersistSnapshot = Omit<
  UsePersistQuizOptions,
  'readyToPersist' | 'changes'
>;

/**
 * Saves what the learner has changed. Opening a quiz changes nothing, so it saves
 * nothing. Answers always go with their question number.
 */
function saveChanges(
  { setActivityCache, quizId, activeTab, ...progress }: PersistSnapshot,
  { answers, hasMoved }: QuizChanges,
  isReady: boolean,
) {
  const hasNewAnswers = answers.size > 0;
  if (!setActivityCache || activeTab === undefined) return;
  if (!hasNewAnswers && !(isReady && hasMoved)) return;

  const state: QuizState = {
    quizId,
    slideNumber: activeTab,
    currentQuestion: progress.currentQuestion,
  };
  if (hasNewAnswers) state.answers = progress.allAnswers;
  setActivityCache(RC5ActivityTypeEnum.quiz, state);
}

export function usePersistQuizProgress({
  readyToPersist,
  changes,
  setActivityCache,
  currentQuestion,
  allAnswers,
  quizId,
  activeTab,
}: UsePersistQuizOptions): void {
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
    if (changes.current.answers.size === 0) return;

    const saveAnswers = debounce(
      () =>
        saveChanges(latest.current, changes.current, readyToPersist.current),
      5000,
    );

    pendingAnswerSave.current = saveAnswers;
    saveAnswers();
    return () => {
      saveAnswers.cancel();
      if (pendingAnswerSave.current === saveAnswers) {
        pendingAnswerSave.current = null;
      }
    };
  }, [activeTab, allAnswers, changes, quizId, readyToPersist]);

  useEffect(() => {
    // A read that is still open can bring answers for the questions that the learner
    // has not answered, so only the save with the usual wait goes on meanwhile.
    if (!readyToPersist.current) return;

    // Moving between questions is an explicit save point. Cancel any pending
    // answer-only write and persist the complete latest state immediately.
    pendingAnswerSave.current?.cancel();
    pendingAnswerSave.current = null;
    saveChanges(latest.current, changes.current, readyToPersist.current);
  }, [
    activeTab,
    changes,
    currentQuestion,
    quizId,
    readyToPersist,
    setActivityCache,
  ]);

  useEffect(
    () => () =>
      saveChanges(latest.current, changes.current, readyToPersist.current),
    [changes, readyToPersist],
  );
}
