export type CreateLessonType = {
  courseName: string;
  coursePath: string;
  auName: string;
  blockName: string;
  /** Existing AU names in the target block, used to enforce name uniqueness */
  existingAuNames?: string[];
  /** Folder names that the lessons of the whole course have now or get in the next save */
  existingAuFolders?: string[];
};

export type CreateCloneType = {
  repoDirName: string;
  repoRemoteUrl: string;
  repoBranch: string;
  repoUsername: string;
  repoPassword: string;
  authorName: string;
  authorEmail: string;
  shallowClone: boolean;
};

export type CreateLocalRepoType = {
  repoDirName: string;
  repoRemoteUrl: string;
  repoBranch: string;
  authorName: string;
  authorEmail: string;
  repoUsername?: string;
  repoPassword?: string;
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

/** How an export ended when it did not fail. A failed export rejects. */
export type DownloadCmi5Outcome = 'completed' | 'canceled';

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
