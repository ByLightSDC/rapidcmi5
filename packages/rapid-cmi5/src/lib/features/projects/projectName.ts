import { NAME_BASE } from '@rapid-cmi5/ui';
import { slugifyPath } from '../../services/course/useCourseOperationsUtils';

/** Returns a name as it is kept, without outer spaces and in one Unicode form. */
export function cleanProjectName(name: string): string {
  return name.trim().normalize('NFC');
}

/**
 * Returns the folder that this text gives, which is the name of the project
 * from then on. It is empty when there is no text.
 */
export function projectFolderName(name: string): string {
  return slugifyPath(cleanProjectName(name));
}

/**
 * Says whether a project already has the folder that this text gives. "My
 * course!" and "my-course" are one name, because both give "my-course".
 */
function isTaken(name: string, takenNames: readonly string[]): boolean {
  const folder = projectFolderName(name);
  return takenNames.some(
    (taken) =>
      projectFolderName(taken) === folder ||
      cleanProjectName(taken).toLowerCase() === folder,
  );
}

/**
 * Returns what is wrong with a project name, or undefined when it can be used.
 * The length and the pattern are the rules of every name field in the app.
 */
export function projectNameProblem(
  name: string,
  takenNames: readonly string[],
): string | undefined {
  const cleaned = cleanProjectName(name);
  if (!cleaned) return 'Enter a project name.';
  if (cleaned.length > NAME_BASE.maxCount) {
    return `Use at most ${NAME_BASE.maxCount} characters.`;
  }
  if (!NAME_BASE.regex.test(cleaned)) {
    return 'Use one line of text without tabs.';
  }
  return isTaken(cleaned, takenNames)
    ? 'A project already has this name. Choose a different name.'
    : undefined;
}

/** Cuts a name to a length without leaving half of a character at its end. */
function cutName(name: string, length: number): string {
  return name
    .slice(0, length)
    .replace(/[\uD800-\uDBFF]$/, '')
    .trimEnd();
}

/**
 * Returns the name itself when it is free, and otherwise the first free one of
 * "folder-label", "folder-label-2" and so on, where folder is the folder name
 * that the name gives. That part is cut so that the suffix always fits.
 */
export function freeProjectName(
  name: string,
  takenNames: readonly string[],
  label: string,
): string {
  const cleaned = cutName(cleanProjectName(name), NAME_BASE.maxCount);
  const folder = projectFolderName(cleaned);
  let candidate = cleaned;
  for (let count = 1; isTaken(candidate, takenNames); count++) {
    const suffix = count === 1 ? `-${label}` : `-${label}-${count}`;
    const start = folder.slice(0, NAME_BASE.maxCount - suffix.length);
    candidate = start.replace(/-+$/, '') + suffix;
  }
  return candidate;
}

/**
 * Suggests a project name from the last part of a repository URL, without its
 * ".git" ending. The result is empty when the URL has no usable last part.
 */
export function projectNameFromUrl(url: string): string {
  try {
    const parts = new URL(url).pathname.split('/').filter(Boolean);
    const last = decodeURIComponent(parts[parts.length - 1] ?? '');
    const name = cutName(
      cleanProjectName(last.replace(/\.git$/i, '')),
      NAME_BASE.maxCount,
    );
    return projectNameProblem(name, []) ? '' : name;
  } catch {
    // An address that cannot be read suggests nothing, and its own field says why.
    return '';
  }
}
