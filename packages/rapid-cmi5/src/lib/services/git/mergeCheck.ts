import * as YAML from 'yaml';
import { idInFile } from '../course/lessonIds';
import { joinAppVersion, joinBuildTime } from './buildTime';
import type { Location, Snapshot } from './courseComparison';
import type { Choice, ReviewItem, Sources } from './mergeReview';

type Side = 'mine' | 'theirs';
type Version = 'base' | Side | 'result';
type Kind = 'course' | 'block' | 'lesson' | 'slide';
type Values = Record<string, unknown>;

/**
 * What one answer decides on each side: the folders of the lessons (`dirPath`) and the
 * paths of all their slides, also of those that nobody changed. A folder stands for the
 * pictures and other files in it. A slide counts only by its own path.
 */
export type Covers = Record<Side, readonly string[]>;

/** The question about a whole lesson, or about the two that a slide moved between. */
export type LessonItem = Omit<ReviewItem, 'kind'> & {
  kind: 'lesson';
  covers: Covers;
};

/** An item with its answer. An item that decides several slides always has `covers`. */
export type AnsweredItem = (LessonItem | (ReviewItem & { covers?: Covers })) & {
  choice: Choice;
};

export interface MergeCheckInput {
  files: Sources['files'];
  /** The whole project as it would be after the merge, not only the changes. */
  result: Snapshot;
  /** Every item that the author was asked about, with the chosen side. */
  choices: readonly AnsweredItem[];
}

export interface Refusal {
  path: string;
  title: string;
  lesson?: string;
  course?: string;
  message: string;
  /** The error behind it, when the merge itself failed. */
  cause?: unknown;
}

/** Says what stops the merge, in the words of the author, and the one way on. */
export function refusal(
  { kind, path, title, lesson, course }: Location,
  problem: string,
): Refusal {
  const place = [
    lesson && kind === 'slide' && `in the lesson "${lesson}"`,
    course && kind !== 'course' && `of the course "${course}"`,
  ].filter(Boolean);
  const message = [
    ...[`"${title}"`, ...place, problem],
    'Your project is as it was before the pull.',
    'End the pull to keep everything as it was.',
    'The changes can be merged in Source Control.',
  ].join(' ');
  return { path, title, lesson, course, message };
}

/** A course, block, lesson or slide in one version. */
interface Entry {
  kind: Kind;
  /** The path of the slide, or of the course file for everything else. */
  path: string;
  /** The path of the course file that lists it. */
  course: string;
  /** The path of a slide or course, the folder of a lesson, the name of a block. */
  id: string;
  title: string;
  /** The title without the number of a copy, and the lesson or course file that it is in. */
  name: string;
  place: string;
  /** Everything the course file holds for it, without its children and its slide path. */
  values: Values;
  children: Entry[];
  parent?: Entry;
  text?: string;
  /** The text without its quiz ids, which a copy gets new. */
  plain?: string;
  ids?: string[];
  unit?: Unit;
  /** The entries of other versions that it was paired with. */
  from?: Entry[];
}
/** The same course, block, lesson or slide in the versions before the merge. */
interface Unit extends Partial<Record<'base' | Side, Entry>> {
  kind: Kind;
}
/** Something to find in a version, by what is known of it. */
interface Want {
  unit: Unit;
  known: Entry[];
  /** Its text is in another file, so a title alone does not make a slide the same. */
  isThere?: boolean;
  found?: Entry;
}
/** Something that the result must have, with the edits of these sides. */
interface Need extends Want {
  sides: Side[];
  item?: AnsweredItem;
  copy?: boolean;
  /** One side removed it, so it may only stay to hold something that was kept. */
  optional?: boolean;
}

const sides: Side[] = ['mine', 'theirs'];
const versions: Version[] = ['base', ...sides, 'result'];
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
function sameBytes(a?: Uint8Array, b?: Uint8Array) {
  if (a === b || !a || !b) return a === b;
  return a.length === b.length && a.every((value, i) => value === b[i]);
}
function same(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((value, i) => same(value, b[i]));
  if (isRecord(a) && isRecord(b))
    return keysOf(a, b).every((key) => same(own(a, key), own(b, key)));
  return Object.is(a, b);
}
/** The edit of a side is there: its value, or the other one when only that was changed. */
const isKept = <T>(
  now: T,
  [base, value, others]: T[],
  equal: (a: T, b: T) => boolean = same,
) => equal(now, value) || (equal(value, base) && equal(now, others));

