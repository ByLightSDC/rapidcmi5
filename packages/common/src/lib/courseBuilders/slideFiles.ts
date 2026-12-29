// Only types are imported here, so that the tests of the desktop app can use this
// file without the Markdown parser of the package.
import type { FolderStruct } from './courseCreator';

export function flattenFolders(folders: FolderStruct[]): FolderStruct[] {
  const result: FolderStruct[] = [];

  function recurse(folderList: FolderStruct[]) {
    for (const folder of folderList) {
      result.push(folder);
      if (folder.children) {
        recurse(folder.children);
      }
    }
  }

  recurse(folders);
  return result;
}

/**
 * Leaves out the parts of a path that change nothing, as in "a/./b//c". Gives an
 * empty text for a value that is not a path.
 *
 * @internal
 */
export const plainPath = (path: unknown) =>
  typeof path === 'string' && path.trim() !== ''
    ? path.replace(/\/(\.?\/)+/g, '/').replace(/^\.\//, '')
    : '';

/**
 * Gives a function that finds the file of a slide by the path in RC5.yaml. The
 * file can hold any YAML, so a path can also be a number or a list.
 *
 * @param slidePaths The paths of all slides of the course.
 * @param courseFile The RC5.yaml file of the course.
 * @internal
 */
export function slideFileFinder(
  folderStructure: FolderStruct[],
  slidePaths: unknown[],
  courseFile?: FolderStruct,
) {
  const files = flattenFolders(folderStructure);
  const listed = new Set(slidePaths.map(plainPath));
  const folder = courseFile?.id.slice(0, -courseFile.name.length) ?? '';

  return (slidePath: unknown): FolderStruct | undefined => {
    const path = plainPath(slidePath);
    // Every path ends with an empty path, so a slide without one has no file.
    if (path === '') return undefined;
    // The path of another slide can end with the whole path of this one, so a
    // file that belongs to another slide is never used.
    const isFree = (file: FolderStruct) => !listed.has(file.id);
    return (
      files.find((file) => file.id === path) ??
      files.find((file) => file.id === folder + path && isFree(file)) ??
      files.find((file) => file.id.endsWith(path) && isFree(file))
    );
  };
}
