import { useContext, useLayoutEffect, useRef, useState } from 'react';
import { Box, Button, Divider, Typography } from '@mui/material';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import {
  chatLayout,
  controlSizes,
  reviewLayout,
  suggestedSlideLayout,
  suggestionBarLayout,
  ToolButton,
} from '@rapid-cmi5/ui';
import { GitContext } from '../../state/session/GitContext';
import { findTextPlace } from '../../design-tools/rapidcmi5_mdx/editors/useSlideCursor';
import { SlideBody } from '../../design-tools/rapidcmi5_mdx/editors/SlidePage';
import { SuggestedSlide } from './SuggestedSlide';
import { SlidePreview } from '../changes/SlideComparison';
import type { Lesson } from './useLesson';

type ReviewLesson = Pick<
  Lesson,
  | 'draft'
  | 'plan'
  | 'reviews'
  | 'omitted'
  | 'selected'
  | 'finished'
  | 'kept'
  | 'toggle'
  | 'busy'
> & {
  show: (i?: number) => void;
  change: (i?: number) => void;
  apply: () => void;
};

export function SuggestedLessons({
  lesson,
  heading = true,
}: {
  lesson: ReviewLesson;
  heading?: boolean;
}) {
  const { finished, selected, show, draft, omitted } = lesson;
  const [open, setOpen] = useState(true);
  if (!draft || !finished.length) return null;
  return (
    <>
      {heading && (
        <>
          <Divider />
          <Typography variant="caption" color="text.secondary">
            Suggested
          </Typography>
        </>
      )}
      <button
        type="button"
        className="outline-row outline-lesson"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <ChevronRight
          size={controlSizes.smallIcon}
          className={open ? 'expanded' : undefined}
          aria-hidden
        />
        <span className="outline-name">{draft.outline.title}</span>
      </button>
      {open &&
        finished.map((i) => (
          <button
            type="button"
            key={i}
            aria-current={i === selected ? 'page' : undefined}
            className="outline-row outline-slide"
            data-suggested={omitted.includes(i) ? 'omitted' : 'kept'}
            onClick={() => show(i)}
          >
            <span className="slide-number">{i + 1}</span>
            <span className="outline-name">{draft.slides[i].title}</span>
            {omitted.includes(i) && (
              <Typography variant="caption">Left out</Typography>
            )}
          </button>
        ))}
    </>
  );
}

const ignoreScroll = () => undefined;

export function LessonPage({ lesson }: { lesson: ReviewLesson }) {
  const { readVersion } = useContext(GitContext);
  const { selected, draft } = lesson;
  const page = useRef<HTMLDivElement>(null);
  const quote =
    selected === undefined ? undefined : lesson.reviews[selected]?.verify;
  useLayoutEffect(() => {
    const text = quote?.replace(/\s/g, '');
    if (!page.current || !text || !CSS.highlights) return;
    const start = findTextPlace(page.current, { before: '', after: text });
    const end = findTextPlace(page.current, { before: text, after: '' });
    if (start?.equal !== text.length || end?.equal !== text.length) return;
    const range = document.createRange();
    range.setStart(start.node, start.offset);
    range.setEnd(end.node, end.offset);
    const marks = CSS.highlights as unknown as Map<string, Highlight>;
    marks.set(chatLayout.unconfirmed, new Highlight(range));
    return () => {
      marks.delete(chatLayout.unconfirmed);
    };
  }, [quote, selected, draft]);
  if (selected === undefined || !draft) return null;
  const text = draft.slides[selected].markdown;
  if (!text) return null;
  const review = lesson.reviews[selected];
  if (review?.before)
    return (
      <SuggestedSlide
        key={selected}
        suggestion={{ slide: selected, lesson: draft.outline.title }}
        path=""
        before={review.before}
        after={text}
        isWanted={false}
        onLeave={ignoreScroll}
        onShown={ignoreScroll}
      />
    );
  return (
    <Box
      sx={suggestedSlideLayout.cover}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => event.preventDefault()}
    >
      <Box
        key={selected}
        ref={page}
        role="region"
        aria-label="Suggested slide"
        tabIndex={0}
        className="slide-page"
        sx={suggestedSlideLayout.page}
      >
        <SlideBody
          suggestion={{ slide: selected, lesson: draft.outline.title }}
        >
          <Box sx={suggestedSlideLayout.text}>
            <Box
              component="section"
              aria-label="Suggestion"
              sx={reviewLayout.slide}
            >
              <SlidePreview
                slide={{ version: 'current', path: '', text }}
                readFile={readVersion}
                verify={quote}
              />
            </Box>
          </Box>
        </SlideBody>
      </Box>
    </Box>
  );
}

export function LessonBar({
  lesson,
  working,
  course,
  canApplyWhileWriting,
  onChange,
}: {
  onChange: () => void;
  lesson: ReviewLesson;
  working: boolean;
  course?: boolean;
  canApplyWhileWriting?: boolean;
}) {
  const { selected, show, finished, omitted, toggle } = lesson;
  if (selected === undefined) return null;
  const position = finished.indexOf(selected);
  return (
    <Box sx={suggestionBarLayout.place}>
      <Box
        role="group"
        aria-label="Suggested lesson"
        sx={{
          ...suggestionBarLayout.bar,
          flexWrap: 'wrap',
          justifyContent: 'center',
        }}
      >
        <ToolButton
          compact
          Icon={ChevronLeft}
          label="Previous slide"
          disabled={position <= 0}
          onClick={() => show(finished[position - 1])}
        />
        <span>
          {position + 1} of {finished.length}
        </span>
        <ToolButton
          compact
          Icon={ChevronRight}
          label="Next slide"
          disabled={position === finished.length - 1}
          onClick={() => show(finished[position + 1])}
        />
        <Button size="small" onClick={() => toggle(selected)}>
          {omitted.includes(selected) ? 'Put back' : 'Leave out'}
        </Button>
        {!working && !omitted.includes(selected) && (
          <Button
            size="small"
            disabled={lesson.busy}
            onClick={() => {
              lesson.change(selected);
              onChange();
            }}
          >
            Change
          </Button>
        )}
        {(!course || finished.length === lesson.plan?.slides.length) &&
          (!working || canApplyWhileWriting) && (
            <Button
              variant="contained"
              size="small"
              disabled={lesson.busy || !lesson.kept.length}
              onClick={lesson.apply}
            >
              {lesson.kept.length !== lesson.plan?.slides.length
                ? 'Apply ' +
                  lesson.kept.length +
                  (lesson.kept.length === 1 ? ' slide' : ' slides')
                : course
                  ? 'Apply lesson'
                  : 'Apply all'}
            </Button>
          )}
      </Box>
    </Box>
  );
}
