import {
  courseDeletionRunningMessage,
  pullRunningMessage,
  saveRunningMessage,
} from './messages';
import { AuthorError } from './authorError';
import { runStorageWork } from '../storage/writerLock';

// Why other work is refused now, or null when nothing is running.
let runningMessage: string | null = null;
const runningUploads = new Set<Promise<unknown>>();

/** Fails while a save, a course deletion or a pull is running. */
export const assertNoExclusiveWork = () => {
  if (runningMessage) throw new AuthorError(runningMessage);
};

/**
 * Fails while a course is being deleted. An edit during a save is kept, but an
 * edit of a course that is being deleted would be lost.
 */
export const assertNoCourseDeletion = () => {
  if (runningMessage === courseDeletionRunningMessage) assertNoExclusiveWork();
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
    runningMessage = null;
  }
};

/**
 * Runs work that writes the course. The save form, the desktop events and a
 * course rename all write the same files, so only one of them runs at a time.
 * Another one is refused, because it would work with paths that are changing.
 */
export const runExclusiveSave = <T>(work: () => Promise<T>) =>
  runExclusively(work, saveRunningMessage);

/** Deletes a course, and refuses every course action until this has settled. */
export const runCourseDeletion = <T>(work: () => Promise<T>) =>
  runExclusively(work, courseDeletionRunningMessage);

/**
 * Runs the part of a pull that changes the project. It checks the files before
 * it replaces them, so a save between the two would be overwritten after the
 * author was told that it was stored. Uploads that are running end first, and
 * saves are only refused after that.
 */
export const runPull = async <T>(work: () => Promise<T>): Promise<T> => {
  while (runningUploads.size) await Promise.allSettled(runningUploads);
  return runExclusively(work, pullRunningMessage);
};

/** Stores an upload, which can run beside a save but not during a pull. */
export const runUpload = async <T>(work: () => Promise<T>): Promise<T> => {
  if (runningMessage === pullRunningMessage) assertNoExclusiveWork();
  const upload = work();
  runningUploads.add(upload);
  try {
    return await upload;
  } finally {
    runningUploads.delete(upload);
  }
};
