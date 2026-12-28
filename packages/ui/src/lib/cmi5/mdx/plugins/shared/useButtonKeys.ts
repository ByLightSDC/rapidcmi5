import { useEffect, useRef } from 'react';

/**
 * Lets the buttons of a block answer to Enter and Space. The slide around them
 * would otherwise take the key as typed text. A held key counts as one press.
 * @returns The ref of the element around the buttons. It must hold no text field
 */
export function useButtonKeys<T extends HTMLElement>() {
  const ref = useRef<T>(null);

  useEffect(() => {
    const element = ref.current;
    const keepKey = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.stopPropagation();
      if (event.repeat) event.preventDefault();
    };
    // The slide listens on the page itself, so a handler of React is too late.
    element?.addEventListener('keydown', keepKey);
    return () => element?.removeEventListener('keydown', keepKey);
  }, []);

  return ref;
}
