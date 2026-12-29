import type { FileStatus } from './StatusMatrix';

export interface ModifiedFile {
  name: string;
  status: FileStatus;
  hasMergeConflict?: boolean;
}

export type GitConfigType = {
  authorName: string;
  authorEmail: string;
  remoteRepoUrl: string;
};

/** What a clone needs to know. */
export interface ProjectToClone {
  /** The name of the new folder. */
  name: string;
  url: string;
  /** Left out for the default branch of the remote. */
  branch?: string;
  /** The author of new commits. Either one can be empty. */
  author: { name: string; email: string };
  /** Left out when the server has not asked for one. */
  signIn?: { user: string; password: string };
  /** Whether only the newest version is received, without the history. */
  shallow: boolean;
}

/** Clones a project and ends once it is open. */
export type CloneProject = (
  project: ProjectToClone,
  onProgress: (progress: { step: 'receiving' | 'opening' }) => void,
) => Promise<void>;
