import { useEffect, useRef, type ReactNode } from 'react';
import Popper, { type PopperProps } from '@mui/material/Popper';
import { styled } from '@mui/material/styles';
import { changeLayout } from '../../styles/theme/changes';

const Bar = styled('div')(changeLayout.bar);

/** The end of a marked phrase, which can go over several lines. */
function endOf(anchor: Element) {
  const lines = anchor.getClientRects();
  return lines[lines.length - 1] ?? anchor.getBoundingClientRect();
}

/**
 * A small bar at a change, with what changed in words and the actions for it.
 * It lies in the page behind the element that draws it, so that it scrolls with
 * the text and Tab reaches it from there.
 */
export function ChangeBar({
  anchor,
  name,
  isBeside = false,
  takesFocus = false,
  onClose,
  actions,
  children,
}: {
  anchor: HTMLElement;
  name: string;
  /** Whether it stands beside the anchor, for a name above a block, instead of below. */
  isBeside?: boolean;
  /** Whether the first action gets the focus, for a bar opened by a key. */
  takesFocus?: boolean;
  /** Tells whether the focus was in the bar and needs another place. */
  onClose: (hadFocus: boolean) => void;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const bar = useRef<HTMLDivElement>(null);
  const popper: PopperProps['popperRef'] = useRef(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    if (takesFocus)
      bar.current?.querySelector('button')?.focus({ preventScroll: true });
  }, [anchor, takesFocus]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const { target } = event;
      // A dialog or menu above the text closes first.
      if (
        target instanceof Element &&
        target.closest('[role=dialog],[role=menu]')
      )
        return;
      close.current(!!bar.current?.contains(document.activeElement));
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  // A picture or diagram that loads later moves the text under the bar.
  useEffect(() => {
    const text = bar.current?.parentElement?.parentElement;
    if (!text || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => popper.current?.update());
    for (const child of [text, ...Array.from(text.children)])
      observer.observe(child);
    return () => observer.disconnect();
  }, [anchor]);

  return (
    <Popper
      open
      disablePortal
      role="group"
      aria-label={name}
      placement={isBeside ? 'right' : 'bottom-start'}
      popperRef={popper}
      sx={changeLayout.barLayer}
      anchorEl={{
        getBoundingClientRect: () => endOf(anchor),
        contextElement: anchor,
      }}
      modifiers={[
        { name: 'offset', options: { offset: [0, changeLayout.barGap] } },
        {
          name: 'preventOverflow',
          options: { padding: changeLayout.barInset },
        },
      ]}
    >
      <Bar ref={bar} data-change-bar>
        <span>{children}</span>
        {actions}
      </Bar>
    </Popper>
  );
}
