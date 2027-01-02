import { randomUUID } from 'crypto';
import fs from 'fs';
import path from 'path';
import { codeOf, ifThere, lstatIfThere } from './onDisk';
import { replaceFile, type ReplaceOptions } from './replace';

// While a project is open, a record in its Git folder says which RapidCMI5 has
// it, so that a second one on a shared folder can warn its author. Git ignores
// files it does not know there. The record is a warning and no lock: a program
// that cannot write it opens the project all the same.

/** Where the desktop app and the browser keep a project's Git data, and so the record. */
const desktopGitFolder = '.git';
const gitFolders = [desktopGitFolder, '.rapid-git'];
export const recordName = 'rapidcmi5-owner';

const refreshEvery = 30_000;
/** A record that was not refreshed for this long is of a program that has ended. */
const staleAfter = 120_000;
const largestRecord = 4096;

/** What another RapidCMI5 that has a project open says about itself. */
export interface ProjectHolder {
  host: 'desktop' | 'browser';
  lastSeen: string;
}

interface OwnerRecord extends ProjectHolder {
  version: number;
  /** Is the same each time one RapidCMI5 starts, so that it knows its own record after a crash. */
  installation: string;
  /** Is new each time one RapidCMI5 starts. */
  instance: string;
}

/** Reads a record, which any program can have written, or null when it is not one. */
function parseRecord(text: string): OwnerRecord | null {
  let record: Partial<OwnerRecord> | null;
  try {
    record = JSON.parse(text);
  } catch {
    // Text that is not JSON is no record.
    return null;
  }
  const isRecord =
    (record?.host === 'desktop' || record?.host === 'browser') &&
    typeof record.installation === 'string' &&
    typeof record.instance === 'string' &&
    typeof record.lastSeen === 'string' &&
    !Number.isNaN(Date.parse(record.lastSeen));
  return isRecord ? (record as OwnerRecord) : null;
}

// The folder of a project can be moved away and a link put in its place while
// the project is open. Neither the record nor the folders that lead to it are
// followed as links, whether the record is read, refreshed or removed.

const { O_RDONLY, O_RDWR, O_NOFOLLOW = 0 } = fs.constants;

type Stats = fs.BigIntStats | null | undefined;

/** Whether what was found at the project folder, its Git folder and the record can be a record. */
const isPlainRecord = ([folder, gitFolder, record]: Stats[]) =>
  folder?.isDirectory() === true &&
  gitFolder?.isDirectory() === true &&
  record?.isFile() === true &&
  record.size <= largestRecord;

/** Whether the file that was opened is the one that was looked at just before. */
const isSameFile = (opened: fs.BigIntStats, seen: Stats) =>
  opened.isFile() && opened.dev === seen?.dev && opened.ino === seen.ino;

const pathsOf = (folder: string, gitFolder: string) => [
  folder,
  path.join(folder, gitFolder),
  path.join(folder, gitFolder, recordName),
];

/** Opens the record of a project, or returns null when there is none that can be used. */
async function openRecord(folder: string, gitFolder: string, access: number) {
  const paths = pathsOf(folder, gitFolder);
  const found = await Promise.all(paths.map(lstatIfThere));
  if (!isPlainRecord(found)) return null;
  const opened = await fs.promises.open(paths[2], access | O_NOFOLLOW);
  if (isSameFile(await opened.stat({ bigint: true }), found[2])) return opened;
  await opened.close();
  return null;
}

/** Reads an open record. One that has grown since is cut, and so is no record. */
async function readOpened(opened: fs.promises.FileHandle) {
  const buffer = Buffer.alloc(largestRecord);
  const { bytesRead } = await opened.read(buffer, 0, buffer.length, 0);
  return parseRecord(buffer.toString('utf8', 0, bytesRead));
}

async function readRecord(
  folder: string,
  gitFolder: string,
): Promise<OwnerRecord | null> {
  const opened = await openRecord(folder, gitFolder, O_RDONLY);
  if (!opened) return null;
  try {
    return await readOpened(opened);
  } finally {
    await opened.close();
  }
}

/** Reads a record as above at once, for an app that is quitting. */
function readRecordNow(folder: string, gitFolder: string): OwnerRecord | null {
  const paths = pathsOf(folder, gitFolder);
  const found = paths.map((each) =>
    fs.lstatSync(each, { bigint: true, throwIfNoEntry: false }),
  );
  if (!isPlainRecord(found)) return null;
  const opened = fs.openSync(paths[2], O_RDONLY | O_NOFOLLOW);
  try {
    if (!isSameFile(fs.fstatSync(opened, { bigint: true }), found[2]))
      return null;
    const buffer = Buffer.alloc(largestRecord);
    const bytesRead = fs.readSync(opened, buffer, 0, buffer.length, 0);
    return parseRecord(buffer.toString('utf8', 0, bytesRead));
  } finally {
    fs.closeSync(opened);
  }
}

/** The id of this installation, which it makes once and keeps with its settings. */
async function readInstallation(
  settings: string,
  onDiskLimit: ReplaceOptions['onDiskLimit'],
): Promise<string> {
  const file = path.join(settings, 'installation-id');
  try {
    const kept = await ifThere(fs.promises.readFile(file, 'utf8'));
    if (kept?.trim()) return kept.trim();
    const id = randomUUID();
    await replaceFile(file, id, { onDiskLimit });
    return id;
  } catch (error) {
    console.warn('Could not keep the id of this installation', error);
    return randomUUID();
  }
}

interface Held {
  folder: string;
  timer: NodeJS.Timeout;
}

