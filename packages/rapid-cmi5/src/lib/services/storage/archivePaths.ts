import { normalize } from 'path-browserify';

// The names in an archive are chosen by another program. These rules decide
// which of them have a place of their own in the folder that is written.

/**
 * The name a host may give a file on disk. Windows and macOS ignore case, macOS
 * also ignores how an accent is encoded and some invisible characters, and
 * Windows drops dots and spaces at the end.
 */
export function hostName(segment: string) {
  return segment
    .replace(/\p{Default_Ignorable_Code_Point}/gu, '')
    .toUpperCase()
    .toLowerCase()
    .normalize('NFC')
    .replace(/[. ]+$/, '');
}

/**
 * Whether the name of an entry can only be a path below the folder it is
 * unpacked in, on every host. Names that start with `./` are allowed.
 */
export function staysBelow(name: string) {
  return (
    !name.startsWith('/') &&
    // A backslash separates folders on Windows.
    !name.includes('\\') &&
    name
      .split('/')
      .every(
        (segment) =>
          segment === '' ||
          segment === '.' ||
          (hostName(segment) !== '' && !/^[a-z]:$/.test(hostName(segment))),
      )
  );
}

/** Whether a path from course metadata stays inside a folder on every host. */
export function staysInside(path: string) {
  // A colon after the first letters is a drive letter or the scheme of a URL.
  if (/^[a-z][a-z0-9+.-]*:/i.test(path)) return false;
  const resolved = normalize(path.replace(/\\/g, '/'));
  return !resolved.startsWith('/') && resolved.split('/')[0] !== '..';
}

/** Whether a mapped path is the course folder or something below it. */
export function isInCourseFolder(path: string, courseFolder: string) {
  return staysInside(path) && `${path}/`.startsWith(`${courseFolder}/`);
}

/**
 * Whether a change of a file or folder can touch another file: the paths are
 * one on some host, or the file is below the folder. A path that is not known,
 * or that is not a plain path in the project, counts as one that can.
 */
export function canTouchFile(changed: string, file: string | undefined) {
  if (!file || !staysInside(changed) || !staysInside(file)) return true;
  const names = (path: string) =>
    normalize(path.replace(/\\/g, '/'))
      .split('/')
      .map(hostName)
      .filter(Boolean);
  const target = names(file);
  return names(changed).every((name, index) => name === target[index]);
}

interface NameNode {
  spelling: string;
  isFile: boolean;
  children: Map<string, NameNode>;
}

/**
 * Gives a check that is called with one path after another. It tells whether a
 * path would be one file or one folder with an earlier path on some host.
 */
export function createClashCheck() {
  const top = new Map<string, NameNode>();
  return (segments: string[], isDirectory: boolean) => {
    let siblings = top;
    for (const [index, segment] of segments.entries()) {
      const isFile = index === segments.length - 1 && !isDirectory;
      const key = hostName(segment);
      const known = siblings.get(key);
      if (known && (known.spelling !== segment || known.isFile || isFile)) {
        return true;
      }
      const node = known ?? { spelling: segment, isFile, children: new Map() };
      siblings.set(key, node);
      siblings = node.children;
    }
    return false;
  };
}
