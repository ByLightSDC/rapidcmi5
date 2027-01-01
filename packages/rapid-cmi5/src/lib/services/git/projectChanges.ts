import { getScenarioDirectives } from '@rapid-cmi5/cmi5-build-common';
import * as YAML from 'yaml';
import { idInFile } from '../course/lessonIds';
import type { Reviewed } from './commitRules';
import {
  type Entry,
  type Fields,
  manifest,
  object,
  order,
  type Outline,
  outline,
  paths,
  safe,
  same,
  sameBytes,
  type Snapshot,
} from './courseComparison';
import { text } from './slideQuestions';

export type ChangeKind =
  | 'added'
  | 'edited'
  | 'removed'
  | 'renamed'
  | 'moved'
  | 'order';

export interface SlideText {
  path: string;
  text: string;
}

export interface ChangeRow {
  id: string;
  kind: 'course' | 'block' | 'lesson' | 'slide' | 'file';
  changes: ChangeKind[];
  /** The name the author gave it, or the path of a file. */
  title: string;
  /** The earlier name, only when the name changed. */
  oldTitle?: string;
  /** The lesson or block it came from, only when it moved. */
  from?: string;
  /** The changed settings, in the words of the editor. */
  settings?: string[];
  /** Values for displaying changed settings without reading the course again. */
  settingChanges?: {
    name: string;
    label: string;
    before: unknown;
    after: unknown;
  }[];
  path: string;
  before: SlideText | null;
  after: SlideText | null;
}

export interface LessonChanges {
  title: string;
  path: string;
  rows: ChangeRow[];
}

export interface CourseChanges {
  /** A group name distinguishes changes even when the other group has no edits. */
  multipleGroups?: boolean;
  title: string;
  /** The folder of the course. */
  path: string;
  rows: ChangeRow[];
  lessons: LessonChanges[];
}

export interface ProjectChanges {
  /** The commit the rows compare with, or null when there is none yet. */
  commit: string | null;
  /** Every file behind the rows, so that a commit can hold just these. */
  reviewed: Reviewed;
  courses: CourseChanges[];
  files: ChangeRow[];
  /** Why the files of a course are listed as files. */
  problems: string[];
  /** Whether the app changed course data that no row shows. */
  hasAppData: boolean;
}

const settingNames: Fields = {
  courseId: 'Course ID',
  courseDescription: 'Description',
  blockDescription: 'Description',
  description: 'Description',
  author: 'Author',
  courseTheme: 'Theme',
  rc5Version: 'App version',
  gitBranch: 'Branch',
  remoteGitUrl: 'Remote Repository URL',
  dirPath: 'Folder',
  moveOn: 'Move On Criteria',
  moveOnCriteria: 'Move On Criteria',
  keptId: 'Lesson ID',
  slideDwellSeconds: 'Slide dwell time (seconds)',
  ksats: 'KSATs',
  rangeosScenarioName: 'Scenario Name',
  rangeosScenarioUUID: 'Scenario UUID',
  promptClassId: 'Class Id',
  teamSSOEnabled: 'Team sign-in',
};

const settingName = (key: string) => {
  const name = Object.prototype.hasOwnProperty.call(settingNames, key)
    ? settingNames[key]
    : undefined;
  return typeof name === 'string' ? name : `Another setting (${key})`;
};

/** Lists the settings of a course, block or lesson that have a value, one in a line. */
export function settingLines(text: string): string {
  let fields: unknown;
  try {
    fields = JSON.parse(text);
  } catch {
    // A course file with faults is shown as it is.
    return text;
  }
  if (typeof fields !== 'object' || !fields || Array.isArray(fields))
    return typeof fields === 'string' ? fields : text;
  return Object.entries(fields)
    .map(([key, value]: [string, unknown]) => [
      ['courseTitle', 'blockName', 'auName'].includes(key)
        ? 'Title'
        : settingName(key),
      typeof value === 'string' ? value : JSON.stringify(value),
    ])
    .filter(([, value]) => value && !['[]', '{}', 'null'].includes(value))
    .map((line) => line.join(': '))
    .join('\n');
}

const folderOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1);
const fileName = (path: string) => path.slice(path.lastIndexOf('/') + 1);
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

function parse(bytes: Uint8Array): Fields | undefined {
  try {
    const value: unknown = YAML.parse(text(bytes) ?? '');
    return object(value) ? value : undefined;
  } catch {
    // A course file that cannot be read is reported by the caller.
    return undefined;
  }
}

/** The slides a course file names, or undefined when it cannot be read. */
export function listedSlides(bytes: Uint8Array): string[] | undefined {
  const course = parse(bytes);
  if (!course) return;
  const children = (values: unknown[], key: string) =>
    values.filter(object).flatMap((value) => list(value[key]));
  const slides = children(
    children(list(course.blocks), 'aus'),
    'slides',
  ).filter(object);
  return slides
    .map((slide) => slide.filepath)
    .filter((path): path is string => typeof path === 'string' && safe(path));
}

