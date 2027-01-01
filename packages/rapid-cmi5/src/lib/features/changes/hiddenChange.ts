import { withLineFeeds } from '@rapid-cmi5/ui';
import type { Block, ComparisonRow } from './compareBlocks';
import type { HiddenPart } from './slideMarkdown';

const names = {
  link: "a link's address",
  comment: 'a comment',
  picture: "a picture's description",
  code: 'the language of a code block',
  settings: "the slide's settings",
  // The slide can show these in a way that the comparison does not draw.
  block: "a block's settings",
  size: 'the size of a picture',
  html: 'HTML code',
};
type Name = keyof typeof names;
const kinds = [
  'link',
  'comment',
  'picture',
  'code',
  'block',
  'size',
  'html',
] as const;

const capital = (text: string) =>
  text.slice(0, 1).toUpperCase() + text.slice(1);

export interface Hidden {
  parts: HiddenPart[];
  /** The header of the slide file. */
  settings: string;
}
/** What a slide hides that is not there. */
export const nothingHidden: Hidden = { parts: [], settings: '' };

/** The entries that one list has and the other one lacks. */
function alone(list: HiddenPart[], other: HiddenPart[]) {
  const rest = other.map(({ value }) => value);
  return list.filter(({ value }) => {
    const at = rest.indexOf(value);
    if (at >= 0) rest.splice(at, 1);
    return at < 0;
  });
}

/** The values of some parts, under each of the names that a part has. */
function valuesBy<T>(
  parts: HiddenPart[],
  namesOf: (part: HiddenPart) => readonly T[] | undefined,
) {
  const groups = new Map<T, string[]>();
  for (const part of parts)
    for (const name of namesOf(part) ?? []) {
      const values = groups.get(name);
      if (values) values.push(part.value);
      else groups.set(name, [part.value]);
    }
  return groups;
}

/** Whether the same values belong to other names than before. */
function haveOtherNames(before: HiddenPart[], after: HiddenPart[]) {
  const [a, b] = [before, after].map((parts) =>
    valuesBy(parts, ({ name, isOrdinary }) =>
      // An ordinary block without a name, such as a quiz, can only have moved.
      name === undefined && isOrdinary ? [] : [name],
    ),
  );
  const differ = (old: string[], now: string[]) =>
    old.length === now.length && old.some((value, i) => value !== now[i]);
  /** The values that an author chose for what has no equal name on the other side. */
  const others = (
    parts: HiddenPart[],
    names: Map<string | undefined, string[]>,
  ) =>
    parts
      .filter(({ name }) => names.has(name))
      .flatMap(({ isOrdinary, background, value }) =>
        isOrdinary ? (background ?? []) : value,
      );
  for (const [name, old] of a) {
    const now = b.get(name);
    if (!now) continue;
    if (differ(old, now)) return true;
    if (old.length !== now.length) continue;
    a.delete(name);
    b.delete(name);
  }
  return differ(others(before, a), others(after, b));
}

/**
 * Whether the same things belong to others than before, such as two addresses that
 * trade places. What moves together with its words does not count, as the marks
 * show that.
 */
function haveTraded(before: HiddenPart[], after: HiddenPart[]) {
  if (!before.length || !after.length) return false;
  if (before[0].kind !== 'link' && !haveOtherNames(before, after)) return false;
  const near = new Map(
    [...before, ...after].map((part) => [part, [...new Set(part.near())]]),
  );
  const [a, b] = [before, after].map((parts) =>
    valuesBy(parts, (part) => near.get(part)),
  );
  // A repeated label can keep its position while the row that owns it moves.
  if (before[0]?.kind === 'link') {
    for (const [words, old] of a) {
      const now = b.get(words);
      if (old.length === 1 && now?.length === 1 && old[0] !== now[0])
        return true;
    }
  }
  const isMoved = (words: string) => {
    const old = a.get(words),
      now = b.get(words);
    return (
      old?.length === now?.length &&
      old?.every((value, i) => value === now?.[i])
    );
  };
  const [old, now] = [before, after].map((parts) =>
    parts.filter((part) => !near.get(part)?.some(isMoved)),
  );
  return haveOtherNames(old, now);
}

/** Names some things in one sentence, such as "A comment and the slide's settings". */
function listOf(things: string[]) {
  const last = things[things.length - 1];
  const others = things.slice(0, -1).join(', ');
  return capital(others ? others + ' and ' + last : last);
}

