import {
  Children,
  Fragment,
  cloneElement,
  isValidElement,
  type CSSProperties,
  type ReactElement,
  type ReactNode,
} from 'react';
import { ChangedDiagram, isOrdinary } from './ComparedDiagram';
import { InnerBlock, Marked, Named, type Change } from './changeMarks';
import { compareText, sharedLines, type TextRun } from './compareText';
import { factsOf } from './nodeFacts';

export interface Block {
  /** The source without spaces and blank lines that change nothing. */
  source: string;
  /** The source without the signs of what the slide shows in another way. */
  plain?: string;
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
}
type Edit = Pick<Change, 'left' | 'right'>;
interface Scope {
  quiz: boolean;
  /** Whether the content lies in a container, where each changed part has its own line. */
  isInside: boolean;
  /** Whether something differs that cannot be marked. */
  unseen: boolean;
}
export interface Drawing {
  before: ReactNode;
  after: ReactNode;
  inline: ReactNode;
  /** The words that differ, without those that only look different. */
  edits: Edit[];
  /** What the author can step to. */
  changes: Change[];
  /** Whether each change has a line of its own already. */
  hasLines?: boolean;
}

const unchanged = (left: ReactNode, right: ReactNode): Drawing => ({
  before: left,
  after: right,
  inline: right,
  edits: [],
  changes: [],
});

// A control character only separates two words.
const tokens = (text: string) =>
  text.match(/[\p{L}\p{M}\p{N}_]+|[^\s\p{L}\p{M}\p{N}\p{Cc}_]|\s+/gu) ?? [];

// Text that differs over more than about 200 words is shown whole. It keeps large slides quick.
const detailedWords = 200_000;

interface ChildProps {
  children?: ReactNode;
  className?: string;
  src?: string;
  style?: CSSProperties;
  node?: { tagName: string };
}

/** A word, a sign or spaces, with the elements around it from the outermost one. */
interface Piece {
  text: string;
  wraps: readonly ReactElement<ChildProps>[];
  /** What is drawn in place of the text, such as a picture. */
  node?: ReactNode;
}

// No slide text holds the character that these begin with.
const lineBreak = '\0br';
const isDrawn = ({ text }: Piece) => text.startsWith('\0');

/** The words of a line with their formatting, or nothing for other content than a line. */
function piecesOf(
  content: ReactNode,
  wraps: Piece['wraps'] = [],
): Piece[] | undefined {
  const pieces: Piece[] = [];
  for (const node of Children.toArray(content)) {
    if (typeof node === 'string' || typeof node === 'number')
      pieces.push(...tokens(String(node)).map((text) => ({ text, wraps })));
    else if (!isValidElement<ChildProps>(node)) return;
    else if (tagOf(node) === 'br')
      pieces.push({ text: lineBreak, wraps, node });
    else if (tagOf(node) === 'img')
      pieces.push({ text: '\0' + node.props.src, wraps, node });
    else {
      const inside = isInline(node)
        ? piecesOf(node.props.children, [...wraps, node])
        : undefined;
      if (!inside) return;
      pieces.push(...inside);
    }
  }
  return pieces;
}

const textOf = (pieces: readonly Piece[]) =>
  pieces.map(({ text }) => (text === lineBreak ? '\n' : text)).join('');

/** Puts pieces back into the elements that they share. */
function assemble(pieces: readonly Piece[], depth = 0): ReactNode[] {
  const nodes: ReactNode[] = [];
  for (let i = 0; i < pieces.length; ) {
    const from = i;
    const { node, text, wraps } = pieces[i++];
    const wrap = wraps[depth];
    if (wrap) {
      while (i < pieces.length && pieces[i].wraps[depth] === wrap) i++;
      const inside = assemble(pieces.slice(from, i), depth + 1);
      nodes.push(cloneElement(wrap, { key: from }, inside));
    } else if (node !== undefined)
      nodes.push(<Fragment key={from}>{node}</Fragment>);
    else {
      const last = nodes.length - 1;
      const before = nodes[last];
      if (typeof before === 'string') nodes[last] = before + text;
      else nodes.push(text);
    }
  }
  return nodes;
}

const looks: Record<string, string> = {
  b: 'bold',
  code: 'code',
  del: 'struck through',
  em: 'italic',
  i: 'italic',
  kbd: 'a key',
  mark: 'highlighted',
  s: 'struck through',
  strong: 'bold',
  sub: 'lowered',
  sup: 'raised',
  u: 'underlined',
};