/** The lesson settings that every save copies from the slides of the lesson. */
function copiedFromSlides(slides: string[]): Fields {
  const last = (name: 'scenario' | 'consoles') =>
    slides
      .filter((slide) => slide.includes(':::' + name))
      .map((slide) => getScenarioDirectives(slide, name)[0])
      .filter(Boolean)
      .pop();
  const scenario = last('scenario');
  const team = last('consoles');
  const ksats = new Set<unknown>();
  for (const slide of slides) {
    try {
      const json = slide.match(/```json\s*([\s\S]*?)\s*```/)?.[1];
      const data: unknown = json && JSON.parse(json);
      if (object(data)) list(data.ksats).forEach((value) => ksats.add(value));
    } catch {
      // The save also skips JSON that it cannot read.
      continue;
    }
  }
  return {
    rangeosScenarioName: scenario?.name,
    rangeosScenarioUUID: scenario?.uuid,
    promptClassId: scenario?.promptClass,
    teamSSOEnabled: !!(team?.uuid || team?.name),
    ksats: [...ksats],
  };
}

/** Whether a save writes a time in this form, for a date that exists. */
function isSaveTime(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const date = new Date(value);
  return !Number.isNaN(date.getTime()) && date.toISOString() === value;
}

/**
 * Whether a save writes exactly this value, so the author did not have to. A
 * value that only means the same is shown.
 */
function isWrittenByApp(
  old: Entry,
  entry: Entry,
  key: string,
  course: Outline,
): boolean {
  const value = entry.fields[key];
  const { kind } = entry.where;
  if (kind === 'course') return key === 'buildTime' && isSaveTime(value);
  // A save empties the text of a slide, but earlier text there is a loss.
  if (kind === 'slide')
    return key === 'content' && value === '' && old.fields[key] === undefined;
  if (kind !== 'lesson') return false;
  const copied = copiedFromSlides(
    order(course, entry.key).map((slide) =>
      new TextDecoder().decode(course.get(slide)?.bytes),
    ),
  );
  return (
    Object.prototype.hasOwnProperty.call(copied, key) &&
    same(value, copied[key])
  );
}

/** The keys that a row already shows as a name or a place. */
const namingKeys: Record<string, string[]> = {
  course: ['courseTitle'],
  block: ['blockName'],
  lesson: ['auName'],
  slide: ['slideTitle', 'filepath'],
};

/** Names the field or the list entry that a part of a course file belongs to. */
function placeOf(steps: readonly unknown[]): string[] {
  return steps.flatMap((step, i) => {
    if (YAML.isPair(step)) return String(step.key);
    const parent = steps[i - 1];
    if (!YAML.isSeq(parent)) return [];
    const name =
      YAML.isMap(step) &&
      (step.get('filepath') ?? step.get('dirPath') ?? step.get('blockName'));
    return String(name || parent.items.indexOf(step));
  });
}

/** The comments of a course file with their places, which its values do not hold. */
function comments(bytes?: Uint8Array): string[][] {
  const source = (bytes && text(bytes)) ?? '';
  const tokens = [...new YAML.Lexer().lex(source)];
  // The lexer puts this mark before a value, which can also start with a hash.
  const found = tokens
    .filter((token, i) => token.startsWith('#') && tokens[i - 1] !== '\u001f')
    .map((token) => [token]);
  if (!found.length) return found;
  const add = (place: string[], node: Partial<YAML.Node>) => {
    if (node.commentBefore) found.push([...place, 'above', node.commentBefore]);
    if (node.comment) found.push([...place, 'beside', node.comment]);
  };
  const document = YAML.parseDocument(source);
  add([], { commentBefore: document.commentBefore, comment: document.comment });
  YAML.visit(document, {
    Node: (_key, node, path) => add(placeOf([...path, node]), node),
  });
  return found;
}

/** The entries that explain a new order with the fewest moves. */
function reordered(before: Outline, current: Outline): Set<string> {
  const moved = new Set<string>();
  for (const { key: parent, children } of current.values()) {
    if (!children) continue;
    const old = order(before, parent);
    const kept = order(current, parent).filter((key) => old.includes(key));
    const places = kept.map((key) => old.indexOf(key));
    // The longest run that still goes up stayed where it was.
    const runs: number[][] = [];
    places.forEach((place, i) => {
      const longest = runs
        .filter((run) => places[run[run.length - 1]] < place)
        .reduce<number[]>((a, b) => (b.length > a.length ? b : a), []);
      runs.push([...longest, i]);
    });
    const stayed = runs.reduce((a, b) => (b.length > a.length ? b : a), []);
    kept.forEach((key, i) => {
      if (!stayed.includes(i)) moved.add(key);
    });
  }
  return moved;
}

