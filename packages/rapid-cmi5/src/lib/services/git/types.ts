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
