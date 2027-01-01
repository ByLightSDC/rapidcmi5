import { Box } from '@mui/material';
import { reviewLayout } from '@rapid-cmi5/ui';
import {
  Children,
  Fragment,
  cloneElement,
  createContext,
  useContext,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from 'react';
import { ChangedDiagram, isOrdinary } from './ComparedDiagram';
import { compareText, sharedLines, type TextRun } from './compareText';

export const ComparingChoices = createContext(false);

function Mark({
  removed,
  children,
}: {
  removed?: boolean;
  children: ReactNode;
}) {
  const different = useContext(ComparingChoices);
  const Tag = removed && !different ? 'del' : 'mark';
  return (
    <Tag>
      <span className="change-label">
        {different ? 'Different ' : removed ? 'Removed ' : 'Added '}
      </span>
      {children}
    </Tag>
  );
}

/** A block inside a container that only one side has. */
function BlockMark({
  removed,
  children,
}: {
  removed?: boolean;
  children: ReactNode;
}) {
  const different = useContext(ComparingChoices);
  return (
    <Box
      className="changed-block"
      sx={
        different
          ? undefined
          : removed
            ? reviewLayout.removed
            : reviewLayout.added
      }
    >
      <span className="change-label">
        {different ? 'Different ' : removed ? 'Removed ' : 'Added '}
      </span>
      {children}
    </Box>
  );
}

export interface Block {
  /** The source without spaces and blank lines that change nothing. */
  source: string;
  /** Where the source stands in the slide text, when the parser knows it. */
  range?: [start: number, end: number];
  quiz?: boolean;
  content: ReactNode;
}
interface Pair {
  before?: Block;
  after?: Block;
  changed: boolean;
  moved?: 'up' | 'down';
  /** The two blocks have their marks in them already. */
  hasMarks?: boolean;
}
type Edit = { left: string; right: string };
/** What a comparison of the drawn content found but cannot mark. */
interface Notes {
  unseen: boolean;
}
interface Drawing {
  before: ReactNode;
  after: ReactNode;
  inline: ReactNode;
  edits: Edit[];
}

const tokens = (text: string) =>
  text.match(/[\p{L}\p{M}\p{N}_]+|[^\s\p{L}\p{M}\p{N}_]|\s+/gu) ?? [];

// Text that differs over more than about 200 words is shown whole. It keeps large slides quick.
const detailedWords = 200_000;

function words(left: string, right: string, notes: Notes): Drawing | undefined {
  const edits: Edit[] = [];
  const a = tokens(left),
    b = tokens(right);
  const anchors = sharedLines(a, b, detailedWords);
  if (!anchors) return;
  // When two sentences end alike, keep the punctuation with the first sentence.
  for (let n = 1; n < anchors.length; n++) {
    const [x, y] = anchors[n];
    const [previousA, previousB] = anchors[n - 1];
    if (!/^[.!?。！？]$/u.test(a[x])) continue;
    if (a[previousA + 1] === a[x] && b[previousB + 1] === b[y])
      anchors[n] = [previousA + 1, previousB + 1];
  }
  // Keep the spaces inside a replaced phrase together with its words.
  const shared = anchors.filter(([x, y], index, all) => {
    if (a[x].trim()) return true;
    const [previousA, previousB] = all[index - 1] ?? [-1, -1];
    const [nextA, nextB] = all[index + 1] ?? [a.length, b.length];
    return (
      (x === previousA + 1 && y === previousB + 1) ||
      (x === nextA - 1 && y === nextB - 1)
    );
  });
  const before: ReactNode[] = [],
    after: ReactNode[] = [],
    inline: ReactNode[] = [];
  let i = 0,
    j = 0;
  for (const [x, y] of [...shared, [a.length, b.length]]) {
    let removed = a.slice(i, x).join(''),
      added = b.slice(j, y).join('');
    if (removed.trim() || added.trim())
      edits.push({ left: removed, right: added });
    else if (removed.replaceAll('\r', '') !== added.replaceAll('\r', ''))
      notes.unseen = true;
    // A space beside added or removed words is not lost or new itself.
    const isInsertion = !!removed && !removed.trim() && !!added.trim();
    const isRemoval = !!added && !added.trim() && !!removed.trim();
    let spaceAfter = '';
    if (isInsertion || isRemoval) {
      const space = isInsertion ? removed : added;
      let part = isInsertion ? added : removed;
      if (part.startsWith(space)) {
        part = part.slice(space.length);
        for (const side of [before, after, inline]) side.push(space);
      } else if (part.endsWith(space)) {
        part = part.slice(0, -space.length);
        spaceAfter = space;
      } else (isInsertion ? before : after).push(space);
      removed = isInsertion ? '' : part;
      added = isInsertion ? part : '';
    }
    if (!removed && added.trimStart() !== added) {
      const spaces = added.slice(0, added.length - added.trimStart().length);
      after.push(spaces);
      inline.push(spaces);
      added = added.trimStart();
    }
    if (!added && removed.trimStart() !== removed) {
      const spaces = removed.slice(
        0,
        removed.length - removed.trimStart().length,
      );
      before.push(spaces);
      inline.push(spaces);
      removed = removed.trimStart();
    }
    if (removed) {
      const mark = (
        <Mark key={'r' + x} removed>
          {removed}
        </Mark>
      );
      before.push(mark);
      inline.push(mark);
    }
    if (added) {
      const mark = <Mark key={'a' + y}>{added}</Mark>;
      after.push(mark);
      if (removed) inline.push(' ');
      inline.push(mark);
    }
    if (spaceAfter)
      for (const side of [before, after, inline]) side.push(spaceAfter);
    if (x < a.length) {
      before.push(a[x]);
      after.push(b[y]);
      inline.push(a[x]);
    }
    i = x + 1;
    j = y + 1;
  }
  return { before, after, inline, edits };
}

interface ChildProps {
  children?: ReactNode;
  src?: string;
  node?: { tagName: string };
}

const textBlocks = ['li', 'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'];

/** Compares the items of a list, or the blocks inside a container. */
function compareItems(
  a: ReactNode[],
  b: ReactNode[],
  notes: Notes,
): Drawing[] | undefined {
  if ([...a, ...b].some((node) => typeof node === 'string' && node.trim()))
    return;
  const items = (nodes: ReactNode[]) =>
    nodes.filter(isValidElement).map((content) => ({
      content,
      source: visibleWords(content).join(' '),
    }));
  const drawings: Drawing[] = [];
  for (const { before, after } of pairBlocks(items(a), items(b))) {
    if (before && after) {
      const item = compareContent(before.content, after.content, false, notes);
      if (!item) return;
      drawings.push(item);
    } else {
      const item = (before ?? after)?.content;
      if (!isValidElement<ChildProps>(item)) return;
      const marked =
        typeof item.type === 'string' && textBlocks.includes(item.type) ? (
          cloneElement(
            item,
            {},
            <Mark removed={!!before}>{item.props.children}</Mark>,
          )
        ) : (
          <BlockMark key={item.key} removed={!!before}>
            {item}
          </BlockMark>
        );
      drawings.push({
        before: before && marked,
        after: after && marked,
        inline: marked,
        edits: [{ left: before?.source ?? '', right: after?.source ?? '' }],
      });
    }
  }
  return drawings;
}

function codeWithMarks(runs: readonly TextRun[], side: 'left' | 'right') {
  return (
    <pre>
      <code>
        {runs.map((run, i) => {
          const line = run[side];
          if (!line || !run.lines) return line;
          return (
            <Mark key={i} removed={side === 'left'}>
              {line}
            </Mark>
          );
        })}
      </code>
    </pre>
  );
}

/** A changed diagram as two drawings, or as code. Its words tell what changed. */
function compareDiagrams(
  left: ReactElement<ChildProps>,
  right: ReactElement<ChildProps>,
  notes: Notes,
): Drawing | undefined {
  const a = left.props.children,
    b = right.props.children;
  if (typeof a !== 'string' || typeof b !== 'string') return;
  const text = words(a, b, notes),
    runs = compareText(a, b)?.runs;
  if (!text || !runs) return;
  const before = codeWithMarks(runs, 'left'),
    after = codeWithMarks(runs, 'right');
  const { lost, gained } = sidesOf(text.edits);
  const inline = (
    <>
      {lost && before}
      {gained && after}
    </>
  );
  // A drawing beside code would not show what changed between the two.
  if (!isOrdinary(a) || !isOrdinary(b))
    return { before, after, inline, edits: text.edits };
  return {
    before: <ChangedDiagram drawing={left}>{before}</ChangedDiagram>,
    after: <ChangedDiagram drawing={right}>{after}</ChangedDiagram>,
    inline: <ChangedDiagram drawing={right}>{inline}</ChangedDiagram>,
    edits: text.edits,
  };
}

// Different structures need two intact blocks so that a removed cell cannot move under another heading.
function compareContent(
  left: ReactNode,
  right: ReactNode,
  quiz: boolean,
  notes: Notes,
): Drawing | undefined {
  if (left === right)
    return { before: left, after: right, inline: right, edits: [] };
  if (
    (typeof left === 'string' || typeof left === 'number') &&
    (typeof right === 'string' || typeof right === 'number')
  )
    return words(String(left), String(right), notes);
  if (!isValidElement<ChildProps>(left) || !isValidElement<ChildProps>(right))
    return;
  if (left.type === 'pre' && codeText(left) === undefined) return;
  if (isDiagram(left) && isDiagram(right)) {
    if (left.props.children === right.props.children)
      return { before: left, after: right, inline: right, edits: [] };
    return compareDiagrams(left, right, notes);
  }
  if (isCard(left) && isCard(right)) {
    if (left.props.children === right.props.children)
      return { before: left, after: right, inline: right, edits: [] };
    notes.unseen = true;
    return;
  }
  const a = Children.toArray(left.props.children),
    b = Children.toArray(right.props.children);
  // A line break or a picture cannot take the marked children that the end of this adds.
  if (!a.length && !b.length && tagOf(left) === tagOf(right))
    return left.props.src === right.props.src
      ? { before: left, after: right, inline: right, edits: [] }
      : undefined;
  // Each slide has its own directive renderer, but their div children are comparable.
  const containers =
    left.props.node?.tagName === 'div' && right.props.node?.tagName === 'div';
  if (
    !containers &&
    (left.type !== right.type ||
      (!quiz && typeof left.type !== 'string' && left.type !== Fragment))
  )
    return;
  const list =
    !quiz &&
    (left.type === 'ol' ||
      left.type === 'ul' ||
      (containers && a.length !== b.length));
  const drawings: Drawing[] | undefined = list ? compareItems(a, b, notes) : [];
  if (!drawings) return;
  if (!list) {
    if (a.length !== b.length) return;
    for (let i = 0; i < a.length; i++) {
      const child = compareContent(a[i], b[i], quiz, notes);
      if (!child) return;
      drawings.push(child);
    }
  }
  return {
    before: cloneElement(
      left,
      {},
      drawings.map((item) => item.before),
    ),
    after: cloneElement(
      right,
      {},
      drawings.map((item) => item.after),
    ),
    inline: cloneElement(
      right,
      {},
      drawings.map((item) => item.inline),
    ),
    edits: drawings.flatMap((item) => item.edits),
  };
}

const tagOf = ({ type, props }: ReactElement<ChildProps>) =>
  props.node?.tagName ?? type;

// The children of a card are its source, which it does not draw.
const isCard = (node: ReactNode) =>
  isValidElement<ChildProps>(node) && node.props.node?.tagName === 'article';

// The only child of a diagram is its code.
const isDiagram = (node: ReactNode) =>
  isValidElement<ChildProps>(node) && node.props.node?.tagName === 'figure';

function visibleWords(node: ReactNode): string[] {
  if (typeof node === 'string' || typeof node === 'number')
    return tokens(String(node)).filter((token) => token.trim());
  if (!isValidElement<ChildProps>(node) || isCard(node)) return [];
  // A picture shows its file, but not its description or width.
  const { src, children } = node.props;
  return [src, ...Children.toArray(children)].flatMap(visibleWords);
}

function codeText(node: ReactNode) {
  if (!isValidElement<{ children?: ReactNode }>(node) || node.type !== 'pre')
    return;
  const code = node.props.children;
  if (
    isValidElement<{ children?: string }>(code) &&
    code.type === 'code' &&
    typeof code.props.children === 'string'
  )
    return code.props.children;
  return undefined;
}

function countOf(items: string[]) {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(item, (counts.get(item) ?? 0) + 1);
  return counts;
}

/**
 * The parts of the source that a block does not draw, in their order. Undefined when
 * one of them also stands in the drawn text, because they cannot be told apart then.
 */
function hiddenParts({ source, content }: Block) {
  const parts = tokens(source);
  const all = countOf(parts),
    drawn = countOf(visibleWords(content));
  for (const [word, count] of drawn) if (all.get(word) !== count) return;
  const isHidden = (part?: string) => !!part?.trim() && !drawn.has(part);
  return parts
    .filter((part, i) =>
      part.trim()
        ? isHidden(part)
        : isHidden(parts[i - 1]) && isHidden(parts[i + 1]),
    )
    .join('\n');
}

function hidesTheSame(before: Block, after: Block) {
  const hidden = hiddenParts(before);
  return hidden !== undefined && hidden === hiddenParts(after);
}

/** Whether the marks hold exactly what differs in the changed lines of the source. */
function marksExplain(before: Block, after: Block, edits: Edit[]) {
  const diff = compareText(before.source, after.source);
  if (!diff) return false;
  const removed: string[] = [],
    added: string[] = [];
  // Collects what one side has alone. A space alone has no mark.
  const collect = (parts: string[], shared: Set<number>, into: string[]) =>
    parts.every((part, i) => {
      if (shared.has(i)) return true;
      if (part.trim()) return into.push(part);
      const isAlone = (n: number) => !parts[n] || shared.has(n);
      return !(isAlone(i - 1) && isAlone(i + 1));
    });
  for (const run of diff.runs) {
    if (!run.lines) continue;
    const a = tokens(run.left.replaceAll('\r\n', '\n')),
      b = tokens(run.right.replaceAll('\r\n', '\n'));
    const shared = sharedLines(a, b, detailedWords);
    if (
      !shared ||
      !collect(a, new Set(shared.map(([x]) => x)), removed) ||
      !collect(b, new Set(shared.map(([, y]) => y)), added)
    )
      return false;
  }
  const same = (parts: string[], side: 'left' | 'right') =>
    parts.sort().join('\n') ===
    edits
      .flatMap((edit) => visibleWords(edit[side]))
      .sort()
      .join('\n');
  return same(removed, 'left') && same(added, 'right');
}

const listMarker = /^[ \t]*(?:[-*+]|\d+[.)])(?=[ \t])/gm;

