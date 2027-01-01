import type { ContainerDirective } from 'mdast-util-directive';
import {
  getDirectiveJson,
  isSupportedDirectiveName,
  validateDirectiveContent,
} from '../codeValidators';
import {
  QuestionGrading,
  QuestionResponse,
  type DirectiveName,
  type QuizQuestion,
} from '../types/activities';
import {
  choiceProblem,
  lineOf,
  LONGEST_TYPED_ANSWER,
  pairProblem,
} from './shortQuiz';

type Fields = Record<string, unknown>;

/** A quiz or a lab as a course stores it: a block with its data as JSON. */
export interface StoredActivity {
  name: DirectiveName;
  attributes: string;
  data: Fields;
  /** What is wrong with the block around its data. */
  formProblem?: string;
}

const isFields = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** What tells an activity apart from every other one. Learner records use it. */
const idOf = new Map<DirectiveName, string>([
  ['quiz', 'cmi5QuizId'],
  ['ctf', 'cmi5QuizId'],
  ['scenario', 'uuid'],
  ['consoles', 'uuid'],
]);
/** A lab is found by its name too, and a class belongs to one lab. */
const fixedFields = ['rc5id', 'name', 'defaultClassId', 'cmi5QuizId'];

const withoutFence = (name: string) =>
  `the JSON of this ${name} has no code fence. Write \`\`\`json on the line above it and \`\`\` on the line below it`;

export function readActivity(
  node: ContainerDirective,
): StoredActivity | undefined {
  const { name, attributes } = node;
  if (!isSupportedDirectiveName(name)) return undefined;
  const json = getDirectiveJson(node);
  if (!json.ok || !isFields(json.value)) return undefined;
  const [first, ...more] = node.children;
  return {
    name,
    attributes: JSON.stringify(attributes),
    data: json.value,
    formProblem:
      first.type !== 'code'
        ? withoutFence(name)
        : more.length
          ? `this ${name} holds only its JSON. Put anything else below the block`
          : undefined,
  };
}

/** The ID of an activity as its JSON has it, if it has one. */
export function identityOf({ name, data }: StoredActivity) {
  const key = idOf.get(name);
  return key && data[key] ? `${key} "${data[key]}"` : undefined;
}

/** The names of a quiz and of a lab, also those of the short form. */
const kinds = [
  ['quiz', 'ctf'],
  ['lab', 'scenario', 'consoles'],
];
export const isSameKind = (one: string, other: string) =>
  kinds.some((names) => names.includes(one) && names.includes(other));

