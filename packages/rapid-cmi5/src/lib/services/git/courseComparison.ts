import * as YAML from 'yaml';
import { idInFile } from '../course/lessonIds';
import { parts, text } from './slideQuestions';

export type Snapshot = ReadonlyMap<string, Uint8Array>;
export type Fields = Record<string, unknown>;
export interface Location {
  kind: 'course' | 'block' | 'lesson' | 'slide' | 'file';
  path: string;
  title: string;
  course?: string;
  lesson?: string;
}
export interface SlideChange {
  kind: 'slide' | 'file';
  changes: ('added' | 'edited' | 'removed' | 'renamed' | 'moved' | 'order')[];
  before: Location | null;
  after: Location | null;
}

export interface Entry {
  key: string;
  parent: string;
  where: Location;
  fields: Fields;
  children?: 'blocks' | 'aus' | 'slides';
  bytes?: Uint8Array;
}
export type Outline = Map<string, Entry>;

export const sameBytes = (a?: Uint8Array, b?: Uint8Array) =>
  a === b ||
  (a !== undefined && a.length === b?.length && a.every((v, i) => v === b[i]));
export function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((value, i) => same(value, b[i]));
  return (
    object(a) &&
    object(b) &&
    Object.keys(a).length === Object.keys(b).length &&
    Object.keys(a).every(
      (k) => Object.prototype.hasOwnProperty.call(b, k) && same(a[k], b[k]),
    )
  );
}
export const manifest = (path: string) => /(^|\/)RC5\.yaml$/.test(path);
export const paths = (...maps: ReadonlyMap<string, unknown>[]) =>
  [...new Set(maps.flatMap((m) => [...m.keys()]))].sort();
export const safe = (path: string) =>
  !/[\\:\0]/.test(path) &&
  path.split('/').every((p) => p && !/^(\.|\.\.|\.git|\.rapid-git)$/i.test(p));
export const object = (value: unknown): value is Fields =>
  !!value && typeof value === 'object' && !Array.isArray(value);
/** A date, a set or a map from YAML has no keys to compare, so two of them look equal. */
const isPlain = (value: unknown): boolean =>
  Array.isArray(value)
    ? value.every(isPlain)
    : !object(value) ||
      (Object.prototype.toString.call(value) === '[object Object]' &&
        Object.values(value).every(isPlain));

// Only paths backed by actual project files can become slide destinations.
export function outline(
  files: Snapshot,
  path: string,
  base?: Outline,
  purpose?: 'changes',
) {
  const bytes = files.get(path);
  const result: Outline = new Map();
  if (!bytes) return result;
  const folder = path.slice(0, path.lastIndexOf('/') + 1);
  try {
    const root: unknown = YAML.parse(text(bytes) ?? '');
    if (!object(root) || !isPlain(root)) return;
    const course =
      typeof root.courseTitle === 'string' ? root.courseTitle : path;
    const add = (
      value: unknown,
      depth: number,
      parent: string,
      lesson?: string,
    ): void => {
      if (!object(value)) throw new Error('Missing entry.');
      const title =
        depth === 0
          ? course
          : value[['', 'blockName', 'auName', 'slideTitle'][depth]];
      const name =
        depth === 0
          ? path
          : value[['', 'blockName', 'dirPath', 'filepath'][depth]];
      if (typeof name !== 'string' || typeof title !== 'string')
        throw new Error('Missing name.');
      const key = depth + ':' + name;
      if (result.has(key)) throw new Error('Duplicate entry.');
      const children = (['blocks', 'aus', 'slides', undefined] as const)[depth];
      const fields = { ...value };
      const where: Location = {
        kind: (['course', 'block', 'lesson', 'slide'] as const)[depth],
        path: depth === 3 ? name : path,
        title,
        course,
        lesson: depth === 2 ? title : lesson,
      };
      const entry: Entry = { key, parent, where, fields, children };
      result.set(key, entry);
      if (children) {
        const list = fields[children];
        delete fields[children];
        if (!Array.isArray(list)) throw new Error('Invalid list.');
        for (const item of list) add(item, depth + 1, key, where.lesson);
      } else {
        entry.bytes = files.get(name);
        if (
          !name.startsWith(folder) ||
          !safe(name) ||
          manifest(name) ||
          !entry.bytes
        )
          throw new Error('Invalid slide.');
      }
    };
    add(root, 0, '');
  } catch {
    return;
  }
  if (base) align(base, result, purpose);
  return result;
}

/** The empty values that the app adds to lessons and slides when it opens or saves a course. */
const added = [
  ['2:', 'ksats', () => []],
  ['2:', 'teamSSOEnabled', () => false],
  ['3:', 'content', () => ''],
] as const;

/**
 * Gives such a value to the versions without it when another one has it. A side that only
 * saved an older course has then changed nothing, and the merged course keeps the value.
 */
export function addEmptyValues(...[base, mine, theirs]: Outline[]) {
  for (const key of paths(mine, theirs))
    for (const [level, name, empty] of added) {
      if (!key.startsWith(level)) continue;
      const fieldsOf = (...maps: Outline[]) =>
        maps.flatMap((map): Fields[] => {
          const entry = map.get(key);
          return entry ? [entry.fields] : [];
        });
      const all = fieldsOf(base, mine, theirs);
      const isUsed =
        fieldsOf(mine, theirs).some((fields) => name in fields) &&
        all.some((fields) => same(fields[name], empty()));
      for (const fields of all)
        if (isUsed && !(name in fields)) fields[name] = empty();
    }
}

