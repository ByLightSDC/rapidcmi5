import {
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useSelector } from 'react-redux';
import { Box, Portal, Theme, ThemeProvider, useTheme } from '@mui/material';

import { courseLoadingStatus } from '../../../services/course/messages';
import { isCourseLoading } from '../../../state/store/courseBuilderReducer';

/** How long a read can take before the author is told about it. */
const messageDelay = 300;
/** The text editor puts its own dialogs in this element of the page. */
const editorPopups = '.mdxeditor-popup-container';

/** Makes the dialogs, menus and lists that use this theme inert. */
const lockOverlays = (theme: Theme): Theme => {
  const { components } = theme;
  // React 18 has no type for this attribute and passes it on as it is.
  const inert = { inert: '' } as object;
  return {
    ...theme,
    components: {
      ...components,
      MuiModal: {
        ...components?.MuiModal,
        defaultProps: { ...components?.MuiModal?.defaultProps, ...inert },
      },
      MuiPopper: {
        ...components?.MuiPopper,
        defaultProps: { ...components?.MuiPopper?.defaultProps, ...inert },
      },
    },
  };
};

/**
 * Takes no input while a course is read, because the read replaces the text.
 * This includes the dialogs and menus of its children, which are elsewhere in
 * the page. The author gets the focus back at the end.
 */
export const CourseReadLock = ({ children }: { children: ReactNode }) => {
  const isLocked = useSelector(isCourseLoading);
  const theme = useTheme();
  const areaRef = useRef<HTMLDivElement>(null);
  const lastFocus = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    const popups = Array.from(document.querySelectorAll(editorPopups));
    [areaRef.current, ...popups].forEach((element) =>
      element?.toggleAttribute('inert', isLocked),
    );
    const focused = document.activeElement;
    if (isLocked) {
      if (focused instanceof HTMLElement && focused.closest('[inert]')) {
        lastFocus.current = focused;
        // A field stores its text when it loses the focus. The browser would
        // take the focus away later and without this event.
        focused.blur();
      }
      return;
    }
    if (focused === document.body && lastFocus.current?.isConnected) {
      lastFocus.current.focus({ preventScroll: true });
    }
    lastFocus.current = null;
  }, [isLocked]);

  useEffect(() => {
    if (!isLocked) return;
    // Nothing takes a dropped file now, so the browser would leave the app and
    // open the file.
    const refuseDrop = (event: DragEvent) => {
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'none';
    };
    window.addEventListener('dragover', refuseDrop);
    window.addEventListener('drop', refuseDrop);
    return () => {
      window.removeEventListener('dragover', refuseDrop);
      window.removeEventListener('drop', refuseDrop);
    };
  }, [isLocked]);

  const overlayTheme = useMemo(
    () => (isLocked ? lockOverlays(theme) : theme),
    [isLocked, theme],
  );
  return (
    // The text editor inherits its height, so that the slide scrolls in it.
    <div ref={areaRef} style={{ display: 'contents', height: 'inherit' }}>
      <ThemeProvider theme={overlayTheme}>{children}</ThemeProvider>
    </div>
  );
};

/** Says that a course is loading, once this takes long enough to be noticed. */
export const CourseLoadingStatus = () => {
  const isLoading = useSelector(isCourseLoading);
  const [isShown, setIsShown] = useState(false);
  const hiddenObserver = useRef<MutationObserver>();

  useEffect(() => {
    if (!isLoading) return;
    const timer = setTimeout(() => setIsShown(true), messageDelay);
    return () => {
      clearTimeout(timer);
      setIsShown(false);
    };
  }, [isLoading]);

  // A menu or dialog that opens later hides the rest of the page from screen
  // readers, and this element with it.
  const watchHidden = useCallback((element: HTMLElement | null) => {
    hiddenObserver.current?.disconnect();
    if (!element) return;
    hiddenObserver.current = new MutationObserver(() =>
      element.removeAttribute('aria-hidden'),
    );
    hiddenObserver.current.observe(element, {
      attributeFilter: ['aria-hidden'],
    });
  }, []);

  if (!isLoading) return null;
  return (
    // An open dialog hides the rest of the page from screen readers, except for
    // what is added to the page later.
    <Portal>
      {/* Only what changes in an element that is there is announced. */}
      <Box
        ref={watchHidden}
        role="status"
        sx={{
          position: 'fixed',
          top: 104,
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 'tooltip',
          pointerEvents: 'none',
          '&:not(:empty)': {
            px: 2,
            py: 1,
            borderRadius: 1,
            boxShadow: 3,
            color: 'text.primary',
            backgroundColor: 'background.paper',
          },
        }}
      >
        {isShown && courseLoadingStatus}
      </Box>
    </Portal>
  );
};
