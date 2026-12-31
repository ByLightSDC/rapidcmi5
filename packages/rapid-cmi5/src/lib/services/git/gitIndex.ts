import type * as Git from 'isomorphic-git';

// How both hosts write the Git data of a project. The browser and the main
// process of the desktop app both run this file, so it imports nothing that
// runs: each host passes Git and its file system in.

/** Which text of a slide goes on when another program changed its file. */
export const keepTextAdvice =
  'To keep the text of the editor, change the slide and save it again. To keep the text of the file, choose Commit in Changes. It tells you if the file needs another step first.';

/** Why the app left the staged files as they were, with the words for the author. */
export const gitRefusals = {
  gitHeld:
    'Another Git program is working on this project, or an interrupted save left its lock, {file}. Wait for Git to finish and try again.',
  indexBusy:
    'Git could not update its list of changes. Another program may have it open. Close it there and try again.',
  indexDamaged:
    'Git cannot read its list of staged files, so the list was left as it was. Your files are as you saved them, and you can still open them in Project Files.',
  slideChanged: `{file} was changed outside the editor, so nothing was staged. ${keepTextAdvice}`,
  noteKept:
    'Git did not take the change of its staged files, and the app could not correct its own note of them. Check which files are staged in Source Control before you commit.',
} as const;

export type GitRefusal = keyof typeof gitRefusals;

/** What a call of the window gets when the desktop app left the Git data as it was. */
export interface RefusedCall {
  status: 'refused';
  reason: GitRefusal;
  /** The lock that is in the way or the changed slide, from the folder of the project. */
  file?: string;
}

/** What the author reads about a refused call. */
export const refusalMessage = ({
  reason,
  file = 'a file in .git that ends in .lock',
}: Pick<RefusedCall, 'reason' | 'file'>) =>
  gitRefusals[reason].replace('{file}', () => file);

/** Git data that was left as it was. The window gets the reason, and no text to search in. */
export class GitRefusedError extends Error {
  override name = 'GitRefusedError';

  constructor(
    readonly reason: GitRefusal,
    readonly file?: string,
  ) {
    super(refusalMessage({ reason, file }));
  }
}

/**
 * Whether a call was refused for one of the reasons above. Other calls return
 * refusals of their own, which are results and not errors.
 */
export const isRefusedCall = (result: unknown): result is RefusedCall =>
  typeof result === 'object' &&
  result !== null &&
  'status' in result &&
  result.status === 'refused' &&
  'reason' in result &&
  typeof result.reason === 'string' &&
  Object.keys(gitRefusals).includes(result.reason);

const objectFile = /^(.+)\/objects\/([0-9a-f]{2})\/([0-9a-f]{38})$/;

/**
 * Whether the file of a Git object does not hold the bytes that it is named
 * after. Git takes any file with the name for the object, so one that a save
 * cut short would never be written again, and the next commit would hold it.
 */
export async function isDamagedObject(
  git: Pick<typeof Git, 'readObject' | 'Errors'>,
  fs: Git.PromiseFsClient,
  file: string,
): Promise<boolean> {
  const [, gitdir, folder, rest] = objectFile.exec(file) ?? [];
  if (!gitdir) return false;
  try {
    await git.readObject({ fs, gitdir, oid: folder + rest, format: 'content' });
    return false;
  } catch (error) {
    // Without a file there is nothing to write again.
    return !(error instanceof git.Errors.NotFoundError);
  }
}

/** Whether a value is bytes, also when another realm of the page made them. */
export const isBytes = (value: unknown): value is Uint8Array =>
  ArrayBuffer.isView(value) && 'subarray' in value;

export const isSame = (one: Uint8Array | undefined, other: Uint8Array) =>
  one?.length === other.length && one.every((byte, at) => byte === other[at]);

/**
 * A file system that keeps the index of the first Git call to itself, so that
 * the second one stores the changes of both. Git holds its lock on the index
 * only during each call. When the index was changed between them, the second
 * call reads other bytes than the first, and then nothing is stored.
 */