/** Says what happened to the text or file of a side that is not kept. */
function lossOf<T>(
  [base, value, others]: (T | undefined)[],
  equal: (a?: T, b?: T) => boolean = Object.is,
) {
  const isOnly = [base, value].some((one) => equal(one, others));
  if (!isOnly && !equal(value, base))
    return value && others
      ? 'was changed on both sides, and no choice covers it.'
      : 'was removed on one side and changed on the other.';
  return value ? 'would be lost.' : 'was removed, or it matches no version.';
}

/** Every byte has a letter of its own here, so equal texts are equal bytes. */
const letters = (bytes?: Uint8Array) =>
  bytes && new TextDecoder('latin1').decode(bytes);
const quizId = /("cmi5QuizId"\s*:\s*)("(?:[^"\\]|\\.)*")/g;
const idsOf = (text = '') => [...text.matchAll(quizId)].map((m) => m[2]);
/** The title without the numbers that copies and copies of them get. */
const bare = (title: unknown) => String(title).replace(/( \(\d+\))+$/, '');

/** Tells whether the values can be compared: only texts, numbers, lists and the like. */
function isComparable(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return true;
  const type = Object.prototype.toString.call(value);
  if (type !== '[object Object]' && type !== '[object Array]') return false;
  return Object.values(value).every(isComparable);
}
/**
 * Whole numbers are read as bigint, so that long ones keep all digits. A text with a date,
 * a set or a map in it is not read.
 */
function parse(text?: string): unknown {
  try {
    const value: unknown = text && YAML.parse(text, { intAsBigInt: true });
    return isComparable(value) ? value : undefined;
  } catch {
    return undefined;
  }
}
/** Empty values that the app adds on its own. They count as missing, unlike any other. */
const filledIn: Partial<Record<Kind, Values>> = {
  lesson: { ksats: [], teamSSOEnabled: false },
  slide: { content: '' },
};
const withoutEmpty = (kind: Kind, key: string, value: unknown) =>
  same(value, own(filledIn[kind], key)) ? undefined : value;

/** Lists a course and all that is in it, parents first. It gives nothing for another file. */
function readCourse(files: Snapshot, path: string): Entry[] {
  const list: Entry[] = [];
  let broken = false;
  function read(kind: Kind, source: unknown, parent?: Entry): Entry {
    if (!isRecord(source)) broken = true;
    const values = isRecord(source) ? { ...source } : {};
    for (const key of keysOf(filledIn[kind]))
      if (withoutEmpty(kind, key, values[key]) === undefined)
        delete values[key];
    const names = layout[kind];
    const title = String(values[names.title] ?? '');
    const id = kind === 'course' ? path : kind === 'block' ? title : '';
    const entry: Entry = {
      ...{ kind, path, course: path, id, title, name: bare(title) },
      ...{ values, parent },
      ...{ place: kind === 'slide' && parent ? parent.name : path },
      children: [],
    };
    list.push(entry);
    if (kind === 'lesson') entry.id = String(values.dirPath ?? '');
    if (kind === 'slide' && typeof values.filepath === 'string') {
      entry.path = entry.id = values.filepath;
      entry.text = letters(files.get(entry.path));
      entry.plain = entry.text?.replace(quizId, '$1');
      entry.ids = idsOf(entry.text);
      delete values.filepath;
    }
    const children = values[names.list];
    if (Array.isArray(children)) {
      entry.children = children.map((value) => read(names.child, value, entry));
      delete values[names.list];
    }
    return entry;
  }
  read('course', parse(new TextDecoder().decode(files.get(path))));
  return broken ? [] : list;
}

