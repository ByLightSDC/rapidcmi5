import type { Nodes } from 'mdast';
import { directiveFromMarkdown } from 'mdast-util-directive';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { directive } from 'micromark-extension-directive';
import * as YAML from 'yaml';
import type { Snapshot } from './courseComparison';
import type { Choice, ReviewItem, Sources } from './mergeReview';

type Side = 'mine' | 'theirs';
type Version = 'base' | Side | 'result';
type Kind = 'course' | 'block' | 'lesson' | 'slide';
type Values = Record<string, unknown>;
type Range = [number, number];

export interface MergeCheckInput {
  files: Sources['files'];
  /** The whole project as it would be after the merge, not only the changes. */
  result: Snapshot;
  /** Every item that the author was asked about, with the chosen side. */
  choices: readonly (ReviewItem & { choice: Choice })[];
}

export interface Refusal {
  path: string;
  title: string;
  lesson?: string;
  course?: string;
  message: string;
}

/** A course, block, lesson or slide in one version. */
interface Entry {
  kind: Kind;
  /** The path of the slide, or of the course file for everything else. */
  path: string;
  title: string;
  /** Everything the course file holds for it, without its children and its slide path. */
  values: Values;
  children: Entry[];
  parent?: Entry;
  text?: string;
  /** Tells it from its namesakes in the same version. */
  name: string;
  unit?: Unit;
}

/** The same course, block, lesson or slide in all versions. */
interface Unit extends Partial<Record<Version, Entry>> {
  kind: Kind;
  /** The answer to the question about this unit as a whole. */
  choice?: Choice;
  /** The author saw which versions have this unit, so no other entry joins it. */
  shown?: boolean;
}

/** An entry that the result must have. */
interface Need {
  unit: Unit;
  /** The version that it repeats. Without one it combines both sides. */
  from?: Side;
  copy?: boolean;
  fits: (entry: Entry) => boolean;
}

const sides: Side[] = ['mine', 'theirs'];
const sources = ['base', 'mine', 'theirs'] as const;
const versions: Version[] = [...sources, 'result'];
const other = (side: Side): Side => (side === 'mine' ? 'theirs' : 'mine');
const layout = {
  course: { title: 'courseTitle', list: 'blocks', child: 'block' },
  block: { title: 'blockName', list: 'aus', child: 'lesson' },
  lesson: { title: 'auName', list: 'slides', child: 'slide' },
  slide: { title: 'slideTitle', list: '', child: 'slide' },
} as const;

const isRecord = (value: unknown): value is Values =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const own = (values: unknown, key: string) =>
  isRecord(values) && Object.prototype.hasOwnProperty.call(values, key)
    ? values[key]
    : undefined;
const keysOf = (...values: unknown[]) => [
  ...new Set(values.filter(isRecord).flatMap(Object.keys)),
];

function same(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((value, i) => same(value, b[i]));
  if (isRecord(a) && isRecord(b))
    return keysOf(a, b).every((key) => same(own(a, key), own(b, key)));
  return Object.is(a, b);
}
function sameBytes(a?: Uint8Array, b?: Uint8Array) {
  if (a === b || !a || !b) return a === b;
  return a.length === b.length && a.every((value, i) => value === b[i]);
}
/** The value that both sides agree on or that one side changed. A conflict gives nothing. */
function combine<T>(
  [base, mine, theirs]: T[],
  equal: (a: T, b: T) => boolean = Object.is,
): { value: T } | undefined {
  if (equal(mine, theirs) || equal(theirs, base)) return { value: mine };
  return equal(mine, base) ? { value: theirs } : undefined;
}

/** Whole numbers are read as bigint, so that long ones keep all digits. */
function parse(text?: string): unknown {
  try {
    return text && YAML.parse(text, { intAsBigInt: true });
  } catch {
    return undefined;
  }
}
/** Equal texts are equal bytes: bytes that are no text get a mark that no text has. */
function decode(bytes?: Uint8Array) {
  const options = { fatal: true, ignoreBOM: true };
  try {
    return bytes && new TextDecoder('utf-8', options).decode(bytes);
  } catch {
    return '\ud800' + new TextDecoder('latin1').decode(bytes);
  }
}

