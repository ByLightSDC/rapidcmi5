import { join } from 'path-browserify';
import { CourseData, Operation } from '@rapid-cmi5/cmi5-build-common';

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
  | { type: 'write'; path: string; content?: string }
  | { type: 'delete'; path: string };

/** What a save has done so far. */
export interface SaveProgress {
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

const findSlide = (courseData: CourseData, path: string) =>
  courseData.blocks
    .flatMap((block) => block.aus.flatMap((au) => au.slides))
    .find((slide) => slide.filepath === path);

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

/** Changes every path that a move has changed on disk. */
export const applyMove = (editor: EditorCourse, move: Move) => {
  const movePath = (path: string) => movedPath(move, path) ?? path;

  for (const block of editor.courseData.blocks) {
    for (const au of block.aus) {
      au.dirPath = movePath(au.dirPath);
      for (const slide of au.slides) {
        slide.filepath = movePath(slide.filepath);
      }
    }
  }
  editor.newLessons = editor.newLessons?.map(movePath);
  editor.courseOperations = Object.fromEntries(
    Object.entries(editor.courseOperations).map(([path, operation]) => [
      movePath(path),
      operation,
    ]),
  );
  editor.editedSlides = editor.editedSlides?.map(movePath);
};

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
      !findSlide(editor.courseData, path)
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

    const slide = findSlide(editor.courseData, path);
    if (!slide) {
      // The slide was deleted in the meantime, but its file exists now.
      editor.courseOperations[path] = Operation.Delete;
    } else if (slideText(slide) === step.content) {
      delete editor.courseOperations[path];
    } else {
      editor.courseOperations[path] = Operation.Edit;
    }
  }
};
