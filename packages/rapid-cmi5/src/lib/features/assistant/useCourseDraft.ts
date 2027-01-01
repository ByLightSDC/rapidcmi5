import { receiveSlide } from './receiveSlide';
import { coursePlanPrompt, courseLessonPrompt } from './lessonPrompt';
import { useRef, useState } from 'react';
import {
  createLessonDraft,
  LessonOutlineSchema,
  outlineProblems,
  type CourseAU,
  type DraftAnswer,
  type Lab,
  type LessonDraft,
  type LessonDraftSession,
  type LessonOutline,
} from '@rapid-cmi5/cmi5-build-common';
import type { useApplyLesson } from '../../state/course/useApplyLesson';
import type { Request, Review } from './useLesson';

export interface PlanItem {
  outline: LessonOutline;
  lab?: Lab;
  placeholder?: boolean;
  brief?: string;
  session?: LessonDraftSession;
  draft?: LessonDraft;
  reviews: Record<number, Review>;
  omitted: number[];
  applied?: CourseAU;
  declined?: boolean;
}

export const finishedSlides = (item: PlanItem) =>
  item.draft?.slides.flatMap((s, i) => (s.markdown ? [i] : [])) ?? [];
export const keptSlides = (item: PlanItem) =>
  finishedSlides(item).filter((i) => !item.omitted.includes(i));
export const doneWriting = (item: PlanItem) =>
  !!item.declined ||
  !!item.applied ||
  !!item.draft?.slides.every(
    (slide, i) => slide.markdown || (item.reviews[i]?.failures ?? 0) >= 2,
  );
type Proposal = { outline: LessonOutline; previousLesson?: number };

function revisePlan(sent: PlanItem[], proposed: Proposal[]): PlanItem[] {
  const available = new Set(sent);
  const take = (item?: PlanItem) =>
    item && available.delete(item) ? item : undefined;
  const matches = proposed.map(({ previousLesson }) =>
    previousLesson ? take(sent[previousLesson - 1]) : undefined,
  );
  proposed.forEach(({ outline }, i) => {
    matches[i] ??= take(
      sent.find(
        (item) => available.has(item) && item.outline.title === outline.title,
      ),
    );
  });
  return proposed.map(({ outline }, i) => {
    // A reply without lesson numbers can still rename lessons in place.
    const previous =
      matches[i] ??
      (sent.length === proposed.length ? take(sent[i]) : undefined);
    return {
      outline,
      lab: previous?.lab,
      placeholder: previous?.placeholder,
      omitted: [],
      reviews: {},
    };
  });
}

