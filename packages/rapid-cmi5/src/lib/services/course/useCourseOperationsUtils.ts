// These are used to separate the react / redux logic from the actual operations

import { SaveNotConfirmedError } from '../storage/browserStore';
import { getGitDirectory } from '../git/gitMetadata';
import { Course, fsType, RepoAccessObject } from '../storage/repository';

import YAML from 'yaml';
import {
  CourseAU,
  CourseData,
  KSATElementType,
  Rc5Theme,
  Operation,
  RC5_VERSION,
  ScenarioContent,
  SlideType,
  parseCourseDataYamlForEditor,
  stringifyCourseDataYaml,
} from '@rapid-cmi5/cmi5-build-common';
import { sampleCourses } from './sandboxIntro';
import { ImportedCourse } from './courseImport';
import { slugifyPath, staysInCourse } from './coursePaths';
import {
  courseFolderInUseMessage,
  courseNameInUseMessage,
  courseNameMissingMessage,
  courseTitleMissingMessage,
  namedByCourseMessage,
  nameInProjectMessage,
  outsideCourseMessage,
  projectNotListedMessage,
} from './messages';
import { decodeText } from '../storage/courseText';
import { GitFS, rethrowStall, statIfExists } from '../storage/fileSystem';
import { KeptFileError, StalledMoveError } from '../storage/folderStore';
import {
  foldName,
  nameInUse,
  UnfinishedProjectError,
} from '../storage/reserveRoot';
import { AuthorError } from './authorError';
import { startNewIds, withOwnId } from './lessonIds';
import { pathsBeingSaved, runExclusiveSave } from './exclusiveSave';
import {
  CourseRenameError,
  OutsideChange,
  SlideChoice,
  OutsideChangesError,
  PartialSaveError,
} from './partialSaveError';
import {
  applyMove,
  EditorCourse,
  followSaveStep,
  isInside,
  Move,
  movedPath,
  PendingMove,
  SaveProgress,
  SaveStep,
  SlideFile,
  SlideFiles,
  slideText,
} from './saveProgress';
import {
  flattenFolders,
  generateCourseJson,
  getScenarioDirectives,
  RC5_FILENAME,
  UnreadSlideError,
} from '@rapid-cmi5/cmi5-build-common';
import {
  debugLog,
  debugLogError,
  defaultEmptySlide,
  defaultTheme,
} from '@rapid-cmi5/ui';
import { basename, dirname, join, normalize } from 'path-browserify';
import JSZip from 'jszip';
import { errorMessage, hasErrorCode } from '../git/gitErrors';
import { getRepoPath, GitOperations } from '../git/gitOperations';
import { newCourseId, withUuid } from '../../shared/courseId';

export { slugifyPath };

export interface FsContextOptions {
  r: RepoAccessObject;
  fsInstance: GitFS;
}

interface CourseListOptions extends FsContextOptions {
  mustBeComplete?: boolean;
}

// Keep the exact text of a read until the editor opens that course.
export const readOutlines = new WeakMap<CourseData, string>();

export interface GetCourseDataInFsOptions extends FsContextOptions {
  coursePath: string;
  getContents?: boolean;
  missingSlides?: string[];
}

/**
 * Returns a list of all courses present in a repo
 *
 * @param repoName - The name of the directory where the repo exists.
 * @param coursePath - The path to directory which contains the RC5.yaml file
 *
 */
export const getCourseDataInFs = async ({
  r,
  fsInstance,
  coursePath,
  getContents = true,
  missingSlides,
}: GetCourseDataInFsOptions): Promise<CourseData | null> => {
  const repoPath = getRepoPath(r);
  const itemPath = `${repoPath}/${coursePath}`;
  try {
    const stat = await fsInstance.fs.promises.stat(itemPath);
    if (!stat.isDirectory()) return null;

    const folderStructure = await fsInstance.getFolderStructure(
      itemPath,
      coursePath,
      getContents,
    );

    const courseData = generateCourseJson(
      folderStructure,
      missingSlides &&
        ((message, path) => {
          if (path) missingSlides.push(path);
          else console.warn(message);
        }),
    );
    const outline = folderStructure.find(({ name }) => name === RC5_FILENAME);
    if (courseData && typeof outline?.content === 'string')
      readOutlines.set(courseData, outline.content);
    return courseData || null;
  } catch (error) {
    rethrowStall(error);
    // The author has to know which file it is.
    if (error instanceof UnreadSlideError) throw error;
    debugLogError(`Error getting course data: ${error}`);
    return null;
  }
};

export const courseNotCreatedMessage = 'Course Data Could Not Be Created.';

/** Fails when the folder already holds a course, also one of another tab. */
const assertNoCourseIn = async (
  { r, fsInstance }: FsContextOptions,
  folder: string,
) => {
  const metaPath = join(getRepoPath(r), folder, RC5_FILENAME);
  if (await statIfExists(fsInstance.fs, metaPath)) {
    throw Error(courseNameInUseMessage);
  }
};

type CourseOrigin = Pick<CourseData, 'remoteGitUrl' | 'gitBranch'>;

/**
 * Read the remote and branch from the same draft as the manifest. Read HEAD
 * directly there because a Git writer may hold the ref lock while it waits
 * for the save to finish.
 */
const readCourseOrigin = async ({
  r,
  fsInstance,
}: FsContextOptions): Promise<CourseOrigin> => {
  const gitOps = new GitOperations(fsInstance);
  const remotes = await gitOps.listRepoRemotes(r);
  let gitBranch: string | undefined;
  if (!fsInstance.isElectron && r.fileSystemType === fsType.inBrowser) {
    const head = join(getGitDirectory(getRepoPath(r)), 'HEAD');
    if (await statIfExists(fsInstance.fs, head)) {
      const ref = await fsInstance.fs.promises.readFile(head, 'utf8');
      gitBranch = /^ref: refs\/heads\/(.+)$/.exec(String(ref).trim())?.[1];
    }
  } else {
    gitBranch = (await gitOps.getCurrentGitBranch(r)) ?? undefined;
  }
  return {
    remoteGitUrl: remotes.find((rem) => rem.remote === 'origin')?.url,
    gitBranch,
  };
};

/**
 * Runs work that creates a folder in the project, with the files that it is
 * given. If the work fails, a folder that was not there before is removed, so
 * that no half course is left and the next try gets the same paths. Any other
 * folder is never removed.
 *
 * Call this with the lock of a save, and only around the work that writes to
 * the folder. Otherwise a course that gets this name in the meantime is removed.
 * A caller that has just seen that the folder is not there says so with isFree.
 */
const removeNewFolderOnError = async <T>(
  { r, fsInstance }: FsContextOptions,
  folder: string,
  create: (fsInstance: GitFS) => Promise<T>,
  isFree = false,
): Promise<T> => {
  const repoPath = getRepoPath(r);
  if (fsInstance.savesTogether(repoPath)) {
    // Browser storage keeps nothing of work that failed, so a folder that is
    // there afterwards was made by another tab and is not removed.
    return fsInstance.inOneSave(repoPath, create);
  }
  const fullPath = join(repoPath, folder);
  const exists = () =>
    // A folder that cannot be checked could hold the work of the author.
    statIfExists(fsInstance.fs, fullPath).then(Boolean, () => true);
  const isNew = isInside(repoPath, fullPath) && (isFree || !(await exists()));

  try {
    return await create(fsInstance);
  } catch (error) {
    if (isNew && (await exists())) await fsInstance.deleteDir(r, folder);
    throw error;
  }
};

/**
 * Imports a course into a new folder and reads it back. If that fails, only a
 * folder that this import made is removed. Call this with the lock of a save.
 */