/** Gives a course the keys it has in another folder. Its paths stay. */
function inFolder(course: Outline, from: string, to: string): Outline {
  const rename = (key: string) =>
    key.slice(2).startsWith(from) && !key.startsWith('1:')
      ? key.slice(0, 2) + to + key.slice(2 + from.length)
      : key;
  return new Map(
    [...course.values()].map((entry) => {
      const key = rename(entry.key);
      return [key, { ...entry, key, parent: rename(entry.parent) }];
    }),
  );
}

/** Finds courses that only have a new folder, by the ID the author gave them. */
function movedCourses(before: Snapshot, current: Snapshot) {
  const moved = new Map<string, string>();
  const withId = (files: Snapshot) =>
    [...files]
      .filter(([path]) => manifest(path))
      .map(([path, bytes]) => ({ path, id: parse(bytes)?.courseId }))
      .filter(({ id }) => typeof id === 'string' && id);
  const old = withId(before);
  const now = withId(current);
  for (const { path, id } of now) {
    // A copy that stayed where it was also makes the ID ambiguous.
    const [match, ...others] = old.filter((course) => course.id === id);
    if (
      match &&
      !others.length &&
      now.filter((course) => course.id === id).length === 1 &&
      !before.has(path) &&
      !current.has(match.path)
    )
      moved.set(path, match.path);
  }
  return moved;
}

function whyBroken(files: Snapshot, path: string, version: string) {
  const bytes = files.get(path);
  return bytes && !listedSlides(bytes)
    ? `"${path}" cannot be read in ${version}. The changes of this course are listed as files.`
    : `"${path}" names something that is missing, repeated or outside the course in ${version}. The changes of this course are listed as files.`;
}

/** Compares two versions of a course that could both be read. */
function describeCourse(
  path: string,
  before: Outline,
  current: Outline,
): { course: CourseChanges; hasAppData: boolean; isExplained: boolean } {
  const root = current.get('0:' + path) ?? before.get('0:' + path);
  const course: CourseChanges = {
    title: root?.where.title || path,
    multipleGroups: [before, current].some(
      (outline) => order(outline, '0:' + path).length > 1,
    ),
    path: folderOf(path).slice(0, -1),
    rows: [],
    lessons: [],
  };
  const lessons = new Map<string, LessonChanges>();
  const moved = reordered(before, current);
  let hasAppData = false;
  let isExplained = false;

  const pathOf = (entry: Entry) => {
    const { dirPath } = entry.fields;
    return entry.where.kind === 'lesson' && typeof dirPath === 'string'
      ? dirPath
      : entry.where.path;
  };
  const titleOf = (entry: Entry) =>
    entry.where.title || fileName(pathOf(entry));
  // The path of a slide in its lesson, which a renamed lesson does not change.
  const placeOf = (entry: Entry, map: Outline) => {
    const lesson = map.get(entry.parent);
    const folder = lesson ? pathOf(lesson) + '/' : '';
    return entry.where.path.startsWith(folder)
      ? entry.where.path.slice(folder.length)
      : entry.where.path;
  };
  const slideText = (entry?: Entry): SlideText | null =>
    entry?.bytes
      ? {
          path: entry.where.path,
          text: new TextDecoder().decode(entry.bytes),
        }
      : null;

  const idOf = (entry: Entry, map: Outline) =>
    idInFile(map.get(entry.parent)?.where.title ?? '', entry.fields);
  const hasSameId = (a: Entry, b: Entry) => {
    const id = idOf(a, before);
    return id !== undefined && id === idOf(b, current);
  };

  for (const key of new Set([...current.keys(), ...before.keys()])) {
    const a = before.get(key);
    const b = current.get(key);
    const entry = b ?? a;
    if (!entry) continue;
    const { kind } = entry.where;
    const row: ChangeRow = {
      id: `${path}:${key}`,
      kind,
      changes: [],
      title: titleOf(entry),
      path: pathOf(entry),
      before: slideText(a),
      after: slideText(b),
    };
    const settings = new Set<string>();

    if (!a || !b) row.changes.push(a ? 'removed' : 'added');
    else {
      const isRenamed = a.where.title !== b.where.title;
      const isMoved = a.parent !== b.parent;
      for (const name of new Set(
        [a, b].flatMap(({ fields }) => Object.keys(fields)),
      )) {
        if (same(a.fields[name], b.fields[name])) continue;
        isExplained = true;
        // A title that is not text is not shown as a name.
        if (
          namingKeys[kind]?.includes(name) &&
          (name !== 'courseTitle' || isRenamed)
        )
          continue;
        // The app names the folder of a lesson after the lesson, and moves it
        // with the folder of the course.
        if (
          name === 'dirPath' &&
          (isRenamed || a.key === '2:' + String(b.fields[name]))
        )
          continue;
        // A renamed lesson keeps its ID, which the app writes into the course file.
        if (name === 'keptId' && isRenamed && hasSameId(a, b)) continue;
        if (isWrittenByApp(a, b, name, current)) hasAppData = true;
        else {
          const label = settingName(name);
          settings.add(label);
          (row.settingChanges ??= []).push({
            name,
            label,
            before: a.fields[name],
            after: b.fields[name],
          });
        }
      }
      if (kind === 'course' && a.where.path !== b.where.path && !isRenamed)
        settings.add('Folder');
      const hasNewFile =
        kind === 'slide' &&
        !isRenamed &&
        !isMoved &&
        placeOf(a, before) !== placeOf(b, current);
      if (!sameBytes(a.bytes, b.bytes) || settings.size)
        row.changes.push('edited');
      if (hasNewFile) settings.add('File name');
      if (isRenamed || hasNewFile) row.changes.push('renamed');
      if (isRenamed) row.oldTitle = titleOf(a);
      if (isMoved) {
        row.changes.push('moved');
        const parent = before.get(a.parent);
        row.from = parent && titleOf(parent);
      }
      if (moved.has(key)) row.changes.push('order');
    }
    if (settings.size) row.settings = [...settings];
    if (row.changes.some((change) => change !== 'edited')) isExplained = true;

    const lessonKey = kind === 'lesson' ? key : entry.parent;
    const lesson = current.get(lessonKey) ?? before.get(lessonKey);
    if (!row.changes.length) continue;
    if ((kind === 'lesson' || kind === 'slide') && lesson) {
      const group = lessons.get(lessonKey) ?? {
        title: titleOf(lesson),
        path: pathOf(lesson),
        rows: [],
      };
      lessons.set(lessonKey, group);
      group.rows.push(row);
    } else course.rows.push(row);
  }
  course.lessons = [...lessons.values()];
  return { course, hasAppData, isExplained };
}