type Options = Parameters<typeof createLessonDraft>[0];
type Stage = 'length' | 'plan' | 'writing';
type Turn = { id: string; index: number; target?: number; finished: number[] };
export type CourseRun = ReturnType<typeof useCourseDraft>;
export function useCourseDraft(
  options: Options,
  actions: ReturnType<typeof useApplyLesson>,
) {
  const [stage, setStage] = useState<Stage>();
  const [accepted, accept] = useState(false);
  const [request, setRequest] = useState('');
  const [items, setItems] = useState<PlanItem[]>([]);
  const [turn, setTurn] = useState<Turn>();
  const [selected, select] = useState<{ lesson: number; slide: number }>();
  const [changing, change] = useState<{
    lesson: number;
    slide: number;
    steps?: boolean;
  }>();
  const [starter, setStarter] = useState<CourseAU>();
  const collecting = useRef<{ sent: PlanItem[]; proposed: Proposal[] }>();
  const close = () => {
    for (const item of items) item.session?.close();
    setItems([]);
    accept(false);
    setRequest('');
    setStage(undefined);
    setTurn(undefined);
    select(undefined);
    change(undefined);
    setStarter(undefined);
    actions.clearApplied();
    collecting.current = undefined;
  };
  const patch = (index: number, part: Partial<PlanItem>) =>
    setItems((before) =>
      before.map((item, i) => (i === index ? { ...item, ...part } : item)),
    );
  const begin = (text: string, empty?: CourseAU) => {
    setStarter(empty);
    setRequest(text);
    accept(!!empty);
    setStage('length');
  };
  const plan = (instruction: string) => {
    if (stage === 'length') setRequest(request + '\n' + instruction);
    collecting.current = { sent: items, proposed: [] };
    setStage('plan');
    return coursePlanPrompt(request, instruction, items);
  };
  const typedPlan = (text: string) => {
    collecting.current = { sent: [], proposed: [] };
    setRequest(text);
    setStage('plan');
  };
  const finishPlan = (complete: boolean) => {
    const reply = collecting.current;
    collecting.current = undefined;
    if (complete && reply?.proposed.length)
      setItems(revisePlan(reply.sent, reply.proposed));
  };
  const receive = async (request: Request): Promise<DraftAnswer> => {
    const { outline } = request;
    if ((stage === 'plan' || collecting.current) && outline) {
      const parsed = LessonOutlineSchema.parse({ ...outline, lab: undefined });
      const problems = outlineProblems(parsed);
      if (problems.length) return { isError: true, text: problems.join(' ') };
      collecting.current ??= { sent: items, proposed: [] };
      collecting.current.proposed.push({
        outline: parsed,
        previousLesson: request.previousLesson,
      });
      return {
        text: 'Added to the course plan. Propose the next lesson now, or finish if all lessons are planned.',
      };
    }
    const entry = turn && items[turn.index];
    const session = entry?.session;
    if (!turn || !entry || !session || outline)
      return {
        isError: true,
        text: 'Write only slides of the approved lesson with rc5_write_slide.',
      };
    return receiveSlide(
      session,
      request,
      turn.target,
      turn.finished,
      entry.brief,
      (draft, review) => {
        setItems((before) =>
          before.map((item, i) =>
            i !== turn.index || item.session !== session
              ? item
              : {
                  ...item,
                  draft: { ...draft, outline: item.outline },
                  reviews: review(item.reviews),
                },
          ),
        );
      },
    );
  };
  const open = (item: PlanItem) => {
    const session = createLessonDraft({ ...options, lab: item.lab });
    session.propose(item.outline);
    const draft = session.current();
    if (draft && item.draft) draft.slides = item.draft.slides.slice();
    return session;
  };
  const startLesson = (index: number, target?: number, edit?: string) => {
    collecting.current = undefined;
    const item = items[index];
    const session = item.session ?? open(item);
    const current = session.current();
    if (!current) throw new Error('The lesson plan is incomplete.');
    const id = crypto.randomUUID();
    patch(index, {
      session,
      draft: {
        ...current,
        outline: item.outline,
        slides: current.slides.slice(),
      },
    });
    setTurn({ id, index, target, finished: finishedSlides(item) });
    setStage('writing');
    const prompt = courseLessonPrompt(
      request,
      items,
      index,
      current,
      target,
      edit,
    );
    return { id, prompt };
  };
  const apply = (indexes: number[]) => {
    const group = indexes.flatMap((i) => {
      const item = items[i];
      return item.draft && !item.applied && !item.declined
        ? [{ draft: item.draft, kept: keptSlides(item) }]
        : [];
    });
    if (group.length !== indexes.length) return;
    const later = indexes.map(
      (i) => items.slice(i + 1).find((item) => item.applied)?.applied?.dirPath,
    );
    return actions.applyMany(
      group,
      (added) => {
        setItems((all) =>
          all.map((item, i) => {
            const k = indexes.indexOf(i);
            if (k < 0) return item;
            return { ...item, applied: added[k], session: undefined };
          }),
        );
        for (const i of indexes) items[i].session?.close();
        if (changing && indexes.includes(changing.lesson)) change(undefined);
        select(undefined);
      },
      starter,
      later,
    );
  };
  const undo = (lessons: CourseAU[]) =>
    actions.undo(() => {
      setItems((all) =>
        all.map((item) =>
          item.applied && lessons.includes(item.applied)
            ? { ...item, applied: undefined }
            : item,
        ),
      );
    }, lessons[0]);
  const view = (index: number) => {
    const item = items[index];
    const finished = finishedSlides(item);
    return {
      draft: item.draft,
      plan: item.outline,
      reviews: item.reviews,
      omitted: item.omitted,
      selected: selected?.lesson === index ? selected.slide : undefined,
      finished,
      kept: keptSlides(item),
      show: (i?: number) =>
        select(i === undefined ? undefined : { lesson: index, slide: i }),
      toggle: (i: number) =>
        patch(index, {
          omitted: item.omitted.includes(i)
            ? item.omitted.filter((j) => j !== i)
            : [...item.omitted, i],
        }),
      change: (i?: number) =>
        change(i === undefined ? undefined : { lesson: index, slide: i }),
      apply: () => apply([index]),
      busy: actions.busy,
    };
  };
  return {
    stage:
      stage === 'writing' && !turn && items.every(doneWriting)
        ? 'ready'
        : stage,
    typedPlan,
    finishPlan,
    accepted,
    accept,
    setStage,
    request,
    items,
    setItems,
    patch,
    turn,
    setTurn,
    selected,
    select,
    changing,
    change,
    starter,
    undoable: actions.undoable,
    begin,
    plan,
    receive,
    startLesson,
    apply,
    undo,
    view,
    close,
    settled: stage === 'writing' && items.every((i) => i.applied || i.declined),
    pending:
      stage === 'plan' ||
      (stage === 'writing' && items.some((i) => !i.applied && !i.declined)),
  };
}