const importCourse = async (
  { r, fsInstance }: FsContextOptions,
  zip: JSZip,
  course: ImportedCourse,
): Promise<CourseData> => {
  const repoPath = getRepoPath(r);
  let isMade = false;
  const work = async (files: GitFS) => {
    await files.importCmi5CourseZip(zip, r, course, () => {
      isMade = true;
    });
    const courseData = await getCourseDataInFs({
      r,
      fsInstance: files,
      coursePath: course.folder,
    });
    if (!courseData) throw Error(courseNotCreatedMessage);
    return courseData;
  };
  // Browser storage keeps nothing of work that failed.
  if (fsInstance.savesTogether(repoPath)) {
    return fsInstance.inOneSave(repoPath, work);
  }

  try {
    return await work(fsInstance);
  } catch (error) {
    if (!isMade) throw error;
    await fsInstance.deleteDir(r, course.folder);
    const remains = await statIfExists(
      fsInstance.fs,
      join(repoPath, course.folder),
    ).then(Boolean, () => true);
    // The rest would refuse the next try, so the author has to know about it.
    if (remains) throw new UnfinishedProjectError(course.folder, error);
    throw error;
  }
};

export interface CreateNewCourseInFsOptions extends FsContextOptions {
  coursePath: string;
  courseTitle: string;
  courseAu: string;
  courseDescription: string;
  courseId: string;
  baseSlideTitle?: string;
  baseSlideContent?: string;
  /** Read from the project when it is not given. */
  origin?: CourseOrigin;
  isNewProject?: boolean;
}

/** The paths in a project of the files that a new course starts with. */
export function firstCourseFiles(
  coursePath: string,
  lessonName: string,
  slideTitle = 'Slide 1',
) {
  const lesson = join(coursePath, slugifyPath(lessonName));
  return {
    manifest: join(coursePath, RC5_FILENAME),
    lesson,
    slide: join(lesson, slugifyPath(slideTitle) + '.md'),
  };
}

/**
 * Creates a new CMI5 course structure in the virtual file system.
 * This includes creating the course directory, the AU subdirectory,
 * a base RC5.yaml metadata file, and an initial slide.
 *
 * @param repoName - The name of the repository (root directory) where the course should be created.
 * @param coursePath - The relative path within the repository where the course folder should be created.
 * @param courseAu - The name of the AU (Assignable Unit) folder to create inside the course.
 * @param courseDescription - A human-readable description of the course.
 * @param courseId - A unique identifier or URL for the course.
 * @param baseSlideTitle - The filename for the initial slide (defaults to "01_slide.md").
 * @param baseSlideContent - The initial content of the first slide (defaults to a predefined template).
 * @param origin - The remote and the branch of the project (read from the project by default).
 * @param isNewProject - Whether files that are there already stay, and creating the course fails.
 *
 * @returns A `Course` object containing metadata and parsed structure for the created course.
 *
 * @throws An error if directory or file creation fails.
 */

export const createNewCourseInFs = async ({
  r,
  fsInstance,
  coursePath,
  courseTitle,
  courseAu,
  courseDescription,
  courseId,
  baseSlideTitle = 'Slide 1',
  baseSlideContent = defaultEmptySlide.content ?? '',
  origin,
  isNewProject = false,
}: CreateNewCourseInFsOptions) => {
  try {
    await fsInstance.createDir(r, coursePath);
    const {
      manifest,
      lesson: auDirPath,
      slide: firstSlidePath,
    } = firstCourseFiles(coursePath, courseAu, baseSlideTitle);

    const { gitBranch, remoteGitUrl } =
      origin ?? (await readCourseOrigin({ r, fsInstance }));
    const buildTime = new Date().toISOString();

    // Create the course meta file
    const courseDataFileContent: CourseData = {
      blocks: [
        {
          blockName: coursePath,
          aus: [
            {
              auName: courseAu,
              dirPath: auDirPath,
              slides: [
                {
                  slideTitle: baseSlideTitle,
                  filepath: firstSlidePath,
                },
              ],
            },
          ],

          blockDescription: '',
        },
      ],
      courseTheme: defaultTheme,
      gitBranch,
      remoteGitUrl,
      buildTime,
      courseId,
      courseTitle,
      courseDescription,
      rc5Version: RC5_VERSION,
    };

    await fsInstance.createFile(
      r,
      manifest,
      YAML.stringify(courseDataFileContent),
      isNewProject,
    );

    // Create the base slide title
    await fsInstance.createFile(
      r,
      firstSlidePath,
      baseSlideContent,
      isNewProject,
    );

    const courseData = await getCourseDataInFs({ r, fsInstance, coursePath });

    const course: Course = {
      basePath: coursePath,
      courseData: courseData,
    };

    return course;
  } catch (error) {
    debugLog('Could not create course');
    throw error;
  }
};

export interface CreateCourseInFsOptions extends FsContextOptions {
  availableCourses: Course[];
  courseTitle: string;
  zipFile?: File;
  courseDescription: string;
  courseId: string;
  courseAu: string;
}

/**
 * Creates a course, or imports it from a zip file. No save, rename, deletion or
 * other creation can run until this has settled, and it is refused during one.
 */
export const createCourseInFs = async (options: CreateCourseInFsOptions) =>
  runExclusiveSave(() => writeCourse(options));

const writeCourse = async ({
  availableCourses,
  courseTitle,
  zipFile,
  fsInstance,
  r,
  courseDescription,
  courseId,
  courseAu,
}: CreateCourseInFsOptions) => {
  // Ensure this is a valid course name

  const coursePath = slugifyPath(courseTitle);

  if (availableCourses.find((course) => course.basePath === coursePath)) {
    throw zipFile
      ? new AuthorError(courseFolderInUseMessage(coursePath))
      : Error(courseNameInUseMessage);
  }

  if (!zipFile) {
    return removeNewFolderOnError(
      { r, fsInstance },
      coursePath,
      async (files) => {
        await assertNoCourseIn({ r, fsInstance: files }, coursePath);
        const course = await createNewCourseInFs({
          r,
          fsInstance: files,
          coursePath,
          courseTitle,
          courseAu,
          courseDescription,
          courseId,
        });
        if (!course.courseData) throw Error(courseNotCreatedMessage);
        return course;
      },
    );
  }

  // A name of dots has a folder name too, but nobody would find the course by it.
  if (!coursePath || /^[\s.]*$/.test(courseTitle)) {
    throw new AuthorError(courseNameMissingMessage);
  }

  const arrayBuffer = await zipFile.arrayBuffer();

  const zip = await JSZip.loadAsync(arrayBuffer);

  const courseData = await importCourse({ r, fsInstance }, zip, {
    folder: coursePath,
    title: courseTitle,
    id: courseId,
    description: courseDescription,
  });

  const course: Course = { basePath: coursePath, courseData };
  return course;
};

/**
 * Returns a list of all courses present in a repo. It keeps a course of which
 * the file cannot be read, because that can be repaired.
 *
 * @param repoName - The name of the directory where the repo exists.
 * @param options.mustBeComplete Fails when a folder cannot be read. The list
 * otherwise leaves out the courses in it.
 *
 */
export const findAllCourses = async (
  options: CourseListOptions,
): Promise<Course[]> =>
  (await readCourseFiles(options)).map(({ basePath, rc5Meta }) =>
    rc5Meta
      ? { basePath, courseTitle: rc5Meta.courseTitle }
      : { basePath, isUnreadable: true },
  );

/** Reads every course file of a project. One that cannot be read has no data. */
const readCourseFiles = async ({
  r,
  fsInstance,
  mustBeComplete,
}: CourseListOptions) => {
  const repoPath = getRepoPath(r);

  const folderStructure = mustBeComplete
    ? await fsInstance.getWholeFolderStructure(repoPath, '')
    : await fsInstance.getFolderStructure(repoPath, '');
  const flatFolder = flattenFolders(folderStructure);

  const rc5Nodes = flatFolder.filter((n) => n.name === RC5_FILENAME);

  return Promise.all(
    rc5Nodes.map(async (node) => ({
      basePath: dirname(normalize(node.id)),
      rc5Meta: await readRC5Meta(r, fsInstance, node.id),
    })),
  );
};