function looksOf(pieces: readonly Piece[]) {
  const found = { names: new Set<string>(), colours: new Set<string>() };
  for (const { type, props } of pieces.flatMap(({ wraps }) => wraps)) {
    const name =
      props.className === 'slide-link' ? 'a link' : looks[String(type)];
    if (name) found.names.add(name);
    const { color, backgroundColor } = props.style ?? {};
    if (color) found.colours.add('colour ' + color);
    if (backgroundColor) found.colours.add('background ' + backgroundColor);
  }
  return found;
}

/** Says how the look of the same words differs, or nothing when it is the same. */
function lookChange(left: readonly Piece[], right: readonly Piece[]) {
  const a = looksOf(left),
    b = looksOf(right);
  const alone = (these: Set<string>, others: Set<string>) =>
    [...these].filter((look) => !others.has(look));
  const gained = alone(b.names, a.names),
    lost = alone(a.names, b.names);
  const colours = new Set(
    [...alone(a.colours, b.colours), ...alone(b.colours, a.colours)].map(
      (colour) => colour.split(' ')[0],
    ),
  );
  return [
    gained.length && 'is now ' + gained.join(' and '),
    lost.length && 'is no longer ' + lost.join(' and '),
    colours.size && 'has another ' + [...colours].join(' and '),
  ]
    .filter(Boolean)
    .join(', ');
}

/** Takes the spaces off one end of the pieces. */
function cutSpaces(
  pieces: readonly Piece[],
  isEnd = false,
): [Piece[], Piece[]] {
  const at = isEnd ? pieces.length - 1 : 0;
  if (!pieces[at] || pieces[at].text.trim()) return [[], [...pieces]];
  return [[pieces[at]], pieces.filter((_, i) => i !== at)];
}

