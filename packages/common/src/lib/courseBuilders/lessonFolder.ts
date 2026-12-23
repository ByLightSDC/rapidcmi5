import { CourseAU, CourseData } from '../types';
import { RC5_FILENAME } from './courseParser';

export function sanitizeName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-') // replace non-alphanumerics with dash
    .replace(/^-+|-+$/g, '') // trim leading/trailing dashes
    .substring(0, 50); // optional: cap length
}

/**
 * Returns the folder of a lesson inside compiled_course/blocks. The files of the
 * lesson and its link in the manifest both use it. A lesson without a folder gets
 * one from the names of its block and itself.
 */
export function getLessonFolder(
  blockName: string,
  { auName, dirPath }: CourseAU,
): string {
  if (dirPath) return dirPath;
  const names = [sanitizeName(blockName), sanitizeName(auName)];
  return names.filter((name) => name !== '').join('/') || '.';
}

interface OutputFolders {
  /** The folder of the whole package, which every folder has to stay in. */
  packagePath: string;
  /** The folder that the paths of the course start from. */
  outputPath: string;
  courseFolder: string | undefined;
  pathJoin: (...paths: string[]) => string;
  pathRelative: (from: string, to: string) => string;
}

/**
 * Throws when a folder of the course would be written outside the package. Only
 * the place where a path ends counts, not how it is written. Windows also reads a
 * backslash as a separator, whatever the join function does with it, so a path
 * has to stay inside with both readings.
 */
export function checkOutputFolders(
  course: CourseData,
  {
    packagePath,
    outputPath,
    courseFolder,
    pathJoin,
    pathRelative,
  }: OutputFolders,
) {
  const withSlashes = (path: string) => path.replace(/\\/g, '/');
  const isInside = (folder: string) => {
    const path = pathJoin(outputPath, folder);
    return [
      pathRelative(packagePath, path),
      pathRelative(withSlashes(packagePath), withSlashes(path)),
    ].every((relativePath) => withSlashes(relativePath).split('/')[0] !== '..');
  };

  if (courseFolder && !isInside(courseFolder)) {
    throw new Error(
      `The course folder "${courseFolder}" is not allowed, because it leads out of the course package. ` +
        'Remove the ".." from it.',
    );
  }

  for (const { blockName, aus } of course.blocks) {
    for (const au of aus) {
      const folder: unknown = getLessonFolder(blockName, au);
      if (typeof folder !== 'string') {
        throw new Error(
          `The folder path of the lesson "${au.auName}" in ${RC5_FILENAME} is not text. ` +
            'Put it in quotes.',
        );
      }
      if (!isInside(folder)) {
        throw new Error(
          `The path "${folder}" of the lesson "${au.auName}" in ${RC5_FILENAME} is not allowed, ` +
            'because it leads out of the course package. Remove the ".." from it.',
        );
      }
    }
  }
}
