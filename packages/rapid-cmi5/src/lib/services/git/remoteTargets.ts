import * as git from 'isomorphic-git';
import type { RepoAccessObject } from '../storage/repository';
import type { GitFS } from '../storage/fileSystem';
import { getGitDirectory } from './gitMetadata';
import { getRepoPath } from './gitOperations';
import {
  readRemoteTarget,
  type RemoteAction,
  type RemoteTarget,
} from './pullRules';

/** Reading where a project goes takes this long at most. */
export const remoteReadTimeout = 10_000;

/** Reads where an action on a branch of a project goes, if it has a remote. */
export async function findRemoteTarget(
  gitFs: Pick<GitFS, 'isElectron' | 'getFs'>,
  r: RepoAccessObject,
  action: RemoteAction,
  branch: string | null | undefined,
): Promise<RemoteTarget | undefined> {
  const dir = getRepoPath(r);
  return gitFs.isElectron
    ? window.fsApi.getRemoteTarget(dir, action, branch ?? '')
    : readRemoteTarget(
        { git, fs: gitFs.getFs(), dir, gitdir: getGitDirectory(dir) },
        action,
        branch,
      );
}
