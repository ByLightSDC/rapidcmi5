import type { ProductMode, ProductPreference, ThemeMode } from '@rapid-cmi5/ui';

/** The key under which the light or dark toggle of earlier releases recorded each click. */
export const toggleRecordKey = 'themeColor';

/**
 * Reads the mode that a launch URL asks for with its theme parameter. Any
 * other value is not a supported override and is ignored.
 */
export function launchThemeOverride(search: string): ProductMode | undefined {
  const requested = new URLSearchParams(search).get('theme');
  return requested === 'light' || requested === 'dark' ? requested : undefined;
}

/**
 * Turns the light or dark mode of an earlier release into a preference. The
 * old toggle recorded every click under its own key, so that record is the
 * author's choice. Without it the saved mode is a choice only when it is dark,
 * because light was the default that every new profile saved.
 */
export function earlierPreference(
  toggleRecord: string | null,
  savedMode: ThemeMode,
): ProductPreference {
  if (toggleRecord === 'light' || toggleRecord === 'dark') return toggleRecord;
  return savedMode === 'dark' ? 'dark' : 'system';
}