/** Compares two lines of text by their words and the look of these. */
function compareWords(
  a: readonly Piece[],
  b: readonly Piece[],
  scope: Scope,
): Drawing | undefined {
  const edits: Change[] = [],
    changes: Change[] = [];
  const anchors = sharedLines(
    a.map(({ text }) => text),
    b.map(({ text }) => text),
    detailedWords,
  );
  if (!anchors) return;
  // When two sentences end alike, keep the punctuation with the first sentence.
  for (let n = 1; n < anchors.length; n++) {
    const [x] = anchors[n];
    const [previousA, previousB] = anchors[n - 1];
    const { text } = a[x];
    if (!/^[.!?。！？]$/u.test(text)) continue;
    if (a[previousA + 1].text === text && b[previousB + 1].text === text)
      anchors[n] = [previousA + 1, previousB + 1];
  }
  // Keep the spaces inside a replaced phrase together with its words.
  const shared = anchors.filter(([x, y], index, all) => {
    if (a[x].text.trim()) return true;
    const [previousA, previousB] = all[index - 1] ?? [-1, -1];
    const [nextA, nextB] = all[index + 1] ?? [a.length, b.length];
    return (
      (x === previousA + 1 && y === previousB + 1) ||
      (x === nextA - 1 && y === nextB - 1)
    );
  });
  const before: Piece[] = [],
    after: Piece[] = [],
    inline: Piece[] = [];
  const all = [before, after, inline];
  const mark = (
    change: Change,
    pieces: readonly Piece[],
    isOld: boolean,
  ): Piece => ({
    text: '',
    wraps: [],
    node: (
      <Marked change={change} isOld={isOld}>
        {assemble(pieces)}
      </Marked>
    ),
  });
  const space: Piece = { text: ' ', wraps: [] };

  /** The same words in another look. The old ones stay plain. */
  function addLook(left: readonly Piece[], right: readonly Piece[]) {
    const look = textOf(right).trim() && lookChange(left, right);
    if (!look) {
      before.push(...left);
      after.push(...right);
      inline.push(...right);
      return;
    }
    const words = textOf(right);
    const change: Change = { left: words, right: words, look };
    changes.push(change);
    before.push(mark(change, left, true));
    after.push(mark(change, right, false));
    inline.push(mark(change, right, false));
  }

  function addBreaks(left: readonly Piece[], right: readonly Piece[]) {
    const has = (pieces: readonly Piece[]) =>
      pieces.some(({ text }) => text === lineBreak);
    const change: Change = {
      left: has(left) ? '↵' : '',
      right: has(right) ? '↵' : '',
      part: 'line break',
    };
    changes.push(change);
    const name = (isOld: boolean): Piece => ({
      text: '',
      wraps: [],
      node: <Named change={change} isOld={isOld} />,
    });
    if (change.left) before.push(name(true));
    if (change.right) after.push(name(false));
    inline.push(name(!change.right));
    before.push(...left);
    after.push(...right);
    inline.push(...(change.right ? right : left));
  }

  function addEdit(left: readonly Piece[], right: readonly Piece[]) {
    const change: Change = { left: textOf(left), right: textOf(right) };
    edits.push(change);
    changes.push(change);
    let removed = [...left],
      added = [...right],
      spaces: Piece[] = [];
    // A space beside added or removed words is not lost or new itself.
    const isInsertion = !!removed.length && !change.left.trim();
    if (isInsertion || (added.length && !change.right.trim())) {
      const gap = isInsertion ? removed : added;
      const part = isInsertion ? added : removed;
      const [first, rest] = cutSpaces(part);
      const [last, start] = cutSpaces(part, true);
      let words = part;
      if (textOf(first) === textOf(gap)) {
        words = rest;
        for (const side of all) side.push(...gap);
      } else if (textOf(last) === textOf(gap)) {
        words = start;
        spaces = gap;
      } else (isInsertion ? before : after).push(...gap);
      removed = isInsertion ? [] : words;
      added = isInsertion ? words : [];
    }
    if (!removed.length || !added.length) {
      const [first, words] = cutSpaces(added.length ? added : removed);
      (added.length ? after : before).push(...first);
      inline.push(...first);
      if (added.length) added = words;
      else removed = words;
    }
    if (removed.length) {
      const old = mark(change, removed, true);
      before.push(old);
      inline.push(old);
    }
    if (added.length) {
      const words = mark(change, added, false);
      after.push(words);
      if (removed.length) inline.push(space);
      inline.push(words);
    }
    for (const side of all) side.push(...spaces);
  }

  let i = 0,
    j = 0;
  for (let n = 0; n <= shared.length; ) {
    const [x, y] = shared[n] ?? [a.length, b.length];
    const removed = a.slice(i, x),
      added = b.slice(j, y);
    const alone = [...removed, ...added];
    // A picture needs more room than a mark in a line.
    if (alone.some((piece) => isDrawn(piece) && piece.text !== lineBreak))
      return;
    if (alone.length) {
      const left = textOf(removed),
        right = textOf(added);
      if (left.trim() && left === right) addLook(removed, added);
      else if (left.trim() || right.trim()) addEdit(removed, added);
      else if (alone.some(isDrawn)) addBreaks(removed, added);
      else {
        if (left.replaceAll('\r', '') !== right.replaceAll('\r', ''))
          scope.unseen = true;
        before.push(...removed);
        after.push(...added);
      }
    }
    // Words side by side with the same change of their look are one change.
    const look = shared[n] && lookChange([a[x]], [b[y]]);
    let length = n < shared.length ? 1 : 0;
    while (
      shared[n + length]?.[0] === x + length &&
      shared[n + length]?.[1] === y + length &&
      lookChange([a[x + length]], [b[y + length]]) === look
    )
      length++;
    if (length) addLook(a.slice(x, x + length), b.slice(y, y + length));
    i = x + length;
    j = y + length;
    n += length || 1;
  }
  return {
    before: assemble(before),
    after: assemble(after),
    inline: assemble(inline),
    edits,
    changes,
  };
}

const words = (left: string, right: string, scope: Scope) =>
  compareWords(piecesOf(left) ?? [], piecesOf(right) ?? [], scope);

const inlineTags =
  'a b br code del em i kbd mark s span strong sub sup u'.split(' ');
const lineTags = 'blockquote div h1 h2 h3 h4 h5 h6 ol p pre table ul'.split(
  ' ',
);

const isInline = (node: ReactNode) =>
  typeof node === 'string' ||
  typeof node === 'number' ||
  (isValidElement(node) &&
    typeof node.type === 'string' &&
    inlineTags.includes(node.type));

/**
 * Marks all words of a block that only one side has. Returns nothing for a block
 * with other content than words, such as a picture.
 */
