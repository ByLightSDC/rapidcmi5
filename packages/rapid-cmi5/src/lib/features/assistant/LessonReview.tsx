import { useContext } from 'react';
import { Box, Button, ButtonBase, Divider, Typography } from '@mui/material';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import {
  chatLayout,
  suggestedSlideLayout,
  suggestionBarLayout,
  ToolButton,
} from '@rapid-cmi5/ui';
import { GitContext } from '../../state/session/GitContext';
import { SlideBody } from '../../design-tools/rapidcmi5_mdx/editors/SlidePage';
import { SlidePreview } from '../changes/SlideComparison';
import type { Lesson } from './useLesson';

export function SuggestedLessons({ lesson }: { lesson: Lesson }) {
  const { finished, selected, show, draft, omitted } = lesson;
  if (!draft || !finished.length) return null;
  return (
    <Box sx={{ px: 2, overflow: 'auto' }}>
      <Divider />
      <Typography variant="caption" color="text.secondary">
        Suggested
      </Typography>
      <Typography variant="subtitle2">{draft.outline.title}</Typography>
      {finished.map((i) => (
        <ButtonBase
          key={i}
          aria-current={i === selected ? 'step' : undefined}
          data-settled={omitted.includes(i) || undefined}
          sx={chatLayout.suggestion}
          onClick={() => show(i)}
        >
          <span>
            {i + 1}　{draft.slides[i].title}
          </span>
          <span>{omitted.includes(i) ? 'Left out' : ''}</span>
        </ButtonBase>
      ))}
    </Box>
  );
}

export function LessonPage({ lesson }: { lesson: Lesson }) {
  const { readVersion } = useContext(GitContext);
  const { selected, draft } = lesson;
  if (selected === undefined || !draft) return null;
  const text = draft.slides[selected].markdown;
  if (!text) return null;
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
            <section aria-label="Suggestion">
              <SlidePreview
                slide={{ version: 'current', path: '', text }}
                readFile={readVersion}
              />
            </section>
          </Box>
        </SlideBody>
      </Box>
    </Box>
  );
}

export function LessonBar({
  lesson,
  working,
}: {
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
