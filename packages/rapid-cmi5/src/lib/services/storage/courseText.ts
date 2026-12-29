import type { CourseData, FolderStruct } from '@rapid-cmi5/cmi5-build-common';
import {
  flattenFolders,
  RC5_FILENAME,
  slideFileFinder,
} from '@rapid-cmi5/cmi5-build-common';
import YAML from 'yaml';

/** The files of a course that came without their text, with their full path. */
export type UnreadFiles = Map<FolderStruct, string>;

/** Tells whether the text of a file is read at once, in any letter case. */
export const isTextFile = (name: string) => /\.(md|yaml|json)$/i.test(name);

export const decodeText = (raw: string | Uint8Array) =>
  typeof raw === 'string' ? raw : new TextDecoder().decode(raw);

/**
 * Finds the unread files that are a slide of the course, by the same rules as
 * the course builder. The course file of a copied course can name another folder
 * than the one on disk, so a slide that is not found there is looked up by its
 * file name.
 */
export function findUnreadSlides(tree: FolderStruct[], unread: UnreadFiles) {
  const courseFile = tree.find(({ name }) => name === RC5_FILENAME);
  const paths = slidePaths(String(courseFile?.content ?? ''));
  const files = flattenFolders(tree).filter(({ isBranch }) => !isBranch);
  const findFile = slideFileFinder(files, paths, courseFile);
  const slides = new Set(paths.map(findFile));
  const otherNames = new Set(
    paths
      .filter((path) => !findFile(path))
      .map((path) => String(path).split(/[\\/]/).pop()),
  );
  return [...unread].filter(
    ([node]) => slides.has(node) || otherNames.has(node.name),
  );
}

function slidePaths(courseFile: string): unknown[] {
  try {
    const { blocks } = YAML.parse(courseFile) as CourseData;
    return blocks
      .flatMap((block) => block.aus)
      .flatMap((au) => au.slides)
      .map(({ filepath }) => filepath);
  } catch {
    // The course is parsed again next, and that reports what is wrong.
    return [];
  }
}