/**
 * Parses the RC5.yaml file into a TS object
 *
 *
 * @param repoName - The name of the directory where the repo exists.
 * @param metaPath - The path to the RC5.yaml file
 *
 */
export const readRC5Meta = async (
  r: RepoAccessObject,
  fsInstance: GitFS,
  metaPath: string,
  onRead?: (text: string) => void,
): Promise<CourseData | null> => {
  try {
    const navContent = await fsInstance.getFileContent(r, join(metaPath));
    if (navContent) onRead?.(navContent.content);
    if (!navContent?.content) throw new Error('No content in metadata');

    const courseData = parseCourseDataYamlForEditor(navContent.content);
    return courseData;
  } catch (err) {
    rethrowStall(err);
    debugLogError(`Failed to parse YAML: ${err}`);
    return null;
  }
};

interface SaveNames {
  folders: Map<string, Set<string>>;
  active: ReturnType<typeof pathsBeingSaved>;
}

export interface CreateUniquePathOptions {
  saveNames?: SaveNames;
  name: string; // Desired base name (e.g., slide title or folder name)
  basePath: string; // The directory under which the path will be created
  repoPath: string; // The repository root directory name
  isFile?: boolean; // Whether the path refers to a file (default: true)
  extension?: string; // Optional file extension (default: '.md' if isFile is true)
  overWriteName?: string; // If provided, will return early if candidate matches this path
  takenPaths?: Set<string>; // Paths that belong to something else, even if no file exists there
  fsInstance: GitFS; // Custom FS instance (default: gitFs)
}

/**
 * Generates a unique path (file or folder) under a given base path in a virtual file system.
 *
 * This function ensures there are no naming collisions in the specified repository.
 * If `overWriteName` matches the candidate name, that name is returned immediately.
 *
 * @param options - Configuration object containing path generation parameters
 * @returns A unique relative path string under the provided base path
 * @throws When it is not certain that a path is free, because a move to that
 * path could replace the file of another slide.
 */
export const createUniquePath = async ({
  name,
  basePath,
  repoPath,
  isFile = true,
  extension = '.md',
  overWriteName,
  takenPaths,
  saveNames,
  fsInstance,
}: CreateUniquePathOptions): Promise<string> => {
  let copyNumber = 0;
  const key = (path: string) => foldName(normalize(path));
  const own = isFile && overWriteName ? key(overWriteName) : undefined;
  const reserved =
    isFile && takenPaths ? new Set([...takenPaths].map(key)) : undefined;
  let entries = saveNames?.folders.get(basePath);
  if (reserved && !entries) {
    // A new lesson may not have a folder yet.
    const folder = join('/', repoPath, basePath);
    const names = (await statIfExists(fsInstance.fs, folder))
      ? await fsInstance.fs.promises.readdir(folder)
      : [];
    entries = new Set(names.map((entry) => key(join(basePath, String(entry)))));
    saveNames?.folders.set(basePath, entries);
  }

  for (;;) {
    const suffix = copyNumber === 0 ? '' : `-${copyNumber}`;
    const candidate = isFile
      ? `${basePath}/${name}${suffix}${extension}`
      : `${basePath}/${name}${suffix}`;

    if (
      overWriteName &&
      (candidate === overWriteName ||
        (!takenPaths?.has(candidate) && own === key(candidate)))
    )
      return overWriteName;

    const fullPath = `/${repoPath}/${candidate}`;
    const exists =
      takenPaths?.has(candidate) ||
      reserved?.has(key(candidate)) ||
      (await statIfExists(fsInstance.fs, fullPath).catch(() => {
        throw Error(`Could not check whether ${candidate} is free`);
      })) ||
      entries?.has(key(candidate)) ||
      saveNames?.active?.additions.has(key(candidate));

    if (exists) {
      copyNumber++;
    } else {
      // A slide added during this save must avoid this name even before
      // the move or write makes it visible in the folder.
      saveNames?.active?.paths.add(candidate);
      return candidate;
    }
  }
};

export function flattenSlides(courseData: CourseData): SlideType[] {
  const slides: SlideType[] = [];

  for (const block of courseData.blocks) {
    for (const au of block.aus) {
      slides.push(...au.slides);
    }
  }

  return slides;
}

/** What a move reports when the new files are complete, but old ones are left. */
type Leftover = StalledMoveError | KeptFileError;

/** A save while it runs. */
interface SaveRun {
  editor: EditorCourse;
  repo: string;
  fsInstance: GitFS;
  progress: SaveProgress;
  saveNames?: SaveNames;
  /** A move that is made, and that left something of the old files. */
  leftover?: Leftover;
  slideFiles?: Map<string, SlideFile>;
  /** What the course file holds when the folder of the course is moved back. */
  oldCourseText?: string;
}

/**
 * Whether the new files are complete, and something of the old ones is left: the
 * browser has not finished removing them, or one was changed meanwhile.
 */
const isLeftover = (error: unknown): error is Leftover =>
  (error instanceof StalledMoveError || error instanceof KeptFileError) &&
  error.isMoved;

/**
 * Moves files, and tells what is left of the old ones. The author may then close
 * the tab, so the course must name the new files first. Whoever calls this goes
 * on, and reports the leftover at the end.
 * @param courseText What the course file holds after the move of a course.
 */
const moveFiles = (
  fsInstance: GitFS,
  repo: string,
  { from, to }: Move,
  courseText?: string,
) =>
  fsInstance.mvFile(repo, from, to, courseText).then(
    () => undefined,
    (error: unknown) => {
      if (isLeftover(error)) return error;
      throw error;
    },
  );

/** Lists the paths that belong to a lesson or a slide of the course. */
export const pathsInUse = (courseData: CourseData) =>
  new Set([
    ...courseData.blocks.flatMap((block) => block.aus.map((au) => au.dirPath)),
    ...flattenSlides(courseData).map((slide) => slide.filepath),
  ]);

/**
 * Finds a path of the course, or of its pending work, that is not in its folder.
 * A course that was copied or renamed in the file tree still names its old folder.
 */
export const findPathOutsideCourse = (
  coursePath: string,
  { courseData, courseOperations }: EditorCourse,
) =>
  [...pathsInUse(courseData), ...Object.keys(courseOperations)].find(
    (path) => !staysInCourse(coursePath, path),
  );

/**
 * Refuses a save that would change files of another course. Call this before
 * anything is written, so that the author can still discard the changes.
 */
async function assertStaysInCourse(coursePath: string, run: SaveRun) {
  const path = findPathOutsideCourse(coursePath, run.editor);
  if (path !== undefined) throw new AuthorError(outsideCourseMessage(path));

  // A lesson that has the course folder as its own would move out of it.
  for (const au of run.editor.courseData.blocks.flatMap(({ aus }) => aus)) {
    const lessonPath = await chooseLessonPath(au, run);
    if (!staysInCourse(coursePath, lessonPath)) {
      throw new AuthorError(outsideCourseMessage(normalize(lessonPath)));
    }
  }
}

/**
 * Leave shared files of older courses alone until a slide needs its own copy.
 */
async function separateSharedFiles({
  editor,
  repo,
  fsInstance,
  saveNames,
}: SaveRun) {
  const owners = new Map<string, SlideType>();
  for (const slide of flattenSlides(editor.courseData)) {
    const owner = owners.get(slide.filepath);
    const operation = editor.courseOperations[slide.filepath];
    if (
      owner &&
      (slideText(owner) !== slideText(slide) ||
        operation === Operation.Add ||
        operation === Operation.Edit ||
        editor.editedSlides?.includes(slide.filepath))
    ) {
      // A retry may have a different first slide after a reorder.
      if (operation !== Operation.Add) {
        editor.courseOperations[slide.filepath] = Operation.Edit;
      }
      slide.filepath = await createUniquePath({
        name: slugifyPath(slide.slideTitle),
        basePath: dirname(slide.filepath),
        repoPath: repo,
        takenPaths: pathsInUse(editor.courseData),
        saveNames,
        fsInstance,
      });
      editor.courseOperations[slide.filepath] = Operation.Add;
    }
    owners.set(slide.filepath, owners.get(slide.filepath) ?? slide);
  }
}