/** The two sources without list markers when only a new or removed item changed those. */
function withoutMarkers(before: Block, after: Block): [Block, Block] {
  const isList = ({ content }: Block) =>
    isValidElement(content) && (content.type === 'ul' || content.type === 'ol');
  const signs = ({ source }: Block) =>
    (source.match(listMarker) ?? []).map((marker) => marker.trim());
  const a = signs(before),
    b = signs(after);
  const kinds = new Set([...a, ...b].map((sign) => sign.slice(-1)));
  if (
    !isList(before) ||
    !isList(after) ||
    a.length === b.length ||
    a[0] !== b[0] ||
    kinds.size > 1
  )
    return [before, after];
  const strip = (block: Block) => ({
    ...block,
    source: block.source.replace(listMarker, ''),
  });
  return [strip(before), strip(after)];
}

/** Which of the two sides has words that the other one does not have. */
const sidesOf = (edits: Edit[]) => ({
  lost: edits.some(({ left }) => left.trim()),
  gained: edits.some(({ right }) => right.trim()),
});

function draw(pair: Pair, detailed: boolean) {
  const { before, after, changed, moved } = pair;
  if (!changed || !before || !after) {
    const isWhole = changed && !moved;
    return {
      ...pair,
      text: undefined,
      unseen: false,
      lost: isWhole && !!before,
      gained: isWhole && !!after,
    };
  }
  const [left, right] = withoutMarkers(before, after);
  const same = hidesTheSame(left, right);
  const whole = {
    ...pair,
    text: undefined,
    unseen: !same,
    lost: true,
    gained: true,
  };
  if (!detailed) return whole;
  const a = codeText(before.content),
    b = codeText(after.content);
  const diff = a && b && compareText(a, b);
  if (diff && diff.lines) {
    const fence = (block: Block, text: string) =>
      block.source.replaceAll('\r\n', '\n').split(text).join('');
    return {
      ...pair,
      text: undefined,
      hasMarks: true,
      unseen: fence(before, a) !== fence(after, b),
      lost: diff.runs.some((run) => run.lines && run.left),
      gained: diff.runs.some((run) => run.lines && run.right),
      before: { ...before, content: codeWithMarks(diff.runs, 'left') },
      after: { ...after, content: codeWithMarks(diff.runs, 'right') },
    };
  }
  const quiz = !!before.quiz && !!after.quiz;
  const notes: Notes = { unseen: false };
  const text = compareContent(before.content, after.content, quiz, notes);
  if (
    !text ||
    (text.edits.length &&
      (quiz
        ? similarity(before, after) < 0.5
        : isParagraph(before) && kept(before, after, text.edits) < 0.5))
  )
    return { ...whole, unseen: whole.unseen || notes.unseen };
  // The same structure and words mean that the change is in something the preview omits.
  if (!text.edits.length)
    return { ...whole, unseen: true, lost: false, gained: false };
  return {
    ...pair,
    ...sidesOf(text.edits),
    text,
    unseen: notes.unseen || !(same || marksExplain(left, right, text.edits)),
  };
}

