import { join } from 'path-browserify';
import type { GitOperations } from '../git/gitOperations';
import { getRepoPath, type RepoAccessObject } from '../storage/repository';
import { UnfinishedProjectError } from '../storage/reserveRoot';
import {
  courseNotCreatedMessage,
  createNewCourseInFs,
  firstCourseFiles,
  type FsContextOptions,
  slugifyPath,
} from './useCourseOperationsUtils';

/** A project that starts with a course of one lesson and one slide. */
export interface NewProject {
  /** The name of its folder. */
  name: string;
  branch: string;
  author: { name: string; email: string };
  remoteUrl?: string;
  course: { name: string; id: string; description: string; lessonName: string };
}

/** The project is complete and listed, but the app could not open it. */
export class ProjectNotOpenedError extends Error {
  constructor(
    readonly folderName: string,
    readonly cause: unknown,
  ) {
    super(
      `The project was created in ${folderName}, but it could not be opened. Open it from Recent projects.`,
    );
    this.name = 'ProjectNotOpenedError';
  }
}

/**
 * Writes a new project to its place and stages its files. Nothing is committed,
 * because the first commit belongs to the author.
 * @param r The reserved place of the project.
 * @param onStep Hears what is written next.
 * @returns Why the files were not staged, when only that went wrong. The project
 * is complete then.
 */
export async function writeNewProject(
  r: RepoAccessObject,
  { branch, author, remoteUrl = '', course }: NewProject,
  {
    fsInstance,
    git,
    onStep,
  }: {
    fsInstance: FsContextOptions['fsInstance'];
    git: GitOperations;
    onStep: (step: 'folder' | 'course') => void;
  },
): Promise<{ stagingError?: unknown }> {
  const coursePath = slugifyPath(course.name);
  const { manifest, slide } = firstCourseFiles(coursePath, course.lessonName);
  onStep('folder');
  await git.initGitRepo(r, branch);
  try {
    await git.setGitConfig(r, {
      authorName: author.name,
      authorEmail: author.email,
      remoteRepoUrl: remoteUrl,
    });
    onStep('course');
    const { courseData } = await createNewCourseInFs({
      r,
      fsInstance,
      coursePath,
      courseTitle: course.name,
      courseAu: course.lessonName,
      courseDescription: course.description,
      courseId: course.id,
      origin: { gitBranch: branch, remoteGitUrl: remoteUrl || undefined },
      isNewProject: true,
    });
    if (!courseData) throw Error(courseNotCreatedMessage);
    // A course can be read without its slide, so the slide is read by itself.
    await fsInstance.fs.promises.readFile(join(getRepoPath(r), slide));
  } catch (error) {
    // The browser removes what it made, and the desktop app leaves the folder.
    throw fsInstance.isElectron
      ? new UnfinishedProjectError(r.repoName, error)
      : error;
  }
  try {
    // Another program can have put files in the folder, and they are not ours.
    const written = [manifest, slide];
    const changed = await git.gitRepoStatus(r, written);
    await git.gitAddAllModified(
      r,
      changed.filter(({ name }) => written.includes(name)),
    );
    return {};
  } catch (stagingError) {
    return { stagingError };
  }
}
