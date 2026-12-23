import { createHmac, randomBytes } from 'crypto';
import { app } from 'electron';
import fs from 'fs';
import path from 'path';
import { codeOf, ifThere, lstatIfThere } from './onDisk';

// A save writes a temporary file, beside its target or, for a branch, in the
// .git folder. The app hides such a file and removes one that a killed process
// left, so it has to know its own from a file of the author with a similar
// name. Each name therefore ends with the moment it was made and a mark, which
// only this installation can make because it depends on a key that is kept with
// its settings.

/** The name of a temporary file: what it repeats of its target, its moment and its mark. */
const temporaryName = /^\.rc5-tmp-(.+)-([0-9a-f]{16})([0-9a-f]{16})$/s;

/** How many digits of the moment are the time. The rest keep two files of one time apart. */
const timeDigits = 11;

/**
 * The most of a file's own name that its temporary name repeats, in bytes. It
 * holds the name of a Git object, and leaves room for the rest of the name on
 * disks that allow 255 bytes.
 */
const repeatedBytes = 64;

/** A temporary file that was changed later than this after it was made was changed by someone else. */
const longestSave = 10 * 60_000;

const keyLength = 64;
let key: string | null = null;

/** The text of a file, or none when there is no such file. */
function textIfThere(file: string): string {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (error) {
    if (codeOf(error) === 'ENOENT') return '';
    throw error;
  }
}

/** The secret of this installation, which it makes once and keeps with its settings. */
function readKey(): string {
  if (key) return key;
  const file = path.join(app.getPath('userData'), 'temporary-files-key');
  const made = randomBytes(keyLength / 2).toString('hex');
  try {
    const kept = textIfThere(file);
    if (kept.length === keyLength) return (key = kept);
    fs.rmSync(file, { force: true });
    fs.writeFileSync(file, made, { flag: 'wx', mode: 0o600, flush: true });
  } catch (error) {
    // This process still knows its own files, and the next one leaves them.
    console.warn('Could not keep the key of the temporary files', error);
  }
  return (key = made);
}

/** Ties a name to this installation and to the folder it is in. */
const markOf = (folder: string, repeated: string, moment: string) =>
  createHmac('sha256', readKey())
    .update(JSON.stringify([folder, repeated, moment]))
    .digest('hex')
    .slice(0, 16);

/**
 * The folder for the temporary file of a target, which has to be on the same
 * disk. It is the target's own, except for a branch or a tag: Git takes every
 * file in refs for one and reports another name there as damage, so that file
 * is made in the .git folder instead.
 */
function temporaryFolder(target: string): string {
  // On Windows, Git names its files with both kinds of slashes.
  const folder = path.dirname(path.normalize(target));
  const parts = folder.split(path.sep);
  const git = parts.lastIndexOf('.git');
  return git >= 0 && parts[git + 1] === 'refs'
    ? parts.slice(0, git + 1).join(path.sep)
    : folder;
}

/** A new name for the temporary file of a target, in a folder that has to be there. */
export async function temporaryPath(target: string): Promise<string> {
  const folder = temporaryFolder(target);
  let repeated = '';
  for (const character of path.basename(target)) {
    if (Buffer.byteLength(repeated + character) > repeatedBytes) break;
    repeated += character;
  }
  const time = Math.ceil(performance.timeOrigin + performance.now());
  const moment =
    time.toString(16).padStart(timeDigits, '0') +
    randomBytes(8).toString('hex').slice(timeDigits);
  const mark = markOf(await fs.promises.realpath(folder), repeated, moment);
  return path.join(folder, `.rc5-tmp-${repeated}-${moment}${mark}`);
}

/** The temporary files that this process is writing now. */
export const temporaryFilesInUse = new Set<string>();

/**
 * Whether a file is staged, and so one that the author keeps. Git's index holds
 * the names of all staged files as they are, and a mark is in no other name. A
 * file counts as staged when its index cannot be read.
 */
async function isStaged(file: string, mark: string): Promise<boolean> {
  let folder = path.dirname(file);
  while (path.basename(folder) !== '.git') {
    try {
      const index = await ifThere(
        fs.promises.readFile(path.join(folder, '.git', 'index')),
      );
      if (index) return index.includes(mark);
    } catch (error) {
      console.warn(`Could not look up whether ${file} is staged`, error);
      return true;
    }
    const parent = path.dirname(folder);
    if (parent === folder) return false;
    folder = parent;
  }
  return false;
}

const timeOf = (moment: string) => parseInt(moment.slice(0, timeDigits), 16);

/**
 * Whether a file is a temporary one that this installation made at this place,
 * and that nobody has staged or changed since.
 */
export async function isTemporaryFile(file: string): Promise<boolean> {
  const [, repeated, moment, mark] =
    temporaryName.exec(path.basename(file)) ?? [];
  if (!mark) return false;
  if (temporaryFilesInUse.has(file)) return true;
  const folder = await ifThere(fs.promises.realpath(path.dirname(file)));
  if (folder === null || mark !== markOf(folder, repeated, moment))
    return false;
  const stats = await lstatIfThere(file);
  // A save that was under way when the folder was listed has ended.
  if (!stats) return true;
  if (!stats.isFile() && !stats.isSymbolicLink()) return false;
  if (Number(stats.mtimeMs) > timeOf(moment) + longestSave) return false;
  return !(await isStaged(file, mark));
}

/** The names in a folder without those of temporary files. */
export async function withoutTemporaryFiles<T>(
  folder: string,
  entries: T[],
  nameOf: (entry: T) => string,
): Promise<T[]> {
  const kept: T[] = [];
  for (const entry of entries) {
    const name = nameOf(entry);
    if (
      temporaryName.test(name) &&
      (await isTemporaryFile(path.join(folder, name)))
    )
      continue;
    kept.push(entry);
  }
  return kept;
}

/**
 * Removes the temporary files that a process before this one left in a folder
 * and the folders in it. What cannot be read or removed stays, because it only
 * takes up space.
 */
export async function removeLeftovers(folder: string): Promise<void> {
  const warn = (error: unknown) =>
    console.warn(`Could not clean up temporary files in ${folder}`, error);
  const entries = await ifThere(
    fs.promises.readdir(folder, { withFileTypes: true }),
  ).catch(warn);
  for (const entry of entries ?? []) {
    const full = path.join(folder, entry.name);
    if (entry.isDirectory()) {
      await removeLeftovers(full);
      continue;
    }
    const moment = temporaryName.exec(entry.name)?.[2];
    if (!moment || timeOf(moment) >= performance.timeOrigin) continue;
    try {
      if (await isTemporaryFile(full)) await fs.promises.unlink(full);
    } catch (error) {
      warn(error);
    }
  }
}
