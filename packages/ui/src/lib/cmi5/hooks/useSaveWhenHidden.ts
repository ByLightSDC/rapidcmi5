import { useEffect, useRef } from 'react';

/** Saves when the page is hidden, which a page that closes also is. */
export function useSaveWhenHidden(save: () => void): void {
  const latest = useRef(save);
  latest.current = save;
  useEffect(() => {
    const saveIfHidden = () => {
      if (document.visibilityState === 'hidden') latest.current();
    };
    document.addEventListener('visibilitychange', saveIfHidden);
    return () => document.removeEventListener('visibilitychange', saveIfHidden);
  }, []);
}
