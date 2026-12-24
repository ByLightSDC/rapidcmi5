import YAML from 'yaml';
import {
  CourseData,
  findRecordedFolder,
  FolderStruct,
  RC5_FILENAME,
} from '@rapid-cmi5/cmi5-build-common';

/** Lists the files of the course by their path inside the course folder. */
function listFiles(nodes: FolderStruct[], parent = ''): string[] {
  return nodes.flatMap((node) =>
    node.children
      ? listFiles(node.children, `${parent}${node.name}/`)
      : [`${parent}${node.name}`],
  );
}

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

interface RecordedSlide {
  path: string;
  lessonFolder: string;
}

function isPath(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

/** Lists the slides that have a path, with the paths written with slashes. */
function listSlides(course: CourseData): RecordedSlide[] {
  const withSlashes = (value: string) => value.replace(/\\/g, '/');
  return course.blocks
    .flatMap((block) => block.aus)
    .flatMap(({ dirPath, slides }) =>
      slides
        .map((slide) => slide.filepath)
        .filter(isPath)
        .map((slidePath) => ({
          path: withSlashes(slidePath),
          lessonFolder: isPath(dirPath) ? withSlashes(dirPath) : '',
        })),
    );
}

/** Tells whether a folder is the folder of the lesson or lies inside it. */
function reachesIntoLesson(folder: string, { lessonFolder }: RecordedSlide) {
  return lessonFolder !== '' && `${folder}/`.startsWith(`${lessonFolder}/`);
}

/**
 * Returns the shortest folder that all slide paths start with and that leaves
 * the path of a file in the course for at least one of them.
 */
function findSharedFolder(
  slides: RecordedSlide[],
  files: string[],
): string | undefined {
  const parts = slides[0].path.split('/');
  return parts
    .slice(1)
    .map((_, index) => parts.slice(0, index + 1).join('/'))
    .find(
      (folder) =>
        slides.every((slide) => slide.path.startsWith(`${folder}/`)) &&
        slides.some(
          (slide) =>
            !reachesIntoLesson(folder, slide) &&
            files.includes(slide.path.slice(folder.length + 1)),
        ),
    );
}

/**
 * Returns the course folder that the paths of RC5.yaml start with, which the
 * output has to use. Throws when a path is not safe or the folder is not clear.
 * The name on disk is only used in messages, so it cannot change the result.
 */
export function getRecordedFolder(
  folderStructure: FolderStruct[],
  nameOnDisk: string,
): string {
  const courseFile = folderStructure.find((node) => node.name === RC5_FILENAME);
  // The build reports a missing or empty course file itself.
  if (!courseFile?.content) return nameOnDisk;

  const course = YAML.parse(courseFile.content.toString()) as CourseData;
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

  const slides = listSlides(course);
  if (slides.length === 0) {
    throw new Error(
      `${RC5_FILENAME} names no slide file, so there is no lesson to build.`,
    );
  }

  const files = listFiles(folderStructure);
  // A slide that is missing here can have a file of the same name elsewhere in
  // the course. That file must not count as another course folder.
  const sharedFolder = findSharedFolder(slides, files);
  if (sharedFolder !== undefined) return sharedFolder;

  const folders = new Set<string>();
  for (const slide of slides) {
    const folder = findRecordedFolder(slide.path, files);
    if (folder !== undefined && !reachesIntoLesson(folder, slide)) {
      folders.add(folder);
    }
  }
  const [folder] = folders;
  if (folder === undefined) {
    throw new Error(
      `None of the slides named in ${RC5_FILENAME} is in the course folder "${nameOnDisk}". ` +
        `The first one is "${slides[0].path}".`,
    );
  }
  if (folders.size > 1) {
    const names = [...folders].map((name) =>
      name ? `"${name}"` : 'no course folder',
    );
    throw new Error(
      `The slide paths in ${RC5_FILENAME} do not agree on the course folder: ${names.join(' and ')}. ` +
        'All of them must start with the same folder.',
    );
  }
  return folder;
}

/** Returns the files with ids that start with the given course folder. */
export function moveToFolder(
  nodes: FolderStruct[],
  folder: string,
): FolderStruct[] {
  return nodes.map((node) => {
    const id = folder ? `${folder}/${node.name}` : node.name;
    return {
      ...node,
      id,
      ...(node.children && { children: moveToFolder(node.children, id) }),
    };
  });
}