function markWords(
  node: ReactNode,
  change: Change,
  isOld: boolean,
  found = { count: 0 },
): ReactNode | undefined {
  const mark = (content: ReactNode, key?: string) => (
    <Marked
      key={key}
      change={change}
      isOld={isOld}
      // The Tab key stops once at a change, however many parts it has.
      isFirst={!found.count++}
    >
      {content}
    </Marked>
  );
  if (typeof node === 'string' && !node.trim()) return node;
  if (isInline(node)) return mark(node);
  if (
    !isValidElement<ChildProps>(node) ||
    typeof node.type !== 'string' ||
    codeText(node) !== undefined
  )
    return undefined;
  const children = Children.toArray(node.props.children);
  if (!children.some((child) => typeof child !== 'string' || child.trim()))
    return node.type === 'td' || node.type === 'th' ? node : undefined;
  if (children.every(isInline))
    return cloneElement(node, {}, mark(node.props.children));
  const parts: ReactNode[] = [];
  for (let i = 0; i < children.length; i++) {
    const from = i;
    while (i < children.length && isInline(children[i])) i++;
    const inline = children.slice(from, i);
    if (inline.some((child) => typeof child !== 'string' || child.trim()))
      parts.push(mark(inline, 'words' + from));
    else parts.push(...inline);
    if (i === children.length) break;
    const part = markWords(children[i], change, isOld, found);
    if (part === undefined) return undefined;
    parts.push(part);
  }
  return cloneElement(node, {}, parts);
}

const names: Record<string, string> = {
  article: 'activity',
  blockquote: 'quote',
  div: 'block',
  figure: 'diagram',
  h1: 'heading',
  h2: 'heading',
  h3: 'heading',
  h4: 'heading',
  h5: 'heading',
  h6: 'heading',
  hr: 'divider',
  img: 'picture',
  li: 'list item',
  ol: 'list',
  p: 'paragraph',
  pre: 'code block',
  table: 'table',
  tbody: 'table row',
  tr: 'table row',
  ul: 'list',
};

function nameOf(node: ReactNode): string {
  if (!isValidElement<ChildProps>(node)) return 'text';
  const children = Children.toArray(node.props.children);
  if (node.type === 'p' && children.length === 1 && !isInline(children[0]))
    return nameOf(children[0]);
  return names[String(tagOf(node))] ?? 'block';
}

/** A block that is new, removed or replaced as a whole. */
function wholeChange(before?: Block, after?: Block): Change {
  const wordsIn = (block?: Block) =>
    block ? visibleWords(block.content).join(' ') || block.source : '';
  return {
    left: wordsIn(before),
    right: wordsIn(after),
    part: nameOf((after ?? before)?.content),
    isSimilar: !!before && !!after && similarity(before, after) >= 0.5,
  };
}

/** Compares the items of a list, the rows of a table, or the blocks inside a container. */
function compareItems(
  a: ReactNode[],
  b: ReactNode[],
  scope: Scope,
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
      const item = compareContent(before.content, after.content, scope);
      if (!item) return;
      drawings.push(item);
    } else {
      const item = (before ?? after)?.content;
      if (!isValidElement<ChildProps>(item)) return;
      const change = wholeChange(before, after);
      const words = markWords(item, change, !!before);
      // A line of its own has no room between list items or table rows.
      const isRow = ['li', 'tbody', 'tr'].includes(String(item.type));
      const marked = isRow ? (
        (words ?? item)
      ) : (
        <InnerBlock
          key={item.key}
          kind={before ? 'removed' : 'added'}
          change={words === undefined ? change : undefined}
        >
          {words ?? item}
        </InnerBlock>
      );
      drawings.push({
        before: before && marked,
        after: after && marked,
        inline: marked,
        edits: [change],
        changes: [change],
        hasLines: !isRow,
      });
    }
  }
  return drawings;
}

/** Code with a mark on each line that differs. */
function markLines(
  runs: readonly { run: TextRun; change?: Change }[],
  sides: readonly ('left' | 'right')[],
) {
  return (
    <pre>
      <code>
        {runs.map(({ run, change }, i) => {
          if (!change) return run[sides[sides.length - 1]];
          return sides.flatMap((side) => {
            const lines = run[side].match(/[^\n]*\n|[^\n]+$/g) ?? [];
            return lines.map((line, n) => {
              const [, start, text, end] =
                (change.part === 'spaces'
                  ? /^()(.*?)([\r\n]*)$/s
                  : /^(\s*)(.*?)(\s*)$/s
                ).exec(line) ?? [];
              if (!text) return line;
              // The line break before the next line can be missing at the end.
              const isJoined =
                side === 'left' && sides.length > 1 && !line.endsWith('\n');
              return (
                <Fragment key={side + i + '-' + n}>
                  {start}
                  <Marked change={change} isOld={side === 'left'} isFirst={!n}>
                    {text}
                  </Marked>
                  {end}
                  {isJoined && '\n'}
                </Fragment>
              );
            });
          });
        })}
      </code>
    </pre>
  );
}

