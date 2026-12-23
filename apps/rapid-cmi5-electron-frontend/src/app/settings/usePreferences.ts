import { useEffect } from 'react';
import { useAppearance } from '../styles/ShellThemeProvider';

/**
 * The choices of the Settings dialog. The app shows them at once, but they are
 * saved only by Apply. The preview itself is the draft, so there is no second
 * copy of a choice that could differ from what is on screen.
 */
export function usePreferences(open: boolean) {
  const { preference, previewed, preview, choose } = useAppearance();
  const changed = previewed !== undefined && previewed !== preference;

  // The preview ends with the dialog, whether it was closed or went away.
  useEffect(
    () => (open ? () => preview(undefined) : undefined),
    [open, preview],
  );

  return {
    appearance: previewed ?? preference,
    previewAppearance: preview,
    changed,
    /** Saves what changed. A second call finds nothing left to save. */
    apply: () => {
      if (changed) choose(previewed);
    },
  };
}
