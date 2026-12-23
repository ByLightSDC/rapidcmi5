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
  const [refused, setRefused] = useState<ProductPreference>();
  const [saving, setSaving] = useState(false);
  const appearance = previewed ?? refused ?? preference;

  // The preview ends with the dialog, whether it was closed or went away.
  useEffect(
    () => (open ? () => preview(undefined) : undefined),
    [open, preview],
  );

  return {
    appearance,
    previewAppearance: (next: ProductPreference) => {
      setRefused(undefined);
      preview(next);
    },
    changed: appearance !== preference,
    /** Whether the last Apply failed and nothing else was chosen since. */
    failed: refused !== undefined,
    saving,
    /** Saves what changed and says whether the dialog has nothing left to save. */
    apply: async () => {
      if (appearance === preference) return true;
      setSaving(true);
      const saved = await save(appearance);
      setRefused(saved ? undefined : appearance);
      setSaving(false);
      return saved;
    },
  };
}
