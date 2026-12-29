import { CourseAU, CourseData } from '../types';
import { RC5_FILENAME } from './courseParser';

export function sanitizeName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .substring(0, 50);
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
 * Throws when a folder of the course would be written outside the package, or a
 * lesson over the index page and the settings of the player, which every lesson
 * is made from. Only the place where a path ends counts, not how it is written.
 * Windows also reads a backslash as a separator, whatever the join function does
 * with it, so both readings of a path count.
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
  const separator = pathJoin('a', 'b').slice(1, -1);
  /** Returns the path from the package to a folder, in both readings. */
  const readPath = (folder: string) => {
    const path = pathJoin(outputPath, folder);
    return [
      pathRelative(packagePath, path),
      pathRelative(withSlashes(packagePath), withSlashes(path)),
    ];
  };
  const leavesPackage = (folder: string) =>
    readPath(folder).some((path) => path.split(separator)[0] === '..');
  const isPackage = (folder: string) => readPath(folder).includes('');

  if (courseFolder && leavesPackage(courseFolder)) {
    throw new Error(
      `The course folder "${courseFolder}" is not allowed, because it leads out of the course package. ` +
        'Remove the ".." from it.',
    );
  }

  const lessons = course.blocks.flatMap(({ blockName, aus }) =>
    aus.map((au) => ({
      blockName,
      au,
      folder: getLessonFolder(blockName, au),
    })),
  );
  for (const { au, folder } of lessons) {
    if (typeof folder !== 'string') {
      throw new Error(
        `The folder path of the lesson "${au.auName}" in ${RC5_FILENAME} is not text. ` +
          'Put it in quotes.',
      );
    }
    if (leavesPackage(folder)) {
      throw new Error(
        `The path "${folder}" of the lesson "${au.auName}" in ${RC5_FILENAME} is not allowed, ` +
          'because it leads out of the course package. Remove the ".." from it.',
      );
    }
    if (isPackage(folder)) {
      throw new Error(
        `The path "${folder}" of the lesson "${au.auName}" in ${RC5_FILENAME} is not allowed, ` +
          'because the lesson would replace files of the player. Give it a folder of its own.',
      );
    }
  }

  // A link opens the same folder for both slashes, and Windows also for capital
  // letters, so neither makes two folders different.
  const getPlace = (folder: string) => readPath(folder)[1].toLowerCase();
  for (const lesson of lessons.filter(({ au }) => !au.dirPath)) {
    const place = getPlace(lesson.folder);
    const other = lessons.find(
      (candidate) =>
        candidate !== lesson && getPlace(candidate.folder) === place,
    );
    if (other) {
      throw new Error(
        `The lesson "${lesson.au.auName}" of the block "${lesson.blockName}" has no path in ${RC5_FILENAME}, ` +
          `and its name leads to the folder "${lesson.folder}", which the lesson "${other.au.auName}" of the block "${other.blockName}" also uses. ` +
          `Give the lesson "${lesson.au.auName}" a path of its own.`,
      );
    }
  }

  // Folders that differ only in capital letters are two folders in a package, so
  // lessons with paths like that are still built.
  const lessonsByPlace = new Map<string, (typeof lessons)[number]>();
  for (const lesson of lessons.filter(({ au }) => au.dirPath)) {
    const place = readPath(lesson.folder)[1];
    const other = lessonsByPlace.get(place);
    if (other) {
      throw new Error(
        `The lesson "${other.au.auName}" of the block "${other.blockName}" and the lesson "${lesson.au.auName}" of the block "${lesson.blockName}" ` +
          `have the same folder "${other.folder}" in ${RC5_FILENAME}, so one would replace the other in the course package. ` +
          'Give one of them a path of its own.',
      );
    }
    lessonsByPlace.set(place, lesson);
  }
}
