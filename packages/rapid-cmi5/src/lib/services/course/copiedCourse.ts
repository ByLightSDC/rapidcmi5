import { basename, dirname, join } from 'path-browserify';
import {
  type CourseData,
  parseCourseDataYamlForEditor,
  RC5_FILENAME,
} from '@rapid-cmi5/cmi5-build-common';
import {
  type Document,
  isNode,
  isScalar,
  type Node,
  parse,
  parseDocument,
  stringify,
} from 'yaml';
import { copyCourseId } from '../../shared/courseId';
import { isInside, type Move, movedPath } from './saveProgress';

/** Where a course is copied to, and what is copied with it. */
interface CoursePlace extends Move {
  /** The files of the copy, by their new paths. */
  files: ReadonlySet<string>;
  /** The folders of the copy, by their new paths. */
  folders: ReadonlySet<string>;
}

interface Edit {
  start: number;
  end: number;
  written: string;
}

/** Writes another value in place of one in the text, and keeps its quotes. */
const replaceValue = (
  text: string,
  node: Node,
  value: string,
  isQuoted = false,
): Edit | null => {
  if (!node.range) return null;
  const [start, end] = node.range;
  const old = text.slice(start, end);
  const isPlain = isScalar(node) && node.type === 'PLAIN' && !isQuoted;
  const isSingle = isScalar(node) && node.type === 'QUOTE_SINGLE';
  const isBlock =
    isScalar(node) &&
    (node.type === 'BLOCK_FOLDED' || node.type === 'BLOCK_LITERAL');
  // The first line of a block has only its mark, and can have a comment.
  const comment = isBlock
    ? old.split(/\r?\n/, 1)[0].replace(/^[|>][-+\d]*/, '')
    : '';
  const written =
    isPlain || isSingle
      ? stringify(value, {
          lineWidth: 0,
          defaultStringType: isSingle ? 'QUOTE_SINGLE' : 'PLAIN',
        }).trimEnd()
      : JSON.stringify(value);
  // The text of a block ends with its line ends, which the next field needs.
  const lineEnds = old.slice(old.trimEnd().length);
  return { start, end, written: written + comment + lineEnds };
};

const applyEdits = (text: string, edits: Edit[]) => {
  const parts: string[] = [];
  let at = 0;
  for (const { start, end, written } of edits.sort(
    (a, b) => a.start - b.start,
  )) {
    parts.push(text.slice(at, start), written);
    at = end;
  }
  return parts.join('') + text.slice(at);
};

/**
 * Gives the course a new id. A course without an id stays without one, because
 * its first save gives it an id of its own.
 * @returns The new text, or null when the id shares its text with another field.
 */
const withCopyId = (text: string): string | null => {
  const { courseId } = parseCourseDataYamlForEditor(text);
  const fields = parse(text);
  // A name or a value can repeat an earlier text, so this looks at the result.
  if ((fields.courseId ?? null) === null) return text;
  const node = parseDocument(text).get('courseId', true);
  const newId = copyCourseId(courseId);
  const edit = isNode(node) && replaceValue(text, node, newId);
  if (!edit) return null;

  const copy = applyEdits(text, [edit]);
  // This also compares the fields that the app does not know.
  const expected = { ...fields, courseId: newId };
  return JSON.stringify(parse(copy)) === JSON.stringify(expected) ? copy : null;
};

/** Lists the place of every path in a course file, with what it belongs to. */
const listPaths = ({ blocks }: Pick<CourseData, 'blocks'>) =>
  blocks.flatMap(({ aus }, block) =>
    aus.flatMap((lesson, au) => [
      {
        at: ['blocks', block, 'aus', au, 'dirPath'],
        path: lesson.dirPath,
        lessonPath: lesson.dirPath,
        isLesson: true,
      },
      ...lesson.slides.map(({ filepath }, slide) => ({
        at: ['blocks', block, 'aus', au, 'slides', slide, 'filepath'],
        path: filepath,
        lessonPath: lesson.dirPath,
        isLesson: false,
      })),
    ]),
  );

/**
 * Tells whether an earlier path can only mean this one of the names in the copy.
 * It can also mean another one that ends the same or that has the end of the
 * earlier path, because folders of the course can have moved since.
 */
const isOnlyMatch = (
  to: string,
  path: string,
  next: string,
  names: ReadonlySet<string>,
) => {
  const earlier = join('/', path);
  const end = next.slice(to.length);
  return [...names].every(
    (name) =>
      name === next ||
      name === to ||
      !isInside(to, name) ||
      !(name.endsWith(end) || earlier.endsWith(name.slice(to.length))),
  );
};

