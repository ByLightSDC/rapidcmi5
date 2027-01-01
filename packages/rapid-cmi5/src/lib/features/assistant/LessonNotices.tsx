import { Box, ButtonBase } from '@mui/material';
import { chatLayout } from '@rapid-cmi5/ui';
import type { CourseAU, LessonOutline } from '@rapid-cmi5/cmi5-build-common';
import type { Review } from './useLesson';

export function LessonNotices({
  lessonName,
  plan,
  kept,
  omitted,
  reviews,
  applied,
  show,
  showApplied,
}: {
  lessonName?: string;
  plan?: LessonOutline;
  kept: number[];
  omitted: number[];
  reviews?: Record<number, Review>;
  applied?: CourseAU;
  show: (index: number) => void;
  showApplied?: (path: string) => void;
}) {
  if (!reviews) return null;
  return (
    <>
      {kept.map((i, position) => {
        const quote = reviews[i]?.verify;
        if (!quote) return null;
        const path = applied?.slides[position]?.filepath;
        return (
          <Box key={i} sx={chatLayout.answer}>
            I couldn’t confirm “{quote.replace(/\.$/, '')}”. Please check{' '}
            <ButtonBase
              sx={chatLayout.slideLink}
              onClick={() => (path ? showApplied?.(path) : show(i))}
            >
              slide {(path ? position : i) + 1}
            </ButtonBase>
            {lessonName && ' of ' + lessonName}.
          </Box>
        );
      })}
      {plan &&
        omitted.map((index) =>
          kept.map((i) => {
            if (plan.slides[i].practice !== 'quiz') return null;
            const about = reviews[i]?.about;
            const q = about?.indexOf(index + 1);
            if (q === -1) return null;
            return (
              <Box key={index + '-' + i} sx={chatLayout.hint}>
                “{plan.slides[index].title}”{lessonName && ' in ' + lessonName}{' '}
                is left out.{' '}
                {q === undefined
                  ? 'Check whether the quiz still asks about it.'
                  : 'Question ' + (q + 1) + ' in the quiz still asks about it.'}
              </Box>
            );
          }),
        )}
    </>
  );
}
