import type { BlockPlace } from '../store/courseBuilderReducer';

export type CreateLessonType = {
  courseName: string;
  /** The project and the folder of the course that the form was opened for */
  repoPath: string;
  coursePath: string;
  auName: string;
  blockIndex: number;
  /** The block as it was when the form was opened */
  openedFor?: BlockPlace;
  /** Existing AU names in the target block, used to enforce name uniqueness */
  existingAuNames?: string[];
  /** Folder names that the lessons of the whole course have now or get in the next save */
  existingAuFolders?: string[];
};

/**
 * UI type only
 * for saving changes
 */
export type SuperSaveFormType = {
  commit: CreateCommitType;
  push: PushType;
  shouldAutoCommit: boolean;
  shouldAutoPush: boolean;
};

export type CreateCommitType = {
  branch?: string;
  authorName: string;
  authorEmail: string;
  commitMessage: string;
};

/** The id of where the project went when the author was asked for this sign-in. */
type WithDestination = { destination?: string };

export type PullType = WithDestination & {
  branch?: string;
  repoUsername: string;
  repoPassword: string;
  allowConflicts: boolean;
};

export type DownloadCmi5Type = {
  zipName: string;
};

export type SavedExport = 'started' | { filePath: string };
export type ConfirmLabLinks = (
  lessons: string[],
  saved: SavedExport | 'previous',
) => Promise<boolean>;

/** How an export ended when it did not fail. A failed export rejects. */
export type DownloadCmi5Outcome =
  | SavedExport
  | 'linked'
  | 'skipped'
  | 'canceled';

export type PushType = WithDestination & {
  branch?: string;
  repoUsername: string;
  repoPassword: string;
  force: boolean;
};

export type CreateCourseType = {
  courseName: string;
  courseDescription: string;
  courseId: string;
  firstAuName: string;
  zipFile?: File;
};