/** How much of the shorter paragraph stays, so that added sentences alone are no rewrite. */
function kept(before: Block, after: Block, edits: Edit[]) {
  const part = (block: Block, side: 'left' | 'right') =>
    1 -
    edits.flatMap((edit) => visibleWords(edit[side])).length /
      Math.max(1, visibleWords(block.content).length);
  return Math.max(part(before, 'left'), part(after, 'right'));
}

function similarity(left: Block, right: Block, largest?: number) {
  const a = visibleWords(left.content),
    b = visibleWords(right.content);
  return (
    (sharedLines(a, b, largest)?.length ?? 0) / Math.max(1, a.length, b.length)
  );
}

const isParagraph = ({ content }: Block) =>
  isValidElement(content) && content.type === 'p';

// Look past a few inserted paragraphs before pairing an edit with its original.
function closest(
  item: Block,
  candidates: Block[],
  from: number,
  extra: number,
  moves: Moves,
) {
  if (extra > 8 || !isParagraph(item)) return from;
  let best = from,
    score = 0;
  for (let n = from, last = from + extra; n <= last; n++) {
    if (moves.has(n)) last++;
    if (moves.has(n) || !isParagraph(candidates[n])) continue;
    // These words come without the spaces between them.
    const match = similarity(item, candidates[n], detailedWords / 4);
    if (match >= 0.5 && match > score) {
      best = n;
      score = match;
    }
  }
  return best;
}

