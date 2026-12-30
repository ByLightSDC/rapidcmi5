import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
} from 'react';
import type { LabRect } from './labTypes';
import type { LabSpace, RectChange } from './labRect';

const step = 12;
const largeStep = 48;

/** The size of the browser window that holds the element, kept up to date while it is needed. */
export function useWindowSpace(
  element: RefObject<HTMLElement>,
  needed: boolean,
): LabSpace {
  const [space, setSpace] = useState<LabSpace>(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
  }));
  useLayoutEffect(() => {
    const view = element.current?.ownerDocument.defaultView;
    if (!needed || !view) return undefined;
    const measure = () => {
      const headerBottom = view.document
        .querySelector('header[data-lesson-part]')
        ?.getBoundingClientRect().bottom;
      setSpace((before) =>
        before.width === view.innerWidth &&
        before.height === view.innerHeight &&
        before.headerBottom === headerBottom
          ? before
          : { width: view.innerWidth, height: view.innerHeight, headerBottom },
      );
    };
    measure();
    view.addEventListener('resize', measure);
    return () => view.removeEventListener('resize', measure);
  }, [element, needed]);
  return space;
}

/** Changes a place by dragging and by the arrow keys, while the window floats. */
export function useRectGrip(
  change: RectChange,
  rect: LabRect,
  space: LabSpace,
  onRectChange: (rect: LabRect) => void,
  floating: boolean,
) {
  const start = useRef<{
    pointer: number;
    x: number;
    y: number;
    rect: LabRect;
  } | null>(null);
  // The end of a drag is not reported once the window stops floating.
  useEffect(() => {
    if (!floating) start.current = null;
  }, [floating]);
  return {
    drag: {
      onPointerDown: (event: PointerEvent<HTMLElement>) => {
        // A second finger does not take over what the first one is moving.
        if (event.button !== 0 || start.current) return;
        start.current = {
          pointer: event.pointerId,
          x: event.clientX,
          y: event.clientY,
          rect,
        };
        // The console under the pointer would take the movement otherwise.
        event.currentTarget.setPointerCapture(event.pointerId);
      },
      onPointerMove: (event: PointerEvent<HTMLElement>) => {
        const from = start.current;
        if (event.pointerId !== from?.pointer || event.buttons !== 1) return;
        onRectChange(
          change(
            from.rect,
            event.clientX - from.x,
            event.clientY - from.y,
            space,
          ),
        );
      },
      onLostPointerCapture: (event: PointerEvent<HTMLElement>) => {
        if (event.pointerId === start.current?.pointer) start.current = null;
      },
    },
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const by = event.shiftKey ? largeStep : step;
      const moves: Record<string, [number, number]> = {
        ArrowLeft: [-by, 0],
        ArrowRight: [by, 0],
        ArrowUp: [0, -by],
        ArrowDown: [0, by],
      };
      const move = moves[event.key];
      if (!move) return;
      event.preventDefault();
      onRectChange(change(rect, move[0], move[1], space));
    },
  };
}
