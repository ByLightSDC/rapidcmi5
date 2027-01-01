import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useState,
  type DragEvent,
} from 'react';
import Box from '@mui/material/Box';
import useMediaQuery from '@mui/material/useMediaQuery';
import { suggestedSlideLayout } from '@rapid-cmi5/ui';
import { ErrorBoundary } from '../../design-tools/rapidcmi5_mdx/editors/ErrorBoundary';
import { SlideBody } from '../../design-tools/rapidcmi5_mdx/editors/SlidePage';
import { GitContext } from '../../state/session/GitContext';
import { writeCodes } from '../changes/hiddenCodes';
import { ScrollMarks } from '../changes/ScrollMarks';
import { ComparedSlide } from '../changes/SlideComparison';
import { useComparison } from '../changes/useComparison';

/**
 * Tells that it is on the screen with all diagrams of the page, drawn or as their
 * text. In a hidden window it never is.
 */
function Painted({
  page,
  onPainted,
}: {
  page?: HTMLElement | null;
  onPainted: () => void;
}) {
  useEffect(() => {
    const check = () => {
      if (page?.querySelector('[data-mermaid-status="loading"]'))
        frame = requestAnimationFrame(check);
      else onPainted();
    };
    let frame = requestAnimationFrame(check);
    return () => cancelAnimationFrame(frame);
  }, [onPainted, page]);
  return null;
}

// Nothing takes a dropped file here, so the browser would leave the app for it.
const refuseDrop = (event: DragEvent) => {
  event.preventDefault();
  event.dataTransfer.dropEffect = 'none';
};

/** The slide scrolls by keys too, so it takes the focus. */
const region = {
  role: 'region',
  'aria-label': 'Suggested slide',
  tabIndex: 0,
};

export interface SuggestedSlideProps {
  suggestion?: { slide: number; lesson: string };
  /** The file of the slide, which tells where its pictures are. */
  path: string;
  /** The text now, or null for a slide that does not exist yet. */
  before: string | null;
  after: string;
  /** Whether the author asked to see the suggestion. */
  isWanted: boolean;
  /** Called with the number of its changes once they are on the screen. */
  onShown: (changes: number) => void;
  /** Called with the place that the author scrolled to, before it goes away. */
  onLeave: (top: number) => void;
}

function Page({
  suggestion,
  path,
  before,
  after,
  isWanted,
  onShown,
  onLeave,
}: SuggestedSlideProps) {
  const { readVersion } = useContext(GitContext);
  const isStill = useMediaQuery('(prefers-reduced-motion: reduce)', {
    noSsr: true,
  });
  const [page, setPage] = useState<HTMLElement | null>(null);
  const slideOf = (version: string | null) =>
    version === null ? null : { version: 'current', path, text: version };
  const left = slideOf(before);
  const right = slideOf(after);
  const comparison = useComparison(left, right, readVersion, true);
  const { changes, note } = comparison;
  const tell = useCallback(
    () => onShown(changes.length),
    [changes.length, onShown],
  );

  useLayoutEffect(
    () => () => {
      if (page) onLeave(page.scrollTop);
    },
    [onLeave, page],
  );

  const showFirst = useCallback(
    (behavior: ScrollBehavior) => {
      const change = page?.querySelector('[data-change-line]');
      // What cannot be seen on the slide is named at its top.
      if (note) page?.scrollTo({ top: 0, behavior });
      else change?.scrollIntoView({ block: 'center', behavior });
    },
    [note, page],
  );
  useLayoutEffect(() => {
    showFirst('auto');
  }, [showFirst]);
  useEffect(() => {
    if (isWanted) showFirst(isStill ? 'auto' : 'smooth');
  }, [isStill, isWanted, showFirst]);

  return (
    <>
      <Box
        ref={setPage}
        {...region}
        className="slide-page"
        sx={suggestedSlideLayout.page}
      >
        <SlideBody suggestion={suggestion}>
          <Box sx={suggestedSlideLayout.text}>
            <ComparedSlide
              comparison={comparison}
              inline
              isWhole
              left={{ label: 'Now', slide: left }}
              right={{ label: 'Suggested', slide: right }}
            />
          </Box>
        </SlideBody>
      </Box>
      <ScrollMarks scroller={page} />
      <Painted page={page} onPainted={tell} />
    </>
  );
}

/**
 * Shows a slide with a suggested text marked in place. It only shows it: the text
 * loads and runs nothing, and the slide below stays as the author left it.
 */
export function SuggestedSlide(props: SuggestedSlideProps) {
  const { after, onShown } = props;
  const tell = useCallback(() => onShown(0), [onShown]);
  return (
    <Box
      sx={suggestedSlideLayout.cover}
      onDragOver={refuseDrop}
      onDrop={refuseDrop}
    >
      <ErrorBoundary
        fallback={
          <Box {...region} sx={suggestedSlideLayout.page}>
            <pre>{writeCodes(after)}</pre>
            <Painted onPainted={tell} />
          </Box>
        }
      >
        <Page {...props} />
      </ErrorBoundary>
    </Box>
  );
}