/**
 * Updates the directory and file paths for all AUs and their slides in the course.
 *
 * @remarks
 * This function iterates through all blocks and AUs in the course and:
 * - Renames AU directories if their names (slugs) have changed.
 * - Renames slide files if their titles (slugs) have changed or if the AU directory was moved.
 * - Ensures all paths are unique and consistent within the repo.
 *
 * Useful when course data has been edited and you want to ensure the filesystem
 * reflects updated AU or slide titles.
 *
 * Uses `createUniquePath()` to avoid name collisions and `mvFile()` to perform moves.
 * The course data and the progress are updated after each move, so they match the
 * disk when a later step fails.
 */
export async function updatePaths(run: SaveRun) {
  for (const block of run.editor.courseData.blocks) {
    for (const au of block.aus) {
      await updateAUPath(au, run);
    }
  }
}

/** Records a move that was made on disk. */
const recordMove = (run: SaveRun, move: Move) => {
  const { editor, saveNames } = run;
  saveNames?.folders
    .get(dirname(move.from))
    ?.delete(foldName(normalize(move.from)));
  applyMove(editor, move);
  recordStep(run, { type: 'move', move });
};

/**
 * Finds out whether a move that failed was made, and follows the files. The
 * move stays pending, and an error is thrown, as long as that is not certain.
 */
async function settlePendingMove(run: SaveRun) {
  const { repo, fsInstance, progress, oldCourseText } = run;
  if (!progress.pendingMove) return;
  const { from, to, isCourseFolder } = progress.pendingMove;
  const exists = (path: string) =>
    statIfExists(fsInstance.fs, join('/', repo, path)).catch(() => {
      throw Error(`Could not check whether "${from}" was moved to "${to}"`);
    });

  const isAtSource = await exists(from);
  const isAtTarget = await exists(to);
  if (isAtSource && isAtTarget) {
    throw Error(
      `"${from}" and "${to}" both exist. Keep the one that is complete, remove the other one and save again`,
    );
  }
  if (isCourseFolder) {
    if (isAtTarget)
      run.leftover = await moveFiles(
        fsInstance,
        repo,
        { from: to, to: from },
        oldCourseText,
      );
  } else if (!isAtSource) {
    recordMove(run, { from, to });
  }
  progress.pendingMove = undefined;
}

/** Moves a lesson folder or a slide file, and records the move. */
async function moveAndRecord(run: SaveRun, move: Move) {
  const { editor, repo, fsInstance, progress } = run;
  const { from, to } = move;
  const slides = flattenSlides(editor.courseData).filter(
    (slide) =>
      isInside(from, slide.filepath) && !isWithoutFile(slide, run.slideFiles),
  );
  // The next save writes these slides again from the text in the editor.
  const rewrite = (lostSlides: SlideType[]) =>
    lostSlides.forEach((slide) =>
      progress.steps.push({ type: 'write', path: slide.filepath }),
    );
  progress.changedFiles.push(from, to);

  if (!(await statIfExists(fsInstance.fs, join('/', repo, from)))) {
    if (slides.length > 0) {
      rewrite(slides);
      throw Error(
        `"${from}" is missing, so it could not be renamed. Save again to write its slides from the editor, and check its other files`,
      );
    }
    recordMove(run, move);
    return;
  }

  try {
    run.leftover = (await moveFiles(fsInstance, repo, move)) ?? run.leftover;
  } catch (error) {
    // Some file systems move by removing every file and writing it again, so an
    // interrupted move can lose files.
    rewrite(slides.filter((slide) => typeof slide.content === 'string'));
    if (error instanceof KeptFileError)
      throw Error(`The lesson is whole in "${from}". ${error.message}`);
    const isFolder = !slides.some((slide) => slide.filepath === from);
    progress.pendingMove = move;
    let hint = `It is not certain whether "${from}" was moved to "${to}"`;
    try {
      await settlePendingMove(run);
      const isMoved = progress.steps.at(-1)?.type === 'move';
      hint = isFolder
        ? `The lesson is in "${isMoved ? to : from}" now. Check its images and other files there`
        : '';
    } catch (err) {
      debugLogError(`${err}`);
    }
    const reason = (
      error instanceof Error ? error.message : String(error)
    ).trimEnd();
    const separator = /[.!?]$/.test(reason) ? ' ' : '. ';
    throw Error([reason, hint].filter(Boolean).join(separator));
  }

  recordMove(run, move);
}

/** Gives the folder that fits the name of a lesson, beside its current one. */
const chooseLessonPath = (au: CourseAU, run: SaveRun) =>
  createUniquePath({
    name: slugifyPath(au.auName),
    basePath: dirname(au.dirPath),
    repoPath: run.repo,
    isFile: false,
    overWriteName: au.dirPath,
    takenPaths: pathsInUse(run.editor.courseData),
    fsInstance: run.fsInstance,
  });

/**
 * Update paths based on whats in course file
 */
export async function updateAUPath(au: CourseAU, run: SaveRun): Promise<void> {
  const oldDirPath = au.dirPath;
  const newDirPath = await chooseLessonPath(au, run);

  if (newDirPath !== oldDirPath) {
    await moveAndRecord(run, { from: oldDirPath, to: newDirPath });
  }

  //update indivisual & team scenarios at the root
  const response = await updateSlidePaths(au, run);

  au.rangeosScenarioName = response.firstScenario?.name;
  au.rangeosScenarioUUID = response.firstScenario?.uuid;
  au.promptClassId = response.firstScenario?.promptClass;

  au.teamSSOEnabled =
    response.firstTeamScenario?.uuid || response.firstTeamScenario?.name
      ? true
      : false;
}

export async function updateSlidePaths(
  au: CourseAU,
  run: SaveRun,
): Promise<{
  firstScenario?: ScenarioContent;
  firstTeamScenario?: ScenarioContent;
}> {
  let firstScenario: ScenarioContent | undefined = undefined;
  let firstTeamScenario: ScenarioContent | undefined = undefined;

  for (const slide of au.slides) {
    const fileName = slugifyPath(slide.slideTitle);
    const expectedPath = join(au.dirPath, fileName + '.md');

    const currentPath = slide.filepath;

    // An unchanged shared file in an older course has no single title. A file
    // that is missing may come back under the name that it had.
    if (
      currentPath !== expectedPath &&
      !isWithoutFile(slide, run.slideFiles) &&
      !flattenSlides(run.editor.courseData).some(
        (other) => other !== slide && other.filepath === currentPath,
      )
    ) {
      const uniquePath = await createUniquePath({
        name: fileName,
        basePath: au.dirPath,
        repoPath: run.repo,
        isFile: true,
        extension: '.md',
        overWriteName: currentPath,
        saveNames: run.saveNames,
        takenPaths: pathsInUse(run.editor.courseData),
        fsInstance: run.fsInstance,
      });

      if (currentPath !== uniquePath) {
        await moveAndRecord(run, { from: currentPath, to: uniquePath });
      }
    }

    if (typeof slide.content === 'string') {
      let individualTrainingScenarios: ScenarioContent[];
      try {
        individualTrainingScenarios = getScenarioDirectives(slide.content);
      } catch {
        individualTrainingScenarios = [];
      }

      let teamExerciseScenarios: ScenarioContent[];

      try {
        teamExerciseScenarios = getScenarioDirectives(
          slide.content,
          'consoles',
        ) as ScenarioContent[];
      } catch {
        teamExerciseScenarios = [];
      }

      if (
        individualTrainingScenarios &&
        individualTrainingScenarios.length > 0
      ) {
        firstScenario = individualTrainingScenarios[0];
      }
      if (teamExerciseScenarios && teamExerciseScenarios.length > 0) {
        firstTeamScenario = teamExerciseScenarios[0] as ScenarioContent;
      }
    }
  }
  return { firstScenario, firstTeamScenario };
}

