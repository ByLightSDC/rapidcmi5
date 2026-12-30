import { openModalSelector } from '@rapid-cmi5/ui';
import { useEffect } from 'react';

// Only the current editor is mounted. Its controls can live in the header,
// and changing views can leave focus on the body until the next click.
export function useSaveShortcut(save?: () => void) {
  useEffect(() => {
    if (!save) return;
    const onKey = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        !(event.ctrlKey || event.metaKey) ||
        event.altKey ||
        event.shiftKey ||
        event.key.toLowerCase() !== 's'
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      if (
        event.repeat ||
        event.isComposing ||
        document.querySelector(openModalSelector)
      )
        return;
      queueMicrotask(save);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [save]);
}
