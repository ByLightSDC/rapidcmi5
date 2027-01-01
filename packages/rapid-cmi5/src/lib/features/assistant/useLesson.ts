import { useRef, useState } from 'react';
import {
  createLessonDraft,
  LessonOutlineSchema,
  type LessonOutline,
  type LessonDraft,
  type DraftAnswer,
} from '@rapid-cmi5/cmi5-build-common';
import { useElectronEvent } from '../../app/useElectronEvents';

interface Request {
  requestId: string;
  answer: string;
  outline?: LessonOutline;
  number?: number;
  markdown?: string;
}

export function useLesson() {
  const [session] = useState(() =>
    createLessonDraft({ newId: () => crypto.randomUUID() }),
  );
  const [plan, setPlan] = useState<LessonOutline>();
  const [draft, setDraft] = useState<LessonDraft>();
  const writing = useRef(false);

  const approve = (outline: LessonOutline) => {
    const approved = LessonOutlineSchema.parse(outline);
    const result = session.propose(approved);
    if (result.isError) return result;
    setPlan(approved);
    writing.current = true;
    setDraft(session.current());
    return result;
  };

  const receive = async ({
    outline,
    number,
    markdown,
  }: Request): Promise<DraftAnswer> => {
    if (outline && !writing.current) {
      const proposed = LessonOutlineSchema.parse(outline);
      const result = session.propose(proposed);
      if (!result.isError) setPlan(proposed);
      return result;
    }
    if (!writing.current)
      return { isError: true, text: 'Wait for the author to choose Write it.' };
    if (outline)
      return {
        isError: true,
        text: 'The author approved the plan already. Write only the agreed slides.',
      };
    if (
      typeof number !== 'number' ||
      !Number.isInteger(number) ||
      typeof markdown !== 'string'
    )
      throw new Error('Invalid slide.');
    const result = await session.write(number, markdown);
    const next = session.current();
    if (next) setDraft({ ...next, slides: next.slides.slice() });
    return result;
  };
  return { plan, setPlan, approve, receive, draft };
}

export type Lesson = ReturnType<typeof useLesson>;

export function useLessonRequests(
  lesson: Lesson | undefined,
  answer: string | undefined,
) {
  useElectronEvent<Request>('lesson:draft', async (request) => {
    const send = (result: DraftAnswer) =>
      window.electronEvents?.send('lesson:draft:done', {
        requestId: request.requestId,
        ok: true,
        ...result,
      });
    if (!lesson || !answer || request.answer !== answer)
      return send({ isError: true, text: 'This answer has ended.' });
    try {
      send(await lesson.receive(request));
    } catch {
      send({
        isError: true,
        text: 'The editor could not read this part of the lesson. Check it and try again.',
      });
    }
  });
}