export interface CreateLessonOptions extends FsContextOptions {
  courseData: CourseData;
  blockIndex: number;
  auName: string;
  coursePath: string;
  defaultLessonTheme?: Rc5Theme;
}

export const createLesson = async ({
  r,
  fsInstance,
  courseData,
  blockIndex,
  auName,
  coursePath,
  defaultLessonTheme,
}: CreateLessonOptions) => {
  if (blockIndex < 0 || blockIndex >= courseData.blocks.length) {
    throw new Error(`Invalid blockIndex ${blockIndex}`);
  }

  const repoPath = getRepoPath(r);

  const auSlug = slugifyPath(auName);

  const uniqueAuPath = await createUniquePath({
    name: auSlug,
    basePath: coursePath,
    repoPath,
    isFile: false,
    takenPaths: pathsInUse(courseData),
    fsInstance,
  });

  const slideSlug = slugifyPath(defaultEmptySlide.slideTitle);
  const filepath = join(uniqueAuPath, `${slideSlug}.md`);

  const theNewLesson: CourseAU = {
    auName,
    dirPath: uniqueAuPath,
    slides: [
      {
        ...defaultEmptySlide,
        filepath,
      },
    ],
    ...(defaultLessonTheme ? { lessonTheme: defaultLessonTheme } : {}),
  };

  // Get original block
  const targetBlock = courseData.blocks[blockIndex];

  // Create a new aus array with the new lesson appended
  const updatedAus = [
    ...targetBlock.aus,
    withOwnId(courseData, targetBlock.blockName, theNewLesson),
  ];

  // Create a new block with updated aus
  const updatedBlock = {
    ...targetBlock,
    aus: updatedAus,
  };

  // Create a new blocks array with the updated block at blockIndex
  const blocks = courseData.blocks.map((block, i) =>
    i === blockIndex ? updatedBlock : block,
  );

  // Return fully new courseData
  const newCourseData = {
    ...courseData,
    blocks,
  };
  return newCourseData;
};

export interface ComputeCourseJsonOptions extends FsContextOptions {
  course: Course;
  courseOperationsSet: Record<string, Operation>;
  /** The slides that the author edited, also when the text ended as it was. */
  editedSlides?: string[];
  /** Paths that earlier failed attempts changed, which are still to be staged. */
  earlierChangedFiles?: string[];
  /** Slides that an earlier attempt found with the text of the editor, not staged yet. */
  earlierMatchedSlides?: Record<string, string>;
  /** A move by an earlier failed attempt, which may or may not have happened. */
  pendingMove?: PendingMove;
  slideFiles?: SlideFiles;
  outline?: string;
}

/**
 * Saturates the front end file system with data from a course.json file.
 * This generally happens on the switch between design view and code view.
 *
 *
 * @param repoName - The name of the directory where the repo exists.
 * @param course - The CourseData object which you wish to seed the file system from.
 *
 * @throws {AuthorError} When the save would leave the course folder. Nothing is changed.
 * @throws {OutsideChangesError} When another program changed a slide that would be
 * written. No slide is written.
 * @throws {PartialSaveError} When a step fails. The error holds the state on disk, from
 * which the next attempt has to continue.
 */
export const computeCourseFromJsonFs = async (
  options: ComputeCourseJsonOptions,
): Promise<SavedCourse> => {
  const { r, course, fsInstance, earlierChangedFiles, pendingMove } = options;
  const repoPath = getRepoPath(r);
  try {
    return await fsInstance.inOneSave(repoPath, async (files) =>
      writeCourseFiles(
        { ...options, fsInstance: files },
        await readCourseOrigin({ r, fsInstance: files }),
      ),
    );
  } catch (error) {
    if (
      error instanceof SaveNotConfirmedError ||
      !fsInstance.savesTogether(repoPath)
    )
      throw error;
    if (error instanceof OutsideChangesError)
      throw new OutsideChangesError(error.slides, {
        steps: [],
        changedFiles: earlierChangedFiles ?? [],
        pendingMove,
      });
    // Browser storage kept every old file, so the steps of this attempt never
    // happened. The next one only has to write the files that are missing.
    throw new PartialSaveError(
      errorMessage(error, String(error)),
      {
        steps: await missingSlides(course, repoPath, fsInstance),
        changedFiles: earlierChangedFiles ?? [],
        pendingMove,
        isRefused: true,
      },
      error instanceof PartialSaveError ? error.failedSlide : undefined,
    );
  }
};

/** Finds which of these slides have no file. */
const pathsWithoutFile = async (
  slides: SlideType[],
  repoPath: string,
  fsInstance: GitFS,
): Promise<string[]> => {
  const paths: string[] = [];
  for (const { filepath } of slides) {
    // A file that cannot be checked could hold the work of the author.
    if (!(await statIfExists(fsInstance.fs, join('/', repoPath, filepath))))
      paths.push(filepath);
  }
  return paths;
};

/** Finds the slides that have no file, which a save must write in any case. */
const missingSlides = async (
  { courseData }: Course,
  repoPath: string,
  fsInstance: GitFS,
): Promise<SaveStep[]> =>
  (
    await pathsWithoutFile(
      courseData ? flattenSlides(courseData) : [],
      repoPath,
      fsInstance,
    )
  ).map((path) => ({ type: 'write', path }));

/**
 * Finds the slides that look empty only because their file is missing. An old
 * course file can still hold the text of such a slide, which is shown then.
 */
export const findLostSlides = (
  courseData: CourseData,
  { r, fsInstance }: FsContextOptions,
) =>
  pathsWithoutFile(
    flattenSlides(courseData).filter(
      (slide) => typeof slide.filepath === 'string' && !slideText(slide),
    ),
    getRepoPath(r),
    fsInstance,
  );

/** Whether a slide is empty because its file is missing. No save writes it. */
const isWithoutFile = (slide: SlideType, files?: Map<string, SlideFile>) =>
  files?.get(slide.filepath) === null && !slideText(slide);

/**
 * Refuses a change of a file or folder in Project Files when the file of a
 * course names it, or something in it. The slide would look empty after that.
 */
export const assertNoCourseNames = async (
  options: FsContextOptions,
  path: string,
) => {
  const target = foldName(normalize(path));
  const courses = await readCourseFiles({
    ...options,
    mustBeComplete: true,
  }).catch(() => {
    throw new AuthorError(
      'Could not check the course files. Check access to the project and try again.',
    );
  });
  for (const { basePath, rc5Meta } of courses) {
    const folder = foldName(basePath);
    if (target === folder || !isInside(folder, target)) continue;
    if (!rc5Meta)
      throw new AuthorError(
        `Could not read "${join(basePath, RC5_FILENAME)}". Check the course file and try again.`,
      );
    if (
      [...pathsInUse(rc5Meta)].some((named) =>
        isInside(target, foldName(named)),
      )
    )
      throw new AuthorError(namedByCourseMessage(basename(path)));
  }
};

interface SavedCourse {
  /** Every path that has to be staged, also those of matched slides. */
  changedFiles: string[];
  matchedSlides: Record<string, string>;
  courseData: CourseData;
  steps: SaveStep[];
  keptSlides?: string[];
  outline: string;
}

