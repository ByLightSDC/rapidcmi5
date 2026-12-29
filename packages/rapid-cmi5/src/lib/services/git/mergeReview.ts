import type * as Git from 'isomorphic-git';
import * as YAML from 'yaml';
import { idInFile } from '../course/lessonIds';
import { joinAppVersion, joinBuildTime } from './buildTime';
import {
  Entry,
  Fields,
  Location,
  Outline,
  SlideChange,
  Snapshot,
  manifest,
  object,
  order,
  outline,
  paths,
  safe,
  same,
  sameBytes,
  addEmptyValues,
} from './courseComparison';
import {
  fold,
  foldersBeside,
  groupLessons,
  isOwnFile,
  pairByTitle,
} from './lessonGroups';
import { checkMerge, refusal, type Covers, type Refusal } from './mergeCheck';
import { encode, text } from './slideQuestions';

export { changes, type SlideChange } from './courseComparison';

const sides = ['base', 'mine', 'theirs'] as const;
type Side = (typeof sides)[number];
export type Commits = Record<Side, string>;
export type Sources = { commits: Commits; files: Record<Side, Snapshot> };
export type Project = {
  git: Pick<typeof Git, 'walk' | 'TREE' | 'readBlob'>;
  fs: Git.FsClient;
  dir: string;
  gitdir: string;
};

// The caller must have found exactly one merge base for the two heads.
export async function readSources(
  { git, ...repo }: Project,
  commits: Commits,
): Promise<Sources> {
  const snapshot = () => new Map<string, Uint8Array>();
  const files = { base: snapshot(), mine: snapshot(), theirs: snapshot() };
  const refs = sides.map((side) => commits[side]);
  if (refs.some((ref) => !/^[0-9a-f]{40}$/.test(ref)))
    throw new Error('Expected full commit ids.');
  const cache = {};
  const objects = new Map<string, string[]>();
  await git.walk({
    ...repo,
    cache,
    trees: refs.map((ref) => git.TREE({ ref })),
    map: async (path, entries) => {
      if (path === '.') return;
      if (!safe(path)) throw new Error('Invalid project path.');
      const types = await Promise.all(entries.map((e) => e?.type()));
      if (types.every((t) => !t || t === 'tree')) return;
      const ids = [];
      for (const e of entries) {
        if (e && ((await e.type()) !== 'blob' || (await e.mode()) === 0o120000))
          throw new Error('Unsupported file or folder: ' + path);
        ids.push(e ? await e.oid() : '');
      }
      objects.set(path, ids);
    },
  });
  const blobs = new Map<string, Uint8Array>();
  for (const [path, ids] of objects) {
    for (const [i, oid] of ids.entries()) {
      if (!oid) continue;
      const bytes =
        blobs.get(oid) ?? (await git.readBlob({ ...repo, oid, cache })).blob;
      blobs.set(oid, bytes);
      files[sides[i]].set(path, bytes);
    }
  }
  return { files, commits };
}

export type Choice = 'mine' | 'theirs' | 'both';
export interface Decision {
  id: string;
  choice: Choice;
}
type Version = Location & { size: number; text?: string };
/**
 * A slide that an answer can remove, or a lesson without such slides. A course that cannot
 * be read has no titles, so its files and folders stand for them.
 */
export type RemovedSlide = Location & {
  /** What the side that has it did to it. */
  change?: 'added' | 'edited';
};
export interface ReviewItem {
  id: string;
  /** A lesson question can be about several lessons. Then the title names them all. */
  kind: 'slide' | 'lesson' | 'removal' | 'course' | 'field' | 'order' | 'file';
  title: string;
  course?: string;
  lesson?: string;
  options: Choice[];
  base: Version | null;
  mine: Version | null;
  theirs: Version | null;
  warning?: string;
  /** Set for a course, block or lesson. A slide or file has only itself to lose. */
  slides?: RemovedSlide[];
  /** Everything that the answer decides, when that is more than one slide or file. */
  covers?: Covers;
}
type Combined = Location & {
  change: SlideChange['changes'][number] | 'copied' | 'quizId' | 'field';
  side: Choice;
};

function version(location: Location, bytes?: Uint8Array) {
  return bytes
    ? {
        ...location,
        size: bytes.length,
        text: bytes.includes(0) ? undefined : text(bytes),
      }
    : null;
}
const versionOf = (entry?: Entry) =>
  entry
    ? version(entry.where, entry.bytes ?? encode(JSON.stringify(entry.fields)))
    : null;

/** Gives the folders of lessons and the files of slides, also of a course with faults. */
function namesIn(bytes?: Uint8Array) {
  const names: string[] = [];
  try {
    const course: unknown = YAML.parse((bytes && text(bytes)) ?? '');
    JSON.stringify(course, (key, value: unknown) => {
      if (['dirPath', 'filepath'].includes(key) && typeof value === 'string')
        names.push(value);
      return value;
    });
  } catch {
    // A file that nobody can read names nothing.
    return [];
  }
  return names;
}

/** A copy gets a new id for each quiz that is still used, and keeps every other byte. */
const quizId = /("cmi5QuizId"\s*:\s*)("(?:[^"\\]|\\.)*")/g;
const letters = (bytes: Uint8Array) =>
  Array.from(bytes, (byte) => String.fromCharCode(byte)).join('');
const quizIds = (bytes?: Uint8Array) =>
  bytes ? [...letters(bytes).matchAll(quizId)].map((match) => match[2]) : [];

