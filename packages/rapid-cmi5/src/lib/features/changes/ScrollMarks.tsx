import { Box } from '@mui/material';
import { reviewLayout } from '@rapid-cmi5/ui';
import { useLayoutEffect, useState } from 'react';

interface Place {
  top: number;
  height: number;
  kind: 'added' | 'removed' | 'moved' | 'different';
}

const kinds = ['added', 'removed', 'moved', 'different'] as const;

/** Shows beside the scrollbar where on a long slide its changes are. */
export function ScrollMarks({ scroller }: { scroller: HTMLElement | null }) {
  const [marks, setMarks] = useState<{ inset: number; places: Place[] }>();
  useLayoutEffect(() => {
    if (!scroller || typeof ResizeObserver === 'undefined') return undefined;
    const measure = () => {
      const { scrollHeight, clientHeight, scrollTop } = scroller;
      if (scrollHeight <= clientHeight + 1) return setMarks(undefined);
      const { top } = scroller.getBoundingClientRect();
      const lines = scroller.querySelectorAll('[data-change-line]');
      return setMarks({
        inset: scroller.offsetWidth - scroller.clientWidth,
        places: Array.from(lines).flatMap((line) => {
          const place = line.getBoundingClientRect();
          const kind = kinds.find(
            (name) => name === line.getAttribute('data-change-line'),
          );
          return kind && place.height
            ? [
                {
                  kind,
                  top: (place.top - top + scrollTop) / scrollHeight,
                  height: place.height / scrollHeight,
                },
              ]
            : [];
        }),
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    for (const child of Array.from(scroller.children)) observer.observe(child);
    // Another view of the same slide can have the same height.
    const content = new MutationObserver(measure);
    content.observe(scroller, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      content.disconnect();
    };
  }, [scroller]);

  if (!marks?.places.length) return null;
  return (
    <Box
      aria-hidden
      sx={{ ...reviewLayout.scrollMarks, insetInlineEnd: marks.inset + 'px' }}
    >
      {marks.places.map(({ kind, top, height }, i) => (
        <Box
          key={i}
          component="i"
          sx={{
            ...reviewLayout.scrollMark[kind],
            top: top * 100 + '%',
            height: height * 100 + '%',
          }}
        />
      ))}
    </Box>
  );
}
