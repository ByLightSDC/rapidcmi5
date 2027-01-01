import type {
  DraftAnswer,
  LessonDraft,
  LessonDraftSession,
} from '@rapid-cmi5/cmi5-build-common';
import type { Request, Review } from './useLesson';

type Reviews = Record<number, Review>;

export async function receiveSlide(
  session: LessonDraftSession,
  { number, markdown, verify, about }: Request,
  target: number | 'question' | undefined,
  finished: number[],
  brief: string | undefined,
  update: (draft: LessonDraft, review: (before: Reviews) => Reviews) => void,
): Promise<DraftAnswer> {
  if (
    typeof number !== 'number' ||
    !Number.isInteger(number) ||
    typeof markdown !== 'string'
  )
    throw new Error('Invalid slide.');
  const index = number - 1;
  if (target !== undefined ? target !== index : finished.includes(index))
    return {
      isError: true,
      text: 'Keep that slide as it is. Write only the requested slides.',
    };
  const earlier = session.current()?.slides[index]?.markdown;
  const result = await session.write(number, markdown);
  const draft = session.current();
  if (draft)
    update({ ...draft, slides: draft.slides.slice() }, (before) => ({
      ...before,
      [index]: result.isError
        ? { ...before[index], failures: (before[index]?.failures ?? 0) + 1 }
        : {
            needsSteps:
              draft.outline.slides[index]?.practice === 'lab' &&
              (!brief ||
                (before[index]?.needsSteps &&
                  earlier === draft.slides[index]?.markdown)),
            verify: verify?.replace(/\*\*|`/g, '').trim(),
            about,
            before: target === index ? earlier : undefined,
          },
    }));
  return result;
}