const withoutSpaces = (text: string) =>
  text
    .split('\n')
    .map((line) => line.replace(/\s/g, ''))
    .join('\n');
const hasSameWords = ({ left, right }: TextRun) =>
  withoutSpaces(left) === withoutSpaces(right);

function compareLines(a: string, b: string): Drawing | undefined {
  const diff = compareText(a, b);
  if (!diff?.lines) return;
  const runs = diff.runs.map((run) => ({
    run,
    change: run.lines
      ? {
          left: run.left,
          right: run.right,
          part: hasSameWords(run) ? 'spaces' : 'line',
        }
      : undefined,
  }));
  const changes = runs.flatMap(({ change }) => change ?? []);
  return {
    before: markLines(runs, ['left']),
    after: markLines(runs, ['right']),
    inline: markLines(runs, ['left', 'right']),
    edits: changes,
    changes,
  };
}

/** Both drawings of a changed diagram as one change, or its code where it is not drawn. */
function compareDiagrams(
  left: ReactElement<ChildProps>,
  right: ReactElement<ChildProps>,
  scope: Scope,
): Drawing | undefined {
  const a = left.props.children,
    b = right.props.children;
  if (typeof a !== 'string' || typeof b !== 'string') return;
  const text = words(a, b, scope),
    lines = compareLines(a, b);
  if (!text || !lines) return;
  const { before, after, inline, changes } = lines;
  const edits = text.edits;
  if (!isOrdinary(a) || !isOrdinary(b))
    return { before, after, inline, edits, changes };
  const change: Change = { left: a, right: b, part: 'diagram' };
  return {
    before: (
      <ChangedDiagram change={change} before={left}>
        {before}
      </ChangedDiagram>
    ),
    after: (
      <ChangedDiagram change={change} after={right}>
        {after}
      </ChangedDiagram>
    ),
    inline: (
      <ChangedDiagram change={change} before={left} after={right}>
        {inline}
      </ChangedDiagram>
    ),
    edits,
    changes: [change],
    hasLines: true,
  };
}

/** The picture that is all of a paragraph, a list item or a table cell. */
function onlyPicture(node: ReactElement<ChildProps>) {
  const [child, ...others] = Children.toArray(node.props.children);
  return !others.length &&
    isValidElement<ChildProps>(child) &&
    tagOf(child) === 'img'
    ? child
    : undefined;
}

/** The settings of a block that can be seen, such as the type of a callout. */
function settingsOf(node: ReactNode): Record<string, string> {
  if (!isValidElement<ChildProps>(node)) return {};
  if (node.type === 'table') {
    const [head] = partsOf(node);
    const [row] = partsOf(head);
    const sides = partsOf(row).map(
      (cell) =>
        (isValidElement<ChildProps>(cell) && cell.props.style?.textAlign) ||
        'left',
    );
    return { Alignment: sides.join(', ') };
  }
  // A line beside a picture has no room in its paragraph, so it stands beside that.
  const part = node.type === 'p' ? onlyPicture(node) : undefined;
  return factsOf((part ?? node).props.node).settings ?? {};
}

const partsOf = (node: ReactNode) =>
  isValidElement<ChildProps>(node)
    ? Children.toArray(node.props.children).filter(isValidElement)
    : [];

/** What differs in the settings of a block that can be seen. */
function settingChanges(left: ReactNode, right: ReactNode): Change[] {
  const a = settingsOf(left);
  return Object.entries(settingsOf(right)).flatMap(([setting, value]) =>
    a[setting] !== undefined && a[setting] !== value
      ? [{ left: a[setting], right: value, setting }]
      : [],
  );
}