/** Reads a course file. It gives nothing when the file is no course. */
function readCourse(files: Snapshot, path: string): Entry | undefined {
  const names = new Map<string, number>();
  let broken = false;
  function read(kind: Kind, source: unknown, parent?: Entry): Entry {
    if (!isRecord(source)) broken = true;
    const values = isRecord(source) ? { ...source } : {};
    const { title, list, child } = layout[kind];
    const entry: Entry = {
      ...{ kind, path, values, parent, children: [], name: '' },
      title: String(values[title] ?? ''),
    };
    if (kind === 'slide' && typeof values.filepath === 'string') {
      entry.path = values.filepath;
      entry.text = decode(files.get(entry.path));
      delete values.filepath;
    }
    const key = kind === 'lesson' ? values.dirPath : values.blockName;
    const name = JSON.stringify([kind, entry.path, String(key)]);
    names.set(name, (names.get(name) ?? 0) + 1);
    entry.name = name + names.get(name);
    const children = values[list];
    if (Array.isArray(children)) {
      entry.children = children.map((value) => read(child, value, entry));
      delete values[list];
    }
    return entry;
  }
  const course = read('course', parse(decode(files.get(path))));
  return broken ? undefined : course;
}

const inside = (entry?: Entry): Entry[] =>
  entry ? [entry, ...entry.children.flatMap(inside)] : [];
const above = (entry?: Entry): Entry[] =>
  entry ? [entry, ...above(entry.parent)] : [];

/** Tells whether an item shows this entry. A path is enough where it names one entry. */
const isAt = (place: ReviewItem[Side], entry?: Entry) =>
  !!entry &&
  place?.kind === entry.kind &&
  place.path === entry.path &&
  (['slide', 'course'].includes(entry.kind) ||
    ['', place.title].includes(entry.title));

/** Finds the activities of a slide that have a quiz id, with their places in the text. */
function readQuizzes(text = '') {
  // The Markdown parser leaves a byte order mark out of its positions.
  const start = text.startsWith('\ufeff') ? 1 : 0;
  const quizzes: { id: Range; questions: Range[] }[] = [];
  function visit(node: Nodes, parent?: Nodes) {
    if ('children' in node) node.children.forEach((n) => visit(n, node));
    if (node.type !== 'code' || parent?.type !== 'containerDirective') return;
    const from = start + (node.position?.start.offset ?? 0);
    const to = start + (node.position?.end.offset ?? 0);
    const first = text.indexOf('\n', from) + 1;
    const code = text.slice(first, text.lastIndexOf('\n', to - 1));
    const json = YAML.parseDocument(code);
    if (json.errors.length > 0 || !YAML.isMap(json.contents)) return;
    const range = (value: unknown): Range[] =>
      YAML.isNode(value) && value.range
        ? [[first + value.range[0], first + value.range[1]]]
        : [];
    const list = json.get('questions', true);
    const questions = YAML.isSeq(list) ? list.items.flatMap(range) : [];
    for (const id of range(json.get('cmi5QuizId', true)))
      quizzes.push({ id, questions });
  }
  const extensions = [directive()];
  const mdastExtensions = [directiveFromMarkdown()];
  visit(fromMarkdown(text.slice(start), { extensions, mdastExtensions }));
  return quizzes;
}
/** Cuts the ranges out of a text: the rest, and what was in the ranges. */
function cut(text: string, ranges: Range[]) {
  const ends = [0, ...ranges.map(([, end]) => end)];
  return {
    rest: ends.map((end, i) => text.slice(end, ranges[i]?.[0])),
    pieces: ranges.map(([start, end]) => text.slice(start, end)),
  };
}

