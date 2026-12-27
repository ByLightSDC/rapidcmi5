import { signal } from '@preact/signals-react';

// whether answer should be scored
export const shouldCheckAnswer$ = signal(false);
// whether input is enabled (disabled when graded = success)
export const isAnswerInputEnabled$ = signal(false);

// Activities that use the same store share the current question, so only one of their answers may take the focus.
const mountedAnswerIds = new Set<string>();
let usedAnswerId: string | undefined;

/** Adds an answer that is on the page, and returns the function that removes it. */
export const addAnswer = (id: string) => {
  mountedAnswerIds.add(id);
  return () => {
    mountedAnswerIds.delete(id);
    if (usedAnswerId === id) {
      usedAnswerId = undefined;
    }
  };
};

/** Keeps the focus with the answer that the learner uses, for as long as it is on the page. */
export const setUsedAnswer = (id: string) => {
  if (mountedAnswerIds.has(id)) {
    usedAnswerId = id;
  }
};

/** Whether the answer may take the focus. Until the learner uses one, it is the one that was on the page first. */
export const mayTakeFocus = (id: string) => {
  const [firstAnswerId] = mountedAnswerIds;
  return id === (usedAnswerId ?? firstAnswerId);
};
