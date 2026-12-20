import { AuthorError } from './authorError';
import type { Move, SaveProgress } from './saveProgress';

/**
 * A save that failed after it may have changed files. It carries the progress,
 * so that the next attempt continues from the state that is on disk.
 */
export class PartialSaveError extends Error {
  constructor(
    message: string,
    readonly progress: SaveProgress,
  ) {
    super(message);
  }
}

/** A course rename that failed after its folder may have been moved. */
export class CourseRenameError extends AuthorError {
  constructor(
    readonly move: Move,
    /** Whether the files are in the folder that they came from. */
    readonly isPutBack: boolean,
  ) {
    super(
      isPutBack
        ? 'The course could not be renamed. Your text is still in the editor. Save the course before you try again.'
        : `The course could not be renamed, and its files may be in the folder "${move.to}" now. Your text is still in the editor. Save the course to put the files back in "${move.from}".`,
    );
  }
}
