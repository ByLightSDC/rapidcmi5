import type * as Git from 'isomorphic-git';

export type Fact<T> =
  | { kind: 'known'; value: T; at: number }
  | {
      kind: 'unknown';
      reason: string;
      code?: UnknownCode;
    };

/**
 * Why a fact is not known although no read failed. With noPushConfirmed,
 * nothing here shows the remote branch, which may still hold a push. With
 * notChecked, nobody asked yet.
 */
type UnknownCode = 'noPushConfirmed' | 'notChecked';

export interface ProjectFacts {
  unsaved: Fact<boolean>;
  saved: Fact<{ project: string; storage: 'browser' | 'computer' }>;
  committed: Fact<string | null>;
  remote: Fact<boolean>;
  unpushed: Fact<number>;
  pushed: Fact<boolean>;
}

export const known = <T>(value: T, at = Date.now()): Fact<T> => ({
  kind: 'known',
  value,
  at,
});

export const unknown = (reason: string, code?: UnknownCode): Fact<never> => ({
  kind: 'unknown',
  reason,
  code,
});

export interface GitFacts
  extends Pick<ProjectFacts, 'committed' | 'remote' | 'unpushed'> {
  branch?: string;
  tracking?: string;
  trackingRef?: string;
  /** Set when a pull reads another address, which tells nothing about a push. */
  separatePushRemote?: boolean;
  /** Where a push goes, without credentials. Missing when that is not clear. */
  pushAddress?: string;
}

export function unreadGitFacts(reason: string, code?: UnknownCode): GitFacts {
  const missing = unknown(reason, code);
  return { committed: missing, remote: missing, unpushed: missing };
}

interface Project {
  git: Pick<
    typeof Git,
    | 'currentBranch'
    | 'resolveRef'
    | 'getConfig'
    | 'listRemotes'
    | 'log'
    | 'Errors'
    | 'push'
  >;
  fs: Git.PromiseFsClient;
  dir: string;
  gitdir: string;
}

/** A missing parent at a shallow boundary can hide commits on either side. */
function difference(
  local: Git.ReadCommitResult[],
  remote: Git.ReadCommitResult[],
) {
  const ours = new Set(local.map(({ oid }) => oid));
  const theirs = new Set(remote.map(({ oid }) => oid));
  const onlyHere = new Set([...ours].filter((id) => !theirs.has(id)));
  if (!onlyHere.size) return known(0);
  if (
    local.some(
      ({ oid, commit }) =>
        onlyHere.has(oid) && commit.parent.some((id) => !ours.has(id)),
    ) ||
    (remote.length &&
      !ours.has(remote[0].oid) &&
      remote.some(({ commit }) => commit.parent.some((id) => !theirs.has(id))))
  ) {
    return unknown(
      'The history is shallow. The missing commits could change the count.',
    );
  }
  return known(onlyHere.size);
}

/** Only an absent branch named by a readable HEAD can be waiting for its first commit. */
async function tip({ git, ...repo }: Project, ref: string) {
  if (
    ref.includes('..') ||
    ref.includes('\\') ||
    ref.split('/').some((part) => !part || part.startsWith('.'))
  ) {
    throw new Error('Invalid branch name.');
  }
  try {
    return await git.resolveRef({ ...repo, ref });
  } catch (error) {
    if (!(error instanceof git.Errors.NotFoundError) || error.data.what !== ref)
      throw error;
    try {
      await repo.fs.promises.lstat(repo.gitdir + '/' + ref);
    } catch (statError) {
      if (
        typeof statError === 'object' &&
        statError !== null &&
        'code' in statError &&
        statError.code === 'ENOENT'
      )
        return null;
      throw statError;
    }
    throw error;
  }
}

/** Every push goes to this remote, whatever the Git settings of a project name. */
const pushRemote = 'origin';

/** The address that Git takes for a push. It can hold credentials. */
async function readPushAddress({
  git,
  ...repo
}: Project): Promise<string | undefined> {
  const setting = (name: string) =>
    git.getConfig({ ...repo, path: 'remote.' + pushRemote + '.' + name });
  return (await setting('pushurl')) || (await setting('url'));
}

