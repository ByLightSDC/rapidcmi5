import { Box, Button, useMediaQuery } from '@mui/material';
import { ChangeBar, reviewLayout } from '@rapid-cmi5/ui';
import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react';
import type { TextPlace } from '../../state/dialogs/CourseBuilderTypes';
import { ChangeText, ShownChangesContext, type Change } from './changeMarks';
import { placeOfChange } from './textPlace';

/**
 * The page on which the marks of changes lie. It scrolls to the change that the
 * author steps to and shows the bar beside it. Whoever counts the changes keeps
 * the number of the current one.
 */
export function ChangesPage({
  changes,
  current,
  isChoice = false,
  isWide = false,
  onSelect,
  onEdit,
  viewKey,
  children,
}: {
  changes: readonly Change[];
  current?: number;
  /** Whether both sides are versions to choose from. */
  isChoice?: boolean;
  /** Whether two versions stand side by side. */
  isWide?: boolean;
  /** Without it the changes can be looked at, but none of them opens a bar. */
  onSelect?: (number: number | undefined) => void;
  onEdit?: (place: TextPlace) => void;
  /** Another value means that the marks were drawn again. */
  viewKey: string;
  children: ReactNode;
}) {
  const page = useRef<HTMLDivElement>(null);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [isByKey, setIsByKey] = useState(false);
  const isStill = useMediaQuery('(prefers-reduced-motion: reduce)', {
    noSsr: true,
  });
  const select = useCallback(
    (number: number, event: MouseEvent | KeyboardEvent) => {
      // A drag over marked words selects text and opens nothing.
      if (event.type === 'click' && document.getSelection()?.type === 'Range')
        return;
      setIsByKey(event.type === 'keydown');
      onSelect?.(number);
    },
    [onSelect],
  );
  const shown = useMemo(
    () => ({
      numbers: new Map(changes.map((change, number) => [change, number])),
      current,
      isChoice,
      onSelect: onSelect && select,
    }),
    [changes, current, isChoice, onSelect, select],
  );

  useLayoutEffect(() => {
    const marks =
      current === undefined
        ? undefined
        : page.current?.querySelectorAll<HTMLElement>(
            `[data-change="${current}"]`,
          );
    const mark = marks?.[marks.length - 1] ?? null;
    setAnchor(mark);
    const scroller = mark?.closest('[data-scroller]');
    if (!mark || !scroller || !page.current) return undefined;
    const show = (behavior: ScrollBehavior) => {
      const place = mark.getBoundingClientRect(),
        view = scroller.getBoundingClientRect();
      if (
        place.top < view.top + reviewLayout.stepMargin.top ||
        place.bottom > view.bottom - reviewLayout.stepMargin.bottom
      )
        mark.scrollIntoView({ block: 'center', behavior });
    };
    show(isStill ? 'auto' : 'smooth');
    if (typeof ResizeObserver === 'undefined') return undefined;
    // Pictures and diagrams load later and push the change away. It is followed
    // until the author does something.
    let height = page.current.scrollHeight;
    const observer = new ResizeObserver(() => {
      const next = page.current?.scrollHeight ?? height;
      if (next !== height) show('auto');
      height = next;
    });
    observer.observe(page.current);
    const stop = () => observer.disconnect();
    const events = ['wheel', 'pointerdown', 'keydown', 'touchmove'];
    for (const name of events)
      window.addEventListener(name, stop, { capture: true, passive: true });
    return () => {
      stop();
      for (const name of events)
        window.removeEventListener(name, stop, { capture: true });
    };
  }, [current, isStill, viewKey]);

  const close = (hadFocus: boolean) => {
    onSelect?.(undefined);
    if (!hadFocus) return;
    // Only one of the marks of a change takes the focus.
    page.current
      ?.querySelector<HTMLElement>(`[data-change="${current}"][tabindex]`)
      ?.focus();
  };
  const onClick = ({ target }: MouseEvent) => {
    if (!onSelect || !(target instanceof Element)) return;
    if (target.closest('[data-change], [data-change-bar], button, summary'))
      return;
    // A click on a picture opens the change that its line belongs to.
    const label = target
      .closest('[data-change-line]')
      ?.querySelector<HTMLElement>(':scope > [data-change]');
    if (label) label.click();
    else onSelect(undefined);
  };
  const change = current === undefined ? undefined : changes[current];
  return (
    <ShownChangesContext.Provider value={shown}>
      <Box
        ref={page}
        sx={isWide ? reviewLayout.pageOfTwo : reviewLayout.pageOfOne}
        onClick={onClick}
      >
        {anchor && change && onSelect && (
          <ChangeBar
            anchor={anchor}
            name="Change"
            isBeside={!anchor.matches('mark, del')}
            takesFocus={isByKey}
            onClose={close}
            actions={
              onEdit && (
                <Button
                  size="small"
                  color="inherit"
                  sx={reviewLayout.barAction}
                  onClick={() => {
                    const side = anchor.closest('section') ?? page.current;
                    if (side) onEdit(placeOfChange(side, anchor));
                  }}
                >
                  Edit
                </Button>
              )
            }
          >
            <ChangeText change={change} />
          </ChangeBar>
        )}
        {children}
      </Box>
    </ShownChangesContext.Provider>
  );
}
