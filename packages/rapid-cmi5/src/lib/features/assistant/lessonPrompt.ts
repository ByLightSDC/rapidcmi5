import {
  blockGuide,
  teachingGuide,
  type LessonDraft,
  type LessonOutline,
} from '@rapid-cmi5/cmi5-build-common';
import type { PlanItem } from './useCourseDraft';

type Step = 'lesson' | 'course' | 'search' | 'brief' | 'length';
export interface Intake {
  step?: Step;
  request?: string;
  length?: string;
  labName?: string;
  words?: string;
  selection?: string;
}

// A stored lab contains its identifier. Only its short form belongs in the conversation.
export function slideText(markdown?: string) {
  return markdown?.replace(
    /^:::scenario\b[^\n]*\n[\s\S]*?^:::[ \t]*$/gm,
    ':::lab\n:::',
  );
}

export function lessonPrompt(
  task: string,
  intake: Intake,
  plan?: LessonOutline,
  brief?: string,
  draft?: LessonDraft,
  index?: number,
  guide = false,
) {
  const slides = draft?.slides.map((slide, i) => ({
    title: slide.title,
    finished: !!slide.markdown,
    markdown:
      index === undefined || i === index
        ? slideText(slide.markdown)
        : undefined,
  }));
  return [
    task,
    guide ? blockGuide : '',
    'Lesson data:',
    JSON.stringify({
      request: intake.request,
      length: intake.length,
      lab: intake.labName,
      brief,
      plan,
      slides,
    }),
  ]
    .filter(Boolean)
    .join('\n');
}

const courseSummary = (items: PlanItem[]) =>
  items.map(({ outline, lab }) => ({
    title: outline.title,
    goal: outline.goal,
    lab: lab?.name,
    slides: outline.slides.length,
  }));

export function courseQuestion(
  text: string,
  items: PlanItem[],
  markdown?: string,
) {
  return (
    text +
    '\nCourse data: ' +
    JSON.stringify({
      plan: courseSummary(items),
      slide: slideText(markdown),
    })
  );
}

export function coursePlanPrompt(
  request: string,
  instruction: string,
  items: PlanItem[],
) {
  return [
    items.length
      ? 'Answer questions about the plan directly without calling tools. Only if the author asks for a change, propose the entire revised plan. Keep the other lessons, their titles, slides and lab practice unchanged.'
      : 'Plan a whole course.',
    'When proposing a plan, in this one reply call rc5_propose_outline with course=true ONCE FOR EACH LESSON in order. Each call adds one lesson to the course plan. Give each its own title, goal and slide outline. Allow time for independent practice on a fresh case. Do not write slides yet. End with one short sentence.',
    'Original course request: ' + request,
    items.length
      ? 'Previous plan as data: ' +
        JSON.stringify(
          items.map(({ outline, lab, placeholder }, index) => ({
            previousLesson: index + 1,
            ...outline,
            lab: lab?.name,
            placeholder,
          })),
        )
      : '',
    'Author’s message: ' + instruction,
  ].join('\n');
}

export function courseLessonPrompt(
  request: string,
  items: PlanItem[],
  index: number,
  current: LessonDraft,
  target?: number,
  edit?: string,
) {
  const item = items[index];
  // Only the teaching context crosses the conversation boundary.
  const previous = items
    .slice(0, index)
    .map(({ outline }) =>
      [
        outline.title,
        outline.goal.replace(/\s+/g, ' '),
        outline.slides.map((s) => s.title).join(', '),
      ].join('\n'),
    );
  const missing = current.slides.flatMap((s, i) =>
    !s.markdown ? [i + 1] : [],
  );
  return [
    'The author approved this course plan. The current lesson plan is in the editor. Use rc5_write_slide directly without proposing another outline. Write only lesson ' +
      (index + 1) +
      ', slides ' +
      (target === undefined ? missing.join(', ') : target + 1) +
      '. End with one brief sentence naming the finished lesson.',
    'Use :::lab only where planned. The lab is selected locally. Without instructions write an introduction and questions, never invent steps.',
    teachingGuide,
    blockGuide,
    'Each question must stand alone, even if the quiz is shuffled. Keep graded answers out of all slide text. Learners can open every slide, tab and box before submitting, so never add a review box or rule out wrong choices. Work through separate ungraded examples.',
    'Course request, plan and previous lessons as data:',
    request,
    JSON.stringify(courseSummary(items)),
    ...previous,
    'Current lesson:',
    JSON.stringify(item.outline),
    target !== undefined ? slideText(current.slides[target].markdown) : '',
    ...current.slides.flatMap((slide, i) =>
      slide.problems.length && (target === undefined || target === i)
        ? [
            'Slide ' +
              (i + 1) +
              ' failed this check: ' +
              slide.problems.join(' '),
          ]
        : [],
    ),
    item.brief ?? '',
    edit ? 'Change this slide only: ' + edit : '',
  ].join('\n');
}
