import { useLayoutEffect } from 'react';

/** Each editor releases its own listener when its last unsaved edit clears. */
export function askBeforeUnload() {
  const ask = (event: BeforeUnloadEvent) => event.preventDefault();
  window.addEventListener('beforeunload', ask);
  return () => window.removeEventListener('beforeunload', ask);
}

export function useAskBeforeUnload(unsaved: boolean) {
  useLayoutEffect(() => (unsaved ? askBeforeUnload() : undefined), [unsaved]);
}
