import { RC5_FILENAME } from './courseParser';

/** Every character except the ones that XML 1.0 allows. */
export const NOT_ALLOWED_IN_XML =
  /[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu;

/**
 * Throws when the manifest cannot hold the course id. The other files of the
 * package and the lab use the same id, so nothing can be left out of it. Half of a
 * surrogate pair is written as the replacement character and does not count here.
 */
export function checkCourseId(courseId: unknown) {
  const id = String(courseId);
  const shownId = id.replace(NOT_ALLOWED_IN_XML, (character) => {
    const code = character.codePointAt(0) ?? 0;
    return /\p{Surrogate}/u.test(character)
      ? character
      : `[U+${code.toString(16).toUpperCase().padStart(4, '0')}]`;
  });
  if (shownId !== id) {
    throw new Error(
      `The course id "${shownId}" in ${RC5_FILENAME} is not allowed, because it has an invisible character ` +
        'that a course manifest cannot hold. Remove the character that is shown in square brackets.',
    );
  }
}
