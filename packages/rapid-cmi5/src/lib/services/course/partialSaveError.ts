import { AuthorError } from './authorError';
import type { KeptFileError } from '../storage/folderStore';
import type { Move, SaveProgress } from './saveProgress';

/**
 * A save that failed after it may have changed files. It carries the progress,
 * so that the next attempt continues from the state that is on disk.
 */
export class PartialSaveError extends Error {
  constructor(
    message: string,
    readonly progress: SaveProgress,
    readonly failedSlide?: { title: string; path: string },
  ) {
    super(message);
  }
}

/** A slide of which the file holds a text that the app never read or wrote. */
export interface OutsideChange {
  kind?: 'outline' | 'delete';
  path: string;
  title: string;
  /** What the file holds now. */
  text: string;
}

export interface SlideChoice extends OutsideChange {
  useOther: boolean;
}

/** A save that stopped before it wrote over text from another program. */
export class OutsideChangesError extends PartialSaveError {
  constructor(
    readonly slides: OutsideChange[],
    progress: SaveProgress,
  ) {
    super('A slide was changed outside the app.', progress);
  }
}

/** A copy that stopped after it wrote courses that keep the id of the original. */
export class PartialCopyError extends Error {
  constructor(
    /** The reason why the copy stopped. */
    readonly failure: unknown,
    /** The course files with such an id that are in the copy. */
    readonly keptIds: string[],
  ) {
    super('The copy stopped before it was complete.');
  }
}

/** A course rename that failed after its folder may have been moved. */
export class CourseRenameError extends AuthorError {
  constructor(
    readonly move: Move,
    /** Whether the files are in the folder that they came from. */
    readonly isPutBack: boolean,
    /** Files that stayed in the new folder. */
    readonly kept?: KeptFileError,
  ) {
    super(
      kept
        ? `The course could not be renamed, and is whole in "${move.from}". ${kept.message}`
        : isPutBack
          ? 'The course could not be renamed. Your text is still in the editor. Save the course before you try again.'
          : `The course could not be renamed, and its files may be in the folder "${move.to}" now. Your text is still in the editor. Save the course to put the files back in "${move.from}".`,
    );
  }
}

/** A file or folder rename that failed on its way through a temporary name. */
export class FileRenameError extends AuthorError {
  constructor(
    newName: string,
    /** The old name in the first step, and the new name in the second. */
    otherName: string,
    readonly temporaryName: string,
  ) {
    super(
      `Renaming to "${newName}" stopped halfway. Check "${otherName}" and "${temporaryName}" for the files.`,
    );
  }
}
