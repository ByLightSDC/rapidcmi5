import {
  courseDeletionRunningMessage,
  filesChangingMessage,
  pullRunningMessage,
  saveRunningMessage,
} from './messages';
import { AuthorError, OpenReviewError } from './authorError';
import { openReviewMessage } from '../git/pullMessages';
import { runStorageWork } from '../storage/writerLock';

// Why other work is refused now, or null when nothing is running.
let runningMessage: string | null = null;
const runningUploads = new Set<Promise<unknown>>();
let isReviewOpen = false;

// The editor can add a slide after a save frees its name on disk and before
// the editor receives the moves and deletions from that save.
interface SavePaths {
  repo: string;
  paths: Set<string>;
  additions: Set<string>;
}
let saving: SavePaths | undefined;

export const reserveSavePaths = (repo: string, paths: Set<string>) => {
  saving = { repo, paths, additions: new Set() };
};

export const pathsBeingSaved = (repo: string) =>
  saving?.repo === repo ? saving : undefined;

/** Tells whether a pull of the open project waits for decisions. */
export const setReviewOpen = (isOpen: boolean) => {
  isReviewOpen = isOpen;
};

/**
 * Fails while a pull waits for decisions, because the review would write over
 * a change or refuse to go on. Reading and typing stay possible.
 */
export const assertNoOpenReview = () => {
  if (isReviewOpen) throw new OpenReviewError(openReviewMessage);
};

/** Fails while a save, a course deletion or a pull is running. */
export const assertNoExclusiveWork = () => {
  if (runningMessage) throw new AuthorError(runningMessage);
};

/** Tells whether other work that writes or replaces the course is running. */
export const isExclusiveWorkRunning = () => runningMessage !== null;

const assertNoFilesChange = () => {
  if (
    runningMessage === pullRunningMessage ||
    runningMessage === filesChangingMessage
  )
    assertNoExclusiveWork();
};

/** Fails while an action replaces files of the project, or a review waits. */
export const assertFilesCanBeWritten = () => {
  assertNoFilesChange();
  assertNoOpenReview();
};

/**
 * Fails while the open course is being deleted or replaced, because an edit
 * would be lost. An edit during a save is kept.
 */
export const assertCourseCanBeEdited = () => {
  if (runningMessage === courseDeletionRunningMessage) assertNoExclusiveWork();
  assertNoFilesChange();
};

const runExclusively = async <T>(
  work: () => Promise<T>,
  message: string,
): Promise<T> => {
  assertNoExclusiveWork();
  runningMessage = message;
  try {
    return await runStorageWork(work);
  } finally {
    saving = undefined;
    runningMessage = null;
  }
};

/**
 * Runs work that writes the course. Saving and renaming a course write the
 * same files, so only one of them runs at a time.
 * Another one is refused, because it would work with paths that are changing.
 */
export const runExclusiveSave = async <T>(work: () => Promise<T>) => {
  assertNoOpenReview();
  return runExclusively(work, saveRunningMessage);
};

/** Deletes a course, and refuses every course action until this has settled. */
export const runCourseDeletion = async <T>(work: () => Promise<T>) => {
  assertNoOpenReview();
  return runExclusively(work, courseDeletionRunningMessage);
};

const replaceFiles = async <T>(
  work: () => Promise<T>,
  message: string,
): Promise<T> => {
  while (runningUploads.size) await Promise.allSettled(runningUploads);
  return runExclusively(work, message);
};

/**
 * Waits until no upload is running, also when one fails, and until the editor
 * has put what was uploaded in the text.
 */
export const waitForUploads = async () => {
  while (runningUploads.size) {
    await Promise.allSettled(runningUploads);
    await new Promise((resolve) => setTimeout(resolve));
  }
};

/**
 * Runs the part of a pull that changes the project. It checks the files before
 * it replaces them, so a save between the two would be overwritten after the
 * author was told that it was stored. Uploads that are running end first, and
 * saves are only refused after that.
 */
export const runPull = <T>(work: () => Promise<T>) =>
  replaceFiles(work, pullRunningMessage);

/** Runs another action that replaces files of the project, as a pull does. */
export const runFilesChange = async <T>(work: () => Promise<T>) => {
  assertNoOpenReview();
  return runReviewStep(work);
};

/** Runs an action that replaces files and is also needed to finish a review. */
export const runReviewStep = <T>(work: () => Promise<T>) =>
  replaceFiles(work, filesChangingMessage);

/**
 * Stores an upload or a change made in Project Files, which can run beside a
 * save but not while an action replaces files of the project.
 */
export const runUpload = async <T>(work: () => Promise<T>): Promise<T> => {
  assertFilesCanBeWritten();
  const upload = work();
  runningUploads.add(upload);
  try {
    return await upload;
  } finally {
    runningUploads.delete(upload);
  }
};