/** Turns two versions of the course files into rows in the author's words. */
export function describeChanges(
  before: Snapshot,
  current: Snapshot,
): Omit<ProjectChanges, 'commit' | 'reviewed'> {
  const result: Omit<ProjectChanges, 'commit' | 'reviewed'> = {
    courses: [],
    files: [],
    problems: [],
    hasAppData: false,
  };
  const remaining = new Set(
    paths(before, current).filter(
      (path) => !sameBytes(before.get(path), current.get(path)),
    ),
  );
  const moved = movedCourses(before, current);
  const replaced = new Set(moved.values());
  // The files of each version that belong to a row of a course.
  const shown = { before: new Set<string>(), current: new Set<string>() };

  for (const path of paths(before, current).filter(manifest)) {
    if (replaced.has(path)) continue;
    const oldPath = moved.get(path) ?? path;
    const folders = [folderOf(path), folderOf(oldPath)];
    if (![...remaining].some((file) => folders.some((f) => file.startsWith(f))))
      continue;
    const old = outline(before, oldPath);
    const left = old && inFolder(old, folders[1], folders[0]);
    const right = outline(current, path, left, 'changes');
    if (!left || !right) {
      result.problems.push(
        left
          ? whyBroken(current, path, 'the project')
          : whyBroken(before, oldPath, 'the last commit'),
      );
      continue;
    }
    const { course, hasAppData, isExplained } = describeCourse(
      path,
      left,
      right,
    );
    result.hasAppData ||= hasAppData;
    if (course.rows.length || course.lessons.length)
      result.courses.push(course);
    for (const { where } of left.values())
      if (where.kind === 'slide') shown.before.add(where.path);
    for (const { where } of right.values())
      if (where.kind === 'slide') shown.current.add(where.path);
    // A course file that says the same in another layout is still a change, and
    // so is a comment.
    if (
      isExplained &&
      (!before.has(oldPath) ||
        !current.has(path) ||
        same(comments(before.get(oldPath)), comments(current.get(path))))
    ) {
      shown.before.add(oldPath);
      shown.current.add(path);
    }
  }
  // A slide can take the name of another file, or leave its own to one.
  for (const path of [...remaining])
    if (
      (!before.has(path) || shown.before.has(path)) &&
      (!current.has(path) || shown.current.has(path))
    )
      remaining.delete(path);
  result.files = [...remaining].map((path) =>
    fileRow(path, before.has(path), current.has(path)),
  );
  return result;
}

export const fileRow = (
  path: string,
  isInCommit: boolean,
  isInProject: boolean,
): ChangeRow => ({
  id: 'file:' + path,
  kind: 'file',
  changes: [!isInCommit ? 'added' : isInProject ? 'edited' : 'removed'],
  title: path,
  path,
  before: null,
  after: null,
});