/** Puts a line beside a block for a setting that has no words to mark. */
function markSetting(drawing: Drawing, change: Change): Drawing {
  const key = isValidElement(drawing.after) ? drawing.after.key : undefined;
  const line = (kind: 'removed' | 'added', content: ReactNode) => (
    <InnerBlock key={key} kind={kind} change={change}>
      {content}
    </InnerBlock>
  );
  return {
    ...drawing,
    before: line('removed', drawing.before),
    after: line('added', drawing.after),
    inline: line('added', drawing.inline),
    changes: [change, ...drawing.changes],
  };
}

/** Compares a text that stands in the settings of a block, such as a title. */
function compareLabels(
  left: ReactElement<ChildProps>,
  right: ReactElement<ChildProps>,
): Drawing {
  const { label, isDefault } = factsOf(right.props.node);
  const a = visibleText(left),
    b = visibleText(right);
  // The name of a callout stands in for its title, and its type tells of that.
  if (a === b || (isDefault && factsOf(left.props.node).isDefault))
    return unchanged(left, right);
  const change: Change = { left: a, right: b, setting: label };
  const old = a && (
    <Marked key="old" change={change} isOld>
      {a}
    </Marked>
  );
  const now = b && (
    <Marked key="new" change={change}>
      {b}
    </Marked>
  );
  return {
    before: cloneElement(left, {}, old),
    after: cloneElement(right, {}, now),
    inline: cloneElement(right, {}, old, old && now && ' ', now),
    edits: [change],
    changes: [change],
  };
}

// Different structures need two intact blocks so that a removed cell cannot move under another heading.
function compareContent(
  left: ReactNode,
  right: ReactNode,
  scope: Scope,
): Drawing | undefined {
  const drawing = drawContent(left, right, scope);
  const settings = settingChanges(left, right);
  if (drawing && settings.length)
    return settings.reduce(markSetting, { ...drawing, hasLines: true });
  if (
    !drawing?.changes.length ||
    drawing.hasLines ||
    !scope.isInside ||
    !isValidElement(right) ||
    typeof right.type !== 'string' ||
    !lineTags.includes(right.type)
  )
    return drawing;
  const { lost, gained } = sidesOf(drawing.changes);
  const line = (kind: 'removed' | 'added', content: ReactNode) => (
    <InnerBlock key={right.key} kind={kind}>
      {content}
    </InnerBlock>
  );
  return {
    ...drawing,
    before: lost ? line('removed', drawing.before) : drawing.before,
    after: gained ? line('added', drawing.after) : drawing.after,
    inline: line(gained ? 'added' : 'removed', drawing.inline),
    hasLines: true,
  };
}

function drawContent(
  left: ReactNode,
  right: ReactNode,
  scope: Scope,
): Drawing | undefined {
  if (left === right) return unchanged(left, right);
  if (
    (typeof left === 'string' || typeof left === 'number') &&
    (typeof right === 'string' || typeof right === 'number')
  )
    return words(String(left), String(right), scope);
  if (!isValidElement<ChildProps>(left) || !isValidElement<ChildProps>(right))
    return;
  if (left.type === 'pre') {
    const a = codeText(left),
      b = codeText(right);
    if (a === undefined || b === undefined) return;
    return compareLines(a, b) ?? unchanged(left, right);
  }
  if (isDiagram(left) && isDiagram(right))
    return left.props.children === right.props.children
      ? unchanged(left, right)
      : compareDiagrams(left, right, scope);
  if (isLabel(left) && isLabel(right)) return compareLabels(left, right);
  if (isCard(left) && isCard(right)) {
    if (left.props.children === right.props.children)
      return unchanged(left, right);
    scope.unseen = true;
    return;
  }
  const a = Children.toArray(left.props.children),
    b = Children.toArray(right.props.children);
  // A line break or a picture cannot take the marked children that the end of this adds.
  if (!a.length && !b.length && tagOf(left) === tagOf(right))
    return left.props.src === right.props.src
      ? unchanged(left, right)
      : undefined;
  // Each slide has its own directive renderer, but their div children are comparable.
  const containers =
    left.props.node?.tagName === 'div' && right.props.node?.tagName === 'div';
  if (
    !containers &&
    (left.type !== right.type ||
      (!scope.quiz && typeof left.type !== 'string' && left.type !== Fragment))
  )
    return;
  // A picture that stands alone in an item or a cell has its own settings.
  if (!containers && (left.type === 'p' || !onlyPicture(right))) {
    const wordsA = piecesOf(left.props.children),
      wordsB = piecesOf(right.props.children);
    const line = wordsA && wordsB && compareWords(wordsA, wordsB, scope);
    if (line)
      return {
        ...line,
        before: cloneElement(left, {}, line.before),
        after: cloneElement(right, {}, line.after),
        inline: cloneElement(right, {}, line.inline),
      };
  }
  const inside = {
    ...scope,
    unseen: false,
    isInside: scope.quiz || containers || scope.isInside,
  };
  const list =
    !scope.quiz &&
    (left.type === 'ol' ||
      left.type === 'ul' ||
      left.type === 'tbody' ||
      ((containers || left.type === 'table') && a.length !== b.length));
  // The label of a block is no item among its parts.
  const labels = isLabel(a[0]) && isLabel(b[0]) && compareLabels(a[0], b[0]);
  const items =
    list &&
    compareItems(a.slice(labels ? 1 : 0), b.slice(labels ? 1 : 0), inside);
  const drawings: Drawing[] | undefined =
    items && labels ? [labels, ...items] : list ? items || undefined : [];
  if (!list) {
    if (a.length !== b.length) return;
    for (let i = 0; i < a.length; i++) {
      const child = compareContent(a[i], b[i], inside);
      if (!child) return;
      drawings?.push(child);
    }
  }
  scope.unseen ||= inside.unseen;
  if (!drawings) return;
  const changed = drawings.filter((item) => item.changes.length);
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
    changes: drawings.flatMap((item) => item.changes),
    hasLines: !!changed.length && changed.every((item) => item.hasLines),
  };
}

