import { useEffect, useRef, useState } from 'react';
import type { AssistantId, CourseAU, Lab } from '@rapid-cmi5/cmi5-build-common';
import type { useAssistantChat } from './useAssistantChat';
import type { Lesson } from './useLesson';
import { doneWriting, type CourseRun, type PlanItem } from './useCourseDraft';

import { lessonPrompt, courseQuestion, type Intake } from './lessonPrompt';
interface FlowOptions {
  chat: ReturnType<typeof useAssistantChat>;
  lesson?: Lesson;
  assistant?: AssistantId;
  course?: string;
  courseStart?: CourseEntry;
  onNewCourse?: (text: string) => void;
  take: () => string | undefined;
  giveBack: () => void;
  choose: (id: AssistantId) => void;
  focus: () => void;
}

export function useLessonFlow({
  chat,
  lesson,
  assistant,
  course,
  courseStart,
  onNewCourse,
  take,
  giveBack,
  choose,
  focus,
}: FlowOptions) {
  const [draft, setDraft] = useState('');
  const [intake, setIntake] = useState<Intake & { starter?: CourseAU }>({});
  const { turns, ask, clear, question } = chat;
  const last = turns.at(-1);
  const plan = lesson?.plan;
  const run = lesson?.course;
  const conversation = useCourseConversation(
    run,
    chat,
    assistant,
    course,
    courseStart,
    setDraft,
    () => begin('course', courseStart?.starter),
    onNewCourse,
  );
  const isLost =
    last?.isOver &&
    (turns.filter((turn) => !turn.local).length > 1 ||
      last.problem?.kind === 'connectionLost');
  const canAsk =
    assistant &&
    last?.state !== 'working' &&
    !lesson?.busy &&
    (!isLost || !!plan || (!!run?.stage && !run.settled));
  const begin = (step: 'lesson' | 'course', starter?: CourseAU) => {
    setIntake({ step, starter });
    setDraft(step === 'lesson' ? 'Build a lesson on ' : 'Build a course on ');
    focus();
  };
  const chooseLab = (name: string, lab?: Lab) => {
    if (!lesson) return;
    setDraft('');
    lesson
      .pickLab(lab)
      .catch(() => lesson.setProblem('Please choose the lab again.'));
    if (plan) {
      setIntake({ ...intake, step: undefined, labName: name });
      if (name === 'No lab' && !lab)
        lesson.setPlan({
          ...plan,
          slides: plan.slides.map((slide) =>
            slide.practice === 'lab'
              ? { ...slide, practice: undefined }
              : slide,
          ),
        });
    } else if (name === 'No lab' && !lab) {
      setIntake({ ...intake, step: 'length', labName: name });
      question(name, 'How long should the lesson take?');
    } else {
      setIntake({ ...intake, step: 'brief', labName: name });
      question(
        name,
        'What do learners do in this lab? Tell me in your words, or paste its instructions.',
      );
    }
    focus();
  };
  const send = (text: string, prompt?: string, selection?: string) => {
    if (!assistant || !canAsk) return;
    choose(assistant);
    ask(
      assistant,
      { text, ...(selection && { selection }) },
      undefined,
      prompt,
    );
    setDraft('');
    focus();
  };
  const start = (text: string, skip = false) => {
    if (!text.trim() || !canAsk) return;
    if (intake.step === 'course') {
      conversation.begin(text, take(), intake.starter);
      setIntake({});
      return;
    }
    if (run?.stage && !run.settled && conversation.input(text, take())) return;
    if (intake.step === 'lesson') {
      const step = lesson ? 'search' : 'length';
      setIntake({ step, request: text, selection: take(), words: '' });
      question(
        text,
        lesson
          ? 'Which lab should the lesson use?'
          : 'How long should the lesson take?',
      );
      setDraft('');
      return;
    }
    if (intake.step === 'search') {
      setIntake({ ...intake, words: text });
      question(text, 'Which lab should the lesson use?');
      setDraft('');
      return;
    }
    if (intake.step === 'length' || intake.step === 'brief') {
      const brief = intake.step === 'brief' && !skip ? text : undefined;
      const next = {
        ...intake,
        step: undefined,
        length: intake.step === 'length' ? text : undefined,
      };
      setIntake(next);
      lesson?.setBrief(brief);
      const task =
        intake.step === 'length'
          ? 'Propose the lesson plan now, without a lab.'
          : 'Propose the lesson plan now. Include one Lab slide.' +
            (brief
              ? ''
              : ' Without instructions, write an introduction and questions only.');
      send(text, lessonPrompt(task, next, undefined, brief), intake.selection);
      return;
    }
    const index = lesson?.changing;
    if (lesson && lesson.draft && index !== undefined) {
      const brief = lesson.addingSteps ? text : lesson.brief;
      if (lesson.addingSteps) lesson.setBrief(text);
      lesson.restrict(index);
      lesson.resume(false);
      lesson.change(undefined);
      lesson.setProblem('');
      send(
        text,
        lessonPrompt(
          'Change only suggested slide ' +
            (index + 1) +
            ' with rc5_write_slide. Keep its title and practice. Do not edit the open course.\nRequest: ' +
            text,
          intake,
          plan,
          brief,
          lesson.draft,
          index,
          true,
        ),
      );
      return;
    }
    const selection = take();
    if (lesson?.draft) lesson.restrict('question');
    if (!plan) setIntake({ request: text });
    send(
      text,
      plan
        ? lessonPrompt(
            text,
            intake,
            plan,
            lesson?.brief,
            lesson?.selected === undefined ? undefined : lesson.draft,
            lesson?.selected,
          )
        : undefined,
      selection,
    );
  };
  const write = () => {
    if (!lesson || !plan) return;
    const result = lesson.approve(plan);
    if (result.isError) return question('Write it', result.text);
    lesson.restrict(undefined);
    send(
      'Write it',
      lessonPrompt(
        'The author approves this exact plan. It is already in the editor. Write every slide now with rc5_write_slide, without proposing again.',
        intake,
        plan,
        lesson.brief,
        undefined,
        undefined,
        true,
      ),
    );
  };
  const continueLesson = (index?: number, drop = false) => {
    if (!lesson?.draft || !plan) return;
    lesson.restrict(index);
    lesson.resume(index === undefined);
    const action = drop
      ? 'Leave the question out'
      : index === undefined
        ? 'Continue'
        : 'Try again';
    send(
      action,
      lessonPrompt(
        'The author approved this plan already. Use rc5_write_slide for ' +
          (index === undefined
            ? 'only the slides still without text'
            : 'only slide ' +
              (index + 1) +
              (drop
                ? ', omitting the faulty question and keeping all others'
                : '')) +
          '. Do not propose the plan again.',
        intake,
        plan,
        lesson.brief,
        lesson.draft,
        index,
        true,
      ),
    );
  };
  const tryAgain = () => {
    if (!last || !assistant || !canAsk) return;
    ask(assistant, last.message, last.id, last.prompt);
    focus();
  };
  const askOther = (id: AssistantId) => {
    if (!last) return;
    const retry = conversation.resume();
    choose(id);
    clear();
    if (lesson?.draft) lesson.resume(lesson.target === undefined);
    ask(id, last.message, retry, last.prompt);
    focus();
  };
  const restart = () => {
    if (run?.turn) run.setTurn(undefined);
    if (
      run?.stage &&
      (!run.pending || (run.stage === 'plan' && !run.items.length))
    ) {
      if (run.stage === 'plan')
        setDraft([run.request, last?.message.text].filter(Boolean).join('\n'));
      run.close();
    }
    if (!plan && !run?.pending) {
      if (
        last &&
        (last.state === 'failed' ||
          (last.state !== 'finished' && !last.text && !last.suggestion))
      ) {
        const request = intake.request
          ? [intake.request, intake.length, intake.labName, lesson?.brief]
              .filter(Boolean)
              .join('\n')
          : last.message.text;
        setDraft([request, draft].filter(Boolean).join('\n\n'));
        if (last.message.selection) giveBack();
      }
      setIntake({});
      lesson?.close();
      lesson?.clearApplied();
    }
    clear();
    focus();
  };
  const labIndex = plan?.slides.findIndex((s) => s.practice === 'lab') ?? -1;
  return {
    draft,
    setDraft,
    conversation,
    canAsk,
    begin,
    chooseLab,
    findLab: () => {
      setIntake({ ...intake, step: 'search', words: '' });
      focus();
    },
    labName: intake.labName,
    start,
    write,
    continueLesson,
    tryAgain,
    askOther,
    restart,
    discardPlan: () => {
      if (run?.stage === 'plan') run.close();
      else lesson?.close();
      setIntake({});
      clear();
      focus();
    },
    labIndex,
    addSteps: () => {
      lesson?.change(labIndex, true);
      focus();
    },
    step: intake.step,
    labSearch: intake.step === 'search' ? intake.words : undefined,
  };
}

