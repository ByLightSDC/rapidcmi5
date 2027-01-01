import type { Code, Nodes, Parents, Table } from 'mdast';
import type { ContainerDirective } from 'mdast-util-directive';
import { visit } from 'unist-util-visit';
import { isSupportedDirectiveName } from '../codeValidators';
import { isSlideAddress } from '../slideAddress';
import { AdmonitionTypes } from '../types/ui';
import { readSlide } from './readSlide';
import { lineOf } from './shortQuiz';
import {
  activityProblems,
  identityOf,
  isSameActivity,
  isSameKind,
  jsonFault,
  readActivity,
  type StoredActivity,
} from './storedActivity';
import { isElement, tableParts, tableProblem, type Element } from './tableLoss';

interface Block {
  attributes: string[];
  /** The only blocks that it holds. */
  parts?: string;
}

const box: Block = { attributes: ['title', 'collapse'] };
/** The blocks that the guide teaches. An assistant can use no others. */
const blocks = new Map<string, Block>([
  ['quiz', { attributes: ['title', 'pass'] }],
  ['lab', { attributes: [] }],
  ['steps', { attributes: [], parts: 'stepContent' }],
  ['stepContent', { attributes: ['title'] }],
  ['tabs', { attributes: [], parts: 'tabContent' }],
  ['tabContent', { attributes: ['title'] }],
  ['accordion', { attributes: [], parts: 'accordionContent' }],
  ['accordionContent', { attributes: ['title'] }],
  ['gridContainer', { attributes: [], parts: 'grid' }],
  ['grid', { attributes: [] }],
  ...AdmonitionTypes.map((name): [string, Block] => [name, box]),
]);
const holderOf = new Map(
  [...blocks].flatMap(([name, { parts }]) => (parts ? [[parts, name]] : [])),
);

const plainParts = new Set<string>([
  'blockquote',
  'break',
  'code',
  'emphasis',
  'heading',
  'inlineCode',
  'linkReference',
  'list',
  'listItem',
  'math',
  'paragraph',
  'root',
  'strong',
  'table',
  'tableCell',
  'tableRow',
  'text',
  'thematicBreak',
]);

/**
 * The elements of HTML that hold text of the slide. What stands in any other
 * one, such as a script, a frame or a drawing, is a part of that element.
 */
const textElements = new Set(
  (
    'a abbr b blockquote caption center cite code dd del details div dl dt em ' +
    'figcaption figure font h1 h2 h3 h4 h5 h6 i ins kbd li mark ol p pre q s ' +
    'section small span strong sub summary sup table tbody td tfoot th thead ' +
    'tr u ul'
  ).split(' '),
);

/** Whether an element is a formula, as the editor writes it in a table. */
const isFormula = ({ name, attributes }: Element) =>
  name === 'code' &&
  attributes.some(
    (attribute) =>
      attribute.type === 'mdxJsxAttribute' &&
      attribute.name === 'class' &&
      String(attribute.value).includes('language-math'),
  );