// A rename can leave the only new text beside a slide that a later save
// has written again. Check every folder before the first removal.
async function checkLessonDeletions(run: SaveRun, saved: CourseData | null) {
  const { editor, fsInstance, repo } = run;
  const live = [...pathsInUse(editor.courseData)].map((path) =>
    normalize(path),
  );
  const lessons = saved?.blocks.flatMap((block) => block.aus) ?? [];
  const listed = new Set([
    ...live,
    ...lessons.flatMap((lesson) =>
      lesson.slides.map((slide) => normalize(slide.filepath)),
    ),
  ]);
  const kept: string[] = [];
  for (const [folder, operation] of Object.entries(editor.courseOperations)) {
    if (operation !== Operation.Delete) continue;
    const root = join(repo, folder);
    const stat = await statIfExists(fsInstance.fs, root).catch((cause) => {
      throw Object.assign(
        Error(`Could not confirm the deletion of ${folder}`),
        { cause },
      );
    });
    if (!stat?.isDirectory()) continue;

    const other = lessons.filter(
      (lesson) => normalize(lesson.dirPath) !== normalize(folder),
    );
    const shared = [
      ...live,
      ...other.flatMap((lesson) =>
        lesson.slides.map((slide) => normalize(slide.filepath)),
      ),
    ];
    const files: string[] = [];
    const dirs = [''];
    for (const dir of dirs) {
      for (const entry of await fsInstance.listEntries(join(root, dir))) {
        const name = join(dir, entry.name);
        if (entry.isDirectory) dirs.push(name);
        else if (entry.isFile) files.push(name);
      }
    }
    const extra = files.filter(
      (name) => /\.md$/i.test(name) && !listed.has(join(folder, name)),
    );
    if (!extra.length && !shared.some((path) => isInside(folder, path)))
      continue;

    // Use ordinary file deletions so a retry and Git see only the slides
    // that belonged to this lesson. A kept slide may need any of its images.
    delete editor.courseOperations[folder];
    for (const name of files) {
      const path = join(folder, name);
      if (listed.has(path) && !shared.includes(path))
        editor.courseOperations[path] = Operation.Delete;
    }
    kept.push(...extra);
  }
  return kept.sort();
}

/**
 * Finds the edited slides of which the file holds the text of the editor. An
 * edit that was undone writes nothing, but its file can still wait to be
 * staged. A file with another text was changed outside the app, so it stays
 * out. If an earlier attempt already took the slide, it stays in, and staging
 * then refuses the other text.
 * @returns The paths to stage, and the text of every matched slide.
 */
const matchSlides = async (
  r: RepoAccessObject,
  { editor, fsInstance, progress }: SaveRun,
  earlier: Record<string, string>,
) => {
  const files: string[] = [];
  const matched = { ...earlier };
  for (const path of progress.changedFiles) delete matched[path];
  for (const slide of flattenSlides(editor.courseData)) {
    const path = slide.filepath;
    if (
      !editor.editedSlides?.includes(path) ||
      progress.changedFiles.includes(path)
    )
      continue;
    const text = slideText(slide);
    const file = await fsInstance.getFileContent(r, path);
    if (file?.content !== text && matched[path] === undefined) continue;
    files.push(path);
    matched[path] = text;
  }
  return { files, matched };
};

function recordStep(run: SaveRun, step: SaveStep) {
  run.progress.steps.push(step);
  if (run.slideFiles) followSaveStep(run.slideFiles, step);
}

const plainText = (text: string) =>
  text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');

type SlideCheck = Pick<
  SaveRun,
  'editor' | 'fsInstance' | 'repo' | 'slideFiles'
>;

/** Compares the file both before asking and immediately before replacing it. */
async function checkSlide(
  { repo, fsInstance, slideFiles }: SlideCheck,
  path: string,
  slide?: SlideType,
  choice?: SlideChoice,
): Promise<'write' | 'same' | OutsideChange> {
  if (!slideFiles) return 'write';
  const known = slideFiles.get(path);
  const file = join('/', repo, path);
  let text: string;
  try {
    text = decodeText(await fsInstance.fs.promises.readFile(file));
  } catch (error) {
    if (!hasErrorCode(error, 'ENOENT')) throw error;
    if (choice?.useOther)
      throw new AuthorError(
        `"${path}" is gone. Your text is still in the editor. Save again to keep it.`,
      );
    return 'write';
  }
  const current = plainText(text);
  if (choice) {
    if (current === plainText(choice.text)) return 'same';
  } else {
    if (slide && current === plainText(slideText(slide))) return 'same';
    const expected =
      known && typeof known === 'object'
        ? [known.expected, known.attempted]
        : [known];
    if (
      expected.some(
        (value) => typeof value === 'string' && plainText(value) === current,
      )
    )
      return 'write';
  }
  return {
    path,
    title: slide?.slideTitle ?? basename(path),
    text,
    kind: slide ? undefined : 'delete',
  };
}

/** Rechecks every pending slide before any choice changes the editor. */
export async function findOutsideChanges(
  run: SlideCheck,
  choices?: Map<string, SlideChoice>,
) {
  const changes = new Map<string, OutsideChange>();
  for (const slide of flattenSlides(run.editor.courseData)) {
    const path = slide.filepath;
    const operation = run.editor.courseOperations[path];
    if (
      !operation ||
      operation === Operation.Add ||
      isWithoutFile(slide, run.slideFiles)
    )
      continue;
    const result = await checkSlide(run, path, slide, choices?.get(path));
    if (typeof result !== 'string') changes.set(path, result);
  }
  // A choice about text must never decide whether a file is deleted.
  if (changes.size) return [...changes.values()];
  for (const [path, operation] of Object.entries(run.editor.courseOperations)) {
    if (
      operation !== Operation.Delete ||
      typeof run.slideFiles?.get(path) !== 'string'
    )
      continue;
    const result = await checkSlide(run, path, undefined, choices?.get(path));
    if (typeof result !== 'string') changes.set(path, result);
  }
  return [...changes.values()];
}

