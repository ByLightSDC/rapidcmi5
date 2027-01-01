import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import {
  Panel,
  PanelResizeHandle,
  type ImperativePanelHandle,
} from 'react-resizable-panels';
import { editingAreaMinWidth } from './shellLayout';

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

export interface KeptPanelProps {
  /** Names the panel while it covers the slide. */
  label: string;
  open: boolean;
  direction: 'horizontal' | 'vertical';
  /** The sizes are percentages of the group. */
  defaultSize: number;
  minSize: number;
  maxSize: number;
  /** The content can depend on whether the panel covers the slide. */
  children: ReactNode | ((covers: boolean) => ReactNode);
}

/**
 * The last panel of a group, with the handle before it. Its content stays on
 * the page while it is hidden, so that a session in it goes on.
 */
export function KeptPanel({
  label,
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
  const size = useRef<number>();
  const isShown = useRef(false);
  const [narrow, setNarrow] = useState(false);
  const sheet = open && narrow;

  // The panel keeps its share beneath the sheet so the measured width stays
  // the same when the terminal covers the editor.
  useLayoutEffect(() => {
    if (!open || direction !== 'horizontal') return undefined;
    const workspace =
      content.current?.closest('[data-panel-group]')?.firstElementChild;
    if (!(workspace instanceof HTMLElement)) return undefined;
    const observer = new ResizeObserver(() => measure());
    const projects = new MutationObserver(() => {
      if (document.getElementById('workspace-editor')) measure();
    });
    let observed: HTMLElement | undefined;
    const measure = () => {
      const editor =
        workspace.querySelector<HTMLElement>('#workspace-editor') ?? workspace;
      if (editor !== observed) {
        observer.disconnect();
        projects.disconnect();
        observer.observe(editor);
        observed = editor;
        if (editor === workspace)
          projects.observe(workspace, { childList: true, subtree: true });
      }
      const cover = editor.clientWidth < editingAreaMinWidth;
      if (cover && workspace.contains(document.activeElement)) {
        const input = Array.from(
          content.current?.querySelectorAll<HTMLElement>(
            'textarea:not([aria-hidden])',
          ) ?? [],
        ).find((element) => element.getClientRects().length);
        (input ?? content.current)?.focus();
      }
      workspace.inert = cover;
      setNarrow(cover);
    };
    measure();
    return () => {
      observer.disconnect();
      projects.disconnect();
      workspace.inert = false;
    };
  }, [open, direction]);

  useLayoutEffect(() => {
    if (open) {
      if (isShown.current) return;
      opener.current = document.activeElement;
      if (previous.current?.opener !== opener.current)
        previous.current = undefined;
      panel.current?.resize(size.current ?? defaultSize);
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
  }, [open, defaultSize]);

  return (
    <>
      <PanelResizeHandle
        disabled={!open || sheet}
        style={{
          display: open ? undefined : 'none',
          visibility: sheet ? 'hidden' : undefined,
          [direction === 'horizontal' ? 'width' : 'height']: 1,
          backgroundColor: 'var(--rc-divider)',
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
        style={{ overflow: 'hidden', position: sheet ? 'static' : 'relative' }}
      >
        <div
          ref={content}
          tabIndex={-1}
          role={sheet ? 'dialog' : undefined}
          aria-label={sheet ? label : undefined}
          style={{
            ...(sheet && { position: 'absolute', inset: 0, zIndex: 1 }),
            height: '100%',
            // Nothing in a hidden panel can be reached with Tab or read aloud.
            visibility: open ? 'visible' : 'hidden',
          }}
        >
          {typeof children === 'function' ? children(sheet) : children}
        </div>
      </Panel>
    </>
  );
}
