import { getScenarioDirectives } from '@rapid-cmi5/cmi5-build-common';
import type * as Git from 'isomorphic-git';
import * as YAML from 'yaml';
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
} from './courseComparison';
import {
  encode,
  mergeQuestions,
  parts,
  replaceParts,
  text,
} from './slideQuestions';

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
export interface ReviewItem {
  id: string;
  kind:
    | 'slide'
    | 'question'
    | 'removal'
    | 'course'
    | 'field'
    | 'order'
    | 'file';
  title: string;
  course?: string;
  lesson?: string;
  options: Choice[];
  base: Version | null;
  mine: Version | null;
  theirs: Version | null;
  warning?: string;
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

const derived = {
  blocks: ['buildTime', 'rc5Version', 'gitBranch', 'remoteGitUrl'],
  aus: [],
  slides: [
    'ksats',
    'rangeosScenarioName',
    'rangeosScenarioUUID',
    'promptClassId',
    'teamSSOEnabled',
  ],
} satisfies Record<string, string[]>;

// The save takes the first scenario on the last slide that has one.
function lessonFields(slides: string[], original: Fields) {
  const last = (key: string) =>
    slides
      .filter((s) => s.includes(':::' + key))
      .map((s) => getScenarioDirectives(s, key)[0])
      .filter(Boolean)
      .pop();
  const scenario = last('scenario');
  const team = last('consoles');
  const ksats = new Set<unknown>();
  for (const slide of slides) {
    const json = slide.match(/```json\s*([\s\S]*?)\s*```/)?.[1];
    if (!json) continue;
    try {
      const data: unknown = JSON.parse(json);
      if (object(data) && Array.isArray(data.ksats))
        for (const value of data.ksats) ksats.add(value);
    } catch {
      // As on save, unreadable JSON contributes no lesson objectives.
      continue;
    }
  }
  return {
    rangeosScenarioName: scenario?.name,
    rangeosScenarioUUID: scenario?.uuid,
    promptClassId: scenario?.promptClass,
    teamSSOEnabled:
      team || 'teamSSOEnabled' in original
        ? !!(team?.uuid || team?.name)
        : undefined,
    ksats: ksats.size || 'ksats' in original ? [...ksats] : undefined,
  };
}

function freeName(taken: Set<string>, name: string, extension = '') {
  for (let i = 2; ; i++) {
    const candidate = name + '-' + i + extension;
    if (!taken.has(candidate)) {
      taken.add(candidate);
      return candidate;
    }
  }
}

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
      if (!useTheirs) while (at < lead.length && !base.includes(lead[at])) at++;
      lead.splice(at++, 0, key);
    }
  }
  return lead;
}

