import { useMemo, useSyncExternalStore } from 'react';

export interface EditorPreferences {
  developerTools: boolean;
  inlineChanges?: boolean;
  formattingOnSelection: boolean;
}

const defaults: EditorPreferences = {
  developerTools: false,
  formattingOnSelection: true,
};

// The shell persists the theme in local storage. A separate entry lets both
// the shell and the editor read these choices across their Redux providers.
const key = 'rapidCmi5.editorPreferences';
const changed = 'rapidCmi5.editorPreferencesChanged';

function read() {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function decode(raw: string | null): EditorPreferences {
  if (!raw) return defaults;
  try {
    const saved: unknown = JSON.parse(raw);
    if (!saved || typeof saved !== 'object') return defaults;
    return {
      ...('inlineChanges' in saved &&
        typeof saved.inlineChanges === 'boolean' && {
          inlineChanges: saved.inlineChanges,
        }),
      developerTools:
        'developerTools' in saved && saved.developerTools === true,
      formattingOnSelection:
        !('formattingOnSelection' in saved) ||
        saved.formattingOnSelection !== false,
    };
  } catch {
    return defaults;
  }
}

function subscribe(refresh: () => void) {
  function onStorage(event: StorageEvent) {
    if (event.key === key || event.key === null) refresh();
  }
  window.addEventListener('storage', onStorage);
  window.addEventListener(changed, refresh);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(changed, refresh);
  };
}

export function useEditorPreferences() {
  const raw = useSyncExternalStore(subscribe, read, () => null);
  return useMemo(() => decode(raw), [raw]);
}

/** Apply only the edited fields so other windows can update the rest. */
export function saveEditorPreferences(change: Partial<EditorPreferences>) {
  try {
    const saved = JSON.stringify({
      ...decode(window.localStorage.getItem(key)),
      ...change,
    });
    window.localStorage.setItem(key, saved);
    if (read() !== saved) return false;
    // The browser sends storage events only to other windows.
    window.dispatchEvent(new Event(changed));
    return true;
  } catch {
    return false;
  }
}