/**
 * Chooses the paths of the copy. A course that was copied or renamed in the file
 * tree can still name an earlier folder. Such a path is shortened as a course
 * rename does, but only when the copy has that file and no other slide uses it.
 * It stays when it can mean another file, because a save would replace that one.
 */
const choosePaths = (course: CourseData, place: CoursePlace) => {
  const { to, files, folders } = place;
  const otherCourses = [...files]
    .filter((file) => basename(file) === RC5_FILENAME)
    .map((file) => dirname(file))
    .filter((folder) => folder !== to && isInside(to, folder));
  const wanted = listPaths(course).map((entry) => {
    const moved = movedPath(place, entry.path);
    const lesson = join(to, basename(entry.lessonPath));
    const short = entry.isLesson ? lesson : join(lesson, basename(entry.path));
    return { ...entry, isMoved: moved !== undefined, next: moved ?? short };
  });
  const uses = new Map<string, number>();
  for (const { next } of wanted) uses.set(next, (uses.get(next) ?? 0) + 1);

  /** Tells whether a slide can only be in the folder that its short path names. */
  const isInLesson = (lessonPath: string, next: string) => {
    const lesson = movedPath(place, lessonPath);
    return lesson === undefined
      ? isOnlyMatch(to, lessonPath, dirname(next), folders)
      : isInside(lesson, next);
  };

  return wanted.map(({ at, path, lessonPath, isLesson, isMoved, next }) => {
    if (isMoved) return { at, path, next };
    const names = isLesson ? folders : files;
    const isFree =
      uses.get(next) === 1 &&
      isInside(to, next) &&
      names.has(next) &&
      isOnlyMatch(to, path, next, names) &&
      (isLesson || isInLesson(lessonPath, next)) &&
      !otherCourses.some((folder) => isInside(folder, next));
    return { at, path, next: isFree ? next : path };
  });
};

type NewPaths = ReturnType<typeof choosePaths>;

/** Gives the course with the new paths, in a form that can be compared. */
const expectedCourse = (course: unknown, paths: NewPaths) => {
  // A repeated part is one object after the read, and has to become two.
  const copy = JSON.parse(JSON.stringify(course));
  for (const { at, next } of paths) {
    let owner = copy;
    for (const step of at.slice(0, -1)) owner = owner[step];
    owner[at[at.length - 1]] = next;
  }
  return JSON.stringify(copy);
};

const writePaths = (
  text: string,
  document: Document,
  paths: NewPaths,
  isQuoted: boolean,
) =>
  applyEdits(
    text,
    paths.flatMap(({ at, path, next }) => {
      if (path === next) return [];
      // A lesson that repeats an earlier one has no text of its own. The result
      // is compared, so it is refused if that text did not get the new path.
      const node = document.getIn(at, true);
      const edit = isNode(node) && replaceValue(text, node, next, isQuoted);
      return edit || [];
    }),
  );

/**
 * Has every lesson and slide name its place in the copy.
 * @returns The new text, or null when a path shares its text with another field.
 */
const withCopyPaths = (text: string, place: CoursePlace): string | null => {
  const course = parseCourseDataYamlForEditor(text);
  const paths = choosePaths(course, place);
  if (paths.every(({ path, next }) => path === next)) return text;

  const expected = expectedCourse(course, paths);
  const expectedFields = expectedCourse(parse(text), paths);
  const document = parseDocument(text);
  // A new folder can have a name that only reads the same inside quotes.
  for (const isQuoted of [false, true]) {
    const copy = writePaths(text, document, paths, isQuoted);
    if (readsAs(copy, expected, expectedFields)) return copy;
  }
  return null;
};

/** Tells whether the app and other programs read a text as this course. */
const readsAs = (text: string, course: string, fields: string) => {
  try {
    return (
      JSON.stringify(parse(text)) === fields &&
      JSON.stringify(parseCourseDataYamlForEditor(text)) === course
    );
  } catch {
    return false;
  }
};

const orNull = (change: () => string | null) => {
  try {
    return change();
  } catch {
    return null;
  }
};

/**
 * Gives the course file of a copied course a new id and the paths of the copy,
 * and changes nothing else in its text. A file that the app cannot read stays as
 * it is. When only one of the two cannot be changed safely, the other one is.
 */
export const toCopiedCourse = (bytes: Uint8Array, place: CoursePlace) => {
  const text = orNull(() =>
    new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes),
  );
  const withId = text === null ? null : orNull(() => withCopyId(text));
  const before = withId ?? text;
  const withPaths =
    before === null ? null : orNull(() => withCopyPaths(before, place));
  return {
    content: withPaths ?? before ?? bytes,
    isIdKept: withId === null,
    arePathsKept: withPaths === null,
  };
};