function holdFirstIndex(fs: Git.PromiseFsClient, index: string) {
  let isFirst = true;
  let isOutdated = false;
  let found: Uint8Array | undefined;
  let held: Uint8Array | undefined;
  const promises = new Proxy(fs.promises, {
    get(target, method) {
      const original = Reflect.get(target, method);
      if (typeof original !== 'function') return original;
      return async (...args: unknown[]) => {
        const run = () => Reflect.apply(original, target, args);
        if (args[0] !== index) return run();
        if (method === 'readFile') {
          const bytes: unknown = await run();
          if (!isBytes(bytes)) return bytes;
          if (isFirst) found = bytes;
          else if (isSame(found, bytes)) return held ?? bytes;
          else isOutdated = true;
          return bytes;
        }
        if (method !== 'writeFile') return run();
        if (isFirst && isBytes(args[1])) held = args[1];
        else if (!isOutdated) await run();
        return undefined;
      };
    },
  });
  return {
    fs: { promises },
    storeNext: () => {
      isFirst = false;
    },
    isOutdated: () => isOutdated,
  };
}

/** Windows gives folders with backslashes, and Git reads with slashes. */
const withSlashes = (path: string) => path.replace(/\\/g, '/');

/**
 * A file system that compares each file with the text that it has to hold, as
 * Git reads it to stage it. So the text that is compared is the one that is
 * staged, also when another program writes the file at the same moment.
 */
function checkTexts(
  fs: Git.PromiseFsClient,
  dir: string,
  texts: Record<string, string>,
) {
  const expected = new Map(
    Object.entries(texts).map(([file, text]) => [
      withSlashes(`${dir}/${file}`),
      { file, text },
    ]),
  );
  let changed: string | undefined;
  const promises = new Proxy(fs.promises, {
    get(target, method) {
      const original = Reflect.get(target, method);
      if (typeof original !== 'function') return original;
      return async (...args: unknown[]) => {
        const run = () => Reflect.apply(original, target, args);
        const slide = expected.get(withSlashes(String(args[0])));
        if (!slide || (method !== 'readFile' && method !== 'lstat'))
          return run();
        const refuse = () => {
          changed ??= slide.file;
        };
        let found: unknown;
        try {
          found = await run();
        } catch (error) {
          const isGone =
            typeof error === 'object' &&
            error !== null &&
            'code' in error &&
            error.code === 'ENOENT';
          if (isGone) refuse();
          throw error;
        }
        if (
          method === 'readFile' &&
          !(isBytes(found) && new TextDecoder().decode(found) === slide.text)
        ) {
          refuse();
          throw new Error('The file has another text.');
        }
        return found;
      };
    },
  });
  return { fs: { promises }, changedFile: () => changed };
}

/** How often staging starts again when the index keeps changing. */
const mostTries = 5;

interface StagedProject {
  git: Pick<typeof Git, 'add' | 'remove'>;
  fs: Git.PromiseFsClient;
  dir: string;
  gitdir: string;
}

export interface StagedFiles {
  added: string[];
  removed: string[];
  /** The texts that some of the added files have to hold. */
  texts?: Record<string, string>;
}

/**
 * Stages files and takes others out of the index with one write of it, so that
 * a renamed file is never in the index under both of its names or under none.
 * @throws {GitRefusedError} When a file does not hold the text that it has to
 * hold. The index then stays as it was.
 */
export async function stageTogether(
  project: StagedProject,
  { added, removed, texts = {} }: StagedFiles,
  /** Whether files that the project ignores are staged too. */
  options: { force?: boolean } = {},
): Promise<void> {
  const files = { added, removed };
  if (Object.keys(texts).length === 0)
    return changeTogether(project, files, options);
  const checked = checkTexts(project.fs, project.dir, texts);
  try {
    await changeTogether({ ...project, fs: checked.fs }, files, options);
  } catch (error) {
    const file = checked.changedFile();
    throw file ? new GitRefusedError('slideChanged', file) : error;
  }
}

async function changeTogether(
  { git, fs, dir, gitdir }: StagedProject,
  { added, removed }: StagedFiles,
  { force = false }: { force?: boolean },
): Promise<void> {
  const repo = { fs, dir, gitdir };
  if (!removed.length) {
    if (added.length) await git.add({ ...repo, filepath: added, force });
    return;
  }
  if (!added.length) return git.remove({ ...repo, filepath: removed });
  for (let tries = 0; tries < mostTries; tries++) {
    const held = holdFirstIndex(fs, `${gitdir}/index`);
    const cache = {};
    const both = { ...repo, fs: held.fs, cache };
    await git.add({ ...both, filepath: added, force });
    held.storeNext();
    await git.remove({ ...both, filepath: removed });
    if (!held.isOutdated()) return;
  }
  throw new Error('The Git index was changed again and again.');
}