/** Gives nothing when a credential cannot be told from the rest of the address. */
function withoutCredentials(address = '') {
  const parts = /^([a-z][a-z\d+.-]*:\/\/)?(?:[^/@?#]*@)?([^@?#]+)$/i.exec(
    address,
  );
  return parts ? (parts[1] ?? '') + parts[2] : undefined;
}

/** Reads only local Git data. The time of a check is not the time of a fetch. */
export async function readGitFacts(project: Project): Promise<GitFacts> {
  const { git, ...repo } = project;
  const facts = unreadGitFacts('The current branch could not be read.');
  let hasPushAddress = false;
  const branch = await git
    .currentBranch({ ...repo, fullname: true })
    .catch(() => undefined);
  if (branch?.startsWith('refs/heads/'))
    facts.branch = branch.slice('refs/heads/'.length);
  try {
    // Git treats a missing configuration file as an empty one.
    const config = await repo.fs.promises.lstat(repo.gitdir + '/config');
    if (!config.isFile()) throw new Error('Expected a configuration file.');
    const remotes = await git.listRemotes(repo);
    if (!remotes.length) facts.remote = known(false);
    else if (!facts.branch) facts.remote = known(true);
    else {
      const setting = (path: string): Promise<unknown> =>
        git.getConfig({ ...repo, path });
      const prefix = 'branch.' + facts.branch;
      const destination = remotes.find(({ remote }) => remote === pushRemote);
      if (destination && !destination.url)
        throw new Error('The push destination could not be determined.');
      const fetchRemote = (await setting(prefix + '.remote')) || pushRemote;
      const merge = await setting(prefix + '.merge');
      const target =
        typeof merge === 'string'
          ? merge.replace(/^refs\/heads\//, '')
          : facts.branch;
      const address = await readPushAddress(project);
      hasPushAddress = address !== destination?.url;
      facts.pushAddress = withoutCredentials(address);
      facts.separatePushRemote = fetchRemote !== pushRemote || hasPushAddress;
      if (destination)
        facts.trackingRef = 'refs/remotes/' + pushRemote + '/' + target;
      // A project can pull from a remote of another name without having this one.
      facts.remote = known(true);
    }
  } catch {
    facts.remote = unknown('The remote settings could not be read.');
  }
  if (!branch || !facts.branch) return facts;
  try {
    const head = await tip(project, branch);
    if (!head) {
      facts.committed = known(null);
      facts.unpushed =
        facts.remote.kind === 'unknown' ? facts.remote : known(0);
      return facts;
    }
    const local = await git.log({ ...repo, ref: head });
    facts.committed = known(head);
    if (facts.remote.kind === 'unknown') {
      facts.unpushed = facts.remote;
    } else if (!facts.remote.value) {
      facts.unpushed = difference(local, []);
    } else if (!facts.trackingRef) {
      facts.unpushed = unknown(
        `A push goes to the remote "${pushRemote}", which this project does not have.`,
      );
    } else if (hasPushAddress) {
      // A fetch from the other address writes the same tracking ref as a push.
      facts.unpushed = unknown(
        `The remote "${pushRemote}" has a separate address for a push.`,
        'noPushConfirmed',
      );
    } else {
      const tracking = await tip(project, facts.trackingRef);
      if (!tracking) {
        facts.unpushed = unknown(
          'No push of this branch has been confirmed yet.',
          'noPushConfirmed',
        );
      } else {
        facts.tracking = tracking;
        facts.unpushed =
          tracking === head
            ? known(0)
            : difference(local, await git.log({ ...repo, ref: tracking }));
      }
    }
  } catch {
    facts.unpushed = unknown(
      facts.committed.kind === 'known'
        ? 'The history of the remote branch could not be read.'
        : 'The local commit history could not be read.',
    );
  }
  return facts;
}

export interface PushReceipt {
  oid: string;
  trackingSaved: boolean;
  /** Where the push went, in the form of the push address of the facts. */
  address?: string;
}

const removed = '[removed]';

/** Keeps the address of a URL without its user information and query. */
function withoutUrlSecrets(word: string) {
  const start = word.indexOf('://');
  const scheme = start < 0 ? '' : word.slice(0, start + 3);
  let address = word.slice(scheme.length);
  const user = address.slice(0, Math.max(address.lastIndexOf('@'), 0));
  if (scheme ? user : user.includes(':')) {
    // This can be a password or a query, so the end of the host is not known.
    if (/[?#]/.test(user)) return scheme + removed;
    address = address.slice(user.length + 1);
  }
  const query = scheme || address.includes('=') ? address.search(/[?#]/) : -1;
  return scheme + (query < 0 ? address : address.slice(0, query));
}

/** Removes what can be a credential. An ordinary word that looks like one goes too. */
function withoutSecrets(text: string) {
  return (
    text
      .split(' ')
      .map(withoutUrlSecrets)
      .join(' ')
      // The value of this header can have several parts, so the rest goes.
      .replace(/(authorization[\\"']* ?[:=]).*/i, `$1 ${removed}`)
      .replace(
        /((?:bearer|basic|token|password|secret|key)[\\"']* ?[:=] ?|(?:bearer|basic) )(?:(?:bearer|basic|token) )*(?:"[^"]*"?|'[^']*'?|\S+)/gi,
        `$1${removed}`,
      )
      // Without a separator, a plain word after "token" is part of a sentence.
      .replace(/((?:[Tt]oken|TOKEN) )(?=\S*[0-9A-Z_-])\S+/g, `$1${removed}`)
      .replace(/\w[\w+/=~.%-]{19,}/g, (run) =>
        /[0-9]|[a-z][A-Z]|[A-Za-z]{20}/.test(run) ? removed : run,
      )
  );
}

/** Says why the remote refused a push, in one short line of plain text. */
export function pushRefusal(result?: Partial<Git.PushResult>) {
  const refused = Object.values(result?.refs ?? {}).find(({ ok }) => !ok);
  const reason = withoutSecrets(
    (refused?.error ?? '')
      .replace(/\p{Cf}/gu, '')
      .replace(/[\p{C}\s]+/gu, ' ')
      .trim(),
  );
  if (!reason) return 'The remote refused the push.';
  const text = reason.length > 200 ? reason.slice(0, 200) + '…' : reason;
  return 'The remote refused the push: ' + text;
}

/**
 * Git writes the tracking ref only after the server confirms the branch.
 * If that local write fails, the server has still accepted the commit.
 */
export async function pushBranch(
  { git, fs, dir, gitdir }: Project,
  options: Pick<
    Parameters<typeof Git.push>[0],
    'http' | 'corsProxy' | 'onAuth' | 'force' | 'cache'
  > & {
    /** The address that the author agreed to. The settings are not read again. */
    url: string;
  },
): Promise<PushReceipt> {
  const address = withoutCredentials(options.url);
  let oid = '';
  let writingTracking = false;
  const promises = new Proxy(fs.promises, {
    get(target, method) {
      const original = Reflect.get(target, method);
      if (typeof original !== 'function') return original;
      return (...args: unknown[]) => {
        if (
          method === 'writeFile' &&
          typeof args[0] === 'string' &&
          args[0]
            .replaceAll('\\', '/')
            .startsWith(gitdir.replaceAll('\\', '/') + '/refs/remotes/') &&
          String(args[1]).trim() === oid
        )
          writingTracking = true;
        return Reflect.apply(original, target, args);
      };
    },
  });
  try {
    await git.push({
      ...options,
      remote: pushRemote,
      fs: { promises },
      dir,
      gitdir,
      onPrePush: ({ localRef }) => {
        oid = localRef.oid;
        return true;
      },
    });
    return { oid, trackingSaved: true, address };
  } catch (error) {
    if (writingTracking && oid) return { oid, trackingSaved: false, address };
    throw error;
  }
}