// Bound the total work across a slide, even when each word comparison is small.
const detailedBlocks = 100;

type Moves = Map<number, Pair['moved']>;

/** The places of the texts that a side has only once. */
function placesOf(texts: string[]) {
  const counts = countOf(texts);
  return new Map(
    texts.flatMap((text, i) => (counts.get(text) === 1 ? [[text, i]] : [])),
  );
}

/** Blocks that both sides have once, but not in the same order as the others. */
function findMoves(a: string[], b: string[], anchors: [number, number][]) {
  const left: Moves = new Map(),
    right: Moves = new Map();
  const inPlace = new Set(anchors.map(([x]) => x));
  const places = placesOf(b);
  for (const [text, x] of placesOf(a)) {
    const y = places.get(text);
    if (y === undefined || inPlace.has(x)) continue;
    const passed = anchors.filter(([i, j]) => i < x && j > y).length;
    const moved = passed ? 'up' : 'down';
    left.set(x, moved);
    right.set(y, moved);
  }
  return [left, right];
}

function pairBlocks(a: Block[], b: Block[], canMove = false) {
  const keys = (blocks: Block[]) =>
    blocks.map((block) => block.source.replaceAll('\r\n', '\n'));
  const keysA = keys(a),
    keysB = keys(b);
  const anchors = sharedLines(keysA, keysB);
  const [movesA, movesB] =
    canMove && anchors
      ? findMoves(keysA, keysB, anchors)
      : [new Map(), new Map()];
  const detailed =
    Math.max(a.length, b.length) - (anchors?.length ?? 0) <= detailedBlocks;
  const pairs: Pair[] = [];
  let i = 0,
    j = 0;
  for (const [x, y] of [...(anchors ?? []), [a.length, b.length]]) {
    const takeLeft = () =>
      pairs.push({ moved: movesA.get(i), before: a[i++], changed: true });
    const takeRight = () =>
      pairs.push({ moved: movesB.get(j), after: b[j++], changed: true });
    const rest = (moves: Moves, from: number, to: number) => {
      let count = 0;
      for (let n = from; n < to; n++) if (!moves.has(n)) count++;
      return count;
    };
    while (i < x || j < y) {
      if (i < x && movesA.has(i)) {
        takeLeft();
        continue;
      }
      if (j < y && movesB.has(j)) {
        takeRight();
        continue;
      }
      const extra = detailed ? rest(movesB, j, y) - rest(movesA, i, x) : 0;
      if (i < x && j < y && extra > 0) {
        const at = closest(a[i], b, j, extra, movesB);
        while (j < at) takeRight();
      } else if (i < x && j < y && extra < 0) {
        const at = closest(b[j], a, i, -extra, movesA);
        while (i < at) takeLeft();
      }
      pairs.push({
        before: i < x ? a[i++] : undefined,
        after: j < y ? b[j++] : undefined,
        changed: true,
      });
    }
    if (x < a.length)
      pairs.push({ before: a[i++], after: b[j++], changed: false });
  }
  return pairs;
}