// Compare only surviving siblings. Insertions do not count as moves.
function joinOrder(
  [base, mine, theirs]: string[][],
  decide: () => number,
  record: (side: Choice) => void,
) {
  const common = base.filter((k) => mine.includes(k) && theirs.includes(k));
  const filtered = (list: string[]) => list.filter((k) => common.includes(k));
  const m = filtered(mine);
  const t = filtered(theirs);
  if (!same(m, common) || !same(t, common)) {
    if (same(m, t)) record('both');
    else if (same(m, common)) record('theirs');
    else if (same(t, common)) record('mine');
  }
  const useTheirs =
    !same(t, common) && (same(m, common) || (!same(t, m) && decide() === 2));
  const lead = [...(useTheirs ? theirs : mine)];
  const other = useTheirs ? mine : theirs;
  let at = 0;
  for (const key of other) {
    const index = lead.indexOf(key);
    if (index >= 0) at = index + 1;
    else {
      const isAlone = (k?: string) =>
        k !== undefined && !base.includes(k) && !other.includes(k);
      if (!useTheirs) while (isAlone(lead[at])) at++;
      lead.splice(at++, 0, key);
    }
  }
  return lead;
}

/** An entry of the merged course. */
interface Merged extends Entry {
  /** What it holds in order, when one side was chosen for it as a whole. */
  list?: string[];
  isCopy?: boolean;
  /** What was combined in a slide. Its place is known only at the end. */
  notes?: Pick<Combined, 'change' | 'side'>[];
}
interface Node {
  entry: Merged;
  children: Node[];
}

