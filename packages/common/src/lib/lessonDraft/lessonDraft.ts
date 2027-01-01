import type { PhrasingContent } from 'mdast';
import { directiveToMarkdown } from 'mdast-util-directive';
import { mdxJsxToMarkdown } from 'mdast-util-mdx-jsx';
import { toMarkdown } from 'mdast-util-to-markdown';
import { blockGuide, readAgain, teachingGuide } from './guide';
import { outlineProblems, type LessonOutline } from './outline';
import { storeBlocks, type Lab } from './storedBlocks';

export interface DraftSlide {
  title: string;
  /** The slide as a course stores it, from the last try without a fault. */
  markdown?: string;
  /** What was wrong with the last try. It is empty when that was taken. */
  problems: string[];
}

/** A lesson that an assistant writes. Nothing of it is in the course. */
export interface LessonDraft {
  outline: LessonOutline;
  slides: DraftSlide[];
  /** Whether the lesson has a lab block that the author still has to fill. */
  isLabMissing: boolean;
}

/** What an assistant reads after it used a tool. */
export interface DraftAnswer {
  text: string;
  isError?: boolean;
}

interface DraftOptions {
  newId: () => string;
  /** The lab that the author picked. */
  lab?: Lab;
  /** Searches the labs that the author may use. */
  findLabs?: (words: string) => Promise<Lab[]>;
  /** Whether the course has a picture at this address. Without it a slide can have no picture. */
  hasPicture?: (address: string) => boolean;
  /** Checks of the app that need more than the text, such as the editor. */
  check?: (slide: { title: string; markdown: string }) => Promise<string[]>;
}

/** How often an assistant may correct a slide before the author is told. */
const MOST_CORRECTIONS = 2;
/** How many labs of a search are shown to an assistant. */
const MOST_LABS = 10;

/** The longest description of a lab that an assistant reads. */
const MOST_LETTERS = 200;

/** The title as a slide stores it. Every sign in it is text, apart from code in backticks. */
const headingOf = (title: string) =>
  toMarkdown(
    {
      type: 'heading',
      depth: 1,
      children: title
        .split(/`([^`]+)`/)
        .map(
          (value, index): PhrasingContent =>
            index % 2 ? { type: 'inlineCode', value } : { type: 'text', value },
        ),
    },
    { extensions: [directiveToMarkdown(), mdxJsxToMarkdown()] },
  );

/** Takes a repeated title off a slide. The lines keep their numbers. */
const withoutTitle = (markdown: string, title: string) => {
  const [first, ...rest] = markdown.split('\n');
  return first.trim() === `# ${title}` ? ['', ...rest].join('\n') : markdown;
};

/** The places of the slides that have no text yet. */
const openSlides = (slides: DraftSlide[]) =>
  slides.flatMap(({ markdown }, index) =>
    markdown === undefined ? [index] : [],
  );
const list = (indexes: number[]) =>
  indexes.map((index) => index + 1).join(', ');

