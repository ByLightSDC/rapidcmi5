import { CourseData } from '../types';
import { visit } from 'unist-util-visit';
import { FolderStruct, generateCourseJson } from './courseCreator';
import { parseSlideMarkdown, RC5_FILENAME } from './courseParser';
import { flattenFolders, plainPath } from './slideFiles';

export function needsTextEditor(course: CourseData) {
  return course.blocks.some((block) =>
    block.aus.some((au) =>
      au.slides.some(({ content }) => {
        // Keep the editor when the slide cannot be read.
        const root = typeof content === 'string' && parseSlideMarkdown(content);
        if (!root) return true;
        let found = false;
        visit(root, 'containerDirective', (node) => {
          if (node.name === 'codeRunner') found = true;
        });
        return found;
      }),
    ),
  );
}

/**
 * Finds the course folder that a slide path of RC5.yaml starts with. The folder
 * on disk can have another name, for example in a checkout.
 *
 * The files are paths inside the course folder. The result is the part of the
 * slide path before the longest ending that is one of the files. It is empty
 * when the whole path is a file, and undefined when no ending is one or when the
 * input is not a path and a list of paths.
 *
 * @internal
 */
export function findRecordedFolder(
  slidePath: string,
  files: readonly string[],
): string | undefined {
  const isText = (value: unknown) => typeof value === 'string';
  if (!isText(slidePath) || !Array.isArray(files) || !files.every(isText)) {
    return undefined;
  }

  const withSlashes = (path: string) => path.replace(/\\/g, '/');
  return folderBeforeFile(
    withSlashes(slidePath),
    new Set(files.map(withSlashes)),
  );
}

function folderBeforeFile(path: string, known: Set<string>) {
  const parts = path.split('/');
  const start = parts.findIndex((_, index) =>
    known.has(parts.slice(index).join('/')),
  );
  return start === -1 ? undefined : parts.slice(0, start).join('/');
}

/** Lists the files of the course by their path inside the course folder. */
function listFiles(nodes: FolderStruct[], parent = ''): string[] {
  return nodes.flatMap((node) =>
    node.children
      ? listFiles(node.children, `${parent}${node.name}/`)
      : [`${parent}${node.name}`],
  );
}

interface RecordedSlide {
  path: string;
  lessonFolder: string;
}

const withSlashes = (value: unknown) =>
  typeof value === 'string' ? plainPath(value.replace(/\\/g, '/')) : '';

/** A path from a root or through a parent folder cannot identify a course folder. */
function isRelative({ path }: RecordedSlide) {
  return !/^(\/|[a-z]:)/i.test(path) && !path.split('/').includes('..');
}

function listSlides(course: CourseData): RecordedSlide[] {
  return course.blocks
    .flatMap((block) => block.aus)
    .flatMap(({ dirPath, slides }) =>
      slides.map((slide) => ({
        path: withSlashes(slide.filepath),
        lessonFolder: withSlashes(dirPath),
      })),
    )
    .filter(({ path }) => path !== '');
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
  const parts = slides[0]?.path.split('/') ?? [];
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
 * Finds the course folders that the slide paths of RC5.yaml start with. The
 * result has one folder when the paths agree, several when they do not, and
 * none when no path leads to a file of the course.
 *
 * @internal
 */
export function findCourseFolders(
  course: CourseData,
  folderStructure: FolderStruct[],
): string[] {
  return matchingFolders(
    listSlides(course).filter(isRelative),
    listFiles(folderStructure),
  );
}

function matchingFolders(slides: RecordedSlide[], files: string[]): string[] {
  // A slide that is missing here can have a file of the same name elsewhere in
  // the course. That file must not count as another course folder.
  const sharedFolder = findSharedFolder(slides, files);
  if (sharedFolder !== undefined) return [sharedFolder];

  const folders = new Set<string>();
  for (const slide of slides) {
    const folder = findRecordedFolder(slide.path, files);
    if (folder !== undefined && !reachesIntoLesson(folder, slide)) {
      folders.add(folder);
    }
  }
  return [...folders];
}

/**
 * Returns the files with ids that start with the given course folder.
 *
 * @internal
 */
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

/** A copied course must have a file for every path under one recorded folder. */
function copiedCourseFolder(
  slides: RecordedSlide[],
  tree: FolderStruct[],
  disk: string,
): string | undefined {
  if (slides.every(({ path }) => path.startsWith(`${disk}/`))) return;

  if (!slides.every(isRelative)) return;
  const files = listFiles(tree);
  const available = new Set(files);
  for (const { path } of slides) available.delete(path);

  let folder: string | undefined;
  for (const { path, lessonFolder } of slides) {
    const prefix = folderBeforeFile(path, available);
    if (!prefix || (folder && prefix !== folder)) return;

    // Keep the lesson directory unless the lesson is the course itself.
    const lesson = lessonFolder.split('/').pop();
    const dirs = path.split('/').slice(0, -1);
    const index = lesson ? dirs.lastIndexOf(lesson) : -1;
    if (index >= 0 && index < prefix.split('/').length) {
      const flat =
        prefix === lessonFolder &&
        (disk.endsWith(`/${prefix}`) ||
          (!prefix.includes('/') &&
            !files.some((file) => file.startsWith(`${prefix}/`))));
      if (!flat) return;
    }
    folder = prefix;
  }
  return folder;
}

/** Only files can supply slide text and only the root can supply course metadata. */
function courseFiles(tree: FolderStruct[]) {
  return flattenFolders(tree).filter(
    (node) =>
      !node.isBranch && (node.name !== RC5_FILENAME || tree.includes(node)),
  );
}

/**
 * Reads the course with the original file ids and ordering on each platform.
 * Only retry under a recorded folder when no slide file was found.
 *
 * @internal
 */
export function readCourseForExport(
  folderStructure: FolderStruct[],
  nameOnDisk: string,
  reportMissingSlide: (message: string) => void = console.warn,
) {
  const messages: string[] = [];
  const courseData = generateCourseJson(
    courseFiles(folderStructure),
    (message) => messages.push(message),
  );
  if (!courseData) throw new Error('Course data was null');
  // Every id in the package starts with the id of the course. An empty text is
  // an id that a published package can have, so it is exported as it is.
  if (courseData.courseId == null) {
    throw new Error(
      'Save the course first. It has no id yet, and the first save gives it one.',
    );
  }

  const slides = courseData.blocks.flatMap((block) =>
    block.aus.flatMap((au) => au.slides),
  );
  if (slides.length && messages.length === slides.length) {
    const paths = listSlides(courseData);
    const folder = copiedCourseFolder(paths, folderStructure, nameOnDisk);
    if (folder) {
      const files = courseFiles(moveToFolder(folderStructure, folder));
      const missing: string[] = [];
      const copy = generateCourseJson(files, (message) =>
        missing.push(message),
      );
      if (copy && missing.length === slides.length - paths.length) {
        missing.forEach((message) => reportMissingSlide(message));
        return {
          courseData: copy,
          folder,
          includeEditor: missing.length > 0 || needsTextEditor(copy),
        };
      }
    }
    if (!slides.some(({ content }) => content != null && content !== '')) {
      messages.forEach((message) => reportMissingSlide(message));
      throw new Error(
        `No slide file was found in the course folder "${nameOnDisk}", so the course cannot be exported. ` +
          `Check the slide paths in ${RC5_FILENAME}.`,
      );
    }
  }
  messages.forEach((message) => reportMissingSlide(message));
  return {
    courseData,
    folder: nameOnDisk,
    includeEditor: messages.length > 0 || needsTextEditor(courseData),
  };
}
