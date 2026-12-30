import { useLayoutEffect, useRef, useState } from 'react';
import { editorBar, maxSlideWidth$, toolbarRect$ } from '@rapid-cmi5/ui';

/** Blocks need the edges of the slide even when the controls span the outline. */
export function useToolbarLayout(
  slot: HTMLElement | null | undefined,
  actions: HTMLElement | null | undefined,
) {
  const marker = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(Number.POSITIVE_INFINITY);
  const [compact, setCompact] = useState(false);

  useLayoutEffect(() => {
    const pane = marker.current?.parentElement;
    const bar = row.current;
    const chrome = slot?.parentElement;
    const header = actions?.closest('header');
    if (!pane || !bar) return;

    const measure = () => {
      const slide = pane.getBoundingClientRect();
      const controls = bar.getBoundingClientRect();
      const bottom = Math.min(
        controls.bottom,
        chrome?.getBoundingClientRect().bottom ?? controls.bottom,
      );
      if (controls.width) setWidth(controls.width);
      if (header) setCompact(header.clientWidth < editorBar.headerCompact);
      if (!slide.width) return;
      toolbarRect$.value = new DOMRect(
        slide.left,
        Math.min(controls.top, bottom),
        slide.width,
        Math.max(0, bottom - controls.top),
      );
      document.documentElement.style.setProperty(
        '--panel-width',
        `${slide.left}px`,
      );
      document.documentElement.style.setProperty(
        '--rc-toolbar-bottom',
        `${bottom}px`,
      );
      maxSlideWidth$.value = slide.width;
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(pane);
    observer.observe(bar);
    if (header) observer.observe(header);
    if (chrome) observer.observe(chrome);
    chrome?.addEventListener('scroll', measure);
    return () => {
      observer.disconnect();
      chrome?.removeEventListener('scroll', measure);
      document.documentElement.style.removeProperty('--panel-width');
      document.documentElement.style.removeProperty('--rc-toolbar-bottom');
      toolbarRect$.value = null;
      maxSlideWidth$.value = null;
    };
  }, [slot, actions]);
  return { marker, row, width, compact };
}
