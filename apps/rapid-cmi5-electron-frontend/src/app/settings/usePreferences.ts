import { useEffect } from 'react';
import { useAppearance } from '../styles/ShellThemeProvider';

/**
 * The choices of the Settings dialog. The app shows them at once, but they are
 * saved only by Apply. The preview itself is the draft, so there is no second
 * copy of a choice that could differ from what is on screen.
 */
export function usePreferences() {
  const { preference, previewed, preview, choose } = useAppearance();
  const changed = previewed !== undefined && previewed !== preference;

  // A dialog that goes away without an answer must not leave its preview behind.
  useEffect(() => () => preview(undefined), [preview]);

  return {
    appearance: previewed ?? preference,
    previewAppearance: preview,
    changed,
    /** Saves what changed. A second call finds nothing left to save. */
    apply: () => {
      if (changed) choose(previewed);
      else preview(undefined);
    },
    revert: () => preview(undefined),
  };
}
