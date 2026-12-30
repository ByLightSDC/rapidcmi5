import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { useToaster } from '@rapid-cmi5/ui';
import { LabFrame, type LabFrameHandle, type LabFrameProps } from './LabFrame';
import type { LabConsoleHandle } from './LabConsole';

/** An open console with the element that holds its picture. */
export interface LabPart {
  host: HTMLElement;
  /** What had the focus in the console before it went to another window. */
  held: HTMLElement | null;
  handle: RefObject<LabConsoleHandle>;
  /** When the learner opened it. */
  startedAt: number;
}

/** What has the focus inside an element, if anything does. */
const focusIn = (element: HTMLElement) => {
  const focused = document.activeElement;
  return focused instanceof HTMLElement && element.contains(focused)
    ? focused
    : null;
};

/** The place of one console in a window. The window that draws it gets the picture. */
function ConsolePlace({ part, shown }: { part: LabPart; shown: boolean }) {
  const place = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    place.current?.append(part.host);
    return () => {
      // This runs while the old window is still on the page. An element that is
      // taken off it loses the focus, and the machine misses keys let go later.
      part.held = focusIn(part.host);
      part.handle.current?.releaseKeys();
    };
  }, [part]);
  return (
    <div
      ref={place}
      style={{
        position: 'absolute',
        inset: 0,
        visibility: shown ? undefined : 'hidden',
      }}
    />
  );
}

export interface LabWindowHandle extends LabFrameHandle {
  host: HTMLElement;
}

interface LabWindowProps
  extends Omit<
    LabFrameProps,
    | 'children'
    | 'onRaise'
    | 'onFullScreenChange'
    | 'onReconnect'
    | 'onFocusConsole'
    | 'onPaste'
    | 'onCtrlAltDel'
    | 'onKeyboardToggle'
    | 'startedAt'
  > {
  /** Where the window stands, or null while its place is not there yet. */
  place: HTMLElement | null;
  hidden: boolean;
  parts: { id: string; part: LabPart }[];
  onRaise?: () => void;
  onFullScreenChange: (on: boolean) => void;
}

/**
 * A lab window in one element, which moves between the lesson and the page. The
 * same element fills the screen, so everything in the window goes along.
 */
export const LabWindow = forwardRef<LabWindowHandle, LabWindowProps>(
  function LabWindow(
    { place, hidden, parts, onRaise, onFullScreenChange, ...frame },
    ref,
  ) {
    const displayToaster = useToaster();
    const [host] = useState(() => document.createElement('div'));
    const labFrame = useRef<LabFrameHandle>(null);
    /** What had the focus when the window was taken off the page. */
    const held = useRef<HTMLElement | null>(null);
    useImperativeHandle(
      ref,
      () => ({
        host,
        focusHeader: () => labFrame.current?.focusHeader(),
        focusConsole: () => labFrame.current?.focusConsole(),
      }),
      [host],
    );

    useLayoutEffect(() => {
      host.style.visibility = hidden ? 'hidden' : '';
    }, [host, hidden]);

    const latest = useRef({ parts, onRaise, onFullScreenChange });
    useLayoutEffect(() => {
      latest.current = { parts, onRaise, onFullScreenChange };
    });

    useLayoutEffect(() => {
      if (!place || host.parentElement === place) return;
      const focused = focusIn(host) ?? held.current;
      held.current = null;
      latest.current.parts.forEach(({ part }) =>
        part.handle.current?.releaseKeys(),
      );
      place.append(host);
      // On the page itself the window is fixed and must not make the page longer.
      host.style.height = place === document.body ? '' : '100%';
      focused?.focus({ preventScroll: true });
    }, [host, place]);

    // A console that came from another window gets its focus back once this one
    // is on the page.
    useLayoutEffect(() => {
      if (!host.isConnected) return;
      parts.forEach(({ part }) => {
        part.held?.focus({ preventScroll: true });
        part.held = null;
      });
    });

    useEffect(() => {
      // The picture is drawn from elsewhere, so React sends its events elsewhere.
      const raise = () => latest.current.onRaise?.();
      const changed = () =>
        latest.current.onFullScreenChange(document.fullscreenElement === host);
      host.addEventListener('pointerdown', raise, true);
      host.addEventListener('focusin', raise, true);
      document.addEventListener('fullscreenchange', changed);
      return () => {
        host.removeEventListener('pointerdown', raise, true);
        host.removeEventListener('focusin', raise, true);
        document.removeEventListener('fullscreenchange', changed);
        // React in development ends and starts the effects of a new window once
        // more, and the window has to come back with its focus.
        held.current = focusIn(host);
        // Any earlier, the consoles in it could not note what had the focus.
        host.remove();
      };
    }, [host]);

    const active = parts.find(({ id }) => id === frame.activeId)?.part;
    return createPortal(
      <LabFrame
        {...frame}
        hidden={hidden}
        ref={labFrame}
        startedAt={active?.startedAt}
        onFullScreenChange={
          document.fullscreenEnabled
            ? (on) => {
                if (!on) {
                  document
                    .exitFullscreen()
                    .catch(() => onFullScreenChange(false));
                  return;
                }
                // The page gets its new size before it tells about full screen.
                onFullScreenChange(true);
                host.requestFullscreen().catch(() => {
                  onFullScreenChange(false);
                  displayToaster({
                    message: 'Full screen is not allowed here.',
                    severity: 'warning',
                  });
                });
              }
            : undefined
        }
        onReconnect={() => active?.handle.current?.reconnect()}
        onFocusConsole={() => active?.handle.current?.focus()}
        onPaste={() => active?.handle.current?.paste()}
        onCtrlAltDel={() => active?.handle.current?.ctrlAltDel()}
        onKeyboardToggle={() => active?.handle.current?.toggleKeyboard()}
      >
        {parts.map(({ id, part }) => (
          <ConsolePlace key={id} part={part} shown={id === frame.activeId} />
        ))}
      </LabFrame>,
      host,
    );
  },
);
