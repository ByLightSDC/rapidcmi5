import YAML from 'yaml';
import { CourseData } from '../types';
import {
  flattenFolders,
  FolderStruct,
  generateCourseJson,
} from './courseCreator';
import { RC5_FILENAME } from './courseParser';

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
  const known = new Set(files.map(withSlashes));
  const parts = withSlashes(slidePath).split('/');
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
  typeof value === 'string' && value.trim() !== ''
    ? value.replace(/\\/g, '/')
    : '';

/**
 * Lists the slides that have a path, with the paths written with slashes. A path
 * from a root or through a parent folder does not start with a course folder.
 */
function listSlides(course: CourseData): RecordedSlide[] {
  return course.blocks
    .flatMap((block) => block.aus)
    .flatMap(({ dirPath, slides }) =>
      slides.map((slide) => ({
        path: withSlashes(slide.filepath),
        lessonFolder: withSlashes(dirPath),
      })),
    )
    .filter(
      ({ path }) =>
        path !== '' &&
        !/^(\/|[a-z]:)/i.test(path) &&
        !path.split('/').includes('..'),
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
  return matchingFolders(listSlides(course), listFiles(folderStructure));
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

/**
 * Finds the course folders like findCourseFolders, for a course that the author
 * can have open. A slide that is where its path says keeps the name on disk.
 */
function readCourseFolders(
  folderStructure: FolderStruct[],
  nameOnDisk: string,
): string[] {
  const content = folderStructure.find(
    (node) => node.name === RC5_FILENAME,
  )?.content;
  if (!content) return [];
  try {
    const course: CourseData = YAML.parse(content.toString());
    const files = new Set(listFiles(folderStructure));
    const slides = listSlides(course);
    // The lesson and slide can record different bases. Keep the lesson part
    // of the path even if the only file with that name is in the course root.
    // A slide outside its lesson shares the same recorded lesson folder.
    const lessonPaths = new Map<string, string>();
    for (const slide of slides) {
      const parent = slide.path.slice(0, slide.path.lastIndexOf('/') + 1);
      if (slide.lessonFolder && parent.endsWith(`/${slide.lessonFolder}/`))
        lessonPaths.set(slide.lessonFolder, parent.slice(0, -1));
    }
    for (const slide of slides) {
      slide.lessonFolder =
        lessonPaths.get(slide.lessonFolder) ?? slide.lessonFolder;
    }
    // A complete project path can start with the same name twice.
    const startsAtLesson = ({ path, lessonFolder }: RecordedSlide) => {
      const parts = lessonFolder.split('/');
      if (parts.length > 1 && path.startsWith(`${lessonFolder}/`)) return false;
      return parts.some((_, index) =>
        path.startsWith(`${parts.slice(index).join('/')}/`),
      );
    };
    // A lesson can be the course folder itself. A file at the full relative
    // path distinguishes a lesson folder from a course with the same name.
    const hasRelativeFile = slides.some(({ path }) => files.has(path));
    const isNamedOnDisk = slides.some(
      (slide) =>
        slide.path.startsWith(`${nameOnDisk}/`) &&
        files.has(slide.path.slice(nameOnDisk.length + 1)) &&
        (!hasRelativeFile || !startsAtLesson(slide)),
    );
    if (isNamedOnDisk) return [nameOnDisk];
    if (hasRelativeFile || slides.every(startsAtLesson)) return [''];

    const folders = matchingFolders(slides, [...files]);
    const [folder] = folders;
    // A missing file can still have a path that names a different folder.
    if (
      folders.length === 1 &&
      folder &&
      slides.some(({ path }) => !path.startsWith(`${folder}/`))
    ) {
      // A root file alone cannot identify a folder for unrelated paths.
      const nestedFile = slides.some(({ path }) => {
        const file = path.slice(folder.length + 1);
        return (
          path.startsWith(`${folder}/`) && file.includes('/') && files.has(file)
        );
      });
      return nestedFile ? [nameOnDisk] : [];
    }
    return folders;
  } catch {
    // The export reads the same file next and reports why it cannot be used.
    return [];
  }
}

/**
 * Reads a course for an export from the editor, with the folder that the package
 * uses for it. It is the folder that the paths of RC5.yaml start with, because
 * the folder on disk can have another name. When the paths do not agree on one,
 * the name on disk is used. Stops the export when the course lists slides
 * but none has a file or text saved in RC5.yaml.
 *
 * @internal
 */
export function readCourseForExport(
  folderStructure: FolderStruct[],
  nameOnDisk: string,
  reportMissingSlide: (message: string) => void = console.warn,
): { courseData: CourseData; folder: string } {
  const folders = readCourseFolders(folderStructure, nameOnDisk);
  const folder = folders.length === 1 && folders[0] ? folders[0] : nameOnDisk;
  const messages: string[] = [];
  const tree =
    folders.length === 1
      ? moveToFolder(folderStructure, folders[0])
      : folderStructure;
  // Only files can match slide paths, and only the root can supply the course metadata.
  const files = flattenFolders(tree).filter(
    (node) =>
      !node.isBranch && (node.name !== RC5_FILENAME || tree.includes(node)),
  );
  const courseData = generateCourseJson(files, (message) =>
    messages.push(message),
  );
  if (!courseData) throw new Error('Course data was null');

  const slides = courseData.blocks.flatMap((block) =>
    block.aus.flatMap((au) => au.slides),
  );
  if (
    !folders[0] &&
    slides.length > 0 &&
    messages.length === slides.length &&
    !slides.some(({ content }) => content != null && content !== '')
  ) {
    throw new Error(
      `No slide file was found in the course folder "${nameOnDisk}", so the course cannot be exported. ` +
        `Check the slide paths in ${RC5_FILENAME}.`,
    );
  }
  messages.forEach((message) => reportMissingSlide(message));
  return { courseData, folder };
}