/** Holds one lesson while an assistant writes it. It knows nothing of the assistant or the app. */
export function createLessonDraft(options: DraftOptions) {
  const { newId, findLabs, check, hasPicture } = options;
  const known = new Map<string, Lab>();
  if (options.lab) known.set(options.lab.uuid, options.lab);
  let hasGuide = false;
  let wasReadAgain = false;
  let lab = options.lab;
  let draft: LessonDraft | undefined;
  let tries: number[] = [];
  /** How often each slide was sent, to know the latest one. */
  let sent: number[] = [];

  /** Reads a slide. The checks of the app come later, because they take time. */
  const read = (
    { title, practice }: LessonOutline['slides'][number],
    written: string,
  ) => {
    const text = withoutTitle(written, title);
    const { problems, markdown, quizzes, labs } = storeBlocks(text, {
      lab,
      newId,
      hasPicture,
    });
    if (/^\s*# /.test(text))
      problems.push(
        `The title of this slide is "${title}", and the app adds it. Begin with the text, or use ## for a heading.`,
      );
    if (!problems.length) {
      if (practice === 'quiz' && !quizzes)
        problems.push(
          'The outline promises a quiz here. Begin it with :::quiz.',
        );
      if (practice === 'lab' && !labs)
        problems.push('The outline promises the lab here. Add :::lab and :::.');
      if (practice !== 'lab' && labs)
        problems.push('The outline has no lab on this slide. Leave it out.');
    }
    return {
      problems,
      markdown: `${headingOf(title)}\n${markdown.replace(/^\s*\n/, '').trimEnd()}\n`,
    };
  };

  /** Whether an outline is for the lesson that is being written, and not for another one. */
  const isSameLesson = (
    { outline, slides }: LessonDraft,
    next: LessonOutline,
  ) =>
    outline.title === next.title ||
    slides.every(({ markdown }) => markdown === undefined);

  return {
    /** The lesson so far. */
    current: () => draft,

    /** The author applied or declined the lesson. The next outline begins another one. */
    close() {
      draft = undefined;
      hasGuide = false;
    },

    /** Searches a lab by its name. It is missing where the app has no search. */
    findLabs:
      findLabs &&
      (async (words: string): Promise<DraftAnswer> => {
        const found = await findLabs(words);
        for (const one of found) known.set(one.uuid, one);
        if (!found.length)
          return { text: 'No lab was found. Ask the author for its name.' };
        const lines = found
          .slice(0, MOST_LABS)
          .map(({ uuid, name, description = '' }) =>
            [uuid, name, description.slice(0, MOST_LETTERS)]
              .filter(Boolean)
              .join(' | ')
              .replace(/\s+/g, ' '),
          );
        if (found.length > MOST_LABS)
          lines.push(
            `${found.length - MOST_LABS} more. Search with other words.`,
          );
        return { text: lines.join('\n') };
      }),

    /** Begins a lesson, or the same one again with another outline. Finished slides stay when their title stays. */
    propose(outline: LessonOutline): DraftAnswer {
      const problems = outlineProblems(outline);
      if (outline.lab && !known.has(outline.lab))
        problems.push(
          'No search gave this lab. Leave the lab out if the author picked it.',
        );
      if (draft && !isSameLesson(draft, outline))
        problems.push(
          `The author has not applied or declined the lesson "${draft.outline.title}" yet. Ask for that first. To change that lesson, keep its title.`,
        );
      if (problems.length) return { text: problems.join(' '), isError: true };
      const earlier = draft;
      const earlierLab = lab;
      lab = outline.lab ? known.get(outline.lab) : options.lab;
      const slides = outline.slides.map(({ title, practice }): DraftSlide => {
        const at = earlier?.outline.slides.findIndex(
          (slide) =>
            slide.title === title &&
            slide.practice === practice &&
            (practice !== 'lab' || earlierLab?.uuid === lab?.uuid),
        );
        const markdown = earlier?.slides[at ?? -1]?.markdown;
        return { title, markdown, problems: [] };
      });
      draft = {
        outline,
        slides,
        isLabMissing:
          !lab && outline.slides.some(({ practice }) => practice === 'lab'),
      };
      tries = slides.map(() => 0);
      sent = slides.map(() => 0);
      wasReadAgain = false;
      const open = openSlides(slides);
      const next =
        open.length === slides.length
          ? 'write the slides once the author agrees.'
          : `once the author agrees, write only what is new. ${open.length ? `Slides without text: ${list(open)}.` : 'Every slide has its text already.'}`;
      const answer = `The author sees this outline and decides. End your turn now with one sentence, and ${next}`;
      if (hasGuide) return { text: answer };
      hasGuide = true;
      return { text: [answer, teachingGuide, blockGuide].join('\n\n') };
    },

    /** Takes a slide by its number in the outline, in any order, also again. */
    async write(number: number, text: string): Promise<DraftAnswer> {
      if (!draft) return { text: 'Propose an outline first.', isError: true };
      const mine = draft;
      const index = number - 1;
      const planned = mine.outline.slides[index];
      if (!planned)
        return { text: `The outline has no slide ${number}.`, isError: true };
      sent[index] += 1;
      const turn = sent[index];
      const { markdown, problems } = read(planned, text);
      if (!problems.length && check) {
        problems.push(...(await check({ title: planned.title, markdown })));
        // The author or the assistant can go on while the app checks.
        if (draft !== mine)
          return {
            text: `Slide ${number} was not taken, because the outline has changed.`,
            isError: true,
          };
        if (sent[index] !== turn)
          return { text: `A later text of slide ${number} counts.` };
      }
      const { slides } = mine;
      slides[index] = {
        title: planned.title,
        // A slide that was good stays until a better one was taken.
        markdown: problems.length ? slides[index].markdown : markdown,
        problems,
      };
      if (problems.length) {
        tries[index] += 1;
        const next =
          tries[index] > MOST_CORRECTIONS
            ? 'Leave this slide and tell the author what is wrong with it.'
            : 'Correct it and send only this slide again.';
        return {
          text: `Slide ${number} was not taken. ${problems.join(' ')} ${next}`,
          isError: true,
        };
      }
      tries[index] = 0;
      const open = openSlides(slides);
      if (open.length)
        return { text: `Taken. Slides without text: ${list(open)}.` };
      const end =
        'tell the author in one or two sentences what to check, such as a fact of the workplace that you assumed.';
      if (wasReadAgain) return { text: `The lesson is complete. Now ${end}` };
      wasReadAgain = true;
      return { text: `${readAgain} Then ${end}` };
    },
  };
}
export type LessonDraftSession = ReturnType<typeof createLessonDraft>;