export interface CourseEntry {
  starter: CourseAU;
  request: string;
  items?: PlanItem[];
}
type Chat = ReturnType<typeof useAssistantChat>;

export function useCourseConversation(
  run: CourseRun | undefined,
  chat: Chat,
  assistant: AssistantId | undefined,
  course: string | undefined,
  entry: CourseEntry | undefined,
  setDraft: (value: string) => void,
  fromHome: () => void,
  newCourse?: (text: string) => void,
) {
  const last = chat.turns.at(-1);
  const started = useRef(false);
  const selection = useRef<string>();
  useEffect(() => {
    if (!run || !entry || !assistant || started.current) return;
    started.current = true;
    if (!entry.request) return fromHome();
    run.begin(entry.request, entry.starter);
    if (entry.items?.length) {
      run.setItems(entry.items);
      run.setStage('plan');
      chat.question(entry.request, 'Here is the plan for the new course.');
    } else
      chat.question(entry.request, 'How long should the whole course take?');
  }, [entry, run, assistant, chat, fromHome]);
  const write = (
    index: number,
    text: string,
    target?: number,
    edit?: string,
  ) => {
    if (!run || !assistant) return;
    const { id, prompt } = run.startLesson(index, target, edit);
    chat.leave();
    chat.ask(assistant, { text }, id, prompt);
  };
  useEffect(() => {
    if (run?.stage === 'plan' && last && last.state !== 'working')
      run.finishPlan(last.state === 'finished');
  }, [run, last]);
  const interrupted = useRef<CourseRun['turn']>();
  const resume = () => {
    const turn = interrupted.current;
    if (!run || !turn || turn.id !== last?.id) return;
    const item = run.items[turn.index];
    if (!item?.session || item.applied || item.declined) return;
    return run.startLesson(turn.index, turn.target).id;
  };
  const step = useRef<string>();
  useEffect(() => {
    if (
      !run?.turn ||
      !last ||
      last.id !== run.turn.id ||
      last.state === 'working' ||
      step.current === last.id
    )
      return;
    step.current = last.id;
    interrupted.current = last.state === 'failed' ? run.turn : undefined;
    const { index, target } = run.turn;
    run.setTurn(undefined);
    if (
      target !== undefined ||
      last.state !== 'finished' ||
      !doneWriting(run.items[index])
    )
      return;
    const next = run.items.findIndex((item) => !doneWriting(item));
    if (next >= 0) write(next, '');
  });
  const begin = (text: string, selected?: string, starter?: CourseAU) => {
    if (!run) return;
    selection.current = selected;
    run.begin(text, starter);
    chat.question(text, 'How long should the whole course take?');
    setDraft('');
  };
  const input = (text: string, selected?: string) => {
    if (!run || !assistant || !run.stage) return false;
    if (run.stage === 'length' || run.stage === 'plan') {
      const prompt = run.plan(text);
      chat.ask(
        assistant,
        { text, selection: selected ?? selection.current },
        undefined,
        prompt,
      );
      selection.current = undefined;
    } else if (run.changing) {
      const at = run.changing;
      write(at.lesson, text, at.slide, text);
      if (at.steps) run.patch(at.lesson, { brief: text });
      run.change(undefined);
    } else {
      const at = run.selected;
      const slide = at && run.items[at.lesson].draft?.slides[at.slide];
      chat.ask(
        assistant,
        { text, selection: selected },
        undefined,
        courseQuestion(text, run.items, slide?.markdown),
      );
    }
    setDraft('');
    return true;
  };
  const active = run?.turn && run.items[run.turn.index];
  const next = active?.draft?.slides.findIndex((s) => !s.markdown) ?? -1;
  const activity =
    run?.turn && active
      ? 'Lesson ' +
        (run.turn.index + 1) +
        ' of ' +
        run.items.length +
        ', ' +
        active.outline.title +
        (run.turn.target !== undefined
          ? '. Changing slide ' + (run.turn.target + 1)
          : next < 0
            ? '. Checking the lesson'
            : '. Writing slide ' + (next + 1))
      : undefined;
  return {
    input,
    resume,
    write,
    activity,
    course,
    begin,
    newCourse,
  };
}
