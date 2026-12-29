import { useLayoutEffect, useRef, type ReactNode } from 'react';
import {
  Panel,
  PanelResizeHandle,
  type ImperativePanelHandle,
} from 'react-resizable-panels';

/** Capture the range before focus moves away from the slide. */
function slideSelection({ target, relatedTarget }: FocusEvent) {
  if (!(target instanceof HTMLElement) || !target.isContentEditable) return;
  const slide = target.closest<HTMLElement>('[data-slide-mark]');
  const selection = window.getSelection();
  if (!slide || !selection) return;
  const { anchorNode, anchorOffset, focusNode, focusOffset } = selection;
  if (
    !anchorNode ||
    !focusNode ||
    !target.contains(anchorNode) ||
    !target.contains(focusNode)
  )
    return;
  const body = target.closest('.mdxeditor-root-contenteditable') ?? target;
  const text = body.textContent;
  const mark = slide.dataset.slideMark;
  return {
    opener: relatedTarget,
    restore() {
      if (
        !slide.isConnected ||
        slide.dataset.slideMark !== mark ||
        body.textContent !== text ||
        anchorOffset >
          (anchorNode.nodeValue?.length ?? anchorNode.childNodes.length) ||
        focusOffset >
          (focusNode.nodeValue?.length ?? focusNode.childNodes.length) ||
        !target.contains(anchorNode) ||
        !target.contains(focusNode)
      )
        return false;
      target.focus();
      if (document.activeElement !== target) return false;
      selection.setBaseAndExtent(
        anchorNode,
        anchorOffset,
        focusNode,
        focusOffset,
      );
      return true;
    },
  };
}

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
  const previous = useRef<ReturnType<typeof slideSelection>>();
  const opener = useRef<Element | null>(null);
  useLayoutEffect(() => {
    const remember = (event: FocusEvent) => {
      const field = event.target;
      if (!(field instanceof HTMLElement)) return;
      if (
        open &&
        (content.current?.contains(field) || field === opener.current)
      )
        return;
      if (open && field.matches('input, textarea, select')) {
        previous.current = {
          opener: event.relatedTarget,
          restore() {
            field.focus();
            return document.activeElement === field;
          },
        };
      } else previous.current = slideSelection(event);
    };
    document.addEventListener('focusout', remember, true);
    return () => document.removeEventListener('focusout', remember, true);
  }, [open]);

  const panel = useRef<ImperativePanelHandle>(null);
  const content = useRef<HTMLDivElement>(null);
  const size = useRef(defaultSize);
  const isShown = useRef(false);

  useLayoutEffect(() => {
    if (open) {
      opener.current = document.activeElement;
      if (previous.current?.opener !== opener.current)
        previous.current = undefined;
      panel.current?.resize(size.current);
      isShown.current = true;
      return;
    }
    if (!isShown.current) return;
    isShown.current = false;
    const button = opener.current;
    opener.current = null;
    const selection = previous.current;
    previous.current = undefined;
    if (
      !content.current?.contains(document.activeElement) &&
      document.activeElement !== button
    )
      return;
    if (!selection?.restore() && button instanceof HTMLElement) button.focus();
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
          if (isShown.current && next > 0) size.current = next;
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
