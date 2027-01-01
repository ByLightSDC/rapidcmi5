import type {
  AssistantApi,
  AssistantId,
  AssistantInfo,
} from '@rapid-cmi5/cmi5-build-common';
import { useCallback, useEffect, useRef, useState } from 'react';

const storageKey = 'assistantChat.assistant';

function lastUsed() {
  try {
    return localStorage.getItem(storageKey);
  } catch {
    return null;
  }
}

/**
 * The assistants on this computer and the one that the chat works with: the
 * last used one, or else the first that is ready.
 * @param isOpen Looks again each time the chat opens.
 */
export function useInstalledAssistants(api: AssistantApi, isOpen: boolean) {
  const [found, setFound] = useState<AssistantInfo[]>();
  const [chosen, setChosen] = useState(lastUsed);
  const latestLook = useRef(0);

  const look = useCallback(() => {
    const number = ++latestLook.current;
    // An older look can end last, and what it found is out of date then.
    const isLatest = () => number === latestLook.current;
    api.list().then(
      (list) => {
        if (isLatest()) setFound(list);
      },
      (error: unknown) => {
        console.error('The app could not look for assistants.', error);
        // The ones that were found before can still be there.
        if (isLatest()) setFound((before) => before ?? []);
      },
    );
  }, [api]);
  useEffect(() => {
    if (isOpen) look();
  }, [isOpen, look]);

  const choose = (id: AssistantId) => {
    setChosen(id);
    try {
      localStorage.setItem(storageKey, id);
    } catch {
      // Only the choice for the next start is lost then.
    }
  };

  const installed = found?.filter(
    ({ problem }) => problem?.kind !== 'notInstalled',
  );
  const assistant =
    installed?.find(({ id }) => id === chosen) ??
    installed?.find(({ problem }) => !problem) ??
    installed?.[0];
  return { installed, assistant, look, choose };
}