/** Says why the JSON of a block cannot be read, and on which line of the slide. */
export function jsonFault({
  name,
  children: [code],
}: ContainerDirective): { problem: string; line?: number } | undefined {
  if (code?.type === 'paragraph') {
    const [start] = code.children;
    return start?.type === 'text' && start.value.startsWith('{')
      ? { problem: withoutFence(name) }
      : undefined;
  }
  if (code?.type !== 'code') return undefined;
  try {
    JSON.parse(code.value);
    return undefined;
  } catch (error) {
    const message = error instanceof Error ? error.message : `${error}`;
    const [, line] = /\(line (\d+)/.exec(message) ?? [];
    return {
      problem: `the JSON of this ${name} cannot be read. The parser says: ${message}`,
      line: line ? lineOf(code) + Number(line) : undefined,
    };
  }
}

/** Whether both are the same quiz or lab, and only the one that an assistant may change. */
export function isSameActivity(one: StoredActivity, other: StoredActivity) {
  const id = identityOf(one);
  return (
    !!id &&
    one.name === other.name &&
    one.attributes === other.attributes &&
    id === identityOf(other)
  );
}

const has = (fields: Fields, name: string) =>
  Object.prototype.hasOwnProperty.call(fields, name);

const isEqual = (one: unknown, other: unknown) =>
  JSON.stringify(one) === JSON.stringify(other);

/** All fields that a list of entries has in any of them. */
const fieldsOfAll = (entries: unknown[]) =>
  Object.assign({}, ...entries.filter(isFields)) as Fields;

const plainEntries: Fields = {
  options: { text: '', correct: false },
  matching: { option: '', response: '' },
};
/** The answers of a question of any kind, the same as in the short form. */
const newAnswers: Fields = {
  correctAnswer: '',
  grading: '',
  shuffleAnswers: true,
  options: [],
  matching: [],
};
/** The fields that a new question can have. */
const newQuestion: Fields = {
  cmi5QuestionId: '',
  question: '',
  type: '',
  typeAttributes: newAnswers,
};

/** Finds a field that the earlier data did not have. */
function newField(
  after: unknown,
  before: unknown,
  key = '',
): string | undefined {
  if (Array.isArray(after)) {
    const known = fieldsOfAll([
      plainEntries[key],
      ...(Array.isArray(before) ? before : []),
    ]);
    return firstOf(after, (entry) => newField(entry, known));
  }
  if (!isFields(after)) return undefined;
  const known = isFields(before) ? before : {};
  return firstOf(Object.keys(after), (name) =>
    has(known, name) ? newField(after[name], known[name], name) : name,
  );
}

function firstOf<T>(list: T[], find: (item: T) => string | undefined) {
  for (const item of list) {
    const found = find(item);
    if (found !== undefined) return found;
  }
  return undefined;
}

const lostField = (after: Fields, before: Fields) =>
  Object.keys(before).find((name) => !has(after, name));

/** Says what is wrong with the answers of a question that an assistant changed. */
function answerProblem(
  { type, typeAttributes }: QuizQuestion,
  before: QuizQuestion | undefined,
): string | undefined {
  const {
    correctAnswer,
    grading,
    options = [],
    matching = [],
  } = typeAttributes;
  const isText = type === QuestionResponse.FreeResponse;
  if (
    grading === QuestionGrading.None &&
    !isText &&
    before?.typeAttributes.grading !== grading
  )
    return 'has a right answer, so its grading is "exact"';
  const answer = String(correctAnswer).trim();
  const isAsBefore =
    before?.type === type &&
    before.typeAttributes.correctAnswer === correctAnswer;
  switch (type) {
    case QuestionResponse.MultipleChoice:
    case QuestionResponse.SelectAll: {
      const problem = choiceProblem(options, '"correct": true');
      if (problem) return problem;
      if (type === QuestionResponse.SelectAll) return undefined;
      const right = options.filter(({ correct }) => correct);
      if (right.length > 1)
        return 'has more than one right answer, so its type is "selectAll"';
      return !answer || isAsBefore || correctAnswer === right[0].text
        ? undefined
        : 'has a correctAnswer that is not the text of its right answer';
    }
    case QuestionResponse.Matching:
      return pairProblem(matching);
    case QuestionResponse.Number:
      return answer && Number.isFinite(Number(answer))
        ? undefined
        : 'needs a number as its correctAnswer';
    case QuestionResponse.TrueFalse:
      return /^(?:true|false)$/i.test(answer)
        ? undefined
        : 'needs "true" or "false" as its correctAnswer';
    default:
      if (grading === QuestionGrading.None || isAsBefore) return undefined;
      if (!answer)
        return 'has no correctAnswer. Without one its grading is "none"';
      return answer.length > LONGEST_TYPED_ANSWER
        ? 'wants a long text that learners cannot type exactly'
        : undefined;
  }
}

/** Gives the problems of a text that is shown as Markdown, compared with the one before. */
type CheckText = (after: string, before: string) => string[];

const wordsOf = ({ question }: QuizQuestion) =>
  String(question)
    .toLowerCase()
    .match(/[\p{L}\p{M}]+|\p{N}+|\p{S}/gu) ?? [];

/** Only the first difference needs a choice of insertion, deletion or replacement. */
function withinLetters(a: string, b: string, left: number): boolean {
  if (Math.abs(a.length - b.length) > left) return false;
  if (!left) return a === b;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (i === a.length || i === b.length) return true;
  return (
    withinLetters(a.slice(i + 1), b.slice(i + 1), left - 1) ||
    withinLetters(a.slice(i), b.slice(i + 1), left - 1) ||
    withinLetters(a.slice(i + 1), b.slice(i), left - 1)
  );
}

function isCorrection(words: string[], earlier: string[]) {
  if (words.length !== earlier.length) return false;
  let changed = false;
  for (const [i, word] of words.entries()) {
    if (word === earlier[i]) continue;
    if (changed || !/\p{L}/u.test(word) || !/\p{L}/u.test(earlier[i]))
      return false;
    if (!withinLetters(word, earlier[i], 2)) return false;
    changed = true;
  }
  return true;
}

function questionProblems(
  after: QuizQuestion[],
  before: QuizQuestion[],
  checkText: CheckText,
): string[] {
  const ids = after.map(({ cmi5QuestionId }) => cmi5QuestionId);
  const twice = ids.find((id, index) => !id.trim() || ids.indexOf(id) < index);
  if (twice !== undefined)
    return [`the cmi5QuestionId "${twice}" is empty or there twice`];
  const prior = before.map((question) => {
    const words = wordsOf(question);
    return { question, words, wording: words.join('') };
  });
  const earlier = new Map(
    prior.map((one) => [one.question.cmi5QuestionId, one]),
  );
  return after.flatMap((question, index) => {
    const own = earlier.get(question.cmi5QuestionId);
    const old = own?.question;
    if (old && isEqual(question, old)) return [];
    const say = (problem: string) => `question ${index + 1} ${problem}`;
    const words = wordsOf(question);
    const wording = words.join('');
    // Prefer an exact wording when several questions are only a letter apart.
    const candidates = own ? [own, ...prior] : prior;
    const same =
      candidates.find((one) => one.wording === wording) ??
      candidates.find((one) => isCorrection(words, one.words));
    const keep = same?.question.cmi5QuestionId;
    // A question keeps its ID with another kind of answers, as in the editor.
    const known =
      old && old.type !== question.type
        ? { ...old, typeAttributes: { ...newAnswers, ...old.typeAttributes } }
        : (old ?? newQuestion);
    const added = newField(question, known);
    if (added) return [say(`cannot have the new field "${added}"`)];
    const lost =
      old &&
      (lostField(question, old) ??
        (question.type === old.type
          ? lostField(question.typeAttributes, old.typeAttributes)
          : undefined));
    if (lost) return [say(`has lost its field "${lost}"`)];
    if (!question.question.trim()) return [say('has no text')];
    const problem = answerProblem(question, old);
    return [
      ...(keep && keep !== question.cmi5QuestionId
        ? [say(`is the one with the cmi5QuestionId "${keep}". Keep that`)]
        : []),
      ...(problem ? [say(problem)] : []),
      ...(question.question === old?.question
        ? []
        : checkText(question.question, old?.question ?? '').map(say)),
    ];
  });
}

/**
 * Checks a stored quiz or lab that an assistant changed. It has to stay the same
 * one, with the IDs and fields that it had, in the form that the player reads.
 */
export function activityProblems(
  after: StoredActivity,
  before: StoredActivity,
  checkText: CheckText,
): string[] {
  const { name } = after;
  if (after.formProblem) return [after.formProblem];
  const read = validateDirectiveContent(name, after.data);
  if (!read.valid)
    return read.errors.map((error) => `in this ${name}, ${error}`);
  // The questions are compared by their ID.
  const { questions: asked, ...now } = after.data;
  const { questions: askedBefore, ...then } = before.data;
  const added = newField(now, then);
  if (added) return [`this ${name} cannot have the new field "${added}"`];
  const lost = lostField(now, then);
  if (lost) return [`this ${name} has lost its field "${lost}"`];
  const other = fixedFields.find((key) => now[key] !== then[key]);
  if (other) return [`"${other}" of this ${name} has to stay as it was`];
  const { passingScore } = now;
  if (
    passingScore !== then['passingScore'] &&
    !(Number(passingScore) >= 0 && Number(passingScore) <= 100)
  )
    return ['passingScore is a number from 0 to 100'];
  if (!Array.isArray(asked)) return [];
  if (!asked.length) return [`this ${name} has no question`];
  // The author's own data can have any form, so only readable questions count.
  const known = (Array.isArray(askedBefore) ? askedBefore : []).filter(
    (one): one is QuizQuestion =>
      isFields(one) &&
      typeof one['cmi5QuestionId'] === 'string' &&
      isFields(one['typeAttributes']),
  );
  return questionProblems(asked as QuizQuestion[], known, checkText);
}