const writeCourseFiles = async (
  {
    r,
    fsInstance,
    course,
    courseOperationsSet,
    editedSlides,
    earlierChangedFiles = [],
    earlierMatchedSlides = {},
    pendingMove,
    slideFiles,
    outline,
  }: ComputeCourseJsonOptions,
  origin: CourseOrigin,
): Promise<SavedCourse> => {
  const editableCourseData = structuredClone(course.courseData);

  const repoPath = getRepoPath(r);
  if (!editableCourseData) {
    debugLogError('Could not saturate file system, course data is null');
    throw Error('Course Data is null');
  }

  const progress: SaveProgress = {
    steps: [],
    changedFiles: [...earlierChangedFiles],
    pendingMove,
  };
  const metaPath = join(course.basePath, RC5_FILENAME);
  let current: string | undefined;
  const rc5Meta = await readRC5Meta(r, fsInstance, metaPath, (text) => {
    current = text;
  });
  if (
    outline !== undefined &&
    current !== undefined &&
    !(current === '' && earlierChangedFiles.includes(metaPath)) &&
    plainText(current) !== plainText(outline)
  ) {
    const change: OutsideChange = {
      path: metaPath,
      title: 'Course outline',
      text: current,
      kind: 'outline',
    };
    throw new OutsideChangesError([change], progress);
  }

  // An earlier attempt may have left this file half written. The editor holds the
  // whole course, so in that case the file is written again.
  if (!rc5Meta && !earlierChangedFiles.includes(metaPath)) {
    throw Error('RC5 file is empty');
  }
  let failedSlide: PartialSaveError['failedSlide'];
  const { changedFiles, steps } = progress;
  const run: SaveRun = {
    editor: {
      courseData: editableCourseData,
      courseOperations: { ...courseOperationsSet },
      editedSlides,
    },
    repo: repoPath,
    fsInstance,
    progress,
    slideFiles: slideFiles && new Map(Object.entries(slideFiles)),
    saveNames: { folders: new Map(), active: pathsBeingSaved(repoPath) },
  };
  await assertStaysInCourse(course.basePath, run);

  // If there are no course operations, then we are not updating any files, only things such as ordering
  try {
    await settlePendingMove(run);
    const outsideChanges = await findOutsideChanges(run);
    if (outsideChanges.length)
      throw new OutsideChangesError(outsideChanges, progress);
    const keptSlides = Object.values(run.editor.courseOperations).includes(
      Operation.Delete,
    )
      ? await checkLessonDeletions(run, rc5Meta)
      : [];
    await separateSharedFiles(run);
    const flatSlides = flattenSlides(editableCourseData);

    for (const [path, operation] of Object.entries(
      run.editor.courseOperations,
    )) {
      let filepath = path;
      const absPath = `${repoPath}/${filepath}`;

      const slide = flatSlides.find((s) => s.filepath === filepath);

      // A file that belongs to a slide is never deleted.
      switch (slide ? Operation.Edit : operation) {
        case Operation.Delete:
          // A folder that still holds a lesson or a slide is not deleted either.
          if (
            [...pathsInUse(editableCourseData)].some((path) =>
              isInside(filepath, path),
            )
          ) {
            debugLogError(`Kept ${filepath}, because the course uses it`);
            break;
          }

          try {
            const checkPath = () =>
              statIfExists(fsInstance.fs, absPath).catch(() => {
                throw Error(`Could not confirm the deletion of ${filepath}`);
              });

            const stat = await checkPath();
            if (!stat) {
              debugLogError(`Path not found for deletion: ${filepath}`);
              recordStep(run, { type: 'delete', path: filepath });
              break;
            }

            if (typeof run.slideFiles?.get(filepath) === 'string') {
              const result = await checkSlide(run, filepath);
              if (typeof result !== 'string')
                throw new OutsideChangesError([result], progress);
            }
            changedFiles.push(filepath);
            if (stat.isDirectory()) {
              await fsInstance.deleteDir(r, filepath);
            } else {
              await fsInstance.deleteFile(r, filepath);
            }

            // The delete helpers only log their errors, so confirm the path is gone.
            if (await checkPath()) throw Error(`Could not delete ${filepath}`);
            run.saveNames?.folders
              .get(dirname(filepath))
              ?.delete(foldName(normalize(filepath)));
            recordStep(run, { type: 'delete', path: filepath });
          } catch (err) {
            debugLogError(`Failed to delete ${filepath}, ${err}`);
            throw err;
          }
          break;

        case Operation.Add:
        case Operation.Edit: {
          if (!slide) {
            debugLogError(`No matching slide found for path: ${filepath}`);
            break;
          }
          // An empty file in its place would hide that the text is lost.
          if (isWithoutFile(slide, run.slideFiles)) break;

          // An outside file can appear after the slide was added. On retry a
          // partial write is an edit, so it keeps its assigned path.
          if (operation === Operation.Add) {
            const takenPaths = pathsInUse(editableCourseData);
            takenPaths.delete(filepath);
            const free = await createUniquePath({
              name: slugifyPath(slide.slideTitle),
              basePath: dirname(filepath),
              repoPath,
              takenPaths,
              saveNames: run.saveNames,
              fsInstance,
            });
            if (free !== filepath) {
              recordMove(run, { from: filepath, to: free });
              filepath = free;
            }
          }

          const content = slideText(slide);
          const result = await checkSlide(run, filepath, slide);
          if (typeof result !== 'string')
            throw new OutsideChangesError([result], progress);
          try {
            if (result === 'write') {
              changedFiles.push(filepath);
              await fsInstance.createFile(r, filepath, content);
            }
            recordStep(run, { type: 'write', path: filepath, content });
          } catch (err) {
            debugLogError(
              `Failed to handle ${operation} for ${filepath}, ${err}`,
            );
            steps.push({ type: 'write', path: filepath, attempted: content });
            failedSlide = { title: slide.slideTitle, path: filepath };
            throw err;
          }
          break;
        }

        default:
          debugLogError(`Unknown operation type for ${filepath}: ${operation}`);
      }
    }
    await updatePaths(run);
    const { files, matched } = await matchSlides(r, run, earlierMatchedSlides);
    progress.matchedSlides = matched;

    editableCourseData.rc5Version = RC5_VERSION;

    Object.assign(editableCourseData, origin);
    editableCourseData.buildTime = new Date().toISOString();

    // update the file system
    changedFiles.push(metaPath);
    // The file can be missing after a course rename that stopped halfway.
    const write = rc5Meta ? fsInstance.updateFile : fsInstance.createFile;
    const text = stringifyCourseDataYaml(
      stripSlideContent(editableCourseData, run.slideFiles),
    );
    await write(r, metaPath, text);
    progress.outline = text;
    if (run.leftover) throw run.leftover;

    return {
      changedFiles: [...new Set([...changedFiles, ...files])],
      matchedSlides: matched,
      courseData: editableCourseData,
      steps,
      keptSlides,
      outline: text,
    };
  } catch (err) {
    if (err instanceof OutsideChangesError) throw err;
    debugLogError(
      `Could not compute from course object to directory structure, ${err}`,
    );
    throw new PartialSaveError(
      errorMessage(err),
      {
        ...progress,
        changedFiles: [...new Set(changedFiles)],
      },
      failedSlide,
    );
  }
};

/** Only text without a slide file belongs in the course file. */
const stripSlideContent = (
  course: CourseData,
  files?: Map<string, SlideFile>,
): CourseData => ({
  ...course,
  blocks: course.blocks.map((block) => ({
    ...block,
    aus: block.aus.map((au) => {
      // Extract KSATs from all slides in this AU
      const allKsats: KSATElementType[] = [];
      au.slides.forEach((slide) => {
        if (slide.content && typeof slide.content === 'string') {
          const slideKsats = extractKsatsFromSlide(slide.content);
          allKsats.push(...slideKsats);
        }
      });

      // Remove duplicates and map to structured format
      const uniqueKsats = [...new Set(allKsats)];

      const auClean: CourseAU = {
        ...au,
        slides: au.slides.map(({ content, ...rest }) => {
          // In older courses the only copy can still be in the course file.
          return {
            ...rest,
            content: files?.get(rest.filepath) === null ? content : '',
          };
        }),
        ksats: uniqueKsats,
      };
      return auClean;
    }),
  })),
});

// Extract KSAT data from slide content
const extractKsatsFromSlide = (slideContent: string): KSATElementType[] => {
  try {
    // Look for JSON blocks in the slide content
    const jsonMatch = slideContent.match(/```json\s*([\s\S]*?)\s*```/);
    if (jsonMatch) {
      const jsonContent = jsonMatch[1];
      const parsed = JSON.parse(jsonContent);
      return parsed.ksats || [];
    }
  } catch (error) {
    console.warn('Failed to extract KSATs from slide content:', error);
  }
  return [];
};

interface CreateNewCourseFSOptions extends FsContextOptions {
  course: CourseData;
}

/**
 * Fails when the project shows an entry of that name, also one without a
 * course, and when the project or the place of the folder cannot be read.
 * This does not reserve the name. Another program can still take it afterwards.
 */
const assertNameIsFree = async (
  { r, fsInstance }: FsContextOptions,
  name: string,
) => {
  const repoPath = getRepoPath(r);
  const refuseUnread = (error: unknown) => {
    debugLogError(`Could not read the project, ${error}`);
    throw new AuthorError(projectNotListedMessage);
  };
  const entries = await fsInstance.fs.promises
    .readdir(repoPath)
    .catch(refuseUnread);
  const taken = nameInUse(entries, name);
  if (taken !== undefined) throw new AuthorError(nameInProjectMessage(taken));

  const place = join(repoPath, name);
  if (await statIfExists(fsInstance.fs, place).catch(refuseUnread)) {
    throw new AuthorError(nameInProjectMessage(name));
  }
};

/**
 * Creates a course for a desktop client, with the same lock as the editor.
 * The client cannot ask the author, so a name that is seen to be in use is
 * refused. On a disk, a folder that another program makes after that check can
 * still be written to, and is removed when the creation fails.
 * @returns The id that the course got, which can differ from the given one.
 */
