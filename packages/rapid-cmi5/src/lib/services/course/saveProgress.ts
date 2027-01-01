import { extname, join, normalize } from 'path-browserify';
import {
  CourseData,
  Operation,
  SlideType,
} from '@rapid-cmi5/cmi5-build-common';
import { foldName } from '../storage/reserveRoot';

/** A lesson folder or a slide file that was moved. */
export interface Move {
  from: string;
  to: string;
}

/** A move that failed, and that has to be settled before anything is written. */
export interface PendingMove extends Move {
  /** A course folder is put back, because the rename can be started again. */
  isCourseFolder?: boolean;
}

/**
 * One change that a save made to the files. The content of a written file is
 * missing when the write failed, because the file may hold anything by then.
 */
export type SaveStep =
  | { type: 'move'; move: Move }
  | { type: 'write'; path: string; content?: string; attempted?: string }
  | { type: 'delete'; path: string };

/**
 * What the app knows of each slide file: the text that it last read from it or
 * wrote into it, or null for a slide that has no file.
 */
export type SlideFile =
  | string
  | null
  | { expected: string | null; attempted: string };
export type SlideFiles = Record<string, SlideFile>;

/** Keeps the file names and text current without replaying earlier steps. */
export function followSaveStep<T extends SlideFile>(
  files: Map<string, T | string>,
  step: SaveStep,
) {
  if (step.type === 'move') {
    for (const [path, text] of [...files]) {
      const to = movedPath(step.move, path);
      if (to === undefined) continue;
      files.delete(path);
      files.set(to, text);
    }
  } else if (step.type === 'delete') {
    for (const path of files.keys())
      if (isInside(step.path, path)) files.delete(path);
  } else if (step.content !== undefined) files.set(step.path, step.content);
}

/** A failed write may have left either the original or the attempted text. */
export const followSaveSteps = <T extends SlideFile>(
  texts: Record<string, T>,
  steps: SaveStep[],
  failed?: (previous: T | string | undefined, attempted: string) => T,
): Record<string, T | string> => {
  const files = new Map<string, T | string>(Object.entries(texts));
  for (const step of steps) {
    followSaveStep(files, step);
    if (failed && step.type === 'write' && step.attempted !== undefined)
      files.set(step.path, failed(files.get(step.path), step.attempted));
  }
  return Object.fromEntries(files);
};

/** What a save has done so far. */
export interface SaveProgress {
  outline?: string;
  /** The changes on disk, in the order in which they were made. */
  steps: SaveStep[];
  /** The paths that were changed on disk and still have to be staged. */
  changedFiles: string[];
  /**
   * The slides that belong to the save only because their file already held the
   * text of the editor, with that text. Nothing was written into them, so they
   * are not in the list above and their file is compared again to stage it.
   */
  matchedSlides?: Record<string, string>;
  /** A move that failed, and of which the result could not be established. */
  pendingMove?: PendingMove;
  /** Whether the storage kept every old file, so that nothing was saved. */
  isRefused?: boolean;
}

/** The course in the editor, and the operations that are not on disk yet. */
export interface EditorCourse {
  courseData: CourseData;
  courseOperations: Record<string, Operation>;
  /** The folders of the lessons that are not in the course file yet. */
  newLessons?: string[];
  /** The slides that the author edited, also when the text ended as it was. */
  editedSlides?: string[];
}

const slidesAtPath = (courseData: CourseData, path: string) =>
  courseData.blocks
    .flatMap((block) => block.aus.flatMap((au) => au.slides))
    .filter((slide) => slide.filepath === path);

/** Gives the text that a save writes for a slide. */
export const slideText = (slide: { content?: unknown }) =>
  slide.content?.toString() || '';

/** Splits a path in the project. A backslash is part of a name. */
const pathParts = (path: string) =>
  join('.', path)
    .split('/')
    .filter((part) => part !== '' && part !== '.');

/** Gives the path below a file or folder, or undefined if it is not inside. */
const pathBelow = (folder: string, path: string) => {
  const folderParts = pathParts(folder);
  const parts = pathParts(path);
  const below = parts.slice(folderParts.length);
  return folderParts.every((part, index) => part === parts[index]) &&
    below[0] !== '..'
    ? below.join('/')
    : undefined;
};

/** Tells whether a path is the given file or folder, or is inside it. */
export const isInside = (folder: string, path: string) =>
  pathBelow(folder, path) !== undefined;

/** Gives the new place of a path, or undefined if the move does not change it. */
export const movedPath = ({ from, to }: Move, path: string) => {
  const below = pathBelow(from, path);
  return below === undefined ? undefined : join(to, below);
};

const fileKey = (path: string) => foldName(normalize(path));

