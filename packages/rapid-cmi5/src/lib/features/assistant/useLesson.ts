import { useApplyLesson } from '../../state/course/useApplyLesson';
import { useContext, useMemo, useRef, useState } from 'react';
import {
  createLessonDraft,
  parseSlideMarkdown,
  LessonOutlineSchema,
  type LessonOutline,
  type LessonDraft,
  type Lab,
  type DraftAnswer,
} from '@rapid-cmi5/cmi5-build-common';
import { useElectronEvent } from '../../hooks/useElectronEvents';

import { visit } from 'unist-util-visit';
import { useStore } from 'react-redux';
import type { RootState } from '../../state/store/store';
import { RC5Context } from '../../state/course/RC5Context';
import { inspectCourse } from '../courseProblems/courseProblems';

interface Review {
  verify?: string;
  about?: number[];
  before?: string;
  failures?: number;
}
interface Request extends Review {
  requestId: string;
  answer: string;
  outline?: LessonOutline;
  number?: number;
  markdown?: string;
}

export function useLesson() {
  const store = useStore<RootState>();
  const editor = useContext(RC5Context);
  const latest = useRef(editor);
  latest.current = editor;
  const labs = useRef<Lab[]>([]);
  const selectedLab = useRef<Lab>();
  const [brief, setBrief] = useState<string>();
  const [session] = useState(() =>
    createLessonDraft({
      newId: () => crypto.randomUUID(),
      findLabs: async (words) =>
        labs.current.filter((lab) => lab.name === words),
      hasPicture: (address) => {
        if (/^(?:[a-z]+:|[\\/])/i.test(address)) return false;
        const { blocks } = store.getState().courseBuilder.courseData;
        return blocks.some((block) =>
          block.aus.some((au) =>
            au.slides.some(({ content }) => {
              if (!content?.includes(address)) return false;
              const tree = parseSlideMarkdown(content);
              let found = false;
              if (tree)
                visit(tree, 'image', (node) => {
                  if (node.url === address) found = true;
                });
              return found;
            }),
          ),
        );
      },
      check: async ({ title, markdown }) => {
        const { courseData } = store.getState().courseBuilder;
        const slide = { slideTitle: title, content: markdown, filepath: '' };
        const au = { auName: title, dirPath: '', slides: [slide] };
        const report = await inspectCourse({
          ...courseData,
          blocks: [{ blockName: '', aus: [au] }],
        });
        const issues = (report?.problems ?? []).map(({ part, message }) =>
          [part, message].filter(Boolean).join(' '),
        );
        const checked = latest.current.checkSlideText(markdown);
        if (checked.status === 'refused') issues.push(checked.reason);
        return issues;
      },
    }),
  );
  const [plan, setPlan] = useState<LessonOutline>();
  const [written, setDraft] = useState<LessonDraft>();
  // The author can rename a lesson without replacing the approved outline in the session.
  const draft = useMemo(
    () =>
      written && plan
        ? {
            ...written,
            outline: { ...written.outline, title: plan.title },
          }
        : undefined,
    [written, plan],
  );
  const [reviews, setReviews] = useState<Record<number, Review>>({});
  const [changing, change] = useState<number>();
  const [target, restrict] = useState<number>();
  const [resuming, resume] = useState(false);
  const actions = useApplyLesson();
  const writing = useRef(false);
  const previous = useRef<{
    draft: LessonDraft;
    omitted: number[];
    reviews: typeof reviews;
    kept: number[];
    brief?: string;
  }>();
  const close = () => {
    session.close();
    writing.current = false;
    setDraft(undefined);
    setPlan(undefined);
    show(undefined);
    omit([]);
    actions.setProblem('');
    selectedLab.current = undefined;
    labs.current = [];
    setBrief(undefined);
    change(undefined);
    restrict(undefined);
    resume(false);
  };
  const apply = () =>
    draft &&
    actions.apply(draft, kept, () => {
      previous.current = { draft, omitted, reviews, kept, brief };
      close();
    });
  const undo = () =>
    actions.undo(() => {
      const last = previous.current;
      if (!last) return;
      const { draft, omitted } = last;
      session.propose(draft.outline);
      const restored = session.current();
      if (restored) restored.slides = draft.slides.slice();
      writing.current = true;
      setPlan({ ...draft.outline, lab: undefined });
      setDraft(draft);
      omit(omitted);
      setReviews(last.reviews);
      setBrief(last.brief);
      previous.current = undefined;
    });
  const [omitted, omit] = useState<number[]>([]);
  const [selected, show] = useState<number>();
  const finished =
    draft?.slides.flatMap((slide, index) => (slide.markdown ? [index] : [])) ??
    [];
  const kept = finished.filter((index) => !omitted.includes(index));
  const toggle = (index: number) =>
    omit((before) =>
      before.includes(index)
        ? before.filter((i) => i !== index)
        : [...before, index],
    );

  const approve = (outline: LessonOutline) => {
    const approved = LessonOutlineSchema.parse(outline);
    const result = session.propose({
      ...approved,
      lab: selectedLab.current?.uuid,
    });
    if (result.isError) return result;
    setPlan(approved);
    writing.current = true;
    setReviews({});
    const current = session.current();
    if (current) setDraft({ ...current, slides: current.slides.slice() });
    return result;
  };

  const receive = async ({
    outline,
    number,
    markdown,
    verify,
    about,
  }: Request): Promise<DraftAnswer> => {
    if (outline && !writing.current) {
      const proposed = LessonOutlineSchema.parse(outline);
      const result = session.propose({
        ...proposed,
        lab: selectedLab.current?.uuid,
      });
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
    const index = number - 1;
    const earlier = session.current()?.slides[index]?.markdown;
    if ((target !== undefined && index !== target) || (resuming && earlier))
      return {
        isError: true,
        text: 'Keep that slide as it is. Write only the requested slides.',
      };
    const result = await session.write(number, markdown);
    if (result.isError) {
      setReviews((current) => ({
        ...current,
        [index]: {
          ...current[index],
          failures: (current[index]?.failures ?? 0) + 1,
        },
      }));
    } else
      setReviews((current) => ({
        ...current,
        [index]: {
          verify: verify?.replace(/\*\*|\x60/g, '').trim(),
          about,
          before: target === index ? earlier : undefined,
        },
      }));
    const next = session.current();
    if (next) setDraft({ ...next, slides: next.slides.slice() });
    return result;
  };
  return {
    ...actions,
    previous: actions.applied ? previous.current : undefined,
    brief,
    setBrief,
    labs,
    pickLab: async (lab?: Lab) => {
      selectedLab.current = lab;
      if (lab) {
        labs.current = [lab];
        await session.findLabs?.(lab.name);
      }
    },
    reviews,
    changing,
    change,
    target,
    restrict,
    resuming,
    resume,
    apply,
    undo,
    close,
    plan,
    setPlan,
    approve,
    receive,
    draft,
    finished,
    kept,
    omitted,
    toggle,
    selected,
    show,
  };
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
