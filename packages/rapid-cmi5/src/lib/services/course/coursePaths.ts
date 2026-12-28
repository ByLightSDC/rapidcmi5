import { join } from 'path-browserify';
import slug from 'slug';
import { isInside } from './saveProgress';

export const MAX_FS_SLUG_LENGTH = 100;

export const slugifyPath = (path: string) => {
  return slug(path).slice(0, MAX_FS_SLUG_LENGTH);
};

/**
 * Tells whether a path stays in the course folder on every system. A backslash
 * separates folders on Windows, and is part of a name everywhere else.
 */
export const staysInCourse = (coursePath: string, path: string) => {
  // The file helpers resolve the parts between slashes before Windows does.
  const onWindows = (name: string) => join('.', name).replace(/\\/g, '/');
  return (
    isInside(coursePath, path) &&
    isInside(onWindows(coursePath), onWindows(path))
  );
};
