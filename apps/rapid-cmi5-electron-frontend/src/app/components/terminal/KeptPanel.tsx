import { useLayoutEffect, useRef, type ReactNode } from 'react';
import {
  Panel,
  PanelResizeHandle,
  type ImperativePanelHandle,
} from 'react-resizable-panels';

interface KeptPanelProps {
  open: boolean;
  direction: 'horizontal' | 'vertical';
  /** The sizes are percentages of the group. */
  defaultSize: number;
  minSize: number;
  maxSize: number;
  children: ReactNode;
}

/**
 * The last panel of a group, with the handle before it. Its content stays on
 * the page while it is hidden, so that a session in it goes on.
 */
export function KeptPanel({
  open,
  direction,
  defaultSize,
  minSize,
  maxSize,
  children,
}: KeptPanelProps) {
  const panel = useRef<ImperativePanelHandle>(null);
  const content = useRef<HTMLDivElement>(null);
  const size = useRef(defaultSize);
  const isShown = useRef(false);

  useLayoutEffect(() => {
    if (!open) return undefined;
    const opener = document.activeElement;
    const shownContent = content.current;
    panel.current?.resize(size.current);
    isShown.current = true;
    return () => {
      isShown.current = false;
      // Focus would be lost in the hidden panel, so it goes back to the button.
      if (
        shownContent?.contains(document.activeElement) &&
        opener instanceof HTMLElement
      )
        opener.focus();
    };
  }, [open]);

  return (
    <>
      <PanelResizeHandle
        disabled={!open}
        style={{
          display: open ? undefined : 'none',
          [direction === 'horizontal' ? 'width' : 'height']: 1,
          backgroundColor: 'grey',
          opacity: 0.4,
          cursor: direction === 'horizontal' ? 'col-resize' : 'row-resize',
        }}
      />
      <Panel
        ref={panel}
        defaultSize={open ? defaultSize : 0}
        // Limits of zero hide the panel, and no drag can do that by accident.
        minSize={open ? minSize : 0}
        maxSize={open ? maxSize : 0}
        onResize={(next) => {
          if (isShown.current) size.current = next;
        }}
        // Without a position, hidden labels in the panel would widen the page.
        style={{ overflow: 'hidden', position: 'relative' }}
      >
        <div
          ref={content}
          style={{
            height: '100%',
            // Nothing in a hidden panel can be reached with Tab or read aloud.
            visibility: open ? 'visible' : 'hidden',
          }}
        >
          {children}
        </div>
      </Panel>
    </>
  );
}
