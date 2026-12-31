import { OPEN_INSERT_AFTER } from '../../editors/insertAfter';
import { controlSizes, BlockPropertiesContext } from '@rapid-cmi5/ui';
import { GripVertical, Plus } from 'lucide-react';
import './styles/draggable-block.css';

import React, {
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import {
  $getNodeByKey,
  $getSelection,
  $isNodeSelection,
  $isRangeSelection,
  type LexicalEditor,
  type LexicalNode,
  $getRoot,
  getNearestEditorFromDOMNode,
} from 'lexical';
import { BlockActions, type MenuTarget } from './BlockActions';
import { blockUpdate, changeBlock } from './blockCommands';
import { describeBlock } from '../properties/blockInfo';
import {
  findKeyForDOMElement,
  findScrollableParent,
  getTopLevelBlock,
  scrollContainer,
} from './methods';
import { SCROLL_ZONE, SCROLL_SPEED } from './constants';

function selectedBlock(field: LexicalEditor) {
  const key = field.getEditorState().read(() => {
    const selection = $getSelection();
    const top = (node: LexicalNode) => {
      while (node.getParent() && node.getParent() !== $getRoot())
        node = node.getParentOrThrow();
      return node.getParent() === $getRoot() ? node.getKey() : undefined;
    };
    if ($isNodeSelection(selection)) {
      const nodes = selection.getNodes();
      if (nodes.length === 1) return top(nodes[0]);
    } else if ($isRangeSelection(selection)) {
      const start = top(selection.anchor.getNode());
      if (start && start === top(selection.focus.getNode())) return start;
    }
    return undefined;
  });
  return key ? field.getElementByKey(key) : null;
}

/** A single pair of controls follows the block under the pointer or keyboard cursor. */
export function DraggableBlockHandle() {
  const [editor] = useLexicalComposerContext();
  const pane = useContext(BlockPropertiesContext);
  const grip = useRef<HTMLButtonElement>(null);
  const owner = useRef(editor);
  const [menu, setMenu] = useState<MenuTarget | null>(null);
  const marked = useRef<HTMLElement | null>(null);
  const mark = useCallback((block: HTMLElement | null) => {
    marked.current?.removeAttribute('data-rc-grip-target');
    marked.current = block;
    block?.setAttribute('data-rc-grip-target', '');
  }, []);
  const down = useRef<{ x: number; y: number } | null>(null);
  const didDrag = useRef(false);
  const handleRef = useRef<HTMLDivElement>(null);
  const dropLineRef = useRef<HTMLDivElement>(null);
  const ghostRef = useRef<HTMLElement | null>(null);
  const hoveredBlockRef = useRef<HTMLElement | null>(null);
  const hoveredKeyRef = useRef<string | null>(null);
  const draggedKeyRef = useRef<string | null>(null);
  const isDraggingRef = useRef(false);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollContainerRef = useRef<HTMLElement | Window | null>(null);
  const scrollRafRef = useRef<number | null>(null);
  /** Cancels any in-progress auto-scroll RAF loop. */
  const stopAutoScroll = () => {
    if (scrollRafRef.current !== null) {
      cancelAnimationFrame(scrollRafRef.current);
      scrollRafRef.current = null;
    }
  };

  /**
   * Starts a `requestAnimationFrame` loop that scrolls `scrollContainerRef`
   * by `SCROLL_SPEED` px per frame in the given `direction`.
   * Replaces any existing scroll loop.
   */
  const startAutoScroll = (direction: 'up' | 'down') => {
    stopAutoScroll();
    const tick = () => {
      if (!isDraggingRef.current || !scrollContainerRef.current) return;
      scrollContainer(
        scrollContainerRef.current,
        direction === 'down' ? SCROLL_SPEED : -SCROLL_SPEED,
      );
      scrollRafRef.current = requestAnimationFrame(tick);
    };
    scrollRafRef.current = requestAnimationFrame(tick);
  };

  /**
   * Tears down all drag state after a drop or cancellation:
   * - Stops auto-scroll.
   * - Removes the ghost clone from the DOM.
   * - Strips the `rc5-dragging-block` opacity class from the source block.
   * - Hides the handle and drop-line.
   * - Resets all drag-related refs.
   */
  const cleanupDrag = () => {
    stopAutoScroll();
    mark(null);
    isDraggingRef.current = false;

    if (hoveredBlockRef.current) {
      hoveredBlockRef.current.classList.remove('rc5-dragging-block');
    }
    if (ghostRef.current) {
      ghostRef.current.remove();
      ghostRef.current = null;
    }

    draggedKeyRef.current = null;
    hoveredBlockRef.current = null;
    hoveredKeyRef.current = null;
    scrollContainerRef.current = null;

    if (handleRef.current) handleRef.current.style.display = 'none';
    if (dropLineRef.current) dropLineRef.current.style.display = 'none';
  };

  /**
   * Keeps the insert and drag buttons beside the first line of the block.
   */
  const positionHandle = useCallback(
    (blockEl: HTMLElement) => {
      const handle = handleRef.current;
      if (!handle) return;
      if (!blockEl.isConnected) {
        handle.style.display = 'none';
        return;
      }

      // Use the form bounds to position the handle for an activity.
      const activityTarget = blockEl.querySelector('.no-paper-form form.form');
      const rect =
        activityTarget !== null
          ? activityTarget.getBoundingClientRect()
          : blockEl.getBoundingClientRect();
      // The fixed controls escape the slide's clipping when its first line scrolls away.
      const viewport = blockEl.closest('.mdxeditor-diff-source-wrapper');
      const isAbove =
        !!viewport && rect.top < viewport.getBoundingClientRect().top;
      if (isAbove && !handle.querySelector(':focus-visible')) {
        handle.style.display = 'none';
        return;
      }
      // Keep nested grips in the slide gutter so they do not cover neighbouring controls.
      const root = editor.getRootElement();
      const outer = root && getTopLevelBlock(root, blockEl);
      const edge = outer?.getBoundingClientRect().left ?? rect.left;
      const leftOffset = 6;

      handle.style.display = 'flex';
      // A button that the keyboard is on is only invisible, or the page would lose the focus.
      handle.style.opacity = isAbove ? '0' : '';
      handle.style.pointerEvents = isAbove ? 'none' : '';
      const left = Math.min(edge, rect.left) - handle.offsetWidth - leftOffset;
      const narrow = left < 0;
      handle.toggleAttribute('data-narrow', narrow);
      handle.style.top = `${narrow ? Math.max(viewport?.getBoundingClientRect().top ?? 0, rect.top - handle.offsetHeight) : rect.top}px`;
      // Nested tools share this row with the outer block's settings on phones.
      const reserve =
        outer !== blockEl && rect.width >= 2 * handle.offsetWidth
          ? handle.offsetWidth
          : 0;
      handle.style.left = `${narrow ? Math.max(0, rect.right - handle.offsetWidth - reserve) : left}px`;
    },
    [editor],
  );

  useEffect(
    () => () => {
      mark(null);
      ghostRef.current?.remove();
      if (scrollRafRef.current !== null)
        cancelAnimationFrame(scrollRafRef.current);
    },
    [mark],
  );
  useEffect(() => {
    /** Clears any pending hide timer so the handle stays visible. */
    const cancelHide = () => {
      if (hideTimerRef.current !== null) {
        clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
    };

    /**
     * Schedules the handle to be hidden after 250 ms.
     * No-op while a drag is in progress so the handle doesn't flicker.
     */
    const hideHandle = () => {
      if (isDraggingRef.current) return;
      cancelHide();
      hideTimerRef.current = setTimeout(() => {
        // A button that the keyboard is on stays, or the page would lose the focus.
        if (handleRef.current?.querySelector(':focus-visible')) return;
        hoveredBlockRef.current = null;
        hoveredKeyRef.current = null;
        if (handleRef.current) handleRef.current.style.display = 'none';
      }, 250);
    };

    if (menu) return;
    const show = (element: Element | null) => {
      const root = editor.getRootElement();
      if (!root || !element || !root.contains(element)) return false;
      // Only fields that accept blocks can own a drag or a move.
      const body = element.closest('[data-rc-block-field]');
      const field = body ? getNearestEditorFromDOMNode(body) : editor;
      if (!field?.isEditable()) return false;
      const fieldRoot = field.getRootElement();
      const block = fieldRoot && getTopLevelBlock(fieldRoot, element);
      if (!block) return false;
      if (block === hoveredBlockRef.current && owner.current === field) {
        cancelHide();
        positionHandle(block);
        return true;
      }
      const key = findKeyForDOMElement(field, block);
      if (!key) return false;
      const name = field.getEditorState().read(() => {
        const node = $getNodeByKey(key);
        return node && describeBlock(node).name;
      });
      if (!name || !grip.current) return false;
      cancelHide();
      if (marked.current) mark(block);
      owner.current = field;
      hoveredBlockRef.current = block;
      hoveredKeyRef.current = key;
      grip.current.setAttribute('aria-label', name + ' block actions');
      positionHandle(block);
      return true;
    };
    const onMouseMove = (e: MouseEvent) => {
      if (isDraggingRef.current || down.current) return;

      const editorRoot = editor.getRootElement();
      if (!editorRoot) return;

      const handle = handleRef.current;
      if (handle && handle.matches(':hover')) {
        cancelHide();
        return;
      }

      // Keep the gutter reachable across padding and neighbouring columns.
      // Moving away from the grip or above the row exposes the container again.
      const current = hoveredBlockRef.current;
      if (current?.isConnected && handle && handle.style.display !== 'none') {
        const block = current.getBoundingClientRect();
        const buttons = handle.getBoundingClientRect();
        const left = buttons.right <= block.left;
        const towardGrip = left
          ? e.movementX <= 0 &&
            e.clientX >= buttons.left &&
            e.clientX <= block.left
          : e.movementY <= 0 &&
            e.clientY >= buttons.top &&
            e.clientY <= block.top &&
            e.clientX >= block.left &&
            e.clientX <= buttons.right;
        if (
          towardGrip &&
          e.clientY >= Math.min(block.top, buttons.top) &&
          e.clientY <= Math.max(block.bottom, buttons.bottom)
        ) {
          cancelHide();
          return;
        }
      }
      if (!show(e.target instanceof Element ? e.target : null)) hideHandle();
    };

    const onScroll = () => {
      if (!isDraggingRef.current && hoveredBlockRef.current) {
        positionHandle(hoveredBlockRef.current);
      }
    };

    const onSelection = () => {
      const active = document.activeElement;
      if (!active || isDraggingRef.current || down.current) return;
      // A delayed selection event must not replace a menu the pointer has reached.
      if (
        hoveredBlockRef.current?.matches(':hover') ||
        handleRef.current?.matches(':hover')
      )
        return;
      const field = getNearestEditorFromDOMNode(active);
      if (field && active === field.getRootElement())
        show(selectedBlock(field));
    };
    const touch = (event: PointerEvent) => {
      if (event.pointerType === 'touch' && event.target instanceof Element)
        show(event.target);
    };
    const keys = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        !(event.target instanceof HTMLElement)
      )
        return;
      const target = event.target;
      if (!editor.getRootElement()?.contains(target)) return;
      const field = getNearestEditorFromDOMNode(target);
      if (!field?.isEditable()) return;
      const content =
        target === field.getRootElement() &&
        (field === editor || target.hasAttribute('data-rc-block-field'));
      if (event.altKey && event.shiftKey && event.code === 'KeyB') {
        // A form or code editor belongs to its enclosing decorator. Its own cursor
        // does not give the surrounding Lexical editor a new selection.
        const block = content ? selectedBlock(field) : target;
        if (!show(block)) return;
        const current = hoveredBlockRef.current;
        if (!current) return;
        const viewport = current.closest('.mdxeditor-diff-source-wrapper');
        const bounds = viewport?.getBoundingClientRect();
        const top = current.getBoundingClientRect().top;
        if (viewport && bounds && (top < bounds.top || top >= bounds.bottom)) {
          // Leave a line above the grip so fractional scroll offsets cannot clip it.
          viewport.scrollBy({
            top: top - bounds.top - controlSizes.compact,
            behavior: 'instant',
          });
          positionHandle(current);
        }
        // A late selection change can otherwise take focus back from the grip.
        if (content) field.blur();
        grip.current?.focus({ preventScroll: true });
        event.preventDefault();
        event.stopPropagation();
      } else if (event.key === 'Delete' && content) {
        const key = field.getEditorState().read(() => {
          const selection = $getSelection();
          if (!$isNodeSelection(selection) || selection.getNodes().length !== 1)
            return;
          const [node] = selection.getNodes();
          return node.getParent() === $getRoot() ? node.getKey() : undefined;
        });
        if (!key) return;
        event.preventDefault();
        event.stopPropagation();
        changeBlock(field, key, 'delete', pane?.removers?.get(key));
      }
    };
    // Motion over an embedded document never bubbles to the slide.
    const enterFrame = (event: PointerEvent) => {
      if (!isDraggingRef.current && event.target instanceof HTMLIFrameElement)
        show(event.target);
    };
    document.addEventListener('pointerover', enterFrame, true);
    document.addEventListener('keydown', keys, true);
    document.addEventListener('pointerdown', touch, true);
    document.addEventListener('selectionchange', onSelection);
    document.addEventListener('mousemove', onMouseMove);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      cancelHide();
      document.removeEventListener('pointerover', enterFrame, true);
      document.removeEventListener('keydown', keys, true);
      document.removeEventListener('pointerdown', touch, true);
      document.removeEventListener('selectionchange', onSelection);
      document.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [editor, mark, menu, pane?.removers, positionHandle]);

  /**
   * Initiates a drag operation when the handle is pressed.
   *
   * - Captures the pointer so move/up events keep firing even if the cursor leaves the handle.
   * - Clones the hovered block as a fixed-position ghost that follows the cursor.
   * - Marks the source block with `rc5-dragging-block` to visually indicate it is being moved.
   * - Resolves the nearest scrollable ancestor once so `onPointerMove` can auto-scroll it.
   */
  const onPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 || !e.isPrimary) return;
    didDrag.current = false;
    down.current = { x: e.clientX, y: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const beginDrag = (e: React.PointerEvent<HTMLButtonElement>) => {
    const blockEl = hoveredBlockRef.current;
    const key = hoveredKeyRef.current;
    if (!blockEl || !key) return;

    e.preventDefault();
    didDrag.current = true;

    draggedKeyRef.current = key;
    isDraggingRef.current = true;

    // Keep scrolling in the field where the drag started.
    const editorRoot = owner.current.getRootElement();
    scrollContainerRef.current = editorRoot
      ? findScrollableParent(editorRoot)
      : window;

    const ghost = blockEl.cloneNode(true);
    if (!(ghost instanceof HTMLElement)) return;
    ghost.inert = true;
    const rect = blockEl.getBoundingClientRect();
    ghost.style.cssText = `
    position: fixed;
    top: ${rect.top}px;
    left: ${rect.left}px;
    width: ${rect.width}px;
    opacity: 0.5;
    pointer-events: none;
    z-index: 9999;
    box-sizing: border-box;
  `;
    document.body.appendChild(ghost);
    ghostRef.current = ghost;

    blockEl.classList.add('rc5-dragging-block');
    if (handleRef.current) handleRef.current.style.opacity = '0';
  };

  /**
   * Positions the blue drop-indicator line above or below the block currently under the cursor.
   *
   * Temporarily hides the ghost before calling `elementFromPoint` so the ghost itself
   * doesn't intercept the hit-test. The line is hidden when the cursor is over the
   * block being dragged (no-op reorder).
   *
   * @param clientX - Current cursor X in viewport coordinates.
   * @param clientY - Current cursor Y in viewport coordinates.
   */
  const updateDropLine = (clientX: number, clientY: number) => {
    const editorRoot = owner.current.getRootElement();
    if (!editorRoot) return;

    const ghost = ghostRef.current;
    if (ghost) ghost.style.display = 'none';
    const elUnder = document.elementFromPoint(clientX, clientY);
    if (ghost) ghost.style.display = '';

    const blockEl = getTopLevelBlock(editorRoot, elUnder);
    const dropLine = dropLineRef.current;
    if (!blockEl || !dropLine) {
      if (dropLine) dropLine.style.display = 'none';
      return;
    }

    const targetKey = findKeyForDOMElement(owner.current, blockEl);
    if (targetKey && targetKey === draggedKeyRef.current) {
      dropLine.style.display = 'none';
      return;
    }

    const rect = blockEl.getBoundingClientRect();
    const isAbove = clientY < rect.top + rect.height / 2;
    dropLine.style.display = 'block';
    dropLine.style.top = `${isAbove ? rect.top - 2 : rect.bottom - 1}px`;
    dropLine.style.left = `${rect.left}px`;
    dropLine.style.width = `${rect.width}px`;
  };

  /**
   * Handles pointer movement during a drag.
   *
   * - Moves the ghost clone to follow the cursor.
   * - Updates the drop-indicator line position.
   * - Triggers auto-scroll when the cursor enters the `SCROLL_ZONE` near the viewport edges.
   */
  const onPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (
      !isDraggingRef.current &&
      down.current &&
      Math.hypot(e.clientX - down.current.x, e.clientY - down.current.y) > 5
    )
      beginDrag(e);
    if (!isDraggingRef.current) return;

    const ghost = ghostRef.current;
    if (ghost) {
      ghost.style.top = `${e.clientY - 12}px`;
      ghost.style.left = `${e.clientX + 16}px`;
    }

    updateDropLine(e.clientX, e.clientY);

    // Auto-scroll when cursor is near viewport edges
    const vh = window.innerHeight;
    if (e.clientY < SCROLL_ZONE) {
      startAutoScroll('up');
    } else if (e.clientY > vh - SCROLL_ZONE) {
      startAutoScroll('down');
    } else {
      stopAutoScroll();
    }
  };

  /**
   * Commits the reorder on drop.
   *
   * Detects the block under the cursor (hiding the ghost first to avoid hit-test
   * interference), then calls `owner.current.update()` to move the dragged Lexical node
   * before or after the target node depending on which half of the target was hit.
   * Always calls `cleanupDrag` regardless of whether a valid target was found.
   */
  const onPointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    down.current = null;
    if (!isDraggingRef.current) return;

    const editorRoot = owner.current.getRootElement();
    const draggedKey = draggedKeyRef.current;

    if (editorRoot && draggedKey) {
      const ghost = ghostRef.current;
      if (ghost) ghost.style.display = 'none';
      const elUnder = document.elementFromPoint(e.clientX, e.clientY);
      if (ghost) ghost.style.display = '';

      const blockEl = getTopLevelBlock(editorRoot, elUnder);
      if (blockEl) {
        const targetKey = findKeyForDOMElement(owner.current, blockEl);
        if (targetKey && targetKey !== draggedKey) {
          const rect = blockEl.getBoundingClientRect();
          const isAbove = e.clientY < rect.top + rect.height / 2;

          const field = owner.current;
          field.update(() => {
            const draggedNode = $getNodeByKey(draggedKey);
            const targetNode = $getNodeByKey(targetKey);
            if (!draggedNode || !targetNode) return;
            if (isAbove) {
              targetNode.insertBefore(draggedNode);
            } else {
              targetNode.insertAfter(draggedNode);
            }
          }, blockUpdate(field));
        }
      }
    }

    cleanupDrag();
  };

  /** Cancels the drag and cleans up state if the pointer event is interrupted (e.g. focus loss). */
  const onPointerCancel = () => {
    down.current = null;
    cleanupDrag();
  };

  return (
    <>
      <div ref={handleRef} className="rc5-block-actions">
        <button
          type="button"
          aria-label="Insert after block"
          aria-haspopup="dialog"
          onClick={({ currentTarget }) => {
            const root = editor.getRootElement();
            const button =
              root && getTopLevelBlock(root, hoveredBlockRef.current);
            const after = button && findKeyForDOMElement(editor, button);
            if (button && after)
              editor.dispatchCommand(OPEN_INSERT_AFTER, {
                button,
                after,
                // The mouse has left the block, so the buttons are away by now.
                returnFocus: () => {
                  hoveredBlockRef.current = button;
                  hoveredKeyRef.current = after;
                  positionHandle(button);
                  currentTarget.focus({ preventScroll: true });
                },
              });
          }}
        >
          <Plus size={controlSizes.smallIcon} />
        </button>
        <button
          type="button"
          ref={grip}
          aria-haspopup="menu"
          aria-expanded={Boolean(menu)}
          aria-keyshortcuts="Alt+Shift+B"
          onPointerEnter={() => mark(hoveredBlockRef.current)}
          onPointerLeave={(event) => {
            if (!menu && !event.currentTarget.matches(':focus')) mark(null);
          }}
          onFocus={() => mark(hoveredBlockRef.current)}
          onBlur={() => {
            if (!menu) mark(null);
          }}
          onClick={(event) => {
            if (didDrag.current && event.detail) return;
            const key = hoveredKeyRef.current;
            if (key) {
              mark(hoveredBlockRef.current);
              setMenu({
                editor: owner.current,
                key,
                button: event.currentTarget,
              });
            }
          }}
          onKeyDown={(event) => {
            const key = hoveredKeyRef.current;
            if (key && event.key === 'Delete') {
              event.preventDefault();
              changeBlock(
                owner.current,
                key,
                'delete',
                pane?.removers?.get(key),
              );
            }
          }}
          className="rc5-drag-handle"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerCancel}
          title="Drag to reorder"
          style={{ touchAction: 'none' }}
        >
          <GripVertical
            size={controlSizes.smallIcon}
            data-testid="DragIndicatorIcon"
          />
        </button>
      </div>
      {menu && (
        <BlockActions
          target={menu}
          close={() => {
            mark(null);
            setMenu(null);
          }}
        />
      )}
      <div ref={dropLineRef} className="rc5-drag-drop-line" />
    </>
  );
}