/** Checks that no edit of either side is lost. The result may be written when nothing is refused. */
export function checkMerge(input: MergeCheckInput): Refusal[] {
  const { choices, result } = input;
  const files: Record<Version, Snapshot> = { ...input.files, result };
  const refusals = new Map<string, Refusal>();
  function refuse(what: Entry | string, problem: string) {
    const entry = typeof what === 'string' ? undefined : what;
    const path = typeof what === 'string' ? what : what.path;
    const find = (kind: Kind) => above(entry).find((e) => e.kind === kind);
    const [lesson, course] = [find('lesson')?.title, find('course')?.title];
    const title = entry?.title || path;
    const place = [
      lesson && entry?.kind === 'slide' && `in the lesson "${lesson}"`,
      course && entry?.kind !== 'course' && `of the course "${course}"`,
    ].filter(Boolean);
    const message = `${[`"${title}"`, ...place].join(' ')} ${problem} End the pull to keep everything as it was.`;
    const refusal = { path, title, lesson, course, message };
    refusals.set(path + message, refusal);
  }

  // Course files are compared by their values. One that a version cannot be
  // read from, or that the author chose as a whole, is a file like any other.
  const entries: Record<Version, Entry[]> = {
    ...{ base: [], mine: [], theirs: [], result: [] },
  };
  const courseFiles = new Set<string>();
  const paths = new Set(versions.flatMap((v) => [...files[v].keys()]));
  for (const path of paths) {
    if (!/(^|\/)RC5\.yaml$/.test(path)) continue;
    const whole = choices.some(
      (item) =>
        ['file', 'course'].includes(item.kind) &&
        sides.every((side) => item[side]?.path === path),
    );
    const present = versions.filter((v) => files[v].has(path));
    const read = present.map((v) => inside(readCourse(files[v], path)));
    const unread = present.filter((_, i) => read[i].length === 0);
    if (whole || unread.some((v) => v !== 'result')) continue;
    courseFiles.add(path);
    if (unread.length > 0) refuse(path, 'could not be opened as a course.');
    present.forEach((v, i) => entries[v].push(...read[i]));
  }

  // First the entries of the versions are matched with each other.
  const units: Unit[] = [];
  function add(version: Version, entry: Entry, unit?: Unit) {
    if (!unit) units.push((unit = { kind: entry.kind }));
    unit[version] = entry;
    entry.unit = unit;
  }
  for (const item of choices) {
    if (!['slide', 'removal', 'course', 'question'].includes(item.kind))
      continue;
    const found = sources.map((v) =>
      entries[v].find((e) => !e.unit && isAt(item[v], e)),
    );
    const kind = found.find(Boolean)?.kind;
    if (!kind) continue;
    const choice = item.kind === 'question' ? undefined : item.choice;
    const unit: Unit = { kind, choice, shown: true };
    units.push(unit);
    found.forEach((entry, i) => entry && add(sources[i], entry, unit));
  }
  for (const entry of entries.base) if (!entry.unit) add('base', entry);

  const isOpen = (unit: Unit, version: Version) =>
    !unit[version] && (!unit.shown || version === 'result');
  /** Joins entries to units where exactly one of each has the same key. */
  function join(
    version: Version,
    kind: Kind,
    from: Version[],
    key: (entry: Entry) => unknown,
    fits: (unit: Unit) => boolean = () => true,
  ) {
    const open = new Map<unknown, Set<Unit>>();
    const free = new Map<unknown, Entry[]>();
    for (const unit of units)
      if (unit.kind === kind && isOpen(unit, version) && fits(unit))
        for (const v of from) {
          const entry = unit[v];
          if (!entry || (v === 'mine' && version !== 'result' && unit.base))
            continue;
          const group = open.get(key(entry)) ?? new Set();
          open.set(key(entry), group.add(unit));
        }
    for (const entry of entries[version])
      if (entry.kind === kind && !entry.unit)
        free.set(key(entry), [...(free.get(key(entry)) ?? []), entry]);
    for (const [value, [entry, ...more]] of free) {
      const [unit, ...others] = open.get(value) ?? [];
      if (value !== undefined && unit && more.length + others.length === 0)
        add(version, entry, unit);
    }
  }
  /** Joins a parent to the unit that holds one of its children in another version. */
  function joinByChildren(version: Version, kind: Kind, from: Version[]) {
    for (const entry of entries[version])
      for (const child of entry.children)
        for (const v of from) {
          const unit = child.unit?.[v]?.parent?.unit;
          if (entry.kind !== kind || entry.unit || !unit) continue;
          if (isOpen(unit, version)) add(version, entry, unit);
        }
  }
  const parents: Kind[] = ['lesson', 'block', 'course'];
  for (const side of sides) {
    // When the author saw a lesson as removed, its slides moved on only by their paths.
    const stays = ({ base }: Unit) =>
      !above(base?.parent).some((e) => e.unit?.shown && !e.unit[side]);
    const from: Version[] = ['base'];
    join(side, 'slide', from, (e) => e.name);
    join(side, 'slide', from, (e) => JSON.stringify([e.title, e.text]), stays);
    join(side, 'slide', from, (e) => e.text, stays);
    join(side, 'slide', from, (e) => e.title, stays);
    for (const kind of parents) {
      join(side, kind, from, (e) => e.name);
      joinByChildren(side, kind, from);
      if (kind !== 'course') join(side, kind, from, (e) => e.title);
    }
  }
  for (const entry of entries.mine) if (!entry.unit) add('mine', entry);
  join('theirs', 'slide', ['mine'], (e) => e.name);
  for (const kind of parents) join('theirs', kind, ['mine'], (e) => e.name);
  for (const entry of entries.theirs) if (!entry.unit) add('theirs', entry);

  /** Gives the one choice of the items that match, when they agree. */
  function chosen(matches: (item: ReviewItem) => boolean) {
    const [choice, ...more] = new Set(
      choices.filter(matches).map((item) => item.choice),
    );
    return more.length === 0 ? choice : undefined;
  }
  function changed(unit: Unit, side: Side): boolean {
    const { base, [side]: entry } = unit;
    return (
      !!entry &&
      (!base ||
        base.path !== entry.path ||
        base.text !== entry.text ||
        base.parent?.unit !== entry.parent?.unit ||
        !same(base.values, entry.values) ||
        // An entry with a question of its own does not count for its parent.
        entry.children.some(
          ({ unit }) => unit && !unit.choice && changed(unit, side),
        ))
    );
  }
  /** Tells whether an item shows this unit as it is in every version. */
  function shows(item: ReviewItem, unit: Unit) {
    return sides.every((side) => {
      const place = item[side];
      const entry = unit[side];
      const values = parse(place?.text);
      return (
        isAt(place, entry) &&
        keysOf(values).every((k) => same(own(values, k), own(entry?.values, k)))
      );
    });
  }
  /** Gives the choice for the unit itself, which also settles its place. */
  const choiceOf = (unit: Unit) =>
    unit.choice ??
    chosen(
      (item) =>
        item.kind === 'field' &&
        sides.some((side) => item.title === item[side]?.title) &&
        shows(item, unit),
    );

  /** Puts a slide together from the answers per quiz question, when that is possible. */
  function answered(unit: Unit) {
    const texts = sources.map((v) => unit[v]?.text ?? '');
    const quizzes = texts.map((text) =>
      readQuizzes(text).flatMap((quiz) => quiz.questions),
    );
    const parts = texts.map((text, i) => cut(text, quizzes[i]));
    const ids = parts.map(({ pieces }) =>
      pieces.map((piece) => own(parse(piece), 'cmi5QuestionId')),
    );
    const rest = combine(
      parts.map((part) => part.rest),
      same,
    )?.value;
    if (!unit.base || !rest || !ids.every((list) => same(list, ids[0])))
      return undefined;
    const pieces = ids[0].map((_, i) => {
      const [base, mine, theirs] = parts.map((part) => part.pieces[i]);
      const agreed = combine([base, mine, theirs]);
      if (agreed) return agreed.value;
      const shown = { base, mine, theirs };
      const choice = chosen(
        (item) =>
          item.kind === 'question' &&
          sources.every(
            (v) =>
              item[v]?.path === unit[v]?.path &&
              same(parse(item[v]?.text), parse(shown[v])),
          ),
      );
      return choice && choice !== 'both' ? shown[choice] : undefined;
    });
    if (pieces.includes(undefined)) return undefined;
    return rest.map((text, i) => text + (pieces[i] ?? '')).join('');
  }
  /** Tells whether a slide is a copy that differs only in new, unused quiz ids. */
  function isCopy(entry: Entry, original: Entry) {
    if (entry.text === original.text) return true;
    if (!entry.text || !original.text) return false;
    const [now, before] = [entry.text, original.text].map((text) =>
      cut(
        text,
        readQuizzes(text).map(({ id }) => id),
      ),
    );
    const fresh = now.pieces.filter((id, i) => id !== before.pieces[i]);
    const used = versions.flatMap((v) => entries[v]).filter((e) => e !== entry);
    return (
      same(now.rest, before.rest) &&
      new Set(fresh).size === fresh.length &&
      fresh.every((id) => !used.some(({ text }) => text?.includes(id)))
    );
  }

  /** Lists what the result must have of a unit. */
  function needsOf(unit: Unit): Need[] {
    const { base, mine, theirs, choice } = unit;
    const repeat = (from: Side, copy = false): Need => ({
      ...{ unit, from, copy },
      fits: (entry) => entry.text === unit[from]?.text,
    });
    if (mine && theirs) {
      if (choice === 'both') {
        const fits = (entry: Entry) => isCopy(entry, theirs);
        return [repeat('mine'), { ...repeat('theirs', true), fits }];
      }
      if (choice) return [repeat(choice)];
      const agreed = base
        ? combine([base.text, mine.text, theirs.text])
        : mine.text === theirs.text && { value: mine.text };
      if (!agreed && !base) return [repeat('mine'), repeat('theirs', true)];
      const text = agreed ? agreed.value : answered(unit);
      if (!agreed && text === undefined) {
        refuse(mine, 'was changed on both sides, and no choice covers it.');
        return [{ unit, fits: () => true }];
      }
      return [{ unit, fits: (entry) => entry.text === text }];
    }
    const side = mine ? 'mine' : 'theirs';
    const entry = unit[side];
    if (!entry) return [];
    const answer = above(entry).find(
      (e) => e.unit?.choice && !e.unit[other(side)],
    )?.unit?.choice;
    if (answer) return answer === other(side) ? [] : [repeat(side)];
    if (!base) return [repeat(side)];
    // Both sides gave different slides the same path, and the other one was let go.
    const letGo = entries[other(side)].some(
      (e) =>
        e.kind === 'slide' &&
        e.text === base.text &&
        e.title === base.title &&
        e.unit?.shown &&
        e.unit.choice === side,
    );
    const keepsChild = inside(entry).some(
      (e) => e.unit?.choice === side && !e.unit[other(side)],
    );
    if (letGo || (keepsChild && !changed(unit, side))) return [repeat(side)];
    if (changed(unit, side))
      refuse(entry, 'was removed on one side and changed on the other.');
    return [];
  }
  const needs = units.flatMap(needsOf);

  // Then the entries of the result are matched with what it must have. A new
  // name is fine, so the best match counts and each entry is used once.
  const found = new Map<Need, Entry>();
  const free = new Set(entries.result.filter((e) => e.kind === 'slide'));
  for (let score = 3; score >= 0; score--)
    for (const need of needs) {
      if (need.unit.kind !== 'slide' || found.has(need)) continue;
      const known = sides.flatMap((side) => need.unit[side] ?? []);
      const { from } = need;
      const paths = known.filter((e) => !from || e === need.unit[from]);
      for (const entry of free) {
        const likeness =
          (paths.some((e) => e.path === entry.path) ? 2 : 0) +
          (known.some((e) => e.title === entry.title) ? 1 : 0);
        if (likeness < score || !need.fits(entry)) continue;
        found.set(need, entry);
        free.delete(entry);
        entry.unit = need.unit;
        if (!need.copy) need.unit.result = entry;
        break;
      }
    }
  for (const kind of parents) {
    join('result', kind, sides, (e) => JSON.stringify([e.name, e.title]));
    join('result', kind, sides, (e) => e.name);
    joinByChildren('result', kind, sides);
    join('result', kind, sides, (e) => e.title);
  }
  for (const need of needs)
    if (need.unit.kind !== 'slide' && need.unit.result)
      found.set(need, need.unit.result);
  const wanted = new Set(found.values());
  for (const entry of entries.result)
    if (!wanted.has(entry))
      refuse(entry, 'was removed, or it matches no version.');

  /** Names the values that are not what the sides and the choices ask for. */
  function wrongValues(
    need: Need,
    all: unknown[],
    value: unknown,
    keys: string[] = [],
  ): string[] {
    const { unit, from } = need;
    const [, mine, theirs] = all;
    const agreed = combine(all, same);
    const allowed = agreed ? [agreed.value] : [];
    if (from) allowed.push(from === 'mine' ? mine : theirs);
    const choice = chosen(
      (item) =>
        item.kind === 'field' &&
        sources.every((v, i) => {
          const place = item[v];
          if (!place) return all[i] === undefined;
          if (place.kind !== unit.kind || place.path !== unit[v]?.path)
            return false;
          if (!sources.some((name) => place.title === unit[name]?.title))
            return false;
          const shown = parse(place.text);
          if (item.title.endsWith(['', ...keys].join(' / ')))
            return place.text === undefined || same(shown, all[i]);
          return keys.length === 1 && same(own(shown, keys[0]), all[i]);
        }),
    );
    if (!agreed && keys.length > 0 && choice)
      allowed.splice(0, 1, choice === 'theirs' ? theirs : mine);
    if (allowed.some((option) => same(option, value))) return [];
    const [last] = keys;
    if (need.copy && keys.length === 1 && last === layout[unit.kind].title) {
      const title = String(value).replace(/ \(\d+\)$/, '');
      if ([mine, theirs].includes(title)) return [];
    }
    if (isRecord(mine) && isRecord(theirs) && isRecord(value))
      return keysOf(...all, value).flatMap((key) =>
        wrongValues(
          need,
          all.map((v) => own(v, key)),
          own(value, key),
          [...keys, key],
        ),
      );
    return [keys.join(' / ')];
  }

  function rightPlace({ unit, from, copy }: Need, entry: Entry) {
    const place = (v: Version) => unit[v]?.parent?.unit;
    const kept = sides.flatMap((side) => (unit[side] ? [place(side)] : []));
    const all = unit.base ? sources.map(place) : [undefined, ...kept];
    const agreed = kept.length === 2 && !copy ? combine(all)?.value : undefined;
    const choice = from ?? choiceOf(unit);
    const settled = choice && choice !== 'both' ? place(choice) : undefined;
    const allowed = [agreed, settled].filter(Boolean);
    const now = entry.parent?.unit;
    if (kept.length === 0 || unit.kind === 'course') return true;
    // The place itself can be gone by a choice, and then the other place is right.
    const gone = allowed.length > 0 && allowed.every((p) => !p?.result);
    return (gone ? kept : allowed).includes(now);
  }

  for (const need of needs) {
    const { unit, from } = need;
    const entry = unit[from ?? 'mine'];
    const now = found.get(need);
    if (!entry) continue;
    if (!now) {
      refuse(entry, 'would be lost.');
      continue;
    }
    if (!rightPlace(need, now)) refuse(entry, 'would be in the wrong place.');
    const alone = !unit.mine || !unit.theirs;
    const all = alone
      ? sources.map(() => entry.values)
      : sources.map((v) => unit[v]?.values);
    const wrong = wrongValues(need, all, now.values);
    if (wrong.length > 0)
      refuse(entry, `would lose a value: ${wrong.join(', ')}.`);
  }

  // The order counts between neighbours that a side knows.
  for (const parent of entries.result) {
    const unit = parent.unit;
    if (!unit) continue;
    const order = chosen(
      (item) =>
        item.kind === 'order' && sides.every((v) => isAt(item[v], unit[v])),
    );
    const list = parent.children.filter((e) => e.unit?.result === e);
    const at = (e: Entry, v: Version) => {
      const before = e.unit?.[v];
      return before ? (unit[v]?.children.indexOf(before) ?? -1) : -1;
    };
    /** Gives 1 when a version has the entries in this order, and -1 when it has them the other way. */
    const direction = (a: Entry, b: Entry, v: Version) =>
      at(a, v) < 0 || at(b, v) < 0 ? 0 : Math.sign(at(b, v) - at(a, v));
    list.forEach((first, i) => {
      for (const second of list.slice(i + 1)) {
        const [base, mine, theirs] = sources.map((v) =>
          direction(first, second, v),
        );
        if (order && order !== 'both') {
          if ((order === 'mine' ? mine : theirs) < 0)
            refuse(first, 'would be in the wrong order.');
        } else if (mine * theirs !== 0 && (mine < 0 || theirs < 0)) {
          const settled = [first, second].flatMap(({ unit }) => {
            const choice = unit && choiceOf(unit);
            return choice ? [choice === 'theirs' ? theirs : mine] : [];
          });
          const agreed = combine([base, mine, theirs])?.value;
          if (![agreed, ...settled].includes(1))
            refuse(first, 'would be in the wrong order.');
        }
      }
      // Only one side has this entry here, so it follows that side's neighbours.
      const known = sides.filter((v) => at(first, v) >= 0);
      if (known.length !== 1) return;
      const [side] = known;
      const near = list
        .filter((e) => e !== first && at(e, side) >= 0)
        .sort((a, b) => at(a, side) - at(b, side));
      const next = near.find((e) => at(e, side) > at(first, side));
      const last = near.filter((e) => at(e, side) < at(first, side)).pop();
      if (!next && !last) return;
      if (last && list.indexOf(last) < i) return;
      if (next && list.indexOf(next) > i) return;
      refuse(first, 'would be in the wrong order.');
    });
  }

  // Files that no course lists count by their path alone.
  const listed = Object.fromEntries(
    versions.map((v) => [v, new Set(entries[v].map((e) => e.path))]),
  );
  for (const path of paths) {
    if (courseFiles.has(path)) continue;
    const now = result.get(path);
    const base = files.base.get(path);
    for (const side of sides) {
      const [bytes, others] = [side, other(side)].map((v) =>
        files[v].get(path),
      );
      if (!bytes || listed[side].has(path)) continue;
      const against = choices.some(
        (item) =>
          ['file', 'course', 'slide', 'removal'].includes(item.kind) &&
          item[side]?.path === path &&
          item.choice === other(side),
      );
      const asked = choices.some((item) => item[side]?.path === path);
      const kept = sameBytes(bytes, base);
      if (others && !now) refuse(path, 'would be lost.');
      if (kept && !sameBytes(others, base)) continue;
      if (!kept && base && !others && !asked)
        refuse(path, 'was removed on one side and changed on the other.');
      if (!against && !sameBytes(bytes, now)) refuse(path, 'would be lost.');
    }
    if (!now || listed.result.has(path)) continue;
    const from = sides.filter((v) => sameBytes(files[v].get(path), now));
    const removed = sides.some((v) => !files[v].has(path));
    if (from.length === 0 || (removed && sameBytes(base, now)))
      if (!choices.some((item) => from.some((v) => item[v]?.path === path)))
        refuse(path, 'was removed, or it matches no version.');
  }

  // Some disks do not tell capitals apart, so such names are one path there.
  const fold = (path: string) => path.normalize('NFC').toLowerCase();
  const places = new Map<string, string[]>();
  const uses = [...paths].filter((path) => result.has(path));
  for (const path of uses)
    places.set(fold(path), [...(places.get(fold(path)) ?? []), path]);
  const count = (version: Version, path: string) =>
    entries[version].filter((e) => e.kind === 'slide' && e.path === path)
      .length;
  for (const path of uses) {
    const folders = fold(path).split('/');
    const clashes = folders
      .flatMap((_, i) => places.get(folders.slice(0, i + 1).join('/')) ?? [])
      .filter((name) => name !== path);
    const known = (name: string) =>
      sides.some((v) => files[v].has(name) && files[v].has(path));
    const listings = count('result', path);
    if (
      clashes.some((name) => !known(name)) ||
      (listings > 1 && sides.every((v) => count(v, path) < listings))
    )
      refuse(path, 'would share its place with another file.');
  }
  return [...refusals.values()];
}
