import { randomUUID } from 'crypto';
import fs from 'fs';
import path from 'path';
import { lstatIfThere } from './onDisk';
import { replaceFile, type ReplaceOptions } from './replace';

// While a project is open, a record in its Git folder says which RapidCMI5 has
// it, so that a second one on a shared folder can warn its author. Git ignores
// files it does not know there. The record is a warning and no lock: a program
// that cannot write it opens the project all the same.

/** Where the desktop app and the browser keep a project's Git data, and so the record. */
const desktopGitFolder = '.git';
const gitFolders = [desktopGitFolder, '.rapid-git'];
const recordName = 'rapidcmi5-owner';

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

async function readRecord(file: string): Promise<OwnerRecord | null> {
  const stats = await lstatIfThere(file);
  if (!stats?.isFile() || stats.size > largestRecord) return null;
  return parseRecord(await fs.promises.readFile(file, 'utf8'));
}

/** The id of this installation, which it makes once and keeps with its settings. */
async function readInstallation(
  settings: string,
  onDiskLimit: ReplaceOptions['onDiskLimit'],
): Promise<string> {
  const file = path.join(settings, 'installation-id');
  try {
    if (await lstatIfThere(file)) {
      const id = (await fs.promises.readFile(file, 'utf8')).trim();
      if (id) return id;
    }
    const id = randomUUID();
    await replaceFile(file, id, { onDiskLimit });
    return id;
  } catch (error) {
    console.warn('Could not keep the id of this installation', error);
    return randomUUID();
  }
}

export class ProjectOwner {
  private readonly instance = randomUUID();
  private installation: Promise<string> | null = null;
  private held: { file: string; timer: NodeJS.Timeout } | null = null;
  /** The other programs that the author has already opened a project beside. */
  private readonly accepted = new Set<string>();

  constructor(
    private readonly settings: string,
    private readonly onDiskLimit: ReplaceOptions['onDiskLimit'],
  ) {}

  private getInstallation() {
    this.installation ??= readInstallation(this.settings, this.onDiskLimit);
    return this.installation;
  }

  /** The other RapidCMI5 that has a project open now, or null. It writes nothing to the project. */
  private async findOther(folder: string): Promise<OwnerRecord | null> {
    const installation = await this.getInstallation();
    for (const gitFolder of gitFolders) {
      const file = path.join(folder, gitFolder, recordName);
      const record = await readRecord(file).catch((error: unknown) => {
        console.warn(`Could not read who has ${folder} open`, error);
        return null;
      });
      if (!record || record.installation === installation) continue;
      // The clock of another computer can be ahead of this one.
      const age = Math.abs(Date.now() - Date.parse(record.lastSeen));
      if (age < staleAfter) return record;
    }
    return null;
  }

  /**
   * Whether a project can be opened, and whether it is open nowhere else. The
   * author is asked once about each other program that has it.
   */
  async ask(
    folder: string,
    goOn: (holder: ProjectHolder) => Promise<boolean>,
  ): Promise<{ opens: boolean; isShared: boolean }> {
    const other = await this.findOther(folder);
    if (!other) return { opens: true, isShared: false };
    if (!this.accepted.has(other.instance)) {
      const { host, lastSeen } = other;
      if (!(await goOn({ host, lastSeen })))
        return { opens: false, isShared: true };
      this.accepted.add(other.instance);
    }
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
    const gitFolder = path.join(folder, desktopGitFolder);
    const file = path.join(gitFolder, recordName);
    try {
      if (!(await lstatIfThere(gitFolder))?.isDirectory()) return;
      // The record is of no use after a power cut, so it is not flushed.
      await replaceFile(file, await this.createRecord(), {
        onDiskLimit: this.onDiskLimit,
        forGit: true,
        isRestorable: true,
      });
    } catch (error) {
      console.warn(`Could not record that ${folder} is open`, error);
      return;
    }
    // Another project can have been opened meanwhile.
    this.release();
    const timer = setInterval(() => this.refresh(file), refreshEvery);
    timer.unref();
    this.held = { file, timer };
  }

  /** Says that the project is still open, unless its record is gone or is another program's by now. */
  private async refresh(file: string): Promise<void> {
    try {
      // Opening it this way never creates it in a project that was deleted.
      const opened = await fs.promises.open(file, 'r+');
      try {
        const record = parseRecord(await opened.readFile('utf8'));
        if (record?.instance === this.instance)
          await opened.write(await this.createRecord(), 0);
        else this.forget(file);
      } finally {
        await opened.close();
      }
    } catch (error) {
      if (await this.isGone(file)) this.forget(file);
      else console.warn(`Could not refresh ${file}`, error);
    }
  }

  private isGone(file: string) {
    return lstatIfThere(file).then(
      (stats) => !stats,
      () => false,
    );
  }

  private forget(file: string) {
    if (this.held?.file !== file) return;
    clearInterval(this.held.timer);
    this.held = null;
  }

  /** Removes the record of the open project. It is done at once, because the app can be quitting. */
  release(): void {
    if (!this.held) return;
    const { file } = this.held;
    this.forget(file);
    try {
      if (
        parseRecord(fs.readFileSync(file, 'utf8'))?.instance === this.instance
      )
        fs.unlinkSync(file);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT')
        console.warn(`Could not remove ${file}`, error);
    }
  }
}
