import { Box, Button } from '@mui/material';
import { chatLayout } from '@rapid-cmi5/ui';
import type { LessonDraft } from '@rapid-cmi5/cmi5-build-common';
import { LessonNotices } from './LessonNotices';
import type { Review } from './useLesson';

export function LessonLines({
  lessonName,
  draft,
  reviews,
  finished,
  kept,
  omitted,
  writing,
  busy,
  canAsk,
  retry,
  decline,
  show,
}: {
  lessonName?: string;
  draft: LessonDraft;
  reviews: Record<number, Review>;
  finished: number[];
  kept: number[];
  omitted: number[];
  writing: boolean;
  busy: boolean;
  canAsk: boolean;
  retry: (index: number, drop?: boolean) => void;
  decline: () => void;
  show: (index: number) => void;
}) {
  const plan = draft.outline;
  const count = finished.length;
  return (
    <>
      <LessonNotices
        lessonName={lessonName}
        plan={plan}
        reviews={reviews}
        kept={kept}
        omitted={omitted}
        show={show}
      />
      {!writing &&
        draft.slides.map(({ problems }, i) =>
          problems.length ? (
            <Box key={i} sx={chatLayout.notice}>
              <Box sx={{ minWidth: 0 }}>
                Slide {i + 1}
                {lessonName && ' of ' + lessonName}, {plan.slides[i].title}, is
                not ready.
                {(reviews[i]?.failures ?? 0) >= 2 &&
                  ' The assistant tried twice.'}
                {/* The assistant gets these words as well, so they can name parts of Markdown. */}
                <details>
                  <summary>Details</summary>
                  {problems.join(' ')}
                </details>
              </Box>
              <Button size="small" disabled={!canAsk} onClick={() => retry(i)}>
                Try again
              </Button>
              {plan.slides[i].practice === 'quiz' && (
                <Button
                  size="small"
                  disabled={!canAsk}
                  onClick={() => retry(i, true)}
                >
                  Leave the question out
                </Button>
              )}
            </Box>
          ) : null,
        )}
      {(!writing || count > 0) && (
        <Box sx={chatLayout.suggestion}>
          <span>
            {plan.title}
            {writing ? ', ' + count + (count === 1 ? ' slide' : ' slides') : ''}
          </span>
          {!writing && (
            <Button size="small" disabled={busy} onClick={decline}>
              Decline
            </Button>
          )}
          {count > 0 && (
            <Button size="small" onClick={() => show(finished[0])}>
              Show
            </Button>
          )}
        </Box>
      )}
    </>
  );
}
