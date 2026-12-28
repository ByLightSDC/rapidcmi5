import YAML from 'yaml';
import {
  CourseData,
  findCourseFolders,
  FolderStruct,
  RC5_FILENAME,
} from '@rapid-cmi5/cmi5-build-common';

/**
 * The paths of RC5.yaml name folders of the output, and anyone can write that
 * file. A path that could lead out of the output is refused.
 */
function refuseOutsidePath(recordedPath: string) {
  if (
    /^([\\/]|[a-z]:)/i.test(recordedPath) ||
    recordedPath.split(/[\\/]/).includes('..')
  ) {
    throw new Error(
      `The path "${recordedPath}" in ${RC5_FILENAME} is not allowed. ` +
        'A path cannot start with a slash or a drive letter and cannot contain "..".',
    );
  }
}

function isPath(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

/**
 * Returns the course folder that the paths of RC5.yaml start with, which the
 * output has to use. Throws when a path is not safe or the folder is not clear.
 * The name on disk is only used in messages, so it cannot change the result.
 */
export function getRecordedCourse(
  folderStructure: FolderStruct[],
  nameOnDisk: string,
) {
  const courseFile = folderStructure.find((node) => node.name === RC5_FILENAME);
  // The build reports a missing or empty course file itself.
  if (!courseFile?.content) return;

  const course = YAML.parse(courseFile.content.toString()) as CourseData;
  return {
    course,
    folder: getRecordedFolder(course, folderStructure, nameOnDisk),
  };
}

function getRecordedFolder(
  course: CourseData,
  folderStructure: FolderStruct[],
  nameOnDisk: string,
) {
  const aus = course.blocks.flatMap((block) => block.aus);
  aus
    .flatMap((au) => [au.dirPath, ...au.slides.map((slide) => slide.filepath)])
    .filter(isPath)
    .forEach(refuseOutsidePath);
  for (const { auName, dirPath } of aus) {
    if (typeof dirPath === 'string' && dirPath !== '' && !isPath(dirPath)) {
      throw new Error(
        `The folder path of the lesson "${auName}" in ${RC5_FILENAME} has only spaces.`,
      );
    }
  }

  // A course without slides has nothing to compare the name on disk with.
  if (aus.every((au) => au.slides.length === 0)) return nameOnDisk;

  const slidePaths = aus
    .flatMap((au) => au.slides.map((slide) => slide.filepath))
    .filter(isPath);
  if (slidePaths.length === 0) {
    throw new Error(
      `${RC5_FILENAME} names no slide file, so there is no lesson to build.`,
    );
  }

  const folders = findCourseFolders(course, folderStructure);
  const [folder] = folders;
  if (folder === undefined) {
    throw new Error(
      `None of the slides named in ${RC5_FILENAME} is in the course folder "${nameOnDisk}". ` +
        `The first one is "${slidePaths[0].replace(/\\/g, '/')}".`,
    );
  }
  if (folders.length > 1) {
    const names = folders.map((name) =>
      name ? `"${name}"` : 'no course folder',
    );
    throw new Error(
      `The slide paths in ${RC5_FILENAME} do not agree on the course folder: ${names.join(' and ')}. ` +
        'All of them must start with the same folder.',
    );
  }
  return folder;
}
