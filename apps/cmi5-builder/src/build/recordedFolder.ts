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

/**
 * Returns the course folder that the paths of RC5.yaml start with, which the
 * output has to use. Throws when a path is not safe or the folder is not clear.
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
  const isPath = (value: unknown) => typeof value === 'string' && value !== '';
  const slidePaths = aus
    .flatMap((au) => au.slides.map((slide) => slide.filepath))
    .filter(isPath);
  [...aus.map((au) => au.dirPath).filter(isPath), ...slidePaths].forEach(
    refuseOutsidePath,
  );
  // Without a slide path there is nothing to compare the name on disk with.
  if (slidePaths.length === 0) return nameOnDisk;

  const files = listFiles(folderStructure);
  // In a course with the right name, a file elsewhere that is named like a
  // missing slide must not count as another course folder.
  const prefix = `${nameOnDisk}/`;
  if (
    slidePaths.every((slidePath) => slidePath.startsWith(prefix)) &&
    slidePaths.some((slidePath) =>
      files.includes(slidePath.slice(prefix.length)),
    )
  ) {
    return nameOnDisk;
  }

  const folders = new Set(
    slidePaths
      .map((slidePath) => findRecordedFolder(slidePath, files))
      .filter((folder) => folder !== undefined),
  );
  const [folder] = folders;
  if (folder === undefined) {
    throw new Error(
      `None of the slides named in ${RC5_FILENAME} is in the course folder "${nameOnDisk}". ` +
        `The first one is "${slidePaths[0]}".`,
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