const isLabel = (node: ReactNode): node is ReactElement<ChildProps> =>
  isValidElement<ChildProps>(node) && !!factsOf(node.props.node).label;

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

/** The words as they were written. */
const visibleText = ({ props }: ReactElement<ChildProps>) =>
  Children.toArray(props.children).join('');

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
const sidesOf = (changes: Change[]) => ({
  lost: changes.some(({ left, look }) => left.trim() && !look),
  gained: changes.some(({ right }) => right.trim()),
});

/** A pair whose blocks are shown one after the other, each with all its words marked. */
function drawWhole(pair: Pair) {
  const { before, after } = pair;
  const change = wholeChange(before, after);
  const mark = (block: Block | undefined, isOld: boolean) =>
    block && !block.quiz ? markWords(block.content, change, isOld) : undefined;
  return {
    ...pair,
    text: undefined,
    hasLines: false,
    unseen: false,
    lost: !!before,
    gained: !!after,
    changes: [change],
    marked: { before: mark(before, true), after: mark(after, false) },
  };
}

function draw(pair: Pair, detailed: boolean) {
  const { before, after, changed, moved } = pair;
  const plain = {
    ...pair,
    text: undefined,
    marked: undefined,
    hasLines: false,
    unseen: false,
    lost: false,
    gained: false,
  };
  if (!changed) return { ...plain, changes: [] };
  if (moved) {
    // The new place alone counts. The old one stays plain.
    const words = visibleWords(after?.content).join(' ');
    const change = { left: words, right: words, part: nameOf(after?.content) };
    return { ...plain, changes: after ? [{ ...change, moved }] : [] };
  }
  if (!before || !after || !detailed) return drawWhole(pair);
  const a = codeText(before.content),
    b = codeText(after.content);
  const scope: Scope = {
    quiz: !!before.quiz && !!after.quiz,
    isInside: false,
    unseen: false,
  };
  const text = compareContent(before.content, after.content, scope);
  if (a !== undefined && b !== undefined && text) {
    const fence = (block: Block, text: string) =>
      block.source.replaceAll('\r\n', '\n').split(text).join('');
    const isSeen = fence(before, a) === fence(after, b);
    if (!text.changes.length) return { ...plain, changes: [], unseen: true };
    return {
      ...plain,
      ...sidesOf(text.changes),
      text,
      changes: text.changes,
      unseen: !isSeen,
    };
  }
  if (
    !text ||
    (text.edits.length &&
      (scope.quiz
        ? similarity(before, after) < 0.5
        : isParagraph(before) && kept(before, after, text.edits) < 0.5))
  )
    return drawWhole(pair);
  // The same structure and words mean that the change is in something the preview omits.
  if (!text.changes.length) return { ...plain, changes: [], unseen: true };
  const plainOf = (block: Block) => ({
    ...block,
    source: block.plain ?? block.source,
  });
  const [left, right] = withoutMarkers(plainOf(before), plainOf(after));
  return {
    ...plain,
    ...sidesOf(text.changes),
    text,
    changes: text.changes,
    hasLines: !!text.hasLines,
    unseen:
      scope.unseen ||
      !(hidesTheSame(left, right) || marksExplain(left, right, text.edits)),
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

/** The words of a block, or the source of one that draws none of its words. */
const wordsOf = (block: Block) => {
  const words = visibleWords(block.content);
  return words.length
    ? words
    : tokens(block.source).filter((word) => word.trim());
};

function overlap(a: string[], b: string[]) {
  const left = countOf(a);
  let shared = 0;
  for (const [word, count] of countOf(b))
    shared += Math.min(count, left.get(word) ?? 0);
  return shared / Math.max(1, a.length, b.length);
}

const similarity = (left: Block, right: Block) =>
  overlap(wordsOf(left), wordsOf(right));

const isParagraph = ({ content }: Block) =>
  isValidElement(content) && content.type === 'p';

/**
 * Finds the edited form of each block that only one side has, by the share of
 * words that stay. Returns the places of the pairs, the most similar ones first.
 */
function findEdited(a: Block[], b: Block[], keysA: string[], keysB: string[]) {
  const alone = (blocks: Block[], keys: string[], others: string[]) => {
    const known = new Set(others);
    return blocks.flatMap((block, at) =>
      known.has(keys[at])
        ? []
        : [{ at, words: wordsOf(block), name: nameOf(block.content) }],
    );
  };
  const left = alone(a, keysA, keysB),
    right = alone(b, keysB, keysA);
  if (Math.max(left.length, right.length) > detailedBlocks) return [];
  const pairs = left.flatMap((x) =>
    right.flatMap((y) => {
      const share = x.name === y.name ? overlap(x.words, y.words) : 0;
      return share >= 0.5 ? [{ x: x.at, y: y.at, share }] : [];
    }),
  );
  // Of two equal ones, the pair that is closer together in the slide comes first.
  pairs.sort(
    (one, two) =>
      two.share - one.share ||
      Math.abs(one.x - one.y) - Math.abs(two.x - two.y),
  );
  const taken = [new Set<number>(), new Set<number>()];
  return pairs.filter(({ x, y }) => {
    if (taken[0].has(x) || taken[1].has(y)) return false;
    taken[0].add(x);
    taken[1].add(y);
    return true;
  });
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
function findMoves(
  a: string[],
  b: string[],
  anchors: [number, number][],
  edited: Set<string>,
) {
  const left: Moves = new Map(),
    right: Moves = new Map();
  const inPlace = new Set(anchors.map(([x]) => x));
  const places = placesOf(b);
  for (const [text, x] of placesOf(a)) {
    const y = places.get(text);
    if (y === undefined || inPlace.has(x) || edited.has(text)) continue;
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
  const edited = new Set<string>();
  for (const { x, y } of findEdited(a, b, keysA, keysB)) {
    // No slide text holds this character, so the name cannot be the source of a block.
    const key = '\0' + x;
    keysA[x] = keysB[y] = key;
    edited.add(key);
  }
  // A block that stayed as it was can be shown as moved, but an edited one cannot. So
  // an edited pair keeps its place when only one of the two can.
  const anchors = sharedLines(keysA, keysB, undefined, (key) =>
    edited.has(key) ? 3 : 2,
  );
  const [movesA, movesB] =
    canMove && anchors
      ? findMoves(keysA, keysB, anchors, edited)
      : [new Map(), new Map()];
  const pairs: Pair[] = [];
  let i = 0,
    j = 0;
  for (const [x, y] of [...(anchors ?? []), [a.length, b.length]]) {
    while (i < x || j < y) {
      if (i < x && movesA.has(i)) {
        pairs.push({ moved: movesA.get(i), before: a[i++], changed: true });
        continue;
      }
      if (j < y && movesB.has(j)) {
        pairs.push({ moved: movesB.get(j), after: b[j++], changed: true });
        continue;
      }
      pairs.push({
        before: i < x ? a[i++] : undefined,
        after: j < y ? b[j++] : undefined,
        changed: true,
      });
    }
    if (x < a.length)
      pairs.push({
        before: a[i++],
        after: b[j++],
        changed: edited.has(keysA[x]),
      });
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
  return {
    rows,
    changes: rows.flatMap((row) => row.changes),
    folded: rows.some((row) => row.hidden),
  };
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