export function review(
  { commits, files }: Sources,
  decisions: readonly Decision[],
) {
  const items: ReviewItem[] = [];
  const combined: Combined[] = [];
  const target = new Map<string, Uint8Array | null>();
  const pending = new Set(paths(files.base, files.mine, files.theirs));
  const taken = new Set(pending);
  for (const path of pending) {
    if (!safe(path)) throw new Error('Invalid project path.');
    for (let i = path.indexOf('/'); i >= 0; i = path.indexOf('/', i + 1))
      taken.add(path.slice(0, i));
  }
  const movedFiles = new Map<string, string>();
  // A file at the path in the renamed lesson, and the added file that belongs there too.
  const shared = new Map<string, string>();
  const choices = new Map(decisions.map((d) => [d.id, d.choice]));
  let complete = true;

  function ask(
    kind: ReviewItem['kind'],
    where: Location,
    key: unknown,
    [base, mine, theirs]: (Version | null)[],
    warning?: string,
  ) {
    const id = JSON.stringify([...sides.map((s) => commits[s]), kind, key]);
    const options: Choice[] = ['mine', 'theirs'];
    if (kind === 'slide') options.push('both');
    const { title, course, lesson } = where;
    const labels = { title, course, lesson };
    items.push({ id, kind, ...labels, base, mine, theirs, warning, options });
    const choice = choices.get(id);
    // A provisional tree lets us collect all questions. It cannot be applied.
    if (!choice || !options.includes(choice)) complete = false;
    if (choice === 'both' && kind === 'slide') return 3;
    return choice === 'theirs' ? 2 : 1;
  }

  function freePath(path: string) {
    const ext = path.match(/\.[^./]+$/)?.[0] ?? '';
    return freeName(taken, path.slice(0, path.length - ext.length), ext);
  }

  function copySlide(mine: Entry, theirs: Entry) {
    const { title } = theirs.where;
    const sibling = mine.parent === theirs.parent ? theirs : mine;
    const copy = freePath(sibling.where.path);
    const where = { ...mine.where, path: copy, title: title + ' (2)' };
    combined.push({ ...where, change: 'copied', side: 'theirs' });
    return {
      ...theirs,
      where,
      fields: { ...theirs.fields, filepath: copy, slideTitle: where.title },
    };
  }

  for (const path of [...pending].filter(manifest)) {
    if (!pending.has(path)) continue;
    const snapshots = sides.map((s) => files[s]);
    const raw = snapshots.map((f) => f.get(path));
    const base = outline(files.base, path);
    const mine = outline(files.mine, path, base);
    const theirs = outline(files.theirs, path, base);
    if (!base || !mine || !theirs) continue;
    const maps = [base, mine, theirs];
    const root = '0:' + path;
    const where = (mine.get(root) ?? theirs.get(root) ?? base.get(root))?.where;
    if (!where) continue;
    const folder = path.slice(0, path.lastIndexOf('/') + 1);
    if (raw[0] && !raw[1] && !raw[2]) continue;
    if (raw[0] && (!raw[1] || !raw[2])) {
      const course = [...pending].filter((p) => p.startsWith(folder));
      const kept = raw[1] ? 1 : 2;
      const edited = course.some(
        (p) => !sameBytes(files.base.get(p), snapshots[kept].get(p)),
      );
      const versions = raw.map((b) => version(where, b));
      const chosen = edited ? ask('course', where, path, versions) : 3 - kept;
      const side = raw[1] ? 'theirs' : 'mine';
      if (!edited) combined.push({ ...where, change: 'removed', side });
      for (const p of course) {
        pending.delete(p);
        target.set(p, snapshots[chosen].get(p) ?? null);
      }
      continue;
    }

    // A shared destination takes precedence over a rename inferred from bytes.
    const slides = maps.map(
      (map) =>
        new Map(
          [...map.values()]
            .filter((e) => e.bytes)
            .map((e) => [e.where.path, e]),
        ),
    );
    const loose = new Set<string>();
    const replaced = new Map<string, string>();
    for (const name of paths(...slides)) {
      const [original, m, t] = slides.map((map) => map.get(name));
      if (!original && m && t && m.key !== t.key) {
        const key = '3:' + name;
        for (const e of [m, t]) {
          if (e.key !== key) replaced.set(e.key, key);
          e.key = key;
        }
      }
      if (
        !(m && t) &&
        snapshots.some((f, i) => f.has(name) && !slides[i].has(name))
      )
        loose.add(name);
      if (!pending.has(name) || (loose.has(name) && !files.base.has(name)))
        throw new Error('Conflicting slide path: ' + name);
    }
    const rekey = (map: Outline) => {
      const rows = [...map.values()];
      map.clear();
      for (const row of rows) map.set(row.key, row);
    };
    rekey(mine);
    rekey(theirs);
    const removed = new Map<string, number>();
    const entries: Outline = new Map();
    const lessonNames = new Map<string, number>();
    const copies = new Map<string, Entry>();
    const slideChoices = new Map<string, number>();
    const dropped = new Map<string, Combined>();
    pending.delete(path);
    // The answer about a shared name comes before the slide that was renamed to it.
    const late = (key: string) => Number(replaced.has(key));
    for (const key of paths(...maps).sort((a, b) => late(a) - late(b))) {
      const values = maps.map((m) => m.get(key));
      const [b, m, t] = values;
      const first = m ?? t ?? b;
      if (!first) continue;
      const { where, children } = first;
      // Both sides can list a file that was in the project without an entry.
      const old =
        !b && !children && m && m.where.path === t?.where.path
          ? files.base.get(m.where.path)
          : b?.bytes;
      const versions = () =>
        values.map((e, i) =>
          e
            ? version(e.where, e.bytes ?? encode(JSON.stringify(e.fields)))
            : version(where, i ? undefined : old),
        );
      const decide = (kind: ReviewItem['kind']) =>
        ask(kind, where, [path, key], versions());
      for (const e of values)
        if (e?.bytes && !loose.has(e.where.path)) {
          pending.delete(e.where.path);
          target.set(e.where.path, null);
        }
      // A slide that both sides still have is merged and goes to the lesson that is left.
      const parentChoice = m && t ? undefined : removed.get(first.parent);
      if (parentChoice) {
        const keep = values[parentChoice];
        if (keep) entries.set(key, keep);
        continue;
      }
      if (!m || !t) {
        const survivor = m ?? t;
        const name = replaced.get(key);
        if (name && survivor && slideChoices.get(name) === (m ? 1 : 2)) {
          entries.set(key, survivor);
          // Without the rename, the other side has this slide in its old place.
          const other = m ? theirs : mine;
          const renamed = other.get(name);
          if (renamed) renamed.key = key;
          rekey(other);
          continue;
        }
        const childrenOf = (map: Outline) =>
          order(map, key).map((k) => [
            k,
            map.get(k)?.fields,
            map.get(k)?.bytes,
          ]);
        const edited =
          b &&
          survivor &&
          (!sameBytes(b.bytes, survivor.bytes) ||
            !same(b.fields, survivor.fields) ||
            b.parent !== survivor.parent ||
            (children === 'slides' &&
              !same(childrenOf(base), childrenOf(m ? mine : theirs))));
        if (edited) {
          const index = decide('removal');
          if (children === 'slides') removed.set(key, index);
          const chosen = values[index];
          if (chosen) entries.set(key, chosen);
        } else {
          if (!b && survivor) entries.set(key, survivor);
          const side = !survivor ? 'both' : (b ? m : t) ? 'theirs' : 'mine';
          const dest = movedFiles.get(where.path) ?? where.path;
          const change = b ? 'removed' : 'added';
          const row: Combined = { ...where, path: dest, change, side };
          combined.push(row);
          if (b) dropped.set(key, row);
        }
        continue;
      }
      const changed = (field: string) =>
        m.fields[field] !== t.fields[field] &&
        m.fields[field] !== b?.fields[field] &&
        t.fields[field] !== b?.fields[field];
      const moved =
        m.parent !== t.parent &&
        m.parent !== b?.parent &&
        t.parent !== b?.parent;
      const directory =
        m.parent === t.parent ? lessonNames.get(m.parent) : undefined;
      const clash =
        moved ||
        (!children &&
          ((!directory && changed('filepath')) || changed('slideTitle'))) ||
        (children === 'slides' && (changed('dirPath') || changed('auName')));
      let bytes = m.bytes;
      let slideChoice: number | undefined;
      let editedBy: Choice | undefined;
      if (!children && m.bytes && t.bytes) {
        const own = !sameBytes(old, m.bytes);
        const other = !sameBytes(old, t.bytes);
        const conflict = own && other && !sameBytes(m.bytes, t.bytes);
        if (!clash && conflict && old) {
          bytes = mergeQuestions(
            [old, m.bytes, t.bytes],
            same,
            (q, strings) => {
              const chosen = ask(
                'question',
                { ...where, title: q.prompt },
                [path, key, q.id],
                strings.map((s, i) =>
                  version(values[i]?.where ?? where, encode(s)),
                ),
              );
              return strings[chosen];
            },
            (side) => {
              editedBy = side;
            },
          );
        } else if (clash || conflict) bytes = undefined;
        else {
          bytes = own ? m.bytes : t.bytes;
          if (!b || own || other)
            editedBy = !b || own === other ? 'both' : own ? 'mine' : 'theirs';
        }
        if (!bytes) {
          const choice = decide('slide');
          slideChoices.set(key, choice);
          if (choice === 3) {
            const kept = entries.has(m.parent)
              ? m
              : {
                  ...m,
                  parent: t.parent,
                  where: { ...t.where, title: m.where.title },
                  fields: { ...m.fields, filepath: t.fields.filepath },
                };
            entries.set(key, kept);
            copies.set(key, copySlide(kept, t));
            continue;
          }
          slideChoice = choice;
          bytes = choice === 2 ? t.bytes : m.bytes;
        }
      }
      const lessonChoice = clash && children ? decide('field') : undefined;
      if (lessonChoice) lessonNames.set(key, lessonChoice);
      const selected = slideChoice ?? lessonChoice;
      const usual = selected
        ? selected === 1
          ? m
          : t
        : m.parent === b?.parent
          ? t
          : m;
      const fits = children || entries.has(usual.parent);
      const home = fits ? usual : usual === m ? t : m;
      const { parent } = home;
      const fields = (
        original: Fields,
        own: Fields,
        other: Fields,
        trail: string[] = [],
      ): Fields => {
        const result: Fields = {};
        for (const name of new Set([
          ...Object.keys(own),
          ...Object.keys(other),
        ])) {
          const get = (f: Fields) =>
            Object.prototype.hasOwnProperty.call(f, name) ? f[name] : undefined;
          const [old, a, z] = [original, own, other].map(get);
          const names = [...trail, name];
          let value = a;
          const automatic =
            children &&
            !trail.length &&
            derived[children].some((k) => k === name);
          if (!trail.length && name === 'filepath' && directory)
            value = directory === 1 ? a : z;
          else if (
            !trail.length &&
            slideChoice &&
            ['filepath', 'slideTitle'].includes(name)
          )
            value = slideChoice === 1 ? a : z;
          else if (
            lessonChoice &&
            !trail.length &&
            ['dirPath', 'auName'].includes(name)
          )
            value = lessonChoice === 1 ? a : z;
          else if (same(a, old)) value = z;
          else if (!same(z, old) && !same(a, z) && !automatic) {
            if (object(a) && object(z) && (old === undefined || object(old)))
              value = fields(old ?? {}, a, z, names);
            else {
              const versions = [old, a, z].map((v) =>
                v === undefined
                  ? null
                  : version(where, encode(JSON.stringify(v))),
              );
              const chosen = ask(
                'field',
                { ...where, title: where.title + ' / ' + names.join(' / ') },
                [path, key, names],
                versions,
              );
              value = chosen === 1 ? a : z;
            }
          }
          if (
            !automatic &&
            !same(old, value) &&
            (same(a, z) || same(a, old) || same(z, old)) &&
            (trail.length || !['filepath', 'slideTitle'].includes(name))
          )
            combined.push({
              ...where,
              title: where.title + ' / ' + names.join(' / '),
              change: 'field',
              side: same(a, z) ? 'both' : same(a, old) ? 'theirs' : 'mine',
            });
          if (value !== undefined)
            Object.defineProperty(result, name, { value, enumerable: true });
        }
        return result;
      };
      const merged = { ...fields(b?.fields ?? {}, m.fields, t.fields) };
      if (!fits) merged.filepath = home.fields.filepath;
      const from = b?.fields.dirPath;
      const to = merged.dirPath;
      if (
        children === 'slides' &&
        typeof from === 'string' &&
        typeof to === 'string' &&
        from !== to
      ) {
        if (!safe(from) || !from.startsWith(folder))
          throw new Error('Invalid lesson path.');
        for (const name of paths(...snapshots)) {
          if (files.base.has(name) || !name.startsWith(from + '/')) continue;
          let dest = to + name.slice(from.length);
          if (!safe(dest) || !dest.startsWith(folder))
            throw new Error('Invalid lesson path.');
          const rows = slides.flatMap((map) => map.get(name) ?? []);
          const sameSlide = (row: Entry) =>
            slides.some((map) => map.get(dest)?.key === row.key);
          if (taken.has(dest) && !rows.some(sameSlide)) {
            if (rows.length) dest = freePath(dest);
            else {
              const [own, other] = [files.mine, files.theirs].map((f) => [
                f.get(name) ?? f.get(dest),
                f.get(dest),
              ]);
              // One answer covers two texts. Otherwise each file keeps its place.
              const covered =
                pending.has(dest) &&
                !slides.some((map) => map.has(dest)) &&
                own[0] &&
                other[0] &&
                [own[1], other[1]].every(
                  (data) =>
                    !data ||
                    sameBytes(data, own[0]) ||
                    sameBytes(data, other[0]),
                );
              if (covered) shared.set(dest, name);
              continue;
            }
          }
          for (const row of rows)
            row.fields = { ...row.fields, filepath: dest };
          movedFiles.set(name, dest);
          taken.add(dest);
        }
      }
      const location = { ...where };
      if (!children) {
        location.path = String(merged.filepath);
        location.title = String(merged.slideTitle);
        const lesson = entries.get(parent)?.fields.auName;
        location.lesson =
          typeof lesson === 'string' ? lesson : home.where.lesson;
        const change = b ? 'edited' : 'added';
        if (editedBy) combined.push({ ...location, change, side: editedBy });
        const movedFrom = (e: Entry) =>
          e.where.path !== location.path ||
          e.where.title !== location.title ||
          e.parent !== parent;
        if (b && !slideChoice && movedFrom(b)) {
          const change = b.parent === parent ? 'renamed' : 'moved';
          const side = movedFrom(m) ? 'theirs' : movedFrom(t) ? 'mine' : 'both';
          combined.push({ ...location, change, side });
        }
      }
      const entry = { ...m, where: location, parent, fields: merged, bytes };
      entries.set(key, entry);
    }

    for (const { parent } of entries.values()) {
      if (!parent || entries.has(parent)) continue;
      const retained = mine.get(parent) ?? theirs.get(parent);
      if (!retained) continue;
      entries.set(parent, retained);
      const row = dropped.get(parent);
      if (row) combined.splice(combined.indexOf(row), 1);
    }
    const build = (entry: Entry): Fields => {
      if (!entry.children) {
        const name = entry.where.path;
        const dest = movedFiles.get(name) ?? name;
        if (target.get(dest)) throw new Error('Two slides would use ' + dest);
        target.set(dest, entry.bytes ?? null);
        return { ...entry.fields, filepath: dest };
      }
      const lists = maps.map((map) =>
        order(map, entry.key).filter(
          (k) => entries.get(k)?.parent === entry.key,
        ),
      );
      const versions = lists.map((list, i) => {
        const titles = list.map((k) => maps[i].get(k)?.where.title);
        return version(
          maps[i].get(entry.key)?.where ?? entry.where,
          encode(titles.join('\n')),
        );
      });
      const decide = () =>
        ask('order', entry.where, [path, entry.key], versions);
      const keys = joinOrder(lists, decide, (side) =>
        combined.push({ ...entry.where, change: 'order', side }),
      );
      const list = keys.flatMap((k) => {
        const child = entries.get(k);
        const copy = copies.get(k);
        return child ? [build(child), ...(copy ? [build(copy)] : [])] : [];
      });
      const result: Fields = { ...entry.fields, [entry.children]: list };
      if (entry.children === 'slides') {
        const names = list.map((item) => String(item.filepath));
        type Row = [string | undefined, Uint8Array | undefined];
        const rowsOf = (map: Outline) =>
          order(map, entry.key).map((k): Row => [k, map.get(k)?.bytes]);
        const equal = (a: Row[], b: Row[]) =>
          a.length === b.length &&
          a.every(([k, data], i) => k === b[i][0] && sameBytes(data, b[i][1]));
        const final = names.map(
          (n, i): Row => [keys[i], target.get(n) ?? undefined],
        );
        const matches = (map: Outline) => equal(rowsOf(map), final);
        if (maps.every(matches)) return result;
        const fieldsOf = (map: Outline) =>
          derived.slides.map((name) => map.get(entry.key)?.fields[name]);
        const alike = (a: Outline, b: Outline) =>
          equal(rowsOf(a), rowsOf(b)) && same(fieldsOf(a), fieldsOf(b));
        // The slides of one side alone say nothing against the fields it saved.
        const pairs = [
          [mine, theirs],
          [theirs, mine],
        ];
        if (
          pairs.some(
            ([a, b]) =>
              matches(a) &&
              (!b.has(entry.key) || alike(b, base) || alike(b, a)),
          )
        )
          return result;
        const content = names.map(
          (name) => text(target.get(name) ?? encode('')) ?? '',
        );
        const summary = lessonFields(content, result);
        const side = matches(mine)
          ? 'mine'
          : matches(theirs)
            ? 'theirs'
            : 'both';
        for (const [name, value] of Object.entries(summary)) {
          if (
            !same(result[name], value) ||
            !same(base.get(entry.key)?.fields[name], value)
          )
            combined.push({
              ...entry.where,
              title: entry.where.title + ' / ' + name,
              change: 'field',
              side,
            });
          if (value === undefined) delete result[name];
          else result[name] = value;
        }
      }
      return result;
    };
    const course = entries.get(root);
    if (!course) throw new Error('Missing course.');
    const merged = build(course);
    const preferred = sameBytes(raw[0], raw[1])
      ? [raw[2], raw[1]]
      : raw.slice(1);
    const original = preferred.find(
      (data) => data && same(YAML.parse(text(data) ?? ''), merged),
    );
    target.set(path, original ?? encode(YAML.stringify(merged)));
  }

  for (const name of shared.values()) {
    pending.delete(name);
    target.set(name, null);
  }
  for (const path of pending) {
    const added = shared.get(path);
    const places = sides.map((s) =>
      added && files[s].has(added) ? added : path,
    );
    const data = sides.map((s, i) => files[s].get(places[i]));
    const [base, mine, theirs] = data;
    const own = !sameBytes(base, mine);
    const other = !sameBytes(base, theirs);
    if (!own && !other) continue;
    const kind = manifest(path) ? 'course' : 'file';
    const dest = movedFiles.get(path) ?? path;
    const where: Location = { kind, path: dest, title: dest };
    let result = own ? mine : theirs;
    if ((added || (own && other)) && !sameBytes(mine, theirs)) {
      const choice = ask(
        'file',
        where,
        path,
        data.map((b, i) => version({ ...where, path: places[i] }, b)),
        manifest(path)
          ? 'Choose the whole course file. It may refer to missing slides or leave new slides out.'
          : undefined,
      );
      result = data[choice];
    } else
      combined.push({
        ...where,
        change: !base ? 'added' : !result ? 'removed' : 'edited',
        side: own && other ? 'both' : own ? 'mine' : 'theirs',
      });
    if (dest !== path) target.set(path, null);
    target.set(dest, result ?? null);
  }
  const copies = combined.filter((row) => row.change === 'copied');
  if (copies.length) {
    const ids = new Set<string>();
    const reserved = new Set<string>();
    const copied = new Set(copies.map((c) => c.path));
    for (const path of paths(files.mine, target)) {
      if (!/\.mdx?$/i.test(path)) continue;
      const data = target.has(path) ? target.get(path) : files.mine.get(path);
      if (!data) continue;
      for (const q of parts(data)?.quizzes ?? []) {
        reserved.add(q.id);
        if (!copied.has(path)) ids.add(q.id);
      }
    }
    for (const where of copies) {
      const bytes = target.get(where.path);
      const parsed = bytes && parts(bytes);
      if (!parsed) continue;
      const shared = parsed.quizzes.filter((q) => ids.has(q.id));
      for (const q of parsed.quizzes) ids.add(q.id);
      if (!shared.length) continue;
      const values = shared.map((q) =>
        JSON.stringify(freeName(reserved, q.id)),
      );
      target.set(
        where.path,
        encode(replaceParts(parsed.source, shared, values)),
      );
      combined.push({ ...where, change: 'quizId' });
    }
  }
  for (const [path, value] of target)
    if (
      sides.every((side) =>
        sameBytes(files[side].get(path), value ?? undefined),
      )
    )
      target.delete(path);
  return { items, combined, target: complete ? target : null };
}
