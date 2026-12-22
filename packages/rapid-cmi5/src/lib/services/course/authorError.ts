/**
 * An error with a message that was written for the author. The message must not
 * hold slide text or paths outside the project, because desktop clients see it.
 */
export class AuthorError extends Error {}
