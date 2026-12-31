import { useState } from 'react';

/** The outline can be reopened beside a console without changing the lesson preference. */
export function useDockOutline(docked: boolean) {
  const lesson = useState(true);
  const [shown, setShown] = useState(false);
  if (!docked && shown) setShown(false);
  return docked ? ([shown, setShown] as const) : lesson;
}
