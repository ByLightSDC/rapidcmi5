import type { CourseData, FolderStruct } from '@rapid-cmi5/cmi5-build-common';
import { RC5_FILENAME } from '@rapid-cmi5/cmi5-build-common';
import YAML from 'yaml';

/** The files of a course that came without their text, with their full path. */
export type UnreadFiles = Map<FolderStruct, string>;

/** The endings of which the desktop app reads the text at once too. */
export const isTextFile = (name: string) => /\.(md|yaml|json)$/.test(name);

/**
 * Finds the unread files that can be a slide of the course. A course file can
 * name another folder than the one on disk, so only the file name counts.
 */
export function findUnreadSlides(tree: FolderStruct[], unread: UnreadFiles) {
  const courseFile = tree.find(({ name }) => name === RC5_FILENAME);
  const names = slideNames(String(courseFile?.content ?? ''));
  return [...unread].filter(([{ name }]) =>
    names.some((slide) => name.endsWith(slide)),
  );
}

function slideNames(courseFile: string): string[] {
  try {
    const { blocks } = YAML.parse(courseFile) as CourseData;
    return blocks
      .flatMap((block) => block.aus)
      .flatMap((au) => au.slides)
      .map(
        ({ filepath }) =>
          String(filepath ?? '')
            .split(/[\\/]/)
            .pop() ?? '',
      )
      .filter((name) => name !== '');
  } catch {
    // The course is parsed again next, and that reports what is wrong.
    return [];
  }
}