/** What a block hides. A block that the parser added has no place in the text. */
const partsOf = ({ parts }: Hidden, block?: Block) =>
  block
    ? parts.filter(({ at }) =>
        at === undefined || !block.range
          ? at === block.range?.[0]
          : at >= block.range[0] && at < block.range[1],
      )
    : [];

/**
 * Says what differs in the text of a slide and has no mark on it. Returns nothing
 * when the marks hold everything.
 */
export function describeHidden(
  left: Hidden | undefined,
  right: Hidden | undefined,
  rows: readonly Pick<
    ComparisonRow,
    'before' | 'after' | 'changed' | 'moved'
  >[],
  { hasOthers, hasMarks }: { hasOthers: boolean; hasMarks: boolean },
) {
  // A slide that cannot be drawn shows its text with nothing marked.
  if (!left || !right)
    return hasOthers ? 'The changes are marked in the slide text.' : '';
  const changed = new Set<Name>(),
    added = new Set<Name>(),
    removed = new Set<Name>();
  const gone: HiddenPart[] = [],
    come: HiddenPart[] = [];
  /** Compares what two forms of a block hide. */
  const compare = (before: HiddenPart[], after: HiddenPart[]) => {
    for (const kind of kinds) {
      const a = before.filter((part) => part.kind === kind),
        b = after.filter((part) => part.kind === kind);
      const old = alone(a, b),
        now = alone(b, a);
      if ((old.length && old.length === now.length) || haveTraded(a, b))
        changed.add(kind);
      if (old.length === now.length) continue;
      gone.push(...old);
      come.push(...now);
    }
  };
  const outside = [new Set(left.parts), new Set(right.parts)];
  for (const row of rows) {
    const a = partsOf(left, row.before),
      b = partsOf(right, row.after);
    for (const part of a) outside[0].delete(part);
    for (const part of b) outside[1].delete(part);
    if (row.changed && !row.moved) compare(a, b);
  }
  // A comment and the address of a link can stand between the blocks.
  compare([...outside[0]], [...outside[1]]);
  for (const [parts, others, into] of [
    [come, gone, added],
    [gone, come, removed],
  ] as const)
    for (const { kind, name, value, isOrdinary } of parts) {
      // These can move from one block to another.
      const hasMoved =
        (kind === 'link' || kind === 'comment') &&
        others.some(
          (part) =>
            part.kind === kind && part.name === name && part.value === value,
        );
      if (!isOrdinary && !hasMoved) into.add(kind);
    }
  if (withLineFeeds(left.settings) !== withLineFeeds(right.settings))
    (!left.settings ? added : !right.settings ? removed : changed).add(
      'settings',
    );

  const sentences: string[] = [];
  /** Says of some kinds what happened to them, and that nobody sees it. */
  const tell = (
    from: Set<Name>,
    kinds: Name[],
    what: string,
    unseen?: string,
  ) => {
    const those = kinds.filter((kind) => from.has(kind));
    if (!those.length) return;
    const isMany = those.length > 1 || those[0] === 'settings';
    const verb = what.endsWith('changed') ? '' : isMany ? ' were' : ' was';
    sentences.push(
      `${listOf(those.map((kind) => names[kind]))}${verb} ${what}.`,
    );
    if (unseen)
      sentences.push(`${isMany ? "They aren't" : "It isn't"} ${unseen}.`);
  };
  const change = hasMarks ? 'also changed' : 'changed';
  const unseen: Name[] = ['link', 'comment', 'picture', 'code', 'settings'];
  tell(changed, unseen, change, 'visible on the slide');
  tell(changed, ['block', 'size'], change);
  if (changed.has('html') || added.has('html'))
    sentences.push("A block has HTML code that isn't shown here.");
  for (const [those, what] of [
    [added, 'added'],
    [removed, 'removed'],
  ] as const) {
    tell(those, unseen, what, 'visible on the slide');
    if (those.has('block'))
      sentences.push(`Block settings were ${what}. They aren't shown here.`);
  }
  if (removed.has('html'))
    sentences.push("HTML code was removed. It wasn't shown here.");
  if (!sentences.length && hasOthers)
    return hasMarks
      ? 'More changes in the slide text.'
      : 'The slide text changed.';
  return sentences.join(' ');
}
