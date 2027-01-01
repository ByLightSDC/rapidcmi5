import { useCourseDraft } from './useCourseDraft';
import { useApplyLesson } from '../../state/course/useApplyLesson';
import { useMemo, useRef, useState } from 'react';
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
import { inspectCourse } from '../courseProblems/courseProblems';

export interface Review {
  verify?: string;
  about?: number[];
  before?: string;
  failures?: number;
}
export interface Request extends Review {
  requestId: string;
  answer: string;
  outline?: LessonOutline;
  course?: boolean;
  words?: string;
  number?: number;
  markdown?: string;
}

// A pull can briefly close the file. Only an explicit rename carries a chat to another folder.
export function useConversationKey(
  source: RootState['courseBuilder']['courseSource'],
) {
  const last = useRef<{ repoPath: string; basePath: string; key: number }>();
  const previous = last.current;
  if (!source) return previous?.key ?? 0;
  const { repoPath, basePath, renamedFrom } = source;
  const same =
    previous &&
    previous.repoPath === repoPath &&
    (previous.basePath === basePath || previous.basePath === renamedFrom);
  const key = same ? previous.key : (previous?.key ?? 0) + 1;
  last.current = { repoPath, basePath, key };
  return key;
}

export function useLesson() {
  const store = useStore<RootState>();
  const labs = useRef<Lab[]>([]);
  const selectedLab = useRef<Lab>();
  const [brief, setBrief] = useState<string>();
  const [options] = useState<Parameters<typeof createLessonDraft>[0]>(() => ({
    newId: () => crypto.randomUUID(),
    findLabs: async (words) => labs.current.filter((lab) => lab.name === words),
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
      return issues;
    },
  }));
  const [session] = useState(() => createLessonDraft(options));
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
  const [target, restrict] = useState<number | 'question'>();
  const [protectedSlides, protect] = useState<number[]>([]);
  const actions = useApplyLesson();
  const course = useCourseDraft(options, actions);
  const writing = useRef(false);
  const [declined, setDeclined] = useState(false);
  const previous = useRef<{
    lab?: Lab;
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
    setDeclined(false);
    change(undefined);
    restrict(undefined);
    protect([]);
  };
  const settle = (decline: boolean) => {
    if (!draft) return;
    previous.current = {
      draft,
      omitted,
      reviews,
      kept,
      brief,
      lab: selectedLab.current,
    };
    close();
    setDeclined(decline);
  };
  const apply = () => draft && actions.apply(draft, kept, () => settle(false));
  const restore = () => {
    const last = previous.current;
    if (!last) return;
    selectedLab.current = last.lab;
    labs.current = last.lab ? [last.lab] : [];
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
    setDeclined(false);
    previous.current = undefined;
  };
  const undo = () => (declined ? restore() : actions.undo(restore));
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
      if (!result.isError) {
        setPlan({ ...proposed, lab: undefined });
        setDeclined(false);
        actions.clearApplied();
      }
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
    if (
      (target !== undefined && index !== target) ||
      protectedSlides.includes(index)
    )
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
    course,
    previous: actions.applied || declined ? previous.current : undefined,
    lab: selectedLab.current,
    declined,
    decline: () => settle(true),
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
    resume: (continuing: boolean) => protect(continuing ? finished : []),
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
  text?: string,
) {
  const [searches, setSearches] = useState<
    {
      id: string;
      words: string;
      respond: (labs: Lab[]) => void;
    }[]
  >([]);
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
      if (request.words !== undefined) {
        const id = request.requestId;
        const respond = (items: Lab[]) => {
          send({
            text: items.length
              ? JSON.stringify(items.map(({ name }) => name))
              : 'No matching labs are available.',
          });
          setSearches((all) => all.filter((item) => item.id !== id));
        };
        const search = { id, words: request.words, respond };
        setSearches((all) => [...all, search]);
        return;
      }
      const course = lesson.course;
      if (course.settled && request.outline) course.close();
      if (
        request.course &&
        request.outline &&
        (!course.stage || course.settled) &&
        !lesson.plan
      ) {
        lesson.course.typedPlan(text ?? '');
        return send(await lesson.course.receive(request));
      }
      send(
        await (course.stage && !course.settled
          ? lesson.course.receive(request)
          : lesson.receive(request)),
      );
    } catch {
      send({
        isError: true,
        text: 'The editor could not read this part of the lesson. Check it and try again.',
      });
    }
  });
  return searches;
}
