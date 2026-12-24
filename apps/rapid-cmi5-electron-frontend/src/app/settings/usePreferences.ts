import { useEffect, useState } from 'react';
import type { ProductPreference } from '@rapid-cmi5/ui';
import { useAppearance } from '../styles/ShellThemeProvider';

/**
 * The choices of the Settings dialog while it is open. The app shows a choice at
 * once, but it is saved only by Apply. The preview itself is the draft, except
 * for a choice that could not be saved. The app no longer shows that one, and it
 * stays chosen here so that the author can try again.
 */
export function usePreferences(open: boolean) {
  const { preference, previewed, preview, save } = useAppearance();
  const [attempted, setAttempted] = useState<ProductPreference>();
  const [saving, setSaving] = useState(false);
  const appearance = previewed ?? attempted ?? preference;

  // The preview ends with the dialog, whether it was closed or went away.
  useEffect(
    () => (open ? () => preview(undefined) : undefined),
    [open, preview],
  );

  return {
    appearance,
    previewAppearance: (next: ProductPreference) => {
      setAttempted(undefined);
      preview(next);
    },
    // While a choice is written it is still open whether it will be kept, so Apply
    // stays where it is and keeps the focus.
    changed: saving || appearance !== preference,
    /** Whether the last Apply failed and nothing else was chosen since. */
    failed: attempted !== undefined && !saving,
    saving,
    /** Saves what changed and says whether the dialog has nothing left to save. */
    apply: async () => {
      if (appearance === preference) return true;
      setAttempted(appearance);
      setSaving(true);
      const saved = await save(appearance);
      if (saved) setAttempted(undefined);
      setSaving(false);
      return saved;
    },
  };
}