/** Tells how much an entry looks like a known one. What it holds was paired before it. */
function likeness(known: Entry, entry: Entry, isSide: boolean) {
  // What is in another course is not the same, however much it looks like it.
  if (known.course !== entry.course) return 0;
  let score = 0;
  // What still has its own name tells more than what was found by its looks.
  for (const { from, id } of entry.children) {
    const inside = from?.filter(({ parent }) => parent === known) ?? [];
    if (inside.length > 0) score += inside.some((e) => e.id === id) ? 3 : 2;
  }
  if (known.id && known.id === entry.id) score += 1000;
  if (known.kind === 'slide' && known.plain === entry.plain) score += 8;
  if (known.ids?.length && same(known.ids, entry.ids)) score += 4;
  // Only the merge gives a copy a number. In a side, another number is another title.
  const title = isSide ? 'title' : 'name';
  if (known[title] === entry[title]) score += 1;
  return score > 0 && known.place === entry.place ? score + 0.5 : score;
}
/**
 * Pairs what is wanted with the entries that look most like it, each only once. A wrong
 * pair can cause a refusal but hides no loss, because every edit is compared afterwards.
 * In a side, a title of a slide or lesson counts only when it fits one entry each way. A
 * block without its name is known by its lessons, but only when they are all in one block.
 */
function pair(wants: Want[], entries: Entry[], isSide = false) {
  for (const kind of ['slide', 'lesson', 'block', 'course'] as const) {
    const pairs: { want: Want; entry: Entry; score: number }[] = [];
    const free = entries.filter((entry) => entry.kind === kind);
    for (const want of wants.filter(({ unit }) => unit.kind === kind))
      for (const entry of free) {
        const score = Math.max(
          ...want.known.map((e) => likeness(e, entry, isSide)),
        );
        if (score > (want.isThere ? 2 : 0)) pairs.push({ want, entry, score });
      }
    pairs.sort((a, b) => b.score - a.score);
    for (const { want, entry, score } of pairs) {
      if (want.found || entry.from) continue;
      const isRival = (one: (typeof pairs)[number]) =>
        one.want === want
          ? one.entry !== entry &&
            !one.entry.from &&
            (kind === 'block' ? one.score >= 2 : one.score === score)
          : kind !== 'block' &&
            one.entry === entry &&
            !one.want.found &&
            one.score === score;
      const isWeak =
        kind === 'block' ? score < 1000 : kind !== 'course' && score < 2;
      if (isSide && isWeak && pairs.some(isRival)) continue;
      want.found = entry;
      entry.from = want.known;
      entry.unit = want.unit;
    }
  }
}

/** Gives the item that decides, unless the answers differ. */
const decisive = (items: AnsweredItem[]): AnsweredItem | undefined =>
  items.every(({ choice }) => choice === items[0].choice)
    ? items[0]
    : undefined;