// Each pass considers only entries left unpaired by the stronger tests.
function align(base: Outline, current: Outline, purpose?: 'changes') {
  const match = (
    children: Entry['children'],
    fits: (a: Entry, b: Entry) => boolean,
  ) => {
    const before = [...base.values()].filter(
      (e) => e.children === children && !current.has(e.key),
    );
    const after = [...current.values()].filter(
      (e) => e.children === children && !base.has(e.key),
    );
    for (const a of before) {
      const found = after.filter((b) => fits(a, b));
      if (
        found.length !== 1 ||
        before.filter((other) => fits(other, found[0])).length !== 1
      )
        continue;
      const b = found[0];
      for (const child of current.values())
        if (child.parent === b.key) child.parent = a.key;
      b.key = a.key;
    }
    const entries = [...current.values()];
    current.clear();
    for (const entry of entries) current.set(entry.key, entry);
  };
  if (purpose === 'changes') {
    // A new lesson can have the same starter text as the renamed lesson.
    const lessonIds = (outline: Outline) => {
      const ids = new Map<string, Entry | undefined>();
      for (const entry of outline.values()) {
        if (entry.children !== 'slides') continue;
        const block = outline.get(entry.parent);
        if (!block) continue;
        const id = idInFile(block.where.title, entry.fields);
        if (id) ids.set(id, ids.has(id) ? undefined : entry);
      }
      return ids;
    };
    const before = lessonIds(base);
    const after = lessonIds(current);
    const keys = new Map<string, string>();
    for (const [id, a] of before) {
      const b = after.get(id);
      if (!a || !b || a.key === b.key || !(a.fields.keptId || b.fields.keptId))
        continue;
      keys.set(b.key, a.key);
      const folder = String(b.fields.dirPath) + '/';
      for (const slide of current.values()) {
        if (slide.parent !== b.key || !slide.where.path.startsWith(folder))
          continue;
        const file = slide.where.path.slice(folder.length);
        // The course folder may already have changed in the comparison keys.
        const old = base.get('3:' + a.key.slice(2) + '/' + file);
        if (old?.parent === a.key) keys.set(slide.key, old.key);
      }
    }
    if (keys.size) {
      // An added lesson and its slides may already occupy the old folder.
      // Give them separate keys before pairing the remaining entries by path.
      const claimed = new Set(keys.values());
      const keyFor = (key: string) =>
        keys.get(key) ?? (claimed.has(key) ? 'added:' + key : key);
      const entries = [...current.values()];
      current.clear();
      for (const entry of entries) {
        entry.key = keyFor(entry.key);
        entry.parent = keyFor(entry.parent);
        current.set(entry.key, entry);
      }
    }
  }
  match(undefined, (a, b) => sameBytes(a.bytes, b.bytes));
  const cache = new Map<Entry, string[]>();
  function ids(e: Entry) {
    const held = cache.get(e);
    if (held) return held;
    const parsed = e.bytes && parts(e.bytes);
    const values = parsed?.unique ? parsed.quizzes.map((q) => q.id) : [];
    cache.set(e, values);
    return values;
  }
  match(undefined, (a, b) => ids(a).some((id) => ids(b).includes(id)));
  for (const kind of ['slides', 'aus'] as const)
    match(kind, (a, b) =>
      [...base.values()].some(
        (e) => e.parent === a.key && current.get(e.key)?.parent === b.key,
      ),
    );
}

export const order = (map: Outline, parent: string) =>
  [...map.values()].filter((e) => e.parent === parent).map((e) => e.key);

export function changes(before: Snapshot, current: Snapshot) {
  const rows: SlideChange[] = [];
  const remaining = new Set(paths(before, current));
  for (const path of [...remaining].filter(manifest)) {
    const left = outline(before, path);
    const right = outline(current, path, left);
    if (!left || !right) continue;
    for (const key of paths(left, right)) {
      const a = left.get(key);
      const b = right.get(key);
      if (a?.children || b?.children) continue;
      const kinds: SlideChange['changes'] = [];
      if (a) remaining.delete(a.where.path);
      if (b) remaining.delete(b.where.path);
      if (!a || !b) kinds.push(a ? 'removed' : 'added');
      else {
        if (!sameBytes(a.bytes, b.bytes)) kinds.push('edited');
        if (
          a.where.title !== b.where.title ||
          a.where.path.split('/').pop() !== b.where.path.split('/').pop()
        )
          kinds.push('renamed');
        if (
          a.parent !== b.parent ||
          a.where.lesson !== b.where.lesson ||
          (a.where.path !== b.where.path && !kinds.includes('renamed'))
        )
          kinds.push('moved');
        if (a.parent === b.parent) {
          const common = (k: string) =>
            left.get(k)?.parent === a.parent &&
            right.get(k)?.parent === a.parent;
          const index = (map: Outline) =>
            order(map, a.parent).filter(common).indexOf(key);
          if (index(left) !== index(right)) kinds.push('order');
        }
      }
      if (kinds.length)
        rows.push({
          kind: 'slide',
          changes: kinds,
          before: a?.where ?? null,
          after: b?.where ?? null,
        });
    }
  }
  for (const path of remaining) {
    const a = before.get(path);
    const b = current.get(path);
    const where: Location = { kind: 'file', path, title: path };
    if (!sameBytes(a, b))
      rows.push({
        kind: 'file',
        changes: [!a ? 'added' : !b ? 'removed' : 'edited'],
        before: a ? where : null,
        after: b ? where : null,
      });
  }
  return rows;
}