/** A line with colons that begins or ends no block. */
const looseColons = /^[ \t>]*:{3,}/m;
/** Such a line with a name and more, so its form is wrong. */
const wrongAttributes = /^[ \t>]*:{3,}[ \t]*[a-z]+(?:[ \t]*\{|[ \t]+\S)/im;

/** Whether a block ends with its own colons. */
const isClosedBlock = (text: string) => /\n[ \t>]*:{3,}[ \t]*$/.test(text);

/** Whether code in a fence ends with its fence, and not with the block or the slide around it. */
function isClosed(text: string, { value }: Code) {
  const [fence] = /^(?:`{3,}|~{3,})/.exec(text) ?? [];
  if (!fence) return true;
  const isFence = (line: string) => {
    const signs = line.replace(/^[ \t>]*/, '').trimEnd();
    return signs.startsWith(fence) && !signs.replaceAll(fence[0], '');
  };
  const lines = text.split('\n');
  const last = lines[lines.length - 1];
  const content = value.split('\n').pop() ?? '';
  // A last line that looks like the fence can also be a part of the code.
  return (
    lines.length > 1 &&
    isFence(last) &&
    !(isFence(content) && last.endsWith(content))
  );
}

/** Makes texts equal that differ only in the line ends of Windows. */
export const withPlainLineEnds = (text: string) => text.replace(/\r\n?/g, '\n');

/** A slide as it was written, and as the parser reads it. */
interface ReadSlide {
  root: Parents;
  source: string;
}

interface PartOptions {
  /** Whether the course has a picture at this address. */
  hasPicture?: (address: string) => boolean;
  /** Whether the slide can have a header, which only a slide of the author has. */
  isEdit?: boolean;
  /** Whether it is the text of a question, which holds no blocks. */
  isQuestion?: boolean;
}

interface ForeignPart {
  node: Nodes;
  /**
   * What makes it this part: its name with all attributes if it holds text of
   * the slide, and otherwise all of it. The same on an earlier slide is the same part.
   */
  text: string;
  problem: string;
  /** Whether it is a row, a cell or a section of a table in HTML. */
  isInTable?: boolean;
  activity?: StoredActivity;
  /** Whether only its name and attributes make it this part. */
  isShell?: boolean;
}

/** Finds each part of a slide that an assistant may not use, with what to write instead. */
function foreignParts(
  { root, source }: ReadSlide,
  { hasPicture, isEdit, isQuestion }: PartOptions,
): ForeignPart[] {
  const parts: ForeignPart[] = [];
  const textOf = ({ position }: Nodes) =>
    withPlainLineEnds(
      source.slice(position?.start.offset, position?.end.offset),
    );

  /** The attributes that a block of the guide cannot have. */
  const foreignAttributes = ({ name, attributes }: ContainerDirective) => {
    const allowed = blocks.get(name)?.attributes ?? [];
    const others = Object.entries(attributes ?? {}).filter(
      ([key]) => !allowed.includes(key),
    );
    if (!others.length) return undefined;
    return {
      text: name + JSON.stringify(others),
      problem: `${name} cannot have "${others[0][0]}"${allowed.length ? `, only ${allowed.join(' and ')}` : ''}`,
    };
  };

  const blockProblem = (
    node: ContainerDirective,
    parent: Parents,
    isInQuiz: boolean,
  ) => {
    const { name, attributes, children } = node;
    const block = blocks.get(name);
    const unclosed = `the ${name} that begins here is not closed. End it with as many colons as it begins with, which are more than the blocks inside it have`;
    if (
      !block &&
      !isSupportedDirectiveName(name) &&
      !isClosedBlock(textOf(node))
    )
      return unclosed;
    if (!block)
      return `there is no block "${name}". Use a quiz, the lab, steps, tabs, accordion, gridContainer or a box such as tip`;
    if (isInQuiz || ((name === 'quiz' || name === 'lab') && parent !== root))
      return `a ${name} cannot be inside another block`;
    const holder = holderOf.get(name);
    if (holder && !('name' in parent && parent.name === holder))
      return `${name} belongs in ${holder}, which has four colons at its begin and end: ::::${holder}`;
    const collapse = attributes?.['collapse'];
    if (typeof collapse === 'string' && !/^(?:open|closed)$/.test(collapse))
      return `collapse of ${name} is "closed" or "open"`;
    const [first] = children;
    if (name === 'quiz' && first?.type === 'code') return quizAsJson;
    if (first?.type === 'paragraph' && first.data?.directiveLabel)
      return `the title of ${name} is written as {title="..."}`;
    if (name === 'lab' && children.length)
      return 'the lab has no text of its own. Close it with ::: on the next line, and write the text below';
    if (!isClosedBlock(textOf(node))) return unclosed;
    if (
      block.parts &&
      !(
        children.length &&
        children.every(
          (child) =>
            (child.type === 'containerDirective' &&
              child.name === block.parts) ||
            // A part with a wrong first line gets its own advice.
            (child.type === 'paragraph' && wrongAttributes.test(textOf(child))),
        )
      )
    )
      return `${name} holds only ${block.parts} blocks, with three colons each`;
    return undefined;
  };

  const problemOf = (node: Nodes, parent: Parents, isInQuiz: boolean) => {
    switch (node.type) {
      case 'containerDirective':
        return blockProblem(node, parent, isInQuiz);
      case 'paragraph':
        if (wrongAttributes.test(textOf(node)))
          return 'the first line of a block is written as :::name{title="..."}. No space comes before the name or the {, a space and no comma stands between two attributes, and a title has no quotes inside';
        return looseColons.test(textOf(node))
          ? 'these colons belong to no block. Write its name right after them, as in :::quiz, and close a block with as many colons as it begins with'
          : undefined;
      case 'code':
        return isClosed(textOf(node), node)
          ? undefined
          : 'the code that begins here is not closed. End it with the same signs on a line of their own. If the code itself has a line of colons, give the block around it more colons than that';
      case 'textDirective':
        // A name after a colon is only text, as in nginx:latest.
        return textOf(node) === `:${node.name}`
          ? undefined
          : `":${node.name}" with brackets is not possible. Write it as text, or in backticks`;
      case 'leafDirective':
        return `"::${node.name}" is not possible. Use text or a block with three colons`;
      case 'mdxJsxFlowElement':
      case 'mdxJsxTextElement':
      case 'html':
        if ('name' in node && node.name === 'table')
          return 'a new table is written in Markdown. Of one that is there, only the text in the cells changes';
        if (isElement(node) && isFormula(node))
          return 'a new formula is written as $$x$$, without HTML';
        return `HTML such as <${'name' in node ? node.name : ''}> is not possible. Use Markdown, and put text such as <name> in backticks`;
      case 'link':
      case 'definition':
        return isSlideAddress(node.url)
          ? undefined
          : `a link cannot go to "${node.url}". Use an address with https`;
      case 'image':
        return hasPicture?.(node.url)
          ? undefined
          : 'only a picture that the course already has is possible. Use a mermaid diagram or a table, or say in words what to see';
      case 'inlineMath':
        // Answers are shown as plain text, where a price stays a price.
        return isInQuiz || textOf(node).startsWith('$$')
          ? undefined
          : 'the text between two $ signs is drawn as a formula. Write an amount of money as \\$5, a name such as $HOME in backticks, and a new formula as $$x$$';
      case 'yaml':
        return isEdit ? undefined : plainProblem(node.type);
      default:
        return plainParts.has(node.type) ? undefined : plainProblem(node.type);
    }
  };

  /** The name and the attributes of a part, if the text inside belongs to the slide. */
  const shellOf = (node: Nodes) => {
    switch (node.type) {
      case 'containerDirective':
        if (
          node.name === 'lab' ||
          isSupportedDirectiveName(node.name) ||
          !isClosedBlock(textOf(node))
        )
          return undefined;
        return `:::${node.name}${JSON.stringify(node.attributes)}`;
      case 'leafDirective':
      case 'textDirective':
        return `:${node.name}${JSON.stringify(node.attributes)}`;
      case 'link':
        return JSON.stringify([node.url, node.title]);
      case 'inlineMath':
        return '$';
      case 'mdxJsxFlowElement':
      case 'mdxJsxTextElement':
        return node.name && textElements.has(node.name)
          ? `<${node.name}${JSON.stringify(node.attributes, (key, value) =>
              // The place on the slide and what the parser makes of a value differ.
              key === 'position' || key === 'data' ? undefined : value,
            )}`
          : undefined;
      default:
        return undefined;
    }
  };

  const walk = (
    node: Nodes,
    parent: Parents,
    { isInQuiz = false, isInTable = false } = {},
  ) => {
    const activity =
      node.type === 'containerDirective' ? readActivity(node) : undefined;
    const problem =
      problemOf(node, parent, isInQuiz) ?? (activity && quizAsJson);
    const shell = shellOf(node);
    if (problem) {
      parts.push({
        node,
        text: shell ? `${shell} ${problem}` : textOf(node),
        problem,
        activity,
        isShell: !!shell,
        isInTable:
          isInTable && isElement(node) && tableParts.has(node.name ?? ''),
      });
      if (!shell) return;
    }
    const attributes =
      node.type === 'containerDirective' &&
      blocks.has(node.name) &&
      foreignAttributes(node);
    if (attributes) parts.push({ node, ...attributes });
    if (!('children' in node)) return;
    const inside = {
      isInQuiz:
        isInQuiz ||
        (node.type === 'containerDirective' && node.name === 'quiz'),
      isInTable: isInTable || (isElement(node) && node.name === 'table'),
    };
    for (const child of node.children) walk(child, node, inside);
  };
  walk(root, root, { isInQuiz: isQuestion });
  return parts;
}

const quizAsJson =
  'a new quiz is not written as JSON. Start each question with ###, and write its answers below it';
const plainProblem = (kind: string) =>
  `a part of the kind "${kind}" is not possible. Use headings, lists, tables, code and the blocks of the guide`;

/** Checks the text of a question in a stored quiz that an assistant changed. */
function questionTextProblems(after: string, before: string): string[] {
  const root = readSlide(after);
  const inText = (problem: string) =>
    `has on ${problem.replace(/^L/, 'l').replace(/\.$/, '')}`;
  if (typeof root === 'string') return [inText(root)];
  const earlier = readSlide(before);
  return checkParts(
    { root, source: after },
    {
      isQuestion: true,
      earlier:
        typeof earlier === 'string'
          ? undefined
          : { root: earlier, source: before },
    },
  ).problems.map(inText);
}

/**
 * Checks the parts of a slide. Parts that the author's slide had before can
 * stay, each as often as before. What stands inside them is checked too.
 * @returns What is wrong, and the parts of the author.
 */
export function checkParts(
  slide: ReadSlide,
  {
    hasPicture,
    isQuestion,
    earlier,
  }: Omit<PartOptions, 'isEdit'> & { earlier?: ReadSlide },
): { problems: string[]; kept: Set<Nodes> } {
  const before = earlier
    ? foreignParts(earlier, { isEdit: true, isQuestion })
    : [];
  const left = new Map<string, number>();
  for (const { text } of before) left.set(text, (left.get(text) ?? 0) + 1);
  const take = (text: string) => {
    const count = left.get(text) ?? 0;
    if (count) left.set(text, count - 1);
    return count > 0;
  };
  const pictures = new Set<string>();
  if (earlier)
    visit(earlier.root, 'image', ({ url }) => {
      pictures.add(url);
    });

  const kept = new Set<Nodes>();
  const problems: string[] = [];
  const refused = new Set<Nodes>();
  const say = (node: Nodes, problem: string, line = lineOf(node)) => {
    refused.add(node);
    problems.push(`Line ${line}: ${problem}.`);
  };
  /** Refuses what would take the place of a stored quiz or lab of the author. */
  const refuseNew = (node: Nodes) => {
    if (node.type !== 'containerDirective') return false;
    const stored = before.find(
      ({ text, activity }) =>
        activity && left.get(text) && isSameKind(node.name, activity.name),
    )?.activity;
    const id = stored && identityOf(stored);
    if (!id) return false;
    const fault = jsonFault(node);
    if (fault) say(node, fault.problem, fault.line);
    else
      say(
        node,
        `the ${stored.name} that is there cannot be written anew, because results of learners belong to its IDs. Change what you need in its JSON, and keep its ${id}`,
      );
    return true;
  };
  let moreCells: Nodes | undefined;
  for (const {
    node,
    text,
    problem,
    isInTable,
    isShell,
    activity,
  } of foreignParts(slide, {
    hasPicture: (address) => pictures.has(address) || !!hasPicture?.(address),
    isEdit: !!earlier && !isQuestion,
    isQuestion,
  })) {
    const old =
      activity &&
      before.find(
        (part) =>
          part.activity &&
          left.get(part.text) &&
          isSameActivity(activity, part.activity),
      );
    if (take(text)) kept.add(node);
    else if (isInTable && left.has(text)) {
      kept.add(node);
      moreCells ??= node;
    } else if (activity && old?.activity) {
      take(old.text);
      kept.add(node);
      for (const found of activityProblems(
        activity,
        old.activity,
        questionTextProblems,
      ))
        say(node, found);
    } else if (refuseNew(node)) continue;
    else if (
      isShell &&
      !left.has(text) &&
      'name' in node &&
      before.some(
        (part) =>
          part.isShell && 'name' in part.node && part.node.name === node.name,
      )
    )
      say(
        node,
        `"${node.name}" can only be like one that the slide had, with the same attributes`,
      );
    else say(node, problem);
  }
  for (const node of slide.root.children)
    if (!kept.has(node) && !refused.has(node)) refuseNew(node);

  const isGone = ({ text, node }: ForeignPart) =>
    isElement(node) && !!node.attributes.length && !!left.get(text);
  if (moreCells && before.some((part) => part.isInTable && isGone(part)))
    say(
      moreCells,
      'this table gets new cells while others lose their attributes. Keep merged, aligned and sized cells as they were',
    );
  const tables = before.filter(
    ({ node }) => isElement(node) && node.name === 'table',
  );
  if (tables.length)
    visit(slide.root, 'table', (table: Table) => {
      const problem = tableProblem(
        table,
        tables.flatMap(({ node }) => (isElement(node) ? [node] : [])),
        (source) =>
          tables.some((part) => part.node === source && left.get(part.text)),
      );
      if (problem) say(table, problem);
    });
  return { problems, kept };
}