/** Checks that no edit of either side is lost. The result may be written when nothing is refused. */
export function checkMerge(input: MergeCheckInput): Refusal[] {
  const { choices, result } = input;
  const files: Record<Version, Snapshot> = { ...input.files, result };
  const refusals = new Map<string, Refusal>();
  function refuse(what: Entry | string, problem: string) {
    const entry = typeof what === 'string' ? undefined : what;
    const path = typeof what === 'string' ? what : what.path;
    const titles: Partial<Record<Kind, string>> = {};
    for (let e = entry; e; e = e.parent) titles[e.kind] = e.title;
    const { lesson, course } = titles;
    const kind = entry?.kind ?? 'file';
    const title = entry?.title || path;
    const refused = refusal({ kind, path, title, lesson, course }, problem);
    refusals.set(path + refused.message, refused);
  }

  // A course is compared by its values. One that a side cannot read is a file like any other.
  const entries: Record<Version, Entry[]> = {
    ...{ base: [], mine: [], theirs: [], result: [] },
  };
  const courses = new Set<string>();
  const paths = new Set(versions.flatMap((v) => [...files[v].keys()]));
  const courseFolders = [...paths].flatMap(
    (path) => /^(.*\/)RC5\.yaml$/.exec(path)?.[1] ?? [],
  );
  for (const path of paths) {
    if (!/(^|\/)RC5\.yaml$/.test(path)) continue;
    const present = versions.filter((v) => files[v].has(path));
    const read = present.map((v) => readCourse(files[v], path));
    const unread = present.filter((_, i) => read[i].length === 0);
    if (unread.some((v) => v !== 'result')) continue;
    courses.add(path);
    if (unread.length > 0) refuse(path, 'could not be opened as a course.');
    present.forEach((v, i) => entries[v].push(...read[i]));
  }

  /** The file of a new slide can be older than the slide. */
  const oldText = ({ path }: Entry) => letters(files.base.get(path));

  const textsOf = (version: Version) =>
    new Map(entries[version].flatMap((e) => (e.text ? [[e.id, e.text]] : [])));
  const old = textsOf('base');

  // The same thing is found in the versions before the merge.
  const units = entries.base.map((base): Unit => ({ kind: base.kind, base }));
  for (const unit of units) if (unit.base) unit.base.unit = unit;
  for (const side of sides) {
    // These texts got the file that another slide had before.
    const renamed = new Set(
      [...textsOf(side)].flatMap(([id, text]) =>
        old.has(id) && old.get(id) !== text ? [text] : [],
      ),
    );
    const wants = entries.base.flatMap((base): Want[] => {
      const isThere = renamed.has(base.text ?? '');
      return base.unit ? [{ unit: base.unit, known: [base], isThere }] : [];
    });
    pair(wants, entries[side], true);
    for (const { unit, found } of wants) unit[side] = found;
    for (const entry of entries[side]) {
      if (entry.unit) continue;
      // Both sides added the same thing when its name and its place are the same, and its
      // text too unless one side left an older file as it was.
      const twin = units.find(
        ({ base, mine, theirs }) =>
          !base &&
          !theirs &&
          mine?.kind === entry.kind &&
          mine.id === entry.id &&
          mine.path === entry.path &&
          (mine.text === entry.text ||
            [mine.text, entry.text].includes(oldText(entry))) &&
          (entry.kind === 'lesson' || mine.parent?.unit === entry.parent?.unit),
      );
      entry.unit = side === 'theirs' && twin ? twin : { kind: entry.kind };
      if (entry.unit !== twin) units.push(entry.unit);
      entry.unit[side] = entry;
    }
  }

  /**
   * Tells whether a path is in a course below the folder of a lesson that the item covers.
   * Such a course has its own questions. Another covered lesson can be further down again.
   */
  function isBelow({ kind, covers }: AnsweredItem, path: string) {
    if (!covers || !['lesson', 'removal'].includes(kind)) return false;
    const names = [...covers.mine, ...covers.theirs].map((name) => name + '/');
    return courseFolders.some(
      (folder) =>
        path.startsWith(folder) &&
        names.some((name) => name !== folder && folder.startsWith(name)) &&
        !names.some((name) => name.startsWith(folder) && path.startsWith(name)),
    );
  }

  /** Gives the item whose answer decides this entry of a side, by its name. */
  function itemOf(side: Side, { kind, id, path, title, course }: Entry) {
    const items = choices.filter((item) => {
      const place = item[side];
      if (['field', 'order'].includes(item.kind)) return false;
      if (kind === 'slide' || kind === 'lesson') {
        if (item.covers)
          return item.covers[side].includes(id) && !isBelow(item, course);
        // Titles can repeat, so a lesson is named only by its folder.
        const isSlide = kind === 'slide' && place?.kind === 'slide';
        const isWhole = ['slide', 'removal'].includes(item.kind);
        return isSlide && isWhole && place.path === path;
      }
      // An answer about a course decides its blocks too, but not what is in them.
      return (
        place?.path === path &&
        (['course', 'file'].includes(place.kind) ||
          (place.kind === kind && place.title === title))
      );
    });
    return decisive(items);
  }
  function isChanged({ base, ...unit }: Unit, side: Side) {
    const entry = unit[side];
    return (
      entry?.id !== base?.id ||
      entry?.text !== base?.text ||
      entry?.parent?.unit !== base?.parent?.unit ||
      !same(entry?.values, base?.values) ||
      entry?.children.some((e) => e.unit?.base?.parent?.unit !== entry.unit)
    );
  }
  // An item says what belongs together. An edit that it does not name stands for itself.
  for (const unit of [...units]) {
    const { kind, mine, theirs } = unit;
    if (!mine || !theirs) continue;
    const choice = itemOf('mine', mine)?.choice;
    const others = itemOf('theirs', theirs)?.choice;
    if (choice === others) continue;
    const side = choice ? 'theirs' : 'mine';
    const entry = choice ? theirs : mine;
    if ((choice ?? others) === side || isChanged(unit, side)) {
      entry.unit = { kind, [side]: entry };
      units.push(entry.unit);
    }
    delete unit[side];
  }

  const needs: Need[] = [];
  for (const unit of units) {
    const has = sides.filter((side) => unit[side]);
    const [side] = has;
    const entry = unit[side];
    if (!entry) continue;
    const item = itemOf(side, entry);
    const add = (from: Side[], more: Partial<Need> = {}) => {
      const known = from.flatMap((v) => unit[v] ?? []);
      if (known.length > 0)
        needs.push({ unit, known, sides: from, item, ...more });
    };
    if (item && item.choice !== 'both') add([item.choice]);
    else if (item)
      for (const from of has) add([from], { copy: from === 'theirs' });
    else if (has.length > 1 || !unit.base) add(has);
    else if (isChanged(unit, side))
      refuse(entry, 'was removed on one side and changed on the other.');
    else if (unit.kind !== 'slide') add(has, { optional: true });
  }
  pair(needs, entries.result);
  for (const entry of entries.result)
    if (!entry.from) refuse(entry, 'was removed, or it matches no version.');

  /** Tells whether an item shows this unit. A title of any version will do. */
  function shows(item: AnsweredItem, unit: Unit) {
    const known = [unit.base, unit.mine, unit.theirs];
    return sides.some((side) => {
      const place = item[side];
      return (
        place?.kind === unit.kind &&
        known.some((entry) => entry?.path === place.path) &&
        known.some((entry) => entry?.title === place.title)
      );
    });
  }
  /** Gives the choice about one value, or about the unit as a whole when no keys are given. */
  function fieldChoice(unit: Unit, keys: string[] = []) {
    const items = choices.filter((item) => {
      if (item.kind !== 'field' || !shows(item, unit)) return false;
      const isWhole = sides.some((side) => item[side]?.title === item.title);
      const shown = sides.map((side) => parse(item[side]?.text));
      if (!isWhole)
        return (
          keys.length > 0 &&
          item.title.endsWith(['', ...keys].join(' / ')) &&
          sides.every((side, i) =>
            same(
              withoutEmpty(unit.kind, keys.join(' / '), shown[i]),
              keys.reduce<unknown>(own, unit[side]?.values),
            ),
          )
        );
      return (
        keys.every((key) => keysOf(...shown).includes(key)) &&
        sides.every((side, i) =>
          keysOf(shown[i]).every((key) =>
            same(
              withoutEmpty(unit.kind, key, own(shown[i], key)),
              own(unit[side]?.values, key),
            ),
          ),
        )
      );
    });
    return decisive(items)?.choice;
  }
  /** Tells whether another lesson of the result has the id that a line gives this one. */
  function isIdElsewhere(found: Entry | undefined, keptId: unknown) {
    const idIn = ({ parent }: Entry, values: Values) =>
      idInFile(parent?.title ?? '', values);
    const id = found && idIn(found, { keptId });
    return (
      id !== undefined &&
      entries.result.some(
        (entry) =>
          entry !== found &&
          entry.kind === 'lesson' &&
          entry.course === found?.course &&
          idIn(entry, entry.values) === id,
      )
    );
  }
  /** Names the values of a side that are gone. */
  function lostValues(
    need: Need,
    side: Side,
    all: unknown[],
    now: unknown,
    keys: string[] = [],
  ): string[] {
    if (isKept(now, all)) return [];
    const { unit, copy } = need;
    const [, value, others] = all;
    const name = keys.join(' / ');
    if (copy && name === 'dirPath') return [];
    // Two lessons with one id stop the build, so only one of them keeps the line.
    // A line without a value gives no id, so nothing is lost with it.
    if (copy && unit.kind === 'lesson' && name === 'keptId')
      if (now === undefined && (!value || isIdElsewhere(need.found, value)))
        return [];
    if (copy && name === layout[unit.kind].title)
      if ([value, others].includes(String(now).replace(/ \(\d+\)$/, '')))
        return [];
    if (unit.kind === 'course' && name === 'buildTime') {
      const [mine, theirs] = sides.map((v) => unit[v]?.values.buildTime);
      if (same(now, joinBuildTime(mine, theirs))) return [];
    }
    if (unit.kind === 'course' && name === 'rc5Version') {
      const [mine, theirs] = sides.map((v) => unit[v]?.values.rc5Version);
      const newer = joinAppVersion(mine, theirs);
      if (newer && same(now, newer)) return [];
    }
    if (name && fieldChoice(unit, keys) === other(side))
      return same(now, others) ? [] : [name];
    if (!isRecord(value) || !isRecord(now)) return [name];
    return keysOf(value, now).flatMap((key) => {
      const inner = all.map((v) => own(v, key));
      return lostValues(need, side, inner, own(now, key), [...keys, key]);
    });
  }

  for (const need of needs) {
    const { unit, item, copy, found } = need;
    if (!found) {
      if (!need.optional) refuse(need.known[0], 'would be lost.');
      continue;
    }
    if (need.optional && found.children.length === 0)
      refuse(found, 'was removed, or it matches no version.');
    for (const side of need.sides) {
      const { base, [side]: entry, [other(side)]: twin = entry } = unit;
      if (!entry || !twin) continue;
      const old = base ? base.text : oldText(entry);
      const texts = [old, entry.text, twin.text];
      const hasText = item
        ? found.text === entry.text || (copy && found.plain === entry.plain)
        : isKept(found.text, texts);
      if (!hasText) refuse(entry, item ? 'would be lost.' : lossOf(texts));
      const isIn = ({ parent }: Entry) =>
        !parent || found.parent?.from?.includes(parent);
      const stayed = base && base.parent?.unit === entry.parent?.unit;
      // A lesson that was chosen has the slides that it had on that side.
      const mayMove =
        !(item?.covers && unit.kind === 'slide') &&
        (stayed || copy || fieldChoice(unit) === other(side));
      if (!isIn(entry) && !(mayMove && isIn(twin)))
        refuse(entry, 'would be in the wrong place.');
      const values = [base, entry, twin].map((e) => e?.values);
      const lost = lostValues(need, side, values, found.values);
      if (lost.length > 0)
        refuse(entry, `would lose a value: ${lost.join(', ')}.`);
    }
  }

  // A slide that was renamed to the file of another one is not what a question about that
  // one shows. When the other side still has its text, the text is in the result.
  const now = new Set(textsOf('result').values());
  for (const side of sides) {
    const [texts, others] = [textsOf(side), textsOf(other(side))];
    const known = new Set(others.values());
    for (const entry of entries[side]) {
      const { id, text = '' } = entry;
      if (now.has(text) || !known.has(text) || !old.has(id)) continue;
      const isRenamed = [...old].some(
        ([path, before]) => before === text && texts.get(path) !== text,
      );
      if (isRenamed && old.get(id) !== text) refuse(entry, 'would be lost.');
    }
  }

  // An id that a copy got anew is used nowhere, and one that it keeps is used only by it.
  const copies = needs.filter(({ copy }) => copy);
  const copied = new Set(copies.map(({ found }) => found));
  const idsIn = (list: Entry[]) => new Set(list.flatMap((e) => e.ids ?? []));
  const before = idsIn([...entries.base, ...entries.mine, ...entries.theirs]);
  const kept = idsIn(entries.result.filter((e) => !copied.has(e)));
  const given = new Map<string, string>();
  for (const { known, found } of copies) {
    const old = known[0].ids ?? [];
    found?.ids?.forEach((id, i) => {
      if (
        (id === old[i] ? kept : before).has(id) ||
        (given.get(id) ?? old[i]) !== old[i]
      )
        refuse(known[0], 'would share its quiz id with another slide.');
      given.set(id, old[i]);
    });
  }

  // Two neighbours stay in the order that a side gave them.
  for (const { unit, sides: from, copy, found } of needs) {
    const list = (found?.children ?? []).filter(
      (child) => copied.has(child) === !!copy,
    );
    const choice = decisive(
      choices.filter((item) => item.kind === 'order' && shows(item, unit)),
    )?.choice;
    const at = (child: Entry, version: 'base' | Side) =>
      unit[version]?.children.findIndex((e) => e.unit === child.unit) ?? -1;
    list.forEach((second, i) => {
      for (const first of list.slice(0, i)) {
        const [base, mine, theirs] = (['base', ...sides] as const).map((v) => {
          const [a, b] = [at(first, v), at(second, v)];
          return a < 0 || b < 0 ? 0 : Math.sign(b - a);
        });
        const agreed = mine === base ? theirs : mine;
        const side = from.length === 1 ? from[0] : choice;
        const order =
          side === 'mine' ? mine : side === 'theirs' ? theirs : agreed;
        if (order < 0 && (side || (base && mine && theirs) || mine === theirs))
          refuse(first, 'would be in the wrong order.');
      }
    });
  }

  // Files that no course lists are compared by their bytes.
  const listed = Object.fromEntries(
    versions.map((v) => [v, new Set(entries[v].map((e) => e.path))]),
  );
  /** Gives the item that names a file of a side, or else the one that names its folder. */
  function fileItem(side: Side, path: string) {
    const items = choices.filter(({ kind }) =>
      ['file', 'slide', 'removal', 'lesson', 'course'].includes(kind),
    );
    const named = items.filter(
      (item) =>
        (item.covers?.[side].includes(path) && !isBelow(item, path)) ||
        (item[side]?.path === path &&
          ['file', 'slide', 'course'].includes(item[side].kind)),
    );
    const isIn = (folder: string) => path.startsWith(folder + '/');
    // A lesson in the folder of another one keeps its files, unless the item covers it too.
    const lesson = entries[side]
      .filter(({ kind, id }) => kind === 'lesson' && isIn(id))
      .sort((a, b) => b.id.length - a.id.length)[0]?.id;
    const around = items.filter((item) =>
      item.covers?.[side].some((name) => name === lesson),
    );
    return decisive(named.length > 0 ? named : around);
  }
  /** Gives the path that a file has in the result when its lesson was kept as a copy. */
  function newPath(side: Side, path: string) {
    const lesson = needs.find(
      ({ unit, sides: from }) =>
        unit.kind === 'lesson' &&
        from.includes(side) &&
        path.startsWith(unit[side]?.id + '/'),
    );
    const folder = lesson?.unit[side]?.id ?? '';
    return (lesson?.found?.id ?? folder) + path.slice(folder.length);
  }
  for (const path of paths) {
    if (courses.has(path)) continue;
    const now = result.get(path);
    const base = files.base.get(path);
    for (const side of sides) {
      const [bytes, others] = [side, other(side)].map((v) =>
        files[v].get(path),
      );
      if (listed[side].has(path) || (!bytes && !base)) continue;
      if (!bytes && (listed[other(side)].has(path) || listed.result.has(path)))
        continue;
      // The other side put a slide in the place of a file that this one left as it was.
      const isReplaced = [other(side), 'result'].every((v) =>
        listed[v].has(path),
      );
      if (isReplaced && sameBytes(bytes, base)) continue;
      const item = fileItem(bytes ? side : other(side), path);
      if (item) {
        if (!bytes || item.choice === other(side)) continue;
        const place = item.choice === 'both' ? newPath(side, path) : path;
        if (!sameBytes(result.get(place), bytes))
          refuse(path, 'would be lost.');
      } else if (!isKept(now, [base, bytes, others], sameBytes))
        refuse(path, lossOf([base, bytes, others], sameBytes));
    }
  }

  // Some disks do not tell capitals apart, so such names are one path there.
  const fold = (path: string) => path.normalize('NFC').toLowerCase();
  const named = new Map<string, string[]>();
  for (const path of result.keys())
    named.set(fold(path), [...(named.get(fold(path)) ?? []), path]);
  for (const path of result.keys()) {
    const parts = fold(path).split('/');
    const twins = parts.flatMap(
      (_, i) => named.get(parts.slice(0, i + 1).join('/')) ?? [],
    );
    for (const twin of twins)
      if (!sides.some((v) => files[v].has(path) && files[v].has(twin)))
        if (twin !== path)
          for (const name of [path, twin])
            refuse(name, 'would share its place with another file.');
  }
  for (const entry of entries.result) {
    const count = (version: Version) =>
      entries[version].filter((e) => e.kind === entry.kind && e.id === entry.id)
        .length;
    if (entry.kind === 'block' || !entry.id || count('result') < 2) continue;
    if (sides.every((side) => count(side) < count('result')))
      refuse(entry, 'would share its place with another file.');
  }
  return [...refusals.values()];
}
