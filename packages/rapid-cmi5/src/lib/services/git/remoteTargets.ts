import * as git from 'isomorphic-git';
import type { RepoAccessObject } from '../storage/repository';
import type { GitFS } from '../storage/fileSystem';
import { getGitDirectory } from './gitMetadata';
import { getRepoPath } from './gitOperations';

/** The addresses that a pull and a push of a project go to. */
export interface RemoteTargets {
  pull?: string;
  push?: string;
}

/**
 * Reads from the Git settings of a project where a pull and a push of a branch
 * go. Neither names a remote to the Git library. It then pulls from the remote
 * of the branch and always pushes to origin. An address that is not certain is
 * left out.
 */
export async function readRemoteTargets(
  gitFs: Pick<GitFS, 'isElectron' | 'getFs'>,
  r: RepoAccessObject,
  branch: string,
): Promise<RemoteTargets> {
  const dir = getRepoPath(r);
  const read = async (path: string): Promise<string | undefined> => {
    const value: unknown = gitFs.isElectron
      ? await window.fsApi.getGitConfig(dir, path)
      : await git.getConfig({
          fs: gitFs.getFs(),
          gitdir: getGitDirectory(dir),
          dir,
          path,
        });
    return typeof value === 'string' && value ? value : undefined;
  };

  // The library sends every request to the proxy, also the sign-in.
  if (await read('http.corsProxy')) return {};

  const pullRemote = (await read(`branch.${branch}.remote`)) ?? 'origin';
  return {
    pull: await read(`remote.${pullRemote}.url`),
    push:
      (await read('remote.origin.pushurl')) ??
      (await read('remote.origin.url')),
  };
}
