import { useContext, useState } from 'react';
import { Box, Button, ButtonBase, Divider, Typography } from '@mui/material';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import {
  controlSizes,
  reviewLayout,
  suggestedSlideLayout,
  suggestionBarLayout,
  ToolButton,
} from '@rapid-cmi5/ui';
import { GitContext } from '../../state/session/GitContext';
import { SlideBody } from '../../design-tools/rapidcmi5_mdx/editors/SlidePage';
import { SuggestedSlide } from './SuggestedSlide';
import { SlidePreview } from '../changes/SlideComparison';
import type { Lesson } from './useLesson';

export function SuggestedLessons({ lesson }: { lesson: Lesson }) {
  const { finished, selected, show, draft, omitted } = lesson;
  const [open, setOpen] = useState(true);
  if (!draft || !finished.length) return null;
  return (
    <>
      <Divider />
      <Typography variant="caption" color="text.secondary">
        Suggested
      </Typography>
      <ButtonBase
        className="outline-row outline-lesson"
        sx={{ width: '100%', textAlign: 'start' }}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <ChevronRight
          size={controlSizes.smallIcon}
          className={open ? 'expanded' : undefined}
          aria-hidden
        />
        <span className="outline-name">{draft.outline.title}</span>
      </ButtonBase>
      {open &&
        finished.map((i) => (
          <ButtonBase
            key={i}
            sx={{ width: '100%', textAlign: 'start' }}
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
          </ButtonBase>
        ))}
    </>
  );
}

const ignoreScroll = () => undefined;

export function LessonPage({ lesson }: { lesson: Lesson }) {
  const { readVersion } = useContext(GitContext);
  const { selected, draft } = lesson;
  if (selected === undefined || !draft) return null;
  const text = draft.slides[selected].markdown;
  if (!text) return null;
  const review = lesson.reviews[selected];
  if (review?.before)
    return (
      <SuggestedSlide
        key={selected}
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
                verify={review?.verify}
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
  onChange,
}: {
  onChange: () => void;
  lesson: Lesson;
  working: boolean;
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
          {omitted.includes(selected) ? 'Keep' : 'Leave out'}
        </Button>
        {!working && (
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
        {!working && (
          <Button
            variant="contained"
            size="small"
            disabled={lesson.busy || !lesson.kept.length}
            onClick={lesson.apply}
          >
            {omitted.length
              ? 'Apply ' +
                lesson.kept.length +
                (lesson.kept.length === 1 ? ' slide' : ' slides')
              : 'Apply all'}
          </Button>
        )}
        <ToolButton
          compact
          Icon={X}
          label="Back to editor"
          onClick={() => show(undefined)}
        />
      </Box>
    </Box>
  );
}