function merge({ commits, files }: Sources, decisions: readonly Decision[]) {
  const items: ReviewItem[] = [];
  const combined: Combined[] = [];
  const result = new Map<string, Uint8Array>();
  const snapshots = [files.base, files.mine, files.theirs] as const;
  const all = paths(...snapshots);
  const pending = new Set(all);
  const taken = new Set<string>();
  for (const path of all) {
    for (let i = path.indexOf('/'); i >= 0; i = path.indexOf('/', i + 1))
      taken.add(fold(path.slice(0, i)));
    taken.add(fold(path));
  }
  const choices = new Map(decisions.map((d) => [d.id, d.choice]));
  let complete = true;

  function ask(
    kind: ReviewItem['kind'],
    where: Location,
    key: unknown,
    [base, mine, theirs]: (Version | null)[],
    more: Partial<
      Pick<ReviewItem, 'warning' | 'slides' | 'covers' | 'options'>
    > = {},
  ) {
    const id = JSON.stringify([...sides.map((s) => commits[s]), kind, key]);
    const { title, course, lesson } = where;
    const labels = { title, course, lesson };
    const options: Choice[] = more.options ?? ['mine', 'theirs'];
    items.push({ id, kind, ...labels, base, mine, theirs, ...more, options });
    const choice = choices.get(id);
    // A provisional tree lets us collect all questions. It cannot be applied.
    if (!choice || !options.includes(choice)) complete = false;
    if (choice === 'both' && options.includes(choice)) return 3;
    return choice === 'theirs' ? 2 : 1;
  }

  function freeName(name: string, extension = '') {
    for (let i = 2; ; i++) {
      const candidate = name + '-' + i + extension;
      if (taken.has(fold(candidate))) continue;
      taken.add(fold(candidate));
      return candidate;
    }
  }

  /** Combines the values of an entry. Where both sides changed one, it asks or takes the pick. */
  function joinFields(
    entries: readonly [Entry | undefined, Entry, Entry],
    key: unknown[],
    pick?: number,
  ) {
    const { where, children } = entries[1];
    const join = (
      original: Fields,
      own: Fields,
      other: Fields,
      trail: string[],
    ): Fields => {
      const joined: Fields = {};
      for (const name of new Set([
        ...Object.keys(own),
        ...Object.keys(other),
      ])) {
        const get = (f: Fields) =>
          Object.prototype.hasOwnProperty.call(f, name) ? f[name] : undefined;
        const [old, a, z] = [original, own, other].map(get);
        const names = [...trail, name];
        const label = where.title + ' / ' + names.join(' / ');
        let value = a;
        if (same(a, old)) value = z;
        else if (!same(z, old) && !same(a, z)) {
          if (children === 'blocks' && names.join() === 'buildTime')
            value = joinBuildTime(a, z);
          else if (
            children === 'blocks' &&
            names.join() === 'rc5Version' &&
            joinAppVersion(a, z)
          )
            value = joinAppVersion(a, z);
          else if (object(a) && object(z) && (old === undefined || object(old)))
            value = join(old ?? {}, a, z, names);
          else if (pick) value = pick === 2 ? z : a;
          // The name of a slide file says nothing on its own, so either one will do. A file
          // that was there before is taken first, or it would be left without its slide.
          else if (!children && names.join() === 'filepath')
            value =
              [String(a), String(z)].sort().find((p) => files.base.has(p)) ?? a;
          else {
            const versions = [old, a, z].map((v) =>
              v === undefined
                ? null
                : version(where, encode(JSON.stringify(v))),
            );
            const title = { ...where, title: label };
            value =
              ask('field', title, [...key, names], versions) === 1 ? a : z;
          }
        }
        const isOneSided = same(a, z) || same(a, old) || same(z, old);
        const isShown =
          names.join() !== 'buildTime' &&
          (trail.length > 0 || !['filepath', 'slideTitle'].includes(name));
        if (isShown && isOneSided && !same(old, value))
          combined.push({
            ...where,
            title: label,
            change: 'field',
            side: same(a, z) ? 'both' : same(a, old) ? 'theirs' : 'mine',
          });
        if (value !== undefined)
          Object.defineProperty(joined, name, { value, enumerable: true });
      }
      return joined;
    };
    const [b, m, t] = entries.map((e) => e?.fields ?? {});
    return join(b, m, t, []);
  }

  const listed = sides.map(() => new Set<string>());
  const trees: { path: string; root: Node }[] = [];

  for (const path of all.filter(manifest)) {
    if (!pending.has(path)) continue;
    const raw = snapshots.map((f) => f.get(path));
    // When nobody has the course any more, its other files are files like any other.
    if (!raw[1] && !raw[2]) continue;
    const root = '0:' + path;
    const folder = path.slice(0, path.lastIndexOf('/') + 1);
    const isRemoved = !!raw[0] && (!raw[1] || !raw[2]);
    const base = outline(files.base, path);
    const mine = outline(files.mine, path, base);
    const theirs = outline(files.theirs, path, base);
    const isReadable = base && mine && theirs;
    // Two new slides with one file name in different lessons are two slides.
    if (isReadable) {
      pairByTitle(base, mine);
      pairByTitle(base, theirs);
      const rows = [...theirs.values()];
      theirs.clear();
      for (const row of rows) {
        const twin = mine.get(row.key);
        const isApart =
          !row.children &&
          twin &&
          !base.has(row.key) &&
          twin.parent !== row.parent;
        if (isApart) row.key += '\0';
        theirs.set(row.key, row);
      }
    }
    const maps = [
      base ?? new Map(),
      mine ?? new Map(),
      theirs ?? new Map(),
    ] as const satisfies readonly Outline[];
    addEmptyValues(...maps);
    // What the other side still has elsewhere does not go with its parent. Two new slides or
    // lessons on one path are two, unless they are equal. So are two slides that share only
    // their title.
    const slidesOnlyIn = (side: number, keys: string[]): RemovedSlide[] =>
      keys.flatMap((key) => {
        const row = maps[side].get(key);
        if (!row) return [];
        const old = maps[0].get(key);
        const twin = maps[3 - side].get(key);
        const isSame = row.children
          ? old || row.where.title === twin?.where.title
          : [old, twin].some(
              (e) =>
                sameBytes(e?.bytes, row.bytes) ||
                (row.where.path === old?.where.path &&
                  row.where.title === e?.where.title),
            );
        const isKept = twin && isSame;
        const inside = row.children
          ? slidesOnlyIn(side, order(maps[side], key))
          : [];
        const isAbove = row.children === 'blocks' || row.children === 'aus';
        if (isKept || inside.length > 0 || isAbove) return inside;
        // A new folder name of the lesson alone is no edit of the slide.
        const isUntouched =
          old &&
          old.parent === row.parent &&
          sameBytes(old.bytes, row.bytes) &&
          same(
            { ...old.fields, filepath: '' },
            { ...row.fields, filepath: '' },
          );
        const change = !old ? 'added' : isUntouched ? undefined : 'edited';
        return [{ ...row.where, change }];
      });

    const groups =
      isReadable && !isRemoved ? groupLessons(maps, snapshots) : [];
    const isBlock = (key: string) => key.startsWith('1:');
    const isEmpty = (key: string) =>
      [1, 2].some((i) => maps[i].has(key) && order(maps[i], key).length === 0);
    // The last check cannot tell two blocks with one new name apart when one is empty or
    // when both hold the same lesson.
    const isNameTaken = [...maps[1].values()].some(
      (one) =>
        isBlock(one.key) &&
        [...maps[2].values()].some(
          (two) =>
            isBlock(two.key) &&
            one.key !== two.key &&
            one.where.title === two.where.title &&
            ([one, two].some(({ key }) => isEmpty(key)) ||
              order(maps[1], one.key).some(
                (key) => maps[2].get(key)?.parent === two.key,
              )),
        ),
    );
    // A disk cannot hold a file and a folder of one name. Loose files have their own question.
    const [edited, others] = [1, 2].map((i) =>
      all
        .filter((p) => p.startsWith(folder) && snapshots[i].has(p))
        .filter((p) => !sameBytes(files.base.get(p), snapshots[i].get(p)))
        .map((p) => ({ p, name: fold(p) + '/' })),
    );
    const slideFiles = new Set<string>();
    const folders = new Set<string>();
    for (const { key, where, fields, children } of maps.flatMap((m) => [
      ...m.values(),
    ])) {
      if (!children) slideFiles.add(where.path);
      if (key.startsWith('2:')) folders.add(fold(fields.dirPath + '/'));
    }
    const isInLesson = ({ p, name }: { p: string; name: string }) =>
      slideFiles.has(p) ||
      [...folders].some((f) => name.startsWith(f) && name !== f);
    const isBlocked = edited.some((a) =>
      others.some(
        (b) =>
          a.name !== b.name &&
          (a.name.startsWith(b.name) || b.name.startsWith(a.name)) &&
          (isInLesson(a) || isInLesson(b)),
      ),
    );
    // Each side removed the block that holds this lesson for the other side. An author who
    // agrees to both removals would leave the lesson without a place.
    const isGone = (key: string, i: number) =>
      base?.has(key) && !maps[i].has(key);
    const isHomeless = [...maps[1].values()].some(({ key, parent }) => {
      const elsewhere = maps[2].get(key)?.parent;
      return (
        elsewhere &&
        isBlock(parent) &&
        isGone(parent, 2) &&
        isGone(elsewhere, 1)
      );
    });
    // The question about a removed block shows nothing of the side that removed it. It cannot
    // decide a lesson that this side has.
    const isShared = groups.some((g) =>
      [1, 2].some(
        (i) =>
          [...g].some((key) => isBlock(key) && !maps[i].has(key)) &&
          [...g].some((key) => !isBlock(key) && maps[i].has(key)),
      ),
    );
    const isMixedUp =
      isBlocked ||
      isHomeless ||
      isNameTaken ||
      isShared ||
      groups.some((g) => [...g].filter(isBlock).length > 1);
    if (isRemoved || !isReadable || isMixedUp) {
      const where = maps.map((m) => m.get(root)?.where).find(Boolean) ?? {
        kind: 'course',
        path,
        title: path,
      };
      // A course further down has its own questions, but not about the slides of this one.
      const below = all
        .filter(manifest)
        .map((p) => p.slice(0, p.lastIndexOf('/') + 1));
      const named = raw.map(namesIn);
      const slidePaths = new Set(named.flat());
      const course = all.filter(
        (p) =>
          pending.has(p) &&
          (isOwnFile(p, folder, below) ||
            (p.startsWith(folder) && slidePaths.has(p))),
      );
      const [own, other] = [1, 2].map((i) =>
        course.some((p) => !sameBytes(files.base.get(p), snapshots[i].get(p))),
      );
      // A change of one side only is taken file by file.
      const isEqual = course.every((p) =>
        sameBytes(files.mine.get(p), files.theirs.get(p)),
      );
      if (!isRemoved && (!own || !other || isEqual)) continue;
      const inside = (i: number) => [
        ...named[i],
        ...course.filter((p) => snapshots[i].has(p)),
      ];
      const kept = raw[1] ? 1 : 2;
      const slides = [1, 2].flatMap((i): RemovedSlide[] => {
        if ([mine, theirs][i - 1]) return slidesOnlyIn(i, [root]);
        const [side, others] = [snapshots[i], snapshots[3 - i]];
        const only = [
          ...named[i].filter((p) => !named[3 - i].includes(p)),
          ...course.filter(
            (p) =>
              side.has(p) &&
              !sameBytes(side.get(p), others.get(p)) &&
              !(others.has(p) && files.base.has(p)),
          ),
        ];
        return [...new Set(only)].map((p) => ({
          ...{ kind: 'file', path: p, title: p },
          change:
            !files.base.has(p) && !named[0].includes(p)
              ? 'added'
              : sameBytes(files.base.get(p), side.get(p))
                ? undefined
                : 'edited',
        }));
      });
      const choice =
        own && other
          ? ask(
              'course',
              where,
              path,
              raw.map((bytes) => version(where, bytes)),
              {
                covers: { mine: inside(1), theirs: inside(2) },
                slides,
                ...(!isReadable && {
                  warning:
                    'A version of this course cannot be read, so all of its files are one choice. The chosen version may refer to missing slides.',
                }),
              },
            )
          : 3 - kept;
      if (!own || !other)
        combined.push({
          ...where,
          change: 'removed',
          side: raw[1] ? 'theirs' : 'mine',
        });
      for (const p of course) {
        pending.delete(p);
        const bytes = snapshots[choice].get(p);
        if (bytes) result.set(p, bytes);
      }
      continue;
    }

    pending.delete(path);
    maps.forEach((map, i) => {
      for (const { bytes, where } of map.values())
        if (bytes) listed[i].add(where.path);
    });
    const entries = new Map<string, Merged>();
    /** A second version of a slide or lesson, which stands after the first one. */
    const copies = new Map<string, string>();
    /** The second versions of lessons, with the title before the number and the row about it. */
    const lessonCopies = new Map<string, { title: string; row: Combined }>();
    const dropped = new Map<string, Combined>();
    const at = (key: string) =>
      maps[1].get(key) ?? maps[2].get(key) ?? maps[0].get(key);
    const decided = new Set(groups.flatMap((group) => [...group]));

    for (const group of groups) {
      const keys = [...new Set(maps.flatMap((m) => [...m.keys()]))].filter(
        (k) => group.has(k),
      );
      const lessons = keys.filter((k) => !isBlock(k));
      const block = keys.find(isBlock);
      const lead = at(block ?? lessons[0]);
      if (!lead) continue;
      const held = (side: number) => {
        const rows = lessons.flatMap((k) => maps[side].get(k) ?? []);
        const folders = rows.map((e) => String(e.fields.dirPath));
        const slides = rows.flatMap((e) =>
          order(maps[side], e.key).flatMap(
            (k) => maps[side].get(k)?.where.path ?? [],
          ),
        );
        return { rows, folders, slides };
      };
      const [own, other] = [held(1), held(2)];
      const beside = foldersBeside(maps, group, snapshots);
      const isIn = (path: string, folders: string[]) =>
        folders.some((name) => isOwnFile(path, name + '/', beside));
      const outside = (path: string) =>
        [1, 2].some(
          (i) =>
            listed[i].has(path) && ![own, other][i - 1].slides.includes(path),
        );
      const owned = all.filter(
        (p) =>
          !outside(p) &&
          (isIn(p, [...own.folders, ...other.folders]) ||
            own.slides.includes(p) ||
            other.slides.includes(p)),
      );
      const covers = {
        mine: [...own.folders, ...own.slides],
        theirs: [...other.folders, ...other.slides],
      };
      for (const p of owned) {
        if (files.mine.has(p)) covers.mine.push(p);
        if (files.theirs.has(p)) covers.theirs.push(p);
      }
      // A file outside the folders of its side has one place only, so it has no copy.
      const isStray = owned.some((p) =>
        [own, other].some(
          ({ folders }, i) =>
            snapshots[i + 1].has(p) &&
            !listed[i + 1].has(p) &&
            !isIn(p, folders) &&
            !sameBytes(files.mine.get(p), files.theirs.get(p)),
        ),
      );
      // Beside an empty lesson, the last check cannot tell which of two on one folder it is.
      const isEmptyTwin = own.rows.some((one) =>
        other.rows.some(
          (two) =>
            one.key !== two.key &&
            fold(String(one.fields.dirPath)) ===
              fold(String(two.fields.dirPath)) &&
            [order(maps[1], one.key), order(maps[2], two.key)].some(
              (list) => list.length === 0,
            ),
        ),
      );
      // A copy goes to a new folder, which has no place for two names that differ in capitals.
      const isTwinned = [1, 2].some((i) =>
        owned
          .filter((p) => snapshots[i].has(p) && !listed[i].has(p))
          .map((p) => fold(p) + '/')
          .sort()
          .some((name, at, names) => at > 0 && name.startsWith(names[at - 1])),
      );
      // One side moved a slide to this file and the other made a new one with the same text.
      const keyOf = (side: number, name: string) =>
        [...maps[side].values()]
          .find((e) => !e.children && e.where.path === name)
          ?.key.replace('\0', '');
      const isMispaired = own.slides.some(
        (p) => other.slides.includes(p) && keyOf(1, p) !== keyOf(2, p),
      );
      // The last check cannot tell the copies of two equal slides apart.
      const isDoubled = [own, other].some(({ slides }, i) => {
        const known = [...maps[i + 1].values()]
          .filter((e) => !e.children && slides.includes(e.where.path))
          .map(({ where, bytes }) =>
            JSON.stringify([
              where.title.replace(/( \(\d+\))+$/, ''),
              letters(bytes ?? new Uint8Array()).replace(quizId, '$1'),
            ]),
          );
        return new Set(known).size < known.length;
      });
      const canKeepBoth =
        !block &&
        !isDoubled &&
        !isTwinned &&
        !isMispaired &&
        own.rows.length > 0 &&
        other.rows.length > 0 &&
        !isStray &&
        !isEmptyTwin;
      // The versions of the question show both titles of the first lesson only.
      const titles = lessons
        .flatMap((k) => (k === lead.key ? [lead] : [at(k), maps[2].get(k)]))
        .flatMap((entry) => entry?.where.title ?? []);
      const slides = [1, 2].flatMap((side) => slidesOnlyIn(side, lessons));
      const choice = ask(
        block ? 'removal' : 'lesson',
        {
          kind: block ? 'block' : 'lesson',
          path,
          title: block ? lead.where.title : [...new Set(titles)].join(', '),
          course: lead.where.course,
        },
        [path, [...keys].sort()],
        maps.map((map) => versionOf(map.get(lead.key))),
        {
          covers: {
            mine: [...new Set(covers.mine)],
            theirs: [...new Set(covers.theirs)],
          },
          options: canKeepBoth
            ? ['mine', 'theirs', 'both']
            : ['mine', 'theirs'],
          slides,
        },
      );
      const side = choice === 2 ? 2 : 1;
      for (const p of owned) {
        pending.delete(p);
        const bytes = snapshots[side].get(p);
        if (bytes && !listed[side].has(p)) result.set(p, bytes);
      }
      for (const key of keys) {
        const entry = maps[side].get(key);
        if (!entry) continue;
        const list = order(maps[side], key);
        entries.set(key, { ...entry, list });
        if (entry.children !== 'slides') continue;
        for (const k of list) {
          const slide = maps[side].get(k);
          if (slide) entries.set(k, slide);
        }
      }
      if (choice !== 3) continue;
      const isUsed = (name: string) =>
        [...files.mine.keys(), ...namesIn(raw[1])].some((p) =>
          (fold(p) + '/').startsWith(fold(name) + '/'),
        );
      for (const entry of other.rows) {
        const from = String(entry.fields.dirPath);
        const to = isUsed(from) ? freeName(from) : from;
        const twin = maps[1].get(entry.key);
        const key = twin ? entry.key + '\0copy' : entry.key;
        const auName = entry.where.title + (twin ? ' (2)' : '');
        const list = order(maps[2], entry.key).flatMap((k) => {
          const slide = maps[2].get(k);
          if (!slide) return [];
          const name = slide.where.path;
          const filepath = isIn(name, [from])
            ? to + name.slice(from.length)
            : name;
          const copy = k + '\0copy';
          entries.set(copy, {
            ...slide,
            key: copy,
            parent: key,
            isCopy: true,
            fields: { ...slide.fields, filepath },
            notes: [{ change: 'copied', side: 'theirs' }],
          });
          return copy;
        });
        const fields = { ...entry.fields, auName, dirPath: to };
        const where = { ...entry.where, title: auName };
        const parent = twin?.parent ?? entry.parent;
        entries.set(key, { ...entry, key, parent, where, fields, list });
        if (twin) copies.set(entry.key, key);
        const row: Combined = { ...where, change: 'copied', side: 'theirs' };
        combined.push(row);
        lessonCopies.set(key, { title: entry.where.title, row });
        for (const [p, bytes] of files.theirs)
          if (isIn(p, [from]) && owned.includes(p) && !listed[2].has(p))
            result.set(to + p.slice(from.length), bytes);
      }
    }

    for (const key of paths(...maps)) {
      const [b, m, t] = maps.map((map) => map.get(key));
      const first = m ?? t ?? b;
      if (!first || decided.has(key)) continue;
      const { where, children } = first;
      if (!children && [m, t].some((e) => e && decided.has(e.parent))) continue;
      const old = b?.bytes ?? files.base.get(where.path);
      const versions = [
        versionOf(b) ?? version(where, children ? undefined : old),
        versionOf(m),
        versionOf(t),
      ];
      if (!m || !t) {
        const survivor = m ?? t;
        const isEdited =
          !children &&
          b &&
          survivor &&
          (!sameBytes(b.bytes, survivor.bytes) ||
            !same(b.fields, survivor.fields));
        if (isEdited) {
          const choice = ask('removal', where, [path, key], versions);
          if (choice === (m ? 1 : 2)) entries.set(key, survivor);
        } else if (!b && survivor) {
          const row = { change: 'added', side: m ? 'mine' : 'theirs' } as const;
          entries.set(key, { ...survivor, ...(!children && { notes: [row] }) });
          if (children) combined.push({ ...where, ...row });
        } else {
          const side = !survivor ? 'both' : m ? 'theirs' : 'mine';
          const row: Combined = { ...where, change: 'removed', side };
          combined.push(row);
          dropped.set(key, row);
        }
        continue;
      }
      const isDisputed = (field: string) =>
        !same(m.fields[field], t.fields[field]) &&
        !same(m.fields[field], b?.fields[field]) &&
        !same(t.fields[field], b?.fields[field]);
      const isMoved = [t.parent, b?.parent].every((p) => p !== m.parent);
      if (children) {
        const pick =
          isMoved && t.parent !== b?.parent
            ? ask('field', where, [path, key], versions)
            : undefined;
        const fields = joinFields([b, m, t], [path, key], pick);
        const home = (pick ? pick === 1 : isMoved) ? m : t;
        entries.set(key, { ...m, parent: home.parent, fields });
        continue;
      }
      const own = !sameBytes(old, m.bytes);
      const other = !sameBytes(old, t.bytes);
      const isContested = own && other && !sameBytes(m.bytes, t.bytes);
      const pick =
        isContested || isDisputed('slideTitle')
          ? ask('slide', where, [path, key], versions, {
              options: ['mine', 'theirs', 'both'],
            })
          : undefined;
      if (pick === 3) {
        const copy = key + '\0copy';
        const slideTitle = t.where.title + ' (2)';
        entries.set(key, m);
        entries.set(copy, {
          ...t,
          key: copy,
          isCopy: true,
          fields: { ...t.fields, slideTitle },
          notes: [{ change: 'copied', side: 'theirs' }],
        });
        copies.set(key, copy);
        continue;
      }
      // Two new slides have nothing in common, so the chosen one is taken with its values.
      const fields =
        pick && !b
          ? (pick === 1 ? m : t).fields
          : joinFields([b, m, t], [path, key], pick);
      const { parent } = isMoved ? m : t;
      const notes: Merged['notes'] = [];
      if (!pick && (!b || own || other))
        notes.push({
          change: b ? 'edited' : 'added',
          side: !b || own === other ? 'both' : own ? 'mine' : 'theirs',
        });
      const isElsewhere = (e: Entry) =>
        e.where.path !== fields.filepath ||
        e.where.title !== fields.slideTitle ||
        e.parent !== parent;
      if (b && !pick && isElsewhere(b))
        notes.push({
          change: b.parent === parent ? 'renamed' : 'moved',
          side: isElsewhere(m) ? 'theirs' : isElsewhere(t) ? 'mine' : 'both',
        });
      const bytes = (pick ? pick === 1 : own) ? m.bytes : t.bytes;
      entries.set(key, { ...m, parent, fields, bytes, notes });
    }

    // A kept lesson brings its block back, unless the other side has it in another one.
    const second = new Set(copies.values());
    for (const entry of [...entries.values()]) {
      if (!entry.parent || entries.has(entry.parent)) continue;
      // A copy stands beside the first one, wherever that is.
      if (second.has(entry.key)) continue;
      const elsewhere = maps
        .map((map) => map.get(entry.key)?.parent)
        .find((parent) => parent && entries.has(parent));
      const block = maps[1].get(entry.parent) ?? maps[2].get(entry.parent);
      if (elsewhere) entries.set(entry.key, { ...entry, parent: elsewhere });
      else if (block) {
        entries.set(block.key, block);
        const row = dropped.get(block.key);
        if (row) combined.splice(combined.indexOf(row), 1);
      }
    }

    // The first one can be in another block by now. Its copy goes with it, because the
    // name of the block is a part of the id.
    for (const [key, copyKey] of copies) {
      const [entry, copy] = [entries.get(key), entries.get(copyKey)];
      if (entry && copy)
        entries.set(copyKey, { ...copy, parent: entry.parent });
    }
    // The build stops when a lesson has the kept id of another one. The version of this
    // project keeps the id, and the copy gets one from a name that no other lesson has.
    // When no lesson of this project has the id, only the author knows which one keeps it.
    const lessonId = ({ parent }: Merged, fields: Fields) =>
      idInFile(String(entries.get(parent)?.fields.blockName), fields);
    // Without a line, a lesson that was moved to another block has a new id there.
    const isOfMine = (entry: Merged, id: string) => {
      const own = maps[1].get(entry.key);
      return (
        own !== undefined &&
        (Boolean(own.fields.keptId) || own.parent === entry.parent) &&
        lessonId(entry, own.fields) === id
      );
    };
    for (const [key, { title, row }] of lessonCopies) {
      const copy = entries.get(key);
      const id = copy && lessonId(copy, copy.fields);
      if (!copy || id === undefined) continue;
      const others = [...entries.values()].filter(
        (entry) => entry.children === 'slides' && entry !== copy,
      );
      const isShared = others.some(
        (entry) =>
          isOfMine(entry, id) &&
          lessonId(entry, entry.fields) === id &&
          (copy.fields.keptId || entry.fields.keptId),
      );
      if (!isShared) continue;
      const { keptId: _keptId, ...fields } = copy.fields;
      const used = new Set(
        others.map((entry) => lessonId(entry, entry.fields)),
      );
      let auName = copy.where.title;
      for (let i = 2; used.has(lessonId(copy, { auName })); i++)
        auName = `${title} (${i})`;
      row.title = auName;
      entries.set(key, {
        ...copy,
        where: { ...copy.where, title: auName },
        fields: { ...fields, auName },
      });
    }

    const build = (entry: Merged): Node => {
      if (!entry.children) return { entry, children: [] };
      const isInside = (k: string) => entries.get(k)?.parent === entry.key;
      const lists = maps.map((map) => order(map, entry.key).filter(isInside));
      const decide = () =>
        ask(
          'order',
          entry.where,
          [path, entry.key],
          lists.map((list, i) =>
            version(
              maps[i].get(entry.key)?.where ?? entry.where,
              encode(list.map((k) => maps[i].get(k)?.where.title).join('\n')),
            ),
          ),
        );
      const keys =
        entry.list?.filter(isInside) ??
        joinOrder(lists, decide, (side) =>
          combined.push({ ...entry.where, change: 'order', side }),
        );
      const children = keys
        .flatMap((k) => [entries.get(k), entries.get(copies.get(k) ?? '')])
        .flatMap((child) => (child ? [build(child)] : []));
      return { entry, children };
    };
    const course = entries.get(root);
    if (course) trees.push({ path, root: build(course) });
  }

  // Where only some versions list a file as a slide, the others can still change the file.
  const stateOf = (path: string) =>
    snapshots.map((f, i) =>
      i > 0 && listed[i].has(path) ? files.base.get(path) : f.get(path),
    );
  const loose = all.filter(
    (p) =>
      pending.has(p) && snapshots.some((f, i) => f.has(p) && !listed[i].has(p)),
  );
  // Files are one question when some disks cannot hold them side by side.
  const names = new Set(loose.map(fold));
  const groups = new Map<string, string[]>();
  for (const path of loose) {
    const steps = fold(path).split('/');
    const name = steps
      .map((_, i) => steps.slice(0, i + 1).join('/'))
      .find((step) => names.has(step));
    const group = groups.get(name ?? path) ?? [];
    groups.set(name ?? path, [...group, path]);
  }
  const untouched = new Map<string, Uint8Array>();
  for (const group of groups.values()) {
    const states = new Map(group.map((p) => [p, stateOf(p)]));
    const isChanged = (side: number) =>
      [...states.values()].some((s) => !sameBytes(s[0], s[side]));
    const [own, other] = [isChanged(1), isChanged(2)];
    const isEqual = [...states.values()].every((s) => sameBytes(s[1], s[2]));
    let side = own ? 1 : 2;
    if (own && other && !isEqual) {
      const places = sides.map((_, i) => {
        const [path, state] = [...states].find(([, s]) => s[i]) ?? [];
        if (!path) return null;
        return version({ kind: 'file', path, title: path }, state?.[i]);
      });
      const [title] = places.slice(1).flatMap((p) => p?.path ?? []);
      const inside = (i: number) => group.filter((p) => states.get(p)?.[i]);
      side = ask(
        'file',
        { kind: 'file', path: title, title },
        group.length > 1 ? group : title,
        places,
        group.length > 1
          ? { covers: { mine: inside(1), theirs: inside(2) } }
          : {},
      );
    }
    for (const [path, state] of states) {
      const [base, mine, theirs] = state;
      if (sameBytes(base, mine) && sameBytes(base, theirs)) {
        const bytes = [1, 2]
          .filter((i) => !listed[i].has(path))
          .map((i) => snapshots[i].get(path))
          .find(Boolean);
        if (bytes) untouched.set(path, bytes);
        continue;
      }
      const bytes = state[side];
      if (bytes) result.set(path, bytes);
      if (own && other && !isEqual) continue;
      combined.push({
        kind: manifest(path) ? 'course' : 'file',
        path,
        title: path,
        change: !base ? 'added' : !bytes ? 'removed' : 'edited',
        side: own && other ? 'both' : own ? 'mine' : 'theirs',
      });
    }
  }

  // Every slide gets its file now. One whose name is in use gets a free one.
  const inRenamed = new Set<string>();
  const slidesIn = ({ entry, children }: Node): Merged[] => {
    if (!entry.children) return [entry];
    if (entry.children === 'slides')
      for (const { entry: slide } of children)
        if (slide.where.lesson !== entry.fields.auName)
          inRenamed.add(slide.key);
    return children.flatMap(slidesIn);
  };
  const slides = trees.flatMap(({ root }) => slidesIn(root));
  const places = new Map<Merged, string>();
  const nameOf = (slide: Merged) => String(slide.fields.filepath);
  const holders = new Map<string, string[]>();
  const hold = (path: string) =>
    holders.set(fold(path), [...(holders.get(fold(path)) ?? []), path]);
  for (const path of result.keys()) hold(path);
  const isFree = (name: string, bytes?: Uint8Array) =>
    (holders.get(fold(name)) ?? []).every((holder) =>
      holder === name
        ? ![...places.values()].includes(name) &&
          sameBytes(result.get(name), bytes)
        : // An author who already has both names keeps them.
          [files.mine, files.theirs].some((f) => f.has(holder) && f.has(name)),
    );
  // When each side made one file a slide of another lesson, mine keeps the name, unless only
  // the lesson of mine was renamed. The last check knows a slide by its file and its lesson.
  const rank = ({ key, isCopy, fields }: Merged) => {
    if (isCopy) return 2;
    if (!key.endsWith('\0'))
      return files.mine.has(String(fields.filepath)) ? 0 : 1;
    return inRenamed.has(key.slice(0, -1)) && !inRenamed.has(key) ? -1 : 1;
  };
  for (const slide of [...slides].sort((a, b) => rank(a) - rank(b))) {
    const name = nameOf(slide);
    const end = name.match(/\.[^./]+$/)?.[0] ?? '';
    const path = isFree(name, slide.bytes)
      ? name
      : freeName(name.slice(0, name.length - end.length), end);
    places.set(slide, path);
    hold(path);
    if (slide.bytes) result.set(path, slide.bytes);
  }
  for (const [path, bytes] of untouched)
    if (!result.has(path)) result.set(path, bytes);

  const copied = slides.filter((slide) => slide.isCopy);
  if (copied.length > 0) {
    const isText = (p: string) =>
      /\.mdx?$/i.test(p) || listed.some((paths) => paths.has(p));
    const known = new Set(
      snapshots.flatMap((f) =>
        [...f].flatMap(([p, bytes]) => (isText(p) ? quizIds(bytes) : [])),
      ),
    );
    const used = new Set(
      slides.flatMap((slide) => (slide.isCopy ? [] : quizIds(slide.bytes))),
    );
    const given = new Map<string, string>();
    const renew = (id: string) => {
      const before = given.get(id);
      if (before || !used.has(id)) return before ?? id;
      for (let i = 2; ; i++) {
        const candidate = id.slice(0, -1) + '-' + i + '"';
        if (known.has(candidate)) continue;
        known.add(candidate);
        given.set(id, candidate);
        return candidate;
      }
    };
    for (const slide of copied) {
      const before = slide.bytes && letters(slide.bytes);
      const after = before?.replace(
        quizId,
        (_, start: string, id: string) => start + renew(id),
      );
      if (after === undefined || after === before) continue;
      const bytes = Uint8Array.from(after, (letter) => letter.charCodeAt(0));
      result.set(places.get(slide) ?? nameOf(slide), bytes);
      slide.notes?.push({ change: 'quizId', side: 'theirs' });
    }
  }

  const write = ({ entry, children }: Node, lesson?: string): Fields => {
    if (entry.children)
      return {
        ...entry.fields,
        [entry.children]: children.map((child) =>
          write(child, String(entry.fields.auName)),
        ),
      };
    const filepath = places.get(entry) ?? nameOf(entry);
    const title = String(entry.fields.slideTitle);
    for (const note of entry.notes ?? [])
      combined.push({ ...entry.where, path: filepath, title, lesson, ...note });
    return { ...entry.fields, filepath };
  };
  for (const { path, root } of trees) {
    const course = write(root);
    const raw = snapshots.map((f) => f.get(path));
    const preferred = sameBytes(raw[0], raw[1])
      ? [raw[2], raw[1]]
      : raw.slice(1);
    const original = preferred.find(
      (data) => data && same(YAML.parse(text(data) ?? ''), course),
    );
    result.set(path, original ?? encode(YAML.stringify(course)));
  }

  const target = new Map<string, Uint8Array | null>();
  for (const path of paths(...snapshots, result)) {
    const bytes = result.get(path);
    if (!snapshots.every((f) => sameBytes(f.get(path), bytes)))
      target.set(path, bytes ?? null);
  }
  return { items, combined, target: complete ? target : null };
}

/**
 * Merges two versions of a project. The target is there when every question has
 * an answer and the last check found no loss in the whole result. When there are
 * refusals nothing may be written, and the pull can only end.
 */
export function review(sources: Sources, decisions: readonly Decision[]) {
  const { files } = sources;
  const refusals: Refusal[] = [];
  let merged: ReturnType<typeof merge> = {
    items: [],
    combined: [],
    target: null,
  };
  try {
    merged = merge(sources, decisions);
    const { items, target } = merged;
    if (target) {
      const result = new Map(files.mine);
      for (const [path, bytes] of target)
        if (bytes) result.set(path, bytes);
        else result.delete(path);
      const answers = new Map(decisions.map((d) => [d.id, d.choice]));
      const choices = items.flatMap((item) => {
        const choice = answers.get(item.id);
        return choice ? [{ ...item, choice }] : [];
      });
      refusals.push(...checkMerge({ files, result, choices }));
    }
  } catch (error) {
    const where: Location = { kind: 'file', path: '', title: 'The project' };
    refusals.push({ ...refusal(where, 'could not be merged.'), cause: error });
  }
  return {
    ...merged,
    target: refusals.length > 0 ? null : merged.target,
    refusals,
  };
}
