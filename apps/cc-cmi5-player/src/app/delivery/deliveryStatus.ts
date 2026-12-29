import { useState, useSyncExternalStore } from 'react';

import { checkForDevMode } from '../utils/DevMode';
import { saveLine, type SaveState } from './SaveLine';

/** The states of the record, and the test in which nothing is saved. */
export type DeliveryState = SaveState | 'testMode';

/** Tells what the learner may read about the progress of this visit. */
export function useDeliveryStatus(): DeliveryState {
  const [isTestMode] = useState(checkForDevMode);
  const state = useSyncExternalStore(saveLine.subscribe, saveLine.getState);
  return isTestMode ? 'testMode' : state;
}

interface StatusText {
  /**
   * It is empty while the learner need not know anything. A small screen shows
   * only its first words.
   */
  toolbar: string;
  /** The text of the exit page. In a test the frame shows it on every page instead. */
  exit: string;
  /** The exit page shows the text as a warning. */
  isWarning?: boolean;
}

const savedOnExit =
  'Your completion and scores are saved. You may have to enter your answers again, and repeat what you only opened or did not submit.';

const notSaved = {
  toolbar: 'Progress not confirmed. You may have to repeat your last steps.',
  exit: 'Your latest lesson progress could not be confirmed. You may have to repeat your last steps.',
  isWarning: true,
};

/**
 * Every text that tells what the LMS holds. Only the states that rest on an answer
 * of the LMS say that completion and scores are saved. The answers of the learner
 * are stored apart from the record, so the texts promise nothing about them. In all
 * other states the record may be stored or not, so their texts say that it is not
 * confirmed, and never that it is lost. They also do not say how to save it, because
 * the player sends the record again only with later work and not on every slide.
 */
export const statusText: Record<DeliveryState, StatusText> = {
  nothingYet: {
    toolbar: '',
    exit: 'You have not finished anything in this visit yet, so there is nothing to save.',
  },
  saved: { toolbar: '', exit: savedOnExit },
  savedAgain: {
    toolbar:
      'Saved again: your completion and scores are saved. You may have to enter your answers again.',
    exit: savedOnExit,
  },
  saving: { toolbar: '', exit: 'Saving your lesson progress…' },
  testMode: {
    toolbar: '',
    exit: 'This is a test. Nothing is saved, and a reload starts from the beginning.',
  },
  // Nothing has failed, and the next save ends the doubt. Only a learner who is
  // about to leave needs to know.
  unordered: { ...notSaved, toolbar: '' },
  waiting: {
    toolbar: 'Progress not confirmed yet. Waiting for your course to answer.',
    exit: 'Your latest lesson progress is not confirmed yet. If you leave now, you may have to repeat your last steps.',
    isWarning: true,
  },
  notSaved,
  notLoaded: {
    toolbar:
      'Progress not confirmed. Your earlier progress is not loaded, so you may have to repeat new work.',
    exit: 'Your earlier lesson progress is not loaded, so new work is not confirmed. You may have to repeat the work from this visit.',
    isWarning: true,
  },
  sessionEnded: {
    toolbar:
      'Progress not confirmed. Your session has ended, so you may have to repeat your last steps.',
    exit: 'Your session has ended, so your latest lesson progress is not confirmed. You may have to repeat your last steps.',
    isWarning: true,
  },
};
