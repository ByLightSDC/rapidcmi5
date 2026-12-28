import * as git from 'isomorphic-git';
import type { RepoAccessObject } from '../storage/repository';
import type { GitFS } from '../storage/fileSystem';
import { getGitDirectory } from './gitMetadata';
import { getRepoPath } from './gitOperations';
import type { RemoteTarget } from './pullRules';

/** Where a pull and a push of a project go. */
export interface RemoteTargets {
  pull?: RemoteTarget;
  push?: RemoteTarget;
}

/**
 * Reads from the Git settings of a project where a pull and a push of a branch
 * go. A pull goes to the remote of the branch and a push always to origin. One
 * without an address is left out.
 */
export async function readRemoteTargets(
  gitFs: Pick<GitFS, 'isElectron' | 'getFs'>,
  r: RepoAccessObject,
  branch: string | null | undefined,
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

  const proxy = await read('http.corsProxy');
  const target = (url: string | undefined): RemoteTarget | undefined =>
    url ? { url, proxy } : undefined;

  const pullRemote =
    (branch && (await read(`branch.${branch}.remote`))) || 'origin';
  return {
    pull: target(await read(`remote.${pullRemote}.url`)),
    push: target(
      (await read('remote.origin.pushurl')) ??
        (await read('remote.origin.url')),
    ),
  };
}
