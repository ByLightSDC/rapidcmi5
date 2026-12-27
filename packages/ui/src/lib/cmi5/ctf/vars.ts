import { signal } from '@preact/signals-react';

// whether answer should be scored
export const shouldCheckAnswer$ = signal(false);
// whether input is enabled (disabled when graded = success)
export const isAnswerInputEnabled$ = signal(false);

// Several activities can be on one page and change together, but only one of their answers may take the focus.
let usedActivity: Element | undefined;

/** This remembers the activity that the learner used last, if it has an answer. */
export const setUsedActivity = (activity: Element) => {
  if (activity.querySelector('[data-ctf-answer]')) {
    usedActivity = activity;
  }
};

/**
 * The focus goes to the used activity while its answer is visible and enabled, otherwise to the first answer that is.
 * A button of the used activity keeps the focus from the other activities.
 */
export const mayTakeFocus = (answer: Element | null) => {
  if (usedActivity?.querySelector('button:focus')) {
    return usedActivity.contains(answer);
  }
  // A browser that cannot check the visibility counts every answer as visible.
  const answers = Array.from(
    document.querySelectorAll('[data-ctf-answer]:enabled'),
  ).filter(
    (element) =>
      element.checkVisibility?.({ visibilityProperty: true }) ?? true,
  );
  const target =
    answers.find((element) => usedActivity?.contains(element)) ?? answers[0];
  return target !== undefined && target === answer;
};
