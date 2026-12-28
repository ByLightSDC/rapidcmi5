/**
 * An error with a message that was written for the author. The message must not
 * hold slide text or paths outside the project, because desktop clients see it.
 */
export class AuthorError extends Error {}

/**
 * A discard that kept the text of the editor, because the saved course cannot be
 * shown. The author can agree to close the course instead.
 */
export class SavedCourseHiddenError extends AuthorError {}
