import type {
  Heading,
  InlineCode,
  List,
  ListItem,
  Nodes,
  Paragraph,
  RootContent,
} from 'mdast';
import type { ContainerDirective } from 'mdast-util-directive';
import { visit } from 'unist-util-visit';
import {
  MoveOnCriteriaEnum,
  QuestionGrading,
  QuestionResponse,
  QuizCompletionEnum,
  type MatchingOption,
  type QuizContent,
  type QuizOption,
  type QuizQuestion,
} from '../types/activities';

/** The passing score that a new quiz of the editor has. */
const NEW_QUIZ_PASSING_SCORE = 80;
/** In a quiz with fewer questions than this, one mistake would already be too many for that score. */
const LONG_QUIZ = 5;
/** Learners have to type a text answer exactly, so a longer one is not fair. */
export const LONGEST_TYPED_ANSWER = 40;

/** The line below a question without a list. Its first words say how the question is answered. */
const answerLine = /^(?:(answer|number|true or false):|any answer\.?$)/i;
const howToAnswer =
  'End each question with a list of answers, or with one of these lines: "Answer: text", "Number: 5", "True or false: true", "Any answer"';
const arrow = ' -> ';
/** A backslash before a sign, or a sign written as a name such as &amp;. */
const escaped = /\\[!-/:-@[-`{-~]|&(?:#\d+|#x[\da-f]+|[a-z][a-z\d]*);/i;

export const lineOf = (node: Nodes) => node.position?.start.line ?? 1;

/** Says what is wrong with a list of answers to choose from. */
export function choiceProblem(
  options: QuizOption[],
  rightMark: string,
): string | undefined {
  if (options.length < 2) return 'needs at least two answers';
  if (options.some(({ text }) => !text.trim()))
    return 'has an answer that shows nothing';
  if (new Set(options.map(({ text }) => text)).size < options.length)
    return 'has the same answer twice';
  return options.some(({ correct }) => correct)
    ? undefined
    : `has no right answer. Mark it with ${rightMark}`;
}

/** Says what is wrong with pairs to match. */
export function pairProblem(pairs: MatchingOption[]): string | undefined {
  if (pairs.length < 2) return 'needs at least two pairs';
  if (pairs.some(({ option, response }) => !option.trim() || !response.trim()))
    return 'has a pair with an empty side';
  return new Set(pairs.map(({ option }) => option)).size < pairs.length
    ? 'has two pairs that begin with the same text'
    : undefined;
}

type Answer = Pick<QuizQuestion, 'type' | 'typeAttributes'>;

/** Reads the answers of a slide as they were written, because the player shows them as plain text. */
class AnswerReader {
  constructor(private readonly source: string) {}

  private rangeOf({ position }: Nodes): [number, number] {
    return [position?.start.offset ?? 0, position?.end.offset ?? 0];
  }

  textOf(node: Nodes): string {
    return this.source.slice(...this.rangeOf(node));
  }

  /** The text of a node from one place to another, with each code in it as the given function writes it. */
  private read(
    node: Nodes,
    [from, to]: [number, number],
    write: (code: InlineCode) => string,
  ) {
    let text = '';
    let place = from;
    visit(node, 'inlineCode', (code) => {
      const [start, end] = this.rangeOf(code);
      if (start < from || end > to) return;
      text += this.source.slice(place, start) + write(code);
      place = end;
    });
    return text + this.source.slice(place, to);
  }

  /** The text with spaces in place of each code, to look for signs that are not code. */
  private withoutCode(node: Nodes, range: [number, number]) {
    return this.read(node, range, (code) =>
      ' '.repeat(this.textOf(code).length),
    );
  }

  /** Only the backticks go, and the stars around a whole answer. Code stays as it is. */
  private plain(node: Nodes, [from, to]: [number, number]) {
    const written = this.source.slice(from, to);
    let start = from + written.length - written.trimStart().length;
    let end = start + written.trim().length;
    if (/^\*\*[^*]+\*\*$/.test(this.withoutCode(node, [start, end]))) {
      start += 2;
      end -= 2;
    }
    return this.read(node, [start, end], ({ value }) => value);
  }

  /** An escaped sign can be meant as one sign or as it stands, so the assistant has to say it. */
  private escapeProblem(node: Nodes, range: [number, number]) {
    const [found] = escaped.exec(this.withoutCode(node, range)) ?? [];
    return (
      found &&
      `has "${found}" in an answer. Answers are shown just as written, so write only the sign that it stands for, or put the answer in backticks if learners should see "${found}"`
    );
  }

  /** The range of an answer in a list, after its mark. An answer is one line. */
  private lineRange(item: ListItem): [number, number] | undefined {
    const text = this.textOf(item);
    const [only, ...more] = item.children;
    if (only?.type !== 'paragraph' || more.length || text.includes('\n'))
      return undefined;
    const [start, end] = this.rangeOf(item);
    const mark =
      typeof item.checked === 'boolean'
        ? /^\S+\s+\[[^\]]\]\s+/.exec(text)
        : /^\S+\s+/.exec(text);
    return [start + (mark?.[0].length ?? 0), end];
  }

  list({ children: items }: List): Answer | string {
    const marked = items.filter(({ checked }) => typeof checked === 'boolean');
    if (marked.length && marked.length < items.length)
      return 'has an answer without a mark or without a text';
    const ranges = items.map((item) => this.lineRange(item));
    if (ranges.some((range) => !range))
      return 'has an answer that is empty or longer than one line. The reasons go in a box below the quiz';
    const lines = items.map(
      (item, index) => [item, ranges[index] ?? [0, 0]] as const,
    );
    for (const [item, range] of lines) {
      const problem = this.escapeProblem(item, range);
      if (problem) return problem;
    }
    return marked.length ? this.choices(lines) : this.pairs(lines);
  }

  private pairs(lines: (readonly [ListItem, [number, number]])[]) {
    const matching = lines.flatMap(([item, [start, end]]) => {
      // An arrow in backticks belongs to the text.
      const parts = this.withoutCode(item, [start, end]).split(arrow);
      const [option] = parts;
      if (parts.length !== 2) return [];
      const middle = start + option.length;
      return {
        option: this.plain(item, [start, middle]),
        response: this.plain(item, [middle + arrow.length, end]),
      };
    });
    if (
      matching.length < lines.length ||
      matching.some(
        ({ option, response }) => !option.trim() || !response.trim(),
      )
    )
      return `has a list that is neither answers ("- [ ] text", "- [x] text") nor pairs ("- one${arrow}other")`;
    const problem = pairProblem(matching);
    if (problem) return problem;
    return {
      type: QuestionResponse.Matching,
      typeAttributes: {
        correctAnswer: '',
        grading: QuestionGrading.Exact,
        matching,
      },
    };
  }

  private choices(lines: (readonly [ListItem, [number, number]])[]) {
    const options = lines.map(([item, range]) => ({
      text: this.plain(item, range),
      correct: item.checked === true,
    }));
    const right = options.filter(({ correct }) => correct);
    const problem = choiceProblem(options, '[x]');
    if (problem) return problem;
    const grading = QuestionGrading.Exact;
    return right.length > 1
      ? {
          type: QuestionResponse.SelectAll,
          typeAttributes: { correctAnswer: '', grading, options },
        }
      : {
          type: QuestionResponse.MultipleChoice,
          typeAttributes: {
            correctAnswer: right[0].text,
            grading,
            options,
            shuffleAnswers: true,
          },
        };
  }

  /** Reads a line such as "Number: 5". Its first words decide the kind of question, never the answer itself. */
  line(node: Paragraph): Answer | string {
    const written = this.textOf(node);
    const found = answerLine.exec(written);
    if (written.includes('\n') && this.hasAnswerLine(node))
      return 'needs its answer in a paragraph of its own, without a reason below it';
    if (!found) return `has no answer. ${howToAnswer}`;
    const [begin, label] = found;
    if (!label)
      return {
        type: QuestionResponse.FreeResponse,
        typeAttributes: { correctAnswer: '', grading: QuestionGrading.None },
      };
    const [start, end] = this.rangeOf(node);
    const range: [number, number] = [start + begin.length, end];
    const problem = this.escapeProblem(node, range);
    if (problem) return problem;
    const text = this.plain(node, range);
    const grading = QuestionGrading.Exact;
    if (!text.trim()) return `has nothing after "${begin}"`;
    switch (label.toLowerCase()) {
      case 'number':
        // Other spellings, such as 0x1F or 1.10, would be stored as another text.
        return /^-?\d+(?:\.\d+)?$/.test(text) && String(Number(text)) === text
          ? {
              type: QuestionResponse.Number,
              typeAttributes: { correctAnswer: Number(text), grading },
            }
          : `has "${text}" as its number. Write a plain number such as 5 or 2.5, or "Answer: ${text}" if learners type exactly that`;
      case 'true or false':
        return /^(?:true|false)$/i.test(text)
          ? {
              type: QuestionResponse.TrueFalse,
              typeAttributes: { correctAnswer: text.toLowerCase(), grading },
            }
          : 'is answered with true or false and nothing else';
      default:
        return text.length > LONGEST_TYPED_ANSWER
          ? 'wants a long text that learners cannot type exactly. Give answers to choose from, or write "Any answer"'
          : {
              type: QuestionResponse.FreeResponse,
              typeAttributes: { correctAnswer: text, grading },
            };
    }
  }

  private hasAnswerLine(node: Paragraph) {
    return this.textOf(node)
      .split('\n')
      .some((line) => answerLine.test(line.trim()));
  }

  /** Whether a part of the question would show an answer to the learner. */
  showsAnswer(part: RootContent): boolean {
    let isShown = false;
    visit(part, (node) => {
      if (node.type === 'listItem')
        isShown ||= typeof node.checked === 'boolean';
      if (node.type === 'paragraph') isShown ||= this.hasAnswerLine(node);
    });
    return isShown;
  }
}

/** Reads the short form of a quiz: a heading for each question, and then its answers. */
export function readQuiz(
  node: ContainerDirective,
  source: string,
  newId: () => string,
): { quiz: QuizContent; problems: string[] } {
  const problems: string[] = [];
  const reader = new AnswerReader(source);
  const questions: { heading: Heading; body: RootContent[] }[] = [];
  for (const child of node.children) {
    if (child.type === 'heading') questions.push({ heading: child, body: [] });
    else if (questions.length) questions[questions.length - 1].body.push(child);
    else
      problems.push(
        `Line ${lineOf(child)}: the quiz has text before its first question. Start each question with ###.`,
      );
  }
  if (!questions.length)
    problems.push(
      `Line ${lineOf(node)}: the quiz has no question. Start each question with ###.`,
    );

  const cmi5QuizId = `quiz-${newId()}`;
  const read = questions.flatMap(({ heading, body }, index) => {
    const text = heading.children.map((part) => reader.textOf(part)).join('');
    const say = (problem: string) => {
      problems.push(
        `Line ${lineOf(heading)}: question ${index + 1} "${text}" ${problem}.`,
      );
      return [];
    };
    const last = body[body.length - 1];
    const above = body.slice(0, -1);
    if (!text.trim()) return say('has no text');
    if (above.some((part) => reader.showsAnswer(part)))
      return say('has more than one answer part. Only the last one may stay');
    let answer: Answer | string = `has no answer. ${howToAnswer}`;
    if (last?.type === 'list') answer = reader.list(last);
    else if (last?.type === 'paragraph') answer = reader.line(last);
    if (typeof answer === 'string') return say(answer);
    return [
      {
        cmi5QuestionId: `${cmi5QuizId}_q${index + 1}`,
        question: [text, ...above.map((part) => reader.textOf(part))].join(
          '\n\n',
        ),
        ...answer,
      },
    ];
  });

  const { title, pass } = node.attributes ?? {};
  const count = questions.length;
  if (typeof pass === 'string' && !/^(?:100|\d{1,2})$/.test(pass))
    problems.push(
      `Line ${lineOf(node)}: pass is a whole number from 0 to 100.`,
    );
  const passingScore =
    typeof pass === 'string'
      ? Number(pass)
      : count > 2 && count < LONG_QUIZ
        ? Math.floor((100 * (count - 1)) / count)
        : NEW_QUIZ_PASSING_SCORE;
  return {
    quiz: {
      cmi5QuizId,
      title: title || 'Quiz',
      passingScore,
      completionRequired: QuizCompletionEnum.Passed,
      moveOnCriteria: MoveOnCriteriaEnum.CompletedAndPassed,
      questions: read,
    },
    problems,
  };
}
