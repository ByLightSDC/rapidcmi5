/**
 * An error with a message that was written for the author. The message must not
 * hold slide text or paths outside the project, because desktop clients see it.
 */
export class AuthorError extends Error {}

/** A commit that was not made, because the project is not as it was shown. */
export class CommitRefusedError extends AuthorError {
  constructor(
    message: string,
    readonly changedFiles?: readonly string[],
  ) {
    super(message);
  }
}

/** A save that the author stopped when the app asked about a slide. */
export class SaveCanceledError extends AuthorError {
  constructor() {
    super('The save was canceled. Your edits are still in the editor.');
  }
}

/** A change that was refused, because a pull waits for decisions. */
export class OpenReviewError extends AuthorError {}

/** A commit that can be there, although nobody can tell. */
export class CommitNotConfirmedError extends AuthorError {}

/**
 * A discard that kept the text of the editor, because the saved course cannot be
 * shown. The author can agree to close the course instead.
 */
export class SavedCourseHiddenError extends AuthorError {}