/** Pairs rendered blocks for display only. This does not participate in deciding what to save. */
export function compareBlocks(a: Block[], b: Block[]) {
  const pairs = pairBlocks(a, b, true);
  const keep = new Set<number>();
  let count = 0;
  pairs.forEach(({ changed, moved, before }, index) => {
    if (!changed) return;
    // A moved block has a row at each of its places.
    if (!moved || before) count++;
    for (let n = index - 2; n <= index + 2; n++) keep.add(n);
  });
  const rows = pairs.map((pair, index) => ({
    ...draw(pair, count <= detailedBlocks),
    hidden: count > 0 && !keep.has(index),
  }));
  return { rows, count, folded: rows.some((row) => row.hidden) };
}
export type ComparisonRow = ReturnType<typeof compareBlocks>['rows'][number];

/** The text between the pairs of blocks, such as slide settings, comments and link addresses. */
function textBetween(
  rows: ComparisonRow[],
  side: 'before' | 'after',
  text: string,
) {
  const parts: string[] = [];
  let part = '',
    from = 0;
  const finish = () => {
    parts.push(
      part
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .join('\n'),
    );
    part = '';
  };
  for (const row of rows) {
    const range = row[side]?.range;
    if (range) {
      part += text.slice(from, range[0]) + '\n';
      from = Math.max(from, range[1]);
    }
    if (row.before && row.after) finish();
  }
  part += text.slice(from);
  finish();
  return parts;
}

/** Whether every changed line of the slide text has a mark in the drawn comparison. */
export function coversText(rows: ComparisonRow[], left: string, right: string) {
  if (!rows.some((row) => row.changed) || rows.some((row) => row.unseen))
    return false;
  const after = textBetween(rows, 'after', right);
  return textBetween(rows, 'before', left).every(
    (part, i) => part === after[i],
  );
}
