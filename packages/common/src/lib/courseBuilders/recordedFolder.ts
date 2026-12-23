import { CourseData } from '../types';
import { FolderStruct } from './courseCreator';

/**
 * Lists the files of the course by their path inside the course folder. The
 * names are used, because an id can start with folders outside the course.
 */
function listFiles(nodes: FolderStruct[], parent = ''): string[] {
  return nodes.flatMap((node) =>
    node.children
      ? listFiles(node.children, `${parent}${node.name}/`)
      : [`${parent}${node.name}`],
  );
}

/** Lists the slide paths. The course can be any YAML, so nothing is assumed. */
function listSlidePaths(courseData: CourseData): string[] {
  const list = <T>(value: T[] | undefined) =>
    Array.isArray(value) ? value : [];
  return list(courseData?.blocks)
    .flatMap((block) => list(block?.aus))
    .flatMap((au) => list(au?.slides))
    .map((slide) => slide?.filepath)
    .filter((filepath) => typeof filepath === 'string' && filepath !== '')
    .map((filepath) => filepath.replace(/\\/g, '/'));
}

/** Lists each start of a slide path that is followed by a file of the course. */
function listFoldersBeforeFile(slidePath: string, files: Set<string>) {
  const parts = slidePath.split('/');
  return parts
    .map((_, index) => index)
    .filter((index) => files.has(parts.slice(index).join('/')))
    .map((index) => parts.slice(0, index).join('/'));
}

/**
 * Finds the course folder that the slide paths of RC5.yaml start with. The
 * folder on disk can have another name, for example in a checkout.
 *
 * Returns one folder when the slides agree, which is empty when the paths have
 * no course folder. Returns nothing when no slide file is found, and every
 * folder in question when the slides do not agree. It never throws.
 */
export function findRecordedFolders(
  folderStructure: FolderStruct[],
  courseData: CourseData,
  nameOnDisk: string,
): string[] {
  const files = new Set(listFiles(folderStructure));
  const slidePaths = listSlidePaths(courseData);
  const foldersBySlide = slidePaths
    .map((slidePath) => listFoldersBeforeFile(slidePath, files))
    .filter((folders) => folders.length > 0);

  // In a course with the right name, a missing slide file must not be mistaken
  // for a file of the same name in another folder.
  if (
    slidePaths.every((slidePath) => slidePath.startsWith(`${nameOnDisk}/`)) &&
    foldersBySlide.some((folders) => folders.includes(nameOnDisk))
  ) {
    return [nameOnDisk];
  }

  const [firstFolders = [], ...otherFolders] = foldersBySlide;
  const sharedFolders = firstFolders.filter((folder) =>
    otherFolders.every((folders) => folders.includes(folder)),
  );
  if (sharedFolders.length > 0) return sharedFolders;
  return [...new Set(foldersBySlide.map(([folder]) => folder))];
}
