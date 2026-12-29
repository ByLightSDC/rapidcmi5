import {
  CourseData,
  FolderStruct,
  RC5_FILENAME,
  slideFileFinder,
} from '@rapid-cmi5/cmi5-build-common';
import fs from 'fs';
import * as YAML from 'yaml';

/** The files of a course that came without their text, with their full path. */
export type UnreadFiles = Map<FolderStruct, string>;

/**
 * Reads the text of the slides that the course file of a folder lists and that
 * have an ending of which the text is not read yet. The other files stay
 * unread, so a problem with one of them does not matter to the course.
 */
export async function readListedSlides(
  tree: FolderStruct[],
  unread: UnreadFiles,
) {
  const courseFile = tree.find(({ name }) => name === RC5_FILENAME);
  if (typeof courseFile?.content !== 'string') return;
  const paths = slidePaths(courseFile.content);
  const slides = new Set(paths.map(slideFileFinder(tree, paths, courseFile)));
  await Promise.all(
    [...unread].map(async ([node, file]) => {
      if (slides.has(node))
        node.content = await fs.promises.readFile(file, 'utf8');
    }),
  );
}

function slidePaths(courseFile: string): unknown[] {
  try {
    const { blocks } = YAML.parse(courseFile) as CourseData;
    return blocks
      .flatMap((block) => block.aus)
      .flatMap((au) => au.slides)
      .map((slide) => slide.filepath);
  } catch {
    // The editor parses the same text next, and tells the author what is wrong.
    return [];
  }
}