export const createNewCourseFS = async (options: CreateNewCourseFSOptions) =>
  runExclusiveSave(async () => {
    const { course, r } = options;
    const folder = slugifyPath(course.courseTitle);
    // Without a name the files would go to the top of the project.
    if (!folder) throw new AuthorError(courseTitleMissingMessage);
    return options.fsInstance.inOneSave(getRepoPath(r), async (fsInstance) => {
      await assertNameIsFree({ r, fsInstance }, folder);
      return removeNewFolderOnError(
        { r, fsInstance },
        folder,
        async (files) =>
          writeNewCourse(
            { course, r, fsInstance: files },
            await readCourseOrigin({ r, fsInstance: files }),
          ),
        // A second look could fail, and a failed creation would then leave a
        // folder that blocks the next try.
        true,
      );
    });
  });

/** The sample project already holds the save lock for both courses. */
export const writeSampleCourses = async (options: FsContextOptions) => {
  const origin = await readCourseOrigin(options);
  for (const sample of sampleCourses) {
    const course: CourseData = {
      courseTitle: sample.title,
      courseDescription: sample.description,
      courseId: newCourseId('https://example.com/' + slugifyPath(sample.title)),
      courseTheme: defaultTheme,
      blocks: [
        {
          blockName: sample.path,
          blockDescription: '',
          aus: sample.lessons.map(({ name, slides }) => ({
            auName: name,
            dirPath: '',
            slides: slides.map(({ title, content }) => ({
              slideTitle: title,
              filepath: '',
              content,
            })),
          })),
        },
      ],
    };
    await writeNewCourse({ ...options, course }, origin, sample.path);
  }
};

const writeNewCourse = async (
  { course, r, fsInstance }: CreateNewCourseFSOptions,
  origin: CourseOrigin,
  courseSlug = slugifyPath(course.courseTitle),
): Promise<string> => {
  const repoPath = getRepoPath(r);

  for (const block of course.blocks) {
    for (const au of block.aus) {
      const auSlug = slugifyPath(au.auName);

      const uniqueAuPath = await createUniquePath({
        name: auSlug,
        basePath: courseSlug,
        repoPath,
        isFile: false,
        fsInstance,
      });

      await fsInstance.createDir(r, uniqueAuPath);
      au.dirPath = uniqueAuPath;

      for (const slide of au.slides) {
        const slideSlug = slugifyPath(slide.slideTitle);
        const filepath = join(uniqueAuPath, `${slideSlug}.md`);

        await fsInstance.createFile(r, filepath, slide.content ?? '');
        slide.filepath = filepath;
      }
    }
  }

  // A client can move a published course here, which has to keep its id. It can
  // also pass the id of a course that stays, and then this one gets its own.
  const courseFiles = await readCourseFiles({ r, fsInstance });
  const isIdInUse = courseFiles.some(
    ({ rc5Meta }) => rc5Meta?.courseId === course.courseId,
  );
  const givenId = course.courseId;
  course.courseId = isIdInUse ? newCourseId(givenId) : withUuid(givenId);
  course.rc5Version = RC5_VERSION;
  Object.assign(course, origin);
  course.buildTime = new Date().toISOString();

  // An LMS still has the credit for a course that keeps its id, so its lessons
  // keep their ids too. Any other course starts without a kept id.
  await fsInstance.createFile(
    r,
    `${courseSlug}/${RC5_FILENAME}`,
    stringifyCourseDataYaml(
      stripSlideContent(
        course.courseId === givenId ? course : startNewIds(course),
      ),
    ),
  );
  return course.courseId;
};

export interface RenameCourseInFsOptions extends FsContextOptions {
  oldCoursePath: string;
  newCourseTitle: string;
}

/**
 * Renames a course directory and updates all internal paths in the course structure.
 * This includes:
 * - Renaming the course directory itself
 * - Updating all AU directory paths
 * - Updating all slide file paths
 * - Updating the RC5.yaml metadata
 *
 * @param r - Repository access object
 * @param fsInstance - File system instance
 * @param oldCoursePath - Current course directory path
 * @param newCourseTitle - New title for the course (will be slugified)
 * @returns Updated Course object with new paths
 * @throws {CourseRenameError} When the rename stops after the folder may have moved.
 * @throws {StalledMoveError | KeptFileError} When the course is renamed, and
 * something of the old folder is left.
 */
export const renameCourseInFs = async ({
  r,
  fsInstance,
  oldCoursePath,
  newCourseTitle,
}: RenameCourseInFsOptions): Promise<Course> => {
  const repoPath = getRepoPath(r);
  const cleanedCourseName = slugifyPath(newCourseTitle);

  const missingSlides: string[] = [];
  const courseData = await getCourseDataInFs({
    r,
    fsInstance,
    coursePath: oldCoursePath,
    missingSlides,
  });

  if (!courseData) {
    throw new Error(`Course not found at path: ${oldCoursePath}`);
  }

  const files = new Map(missingSlides.map((path) => [path, null]));
  const courseYaml = () =>
    stringifyCourseDataYaml(stripSlideContent(courseData, files));
  // If the name hasn't actually changed, just update the title
  if (oldCoursePath === cleanedCourseName) {
    courseData.courseTitle = newCourseTitle;
    await fsInstance.updateFile(
      r,
      `${oldCoursePath}/${RC5_FILENAME}`,
      courseYaml(),
    );

    return {
      basePath: oldCoursePath,
      courseData,
    };
  }

  const oldCourseText = courseYaml();

  // Update the course title in metadata
  courseData.courseTitle = newCourseTitle;

  // Only the course folder changes. The folders below it stay as they are on disk.
  // A copied or moved course can still name its earlier folder. Such a path keeps
  // only the last folder of the lesson and the name of the file.
  const moveToNewFolder = (path: string) =>
    movedPath({ from: oldCoursePath, to: cleanedCourseName }, path);
  // YAML text can use one block, lesson or slide in several places, which are one
  // object here. None of them is changed itself, so no path is moved twice.
  courseData.blocks = courseData.blocks.map((block) => ({
    ...block,
    aus: block.aus.map((au) => {
      const shortPath = join(cleanedCourseName, basename(au.dirPath));
      const slides = au.slides.map((slide) => ({
        ...slide,
        filepath:
          moveToNewFolder(slide.filepath) ??
          join(shortPath, basename(slide.filepath)),
      }));
      return {
        ...au,
        dirPath: moveToNewFolder(au.dirPath) ?? shortPath,
        slides,
      };
    }),
  }));

  // Moving onto an existing folder could replace the files in it.
  const isInUse = await statIfExists(
    fsInstance.fs,
    join('/', repoPath, cleanedCourseName),
  );
  if (isInUse) throw new AuthorError(courseNameInUseMessage);

  const move = { from: oldCoursePath, to: cleanedCourseName };
  followSaveStep(files, { type: 'move', move });
  const courseText = courseYaml();
  let leftover: Leftover | undefined;
  try {
    // The RC5.yaml gets its new paths and title as a part of the move.
    leftover = await fsInstance.inOneSave(repoPath, (files) =>
      moveFiles(files, repoPath, move, courseText),
    );
  } catch (error) {
    if (error instanceof SaveNotConfirmedError) throw error;
    debugLogError(`Could not rename ${oldCoursePath}, ${error}`);
    if (fsInstance.savesTogether(repoPath)) {
      // Browser storage kept every old file, so there is nothing to put back.
      throw new AuthorError(
        `The course could not be renamed. ${errorMessage(error, '')}`.trim(),
      );
    }
    if (error instanceof KeptFileError)
      throw new CourseRenameError(move, true, error);
    const progress: SaveProgress = {
      steps: [],
      changedFiles: [],
      pendingMove: { ...move, isCourseFolder: true },
    };
    await settlePendingMove({
      editor: { courseData, courseOperations: {} },
      repo: repoPath,
      fsInstance,
      progress,
      oldCourseText,
    }).catch((err) => debugLogError(`${err}`));
    throw new CourseRenameError(move, !progress.pendingMove);
  }
  if (leftover) throw leftover;

  return {
    basePath: cleanedCourseName,
    courseData,
  };
};
