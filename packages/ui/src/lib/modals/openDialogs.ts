import {
  createContext,
  MutableRefObject,
  useContext,
  useLayoutEffect,
} from 'react';

// A menu can hide its parent dialog from screen readers while it stays open.
export const openModalSelector = '[aria-modal="true"]:not(.MuiModal-hidden *)';

/** Counts the open dialogs of what is inside the provider. */
export const OpenDialogsContext =
  createContext<MutableRefObject<number> | null>(null);

/**
 * Counts a dialog while it is open. Such a dialog holds what the author enters
 * until one of its buttons passes it on or drops it.
 */
export function useOpenDialog(isOpen: boolean) {
  const openDialogs = useContext(OpenDialogsContext);
  useLayoutEffect(() => {
    if (!openDialogs || !isOpen) return;
    openDialogs.current += 1;
    return () => {
      openDialogs.current -= 1;
    };
  }, [openDialogs, isOpen]);
}