/** The next save checks this provisional name against the files on disk. */
function reserveDraft(path: string, taken: Set<string>) {
  const extension = extname(path);
  const stem = path.slice(0, path.length - extension.length);
  for (let n = 1; ; n++) {
    const candidate = `${stem}-${n}${extension}`;
    const key = fileKey(candidate);
    if (!taken.has(key)) {
      taken.add(key);
      return candidate;
    }
  }
}

/** Changes every path that a move has changed on disk. */
export const applyMove = (editor: EditorCourse, move: Move) => {
  const destinations = new Set([fileKey(move.to)]);
  const stationary: SlideType[] = [];
  const movePath = (path: string) => movedPath(move, path) ?? path;
  for (const block of editor.courseData.blocks) {
    for (const au of block.aus) {
      au.dirPath = movePath(au.dirPath);
      for (const slide of au.slides) {
        const to = movedPath(move, slide.filepath);
        if (to === undefined) stationary.push(slide);
        else {
          destinations.add(fileKey(to));
          slide.filepath = to;
        }
      }
    }
  }
  editor.newLessons = editor.newLessons?.map(movePath);

  // A deletion can follow a file that the author removed during the move.
  const pending = Object.entries(editor.courseOperations).map(
    ([path, operation]) => {
      const to = movePath(path);
      if (to !== path) destinations.add(fileKey(to));
      return { path, to, operation };
    },
  );

  // A later addition may already hold the destination in the live editor.
  // Keep the disk path for the file that moved and save the draft as a new file.
  const collisions = stationary.filter((slide) =>
    destinations.has(fileKey(slide.filepath)),
  );
  const drafts = new Map<string, string>();
  const operations = new Map<string, Operation>();
  if (collisions.length) {
    const taken = new Set([
      ...destinations,
      ...stationary.map((slide) => fileKey(slide.filepath)),
      ...pending.map(({ path }) => fileKey(path)),
    ]);
    for (const slide of collisions) {
      const path = slide.filepath;
      const free = reserveDraft(path, taken);
      drafts.set(path, free);
      slide.filepath = free;
      operations.set(free, Operation.Add);
    }
  }
  for (const { path, to, operation } of pending) {
    if (drafts.has(path)) continue;
    const prior = operations.get(to);
    if (prior !== Operation.Add && prior !== Operation.Edit)
      operations.set(to, operation);
  }
  editor.courseOperations = Object.fromEntries(operations);
  editor.editedSlides = editor.editedSlides?.map(
    (path) => drafts.get(path) ?? movePath(path),
  );
};

// Check and delete each saved slide before removing the folder. A file the
// author keeps must also keep its parent folders.
export function withSlideDeletions(
  {
    courseData,
    courseOperations,
    slideFiles,
  }: EditorCourse & { slideFiles?: SlideFiles },
  keep: string[] = [],
) {
  const operations: Record<string, Operation> = {};
  for (const [path, operation] of Object.entries(courseOperations)) {
    if (operation === Operation.Delete) {
      for (const file of Object.keys(slideFiles ?? {})) {
        if (
          file !== path &&
          isInside(path, file) &&
          !slidesAtPath(courseData, file).length
        )
          operations[file] = Operation.Delete;
      }
      if (keep.some((file) => isInside(path, file))) continue;
    }
    operations[path] = operation;
  }
  return operations;
}

/**
 * Drops the pending work for the files of a lesson that was removed. Deleting its
 * folder covers the files that are on disk. A write that stayed pending would also
 * count for a new lesson in the same folder, and run before that folder is deleted.
 */
export const dropFolderOperations = (editor: EditorCourse, folder: string) => {
  for (const path of Object.keys(editor.courseOperations)) {
    if (
      path !== folder &&
      isInside(folder, path) &&
      !slidesAtPath(editor.courseData, path).length
    ) {
      delete editor.courseOperations[path];
    }
  }
};

/**
 * Brings the course in the editor in line with what a save did on disk. The
 * course may have changed while the save was running. Only the paths and the
 * pending operations are updated, so newer edits stay and are saved next time.
 */
export const applySaveSteps = (editor: EditorCourse, steps: SaveStep[]) => {
  for (const step of steps) {
    if (step.type === 'move') {
      applyMove(editor, step.move);
      continue;
    }

    const { path } = step;
    if (step.type === 'delete') {
      if (editor.courseOperations[path] === Operation.Delete) {
        delete editor.courseOperations[path];
      }
      continue;
    }

    const slides = slidesAtPath(editor.courseData, path);
    if (!slides.length) {
      // The slide was deleted in the meantime, but its file exists now.
      editor.courseOperations[path] = Operation.Delete;
    } else if (slides.every((slide) => slideText(slide) === step.content)) {
      delete editor.courseOperations[path];
    } else {
      editor.courseOperations[path] = Operation.Edit;
    }
  }
};
