import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { resolveLessonThemeCSS } from '../../../../styles/lessonThemeStyles';
import { readingLayout } from '../../../../styles/theme/reading';
import { toolbarRect$ } from '../toolbar/vars';
import { useSignalEffect } from '@preact/signals-react';

type ResolvedThemeCSS = ReturnType<typeof resolveLessonThemeCSS>;

/**
 * Measures the gutter button group width after mount and computes the right
 * offset so buttons sit in the gutter when content width is constrained,
 * or overlap at right:0 when the directive fills the full editor width.
 *
 * Pass `blockMaxWidth` to override the lesson-theme maxWidth with a
 * block-level content width (e.g. from a `contentWidth` directive attribute).
 *
 * Usage:
 *   const { gutterRef, gutterRight } = useGutterRight(resolvedThemeCSS, blockMaxWidth);
 *   <Box ref={gutterRef} sx={{ position: 'absolute', right: gutterRight }} />
 */
export const useGutterRight = (
  resolvedThemeCSS: ResolvedThemeCSS,
  blockMaxWidth?: string | null | undefined,
) => {
  const gutterRef = useRef<HTMLDivElement>(null);
  const [gutterRight, setGutterRight] = useState('-100px');
  const containerRef = useRef<HTMLDivElement>(null);
  const [menuRight, setMenuRight] = useState('0px');

  useEffect(() => {
    if (gutterRef.current) {
      const w = gutterRef.current.offsetWidth;
      setGutterRight(`-${w + readingLayout.blockToolsInset}px`);
    }
  }, []);

  const calculateMenuRight = useCallback(() => {
    const block = containerRef.current;
    if (!block) return;
    // The toolbar spans the docked contents list as well as the slide.
    const edge =
      block.closest('.slide-body')?.getBoundingClientRect().right ??
      toolbarRect$.value?.right;
    if (edge == null) return;
    // A block inside another block keeps its buttons at its own right edge.
    if (
      block.parentElement?.closest(
        '[data-lexical-editor] [data-lexical-editor]',
      )
    ) {
      setMenuRight('0px');
      return;
    }
    const containerRight = block.getBoundingClientRect().right;
    setMenuRight(`${containerRight - edge + readingLayout.blockToolsInset}px`);
  }, []);

  useSignalEffect(() => {
    if (toolbarRect$.value) {
      calculateMenuRight();
    }
  });

  useLayoutEffect(() => {
    const block = containerRef.current;
    if (!block) return;
    calculateMenuRight();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(calculateMenuRight);
    observer.observe(block);
    const body = block.closest('.slide-body');
    if (body) observer.observe(body);
    return () => observer.disconnect();
  }, [calculateMenuRight, blockMaxWidth, resolvedThemeCSS?.maxWidth]);

  // When a block-level override is active, the inner box is centered within the
  // outer (full-lesson-width) box — buttons at right:0 of the outer box already
  // sit outside the inner content area, so no negative offset is needed.
  // Only push buttons into the negative gutter when the lesson theme constrains
  // width (i.e. no block override) and there's real whitespace outside the editor.
  const hasLessonGutter =
    blockMaxWidth === undefined &&
    !!resolvedThemeCSS?.maxWidth &&
    resolvedThemeCSS.maxWidth !== '100%';

  return {
    containerRef,
    menuRight,
    gutterRef,
    gutterRight: hasLessonGutter ? gutterRight : '0px',
  };
};
