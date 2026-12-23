import {
  CourseData,
  findRecordedFolders,
  FolderStruct,
  RC5_FILENAME,
} from '@rapid-cmi5/cmi5-build-common';

/**
 * The paths of RC5.yaml name folders of the output, and anyone can write that
 * file. A path that could lead out of the output is refused.
 */
function refuseOutsidePath(recordedPath: string | undefined) {
  if (typeof recordedPath !== 'string') return;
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

/**
 * Returns the course folder that the paths of RC5.yaml start with, which the
 * output has to use. Throws when a path is not safe or the folder is not clear.
 */
export function getRecordedFolder(
  folderStructure: FolderStruct[],
  courseData: CourseData,
  nameOnDisk: string,
): string {
  const aus = courseData.blocks.flatMap((block) => block.aus);
  const slidePaths = aus.flatMap((au) =>
    au.slides.map((slide) => slide.filepath),
  );
  aus.forEach((au) => refuseOutsidePath(au.dirPath));
  slidePaths.forEach(refuseOutsidePath);

  // Without a slide path there is nothing to compare the name on disk with.
  const firstPath = slidePaths.find(Boolean);
  if (!firstPath) return nameOnDisk;

  const folders = findRecordedFolders(folderStructure, courseData, nameOnDisk);
  if (folders.length === 0) {
    throw new Error(
      `None of the slides named in ${RC5_FILENAME} is in the course folder "${nameOnDisk}". ` +
        `The first one is "${firstPath}".`,
    );
  }
  if (folders.length > 1) {
    const names = folders.map((folder) =>
      folder ? `"${folder}"` : 'no course folder',
    );
    throw new Error(
      `The slide paths in ${RC5_FILENAME} do not agree on the course folder: ${names.join(' and ')}. ` +
        'All of them must start with the same folder.',
    );
  }
  return folders[0];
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
