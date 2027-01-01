import type { Nodes } from 'mdast';
import { renderDirective } from '../courseBuilders/quizdown';
import { MoveOnCriteriaEnum, type ScenarioContent } from '../types/activities';
import { readSlide } from './readSlide';
import { lineOf, readQuiz } from './shortQuiz';
import { checkParts, withPlainLineEnds } from './slideParts';

/** A lab as the author picked it or a search gave it. */
export interface Lab {
  uuid: string;
  name: string;
  description?: string;
}

interface StoreOptions {
  /** The lab of the lesson. Without one the slide gets an empty lab, which the author fills. */
  lab?: Lab;
  newId: () => string;
  /** Whether the course has a picture at this address. Without it a slide can have no picture. */
  hasPicture?: (address: string) => boolean;
  /** The slide before an edit. Parts of the author there can stay, with other text inside. */
  earlier?: string;
}

export interface StoredBlocks {
  /** The slide as a course stores it. */
  markdown: string;
  /** What is wrong, in sentences for the assistant. The slide is not usable then. */
  problems: string[];
  quizzes: number;
  labs: number;
}

/** The lab of a lesson. An empty one is optional, so that it never holds a learner up. */
const storedLab = (lab: Lab | undefined): ScenarioContent =>
  lab
    ? {
        uuid: lab.uuid,
        name: lab.name,
        promptClass: false,
        moveOnCriteria: MoveOnCriteriaEnum.Completed,
      }
    : { uuid: '', name: '', moveOnCriteria: MoveOnCriteriaEnum.NotApplicable };

/**
 * Changes each comment of a text. A pattern would search to the end of the text
 * again for every comment that is left open.
 */
function changeComments(text: string, change: (comment: string) => string) {
  let result = '';
  let position = 0;
  for (;;) {
    const start = text.indexOf('<!--', position);
    const end = start < 0 ? -1 : text.indexOf('-->', start + 4);
    if (end < 0) return result + text.slice(position);
    result += text.slice(position, start) + change(text.slice(start, end + 3));
    position = end + 3;
  }
}

function commentsOf(text: string) {
  const found: string[] = [];
  changeComments(text, (comment) => {
    found.push(withPlainLineEnds(comment));
    return comment;
  });
  return found;
}

/**
 * Reads a slide that can have these comments, each once. The parser knows none, so
 * it gets spaces in their place.
 */
function readWithComments(markdown: string, known: string[]) {
  const root = readSlide(markdown);
  if (typeof root === 'object' || !known.length) return root;
  const left = [...known];
  return readSlide(
    changeComments(markdown, (comment) => {
      const at = left.indexOf(withPlainLineEnds(comment));
      if (at < 0) return comment;
      left.splice(at, 1);
      return comment.replace(/[^\r\n]/g, ' ');
    }),
  );
}

/** The blocks that are a quiz or a lab in a course. */
const quizNames = ['quiz'];
const labNames = ['scenario', 'consoles'];

const isBlock = (node: Nodes, names: string[]) =>
  node.type === 'containerDirective' && names.includes(node.name);

/** Turns the short form of quizzes and labs into the blocks that a course stores. */
export function storeBlocks(
  markdown: string,
  { lab, newId, hasPicture, earlier }: StoreOptions,
): StoredBlocks {
  const result = { markdown, problems: [] as string[], quizzes: 0, labs: 0 };
  const known = commentsOf(earlier ?? '');
  const root = readWithComments(markdown, known);
  if (typeof root === 'string') return { ...result, problems: [root] };
  const before =
    earlier === undefined ? undefined : readWithComments(earlier, known);
  const { problems, kept } = checkParts(
    { root, source: markdown },
    {
      hasPicture,
      // Nothing of a slide that cannot be read is known.
      earlier:
        earlier === undefined
          ? undefined
          : typeof before === 'object'
            ? { root: before, source: earlier }
            : { root: { type: 'root', children: [] }, source: '' },
    },
  );
  result.problems = problems;
  if (problems.length) return result;
  const countKept = (names: string[]) =>
    [...kept].filter((node) => isBlock(node, names)).length;
  result.quizzes = countKept(quizNames);
  result.labs = countKept(labNames);

  let position = 0;
  let stored = '';
  for (const node of root.children) {
    if (node.type !== 'containerDirective' || kept.has(node)) continue;
    let text: string;
    let count: number;
    if (node.name === 'lab') {
      count = result.labs += 1;
      text = renderDirective('scenario', storedLab(lab));
    } else if (node.name === 'quiz') {
      count = result.quizzes += 1;
      const read = readQuiz(node, markdown, newId);
      result.problems.push(...read.problems);
      text = renderDirective('quiz', read.quiz);
    } else continue;
    if (count > 1)
      result.problems.push(
        `Line ${lineOf(node)}: a slide has room for one ${node.name}.`,
      );
    stored += markdown.slice(position, node.position?.start.offset);
    stored += text.trim();
    position = node.position?.end.offset ?? position;
  }
  if (!result.problems.length)
    result.markdown = stored + markdown.slice(position);
  return result;
}