export class ProjectOwner {
  private readonly instance = randomUUID();
  private installation: Promise<string> | null = null;
  private held: Held | null = null;
  /** The folder of the open project, also of one that keeps no record. */
  private open: string | null = null;
  /** Counts the changes of the open project, so that a record that is written late is noticed. */
  private changes = 0;
  /** The last record that is being written, because two at once could remove each other. */
  private writing: Promise<void> = Promise.resolve();
  /**
   * The other program that the author last opened each project beside. Only the
   * last one counts, so one that comes back is asked about again.
   */
  private readonly accepted = new Map<string, string>();

  constructor(
    private readonly settings: string,
    private readonly onDiskLimit: ReplaceOptions['onDiskLimit'],
  ) {}

  get openFolder() {
    return this.open;
  }

  private getInstallation() {
    this.installation ??= readInstallation(this.settings, this.onDiskLimit);
    return this.installation;
  }

  /** The other RapidCMI5 that has a project open now, or null. It writes nothing to the project. */
  private async findOther(folder: string): Promise<OwnerRecord | null> {
    const installation = await this.getInstallation();
    for (const gitFolder of gitFolders) {
      const record = await readRecord(folder, gitFolder).catch(
        (error: unknown) => {
          console.warn(`Could not read who has ${folder} open`, error);
          return null;
        },
      );
      if (!record || record.installation === installation) continue;
      // The clock of another computer can be ahead of this one.
      const age = Math.abs(Date.now() - Date.parse(record.lastSeen));
      if (age < staleAfter) return record;
    }
    return null;
  }

  /**
   * Whether a project can be opened, and whether it is open nowhere else. The
   * author is asked each time that another program has taken the project.
   */
  async ask(
    folder: string,
    goOn: (holder: ProjectHolder) => Promise<boolean>,
  ): Promise<{ opens: boolean; isShared: boolean }> {
    const other = await this.findOther(folder);
    if (other && this.accepted.get(folder) === other.instance)
      return { opens: true, isShared: true };
    this.accepted.delete(folder);
    if (!other) return { opens: true, isShared: false };
    const { host, lastSeen } = other;
    if (!(await goOn({ host, lastSeen })))
      return { opens: false, isShared: true };
    this.accepted.set(folder, other.instance);
    return { opens: true, isShared: true };
  }

  /** Always has the same length, so that a refresh writes over it exactly. */
  private async createRecord() {
    const record: OwnerRecord = {
      version: 1,
      host: 'desktop',
      installation: await this.getInstallation(),
      instance: this.instance,
      lastSeen: new Date().toISOString(),
    };
    return JSON.stringify(record);
  }

  /** Records that this program has a project open, and no longer the one before it. */
  async hold(folder: string): Promise<void> {
    this.release();
    this.open = folder;
    const change = this.changes;
    this.writing = this.writing.then(async () => {
      if (change !== this.changes) return;
      try {
        if (!(await this.write(folder))) return;
      } catch (error) {
        console.warn(`Could not record that ${folder} is open`, error);
        return;
      }
      const timer = setInterval(() => this.refresh(held), refreshEvery);
      timer.unref();
      const held: Held = { folder, timer };
      this.held = held;
      // The project was closed, or another one opened, while this was written.
      if (change !== this.changes) this.drop();
    });
    await this.writing;
  }

  /** Writes the record, unless the project keeps no Git data. */
  private async write(folder: string): Promise<boolean> {
    const [, gitFolder, file] = pathsOf(folder, desktopGitFolder);
    if (!(await lstatIfThere(gitFolder))?.isDirectory()) return false;
    // The record is of no use after a power cut, so it is not flushed.
    await replaceFile(file, await this.createRecord(), {
      onDiskLimit: this.onDiskLimit,
      isRestorable: true,
    });
    return true;
  }

  /** Keeps the open project and its record when its folder gets another name. */
  async follow(from: string, to: string): Promise<void> {
    const accepted = this.accepted.get(from);
    this.accepted.delete(from);
    if (accepted) this.accepted.set(to, accepted);
    if (this.held?.folder === from) await this.hold(to);
    else if (this.open === from) this.open = to;
  }

  /** Says that the project is still open, unless its record is gone or is another program's by now. */
  private async refresh(held: Held): Promise<void> {
    try {
      // Opening it this way never creates it in a project that was deleted.
      const opened = await openRecord(held.folder, desktopGitFolder, O_RDWR);
      if (!opened) {
        this.forget(held);
        return;
      }
      try {
        const next = await this.createRecord();
        const { size } = await opened.stat();
        const isOurs =
          size === Buffer.byteLength(next) &&
          (await readOpened(opened))?.instance === this.instance;
        if (isOurs) await opened.write(next, 0);
        else this.forget(held);
      } finally {
        await opened.close();
      }
    } catch (error) {
      // The record was removed, or became a link, just before it was opened.
      if (['ENOENT', 'ENOTDIR', 'ELOOP'].includes(codeOf(error)))
        this.forget(held);
      else
        console.warn(`Could not refresh the record of ${held.folder}`, error);
    }
  }

  private forget(held: Held) {
    clearInterval(held.timer);
    if (this.held === held) this.held = null;
  }

  /** Notes that no project is open, and removes the record. It is done at once, because the app can be quitting. */
  release(): void {
    this.changes++;
    this.open = null;
    this.drop();
  }

  private drop() {
    if (!this.held) return;
    const { folder } = this.held;
    this.forget(this.held);
    try {
      if (readRecordNow(folder, desktopGitFolder)?.instance === this.instance)
        fs.unlinkSync(path.join(folder, desktopGitFolder, recordName));
    } catch (error) {
      if (codeOf(error) !== 'ENOENT')
        console.warn(`Could not remove the record of ${folder}`, error);
    }
  }
}
