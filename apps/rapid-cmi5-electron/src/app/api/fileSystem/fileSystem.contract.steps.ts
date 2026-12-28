import {
  ContractRun,
  Injection,
  ProjectFiles,
  ProjectSnapshot,
  readGitIndex,
  Revisions,
  snapshotProject,
  StorageStep,
} from '@rapid-cmi5/storage-contract';
import fs from 'fs';
import path from 'path';
import { isDeepStrictEqual } from 'util';
import zlib from 'zlib';

// What the two desktop harnesses of the storage contract share: the handler's
// own test, which runs the handler in a Node process, and the app's spec,
// which runs it in Electron's main process. Both name the storage steps of a
// save with the one wrapper below, so that a point means the same in both.

export const gitDirectory = '.git';

/**
 * The part of a file name that differs from run to run. A file that is
 * replaced through a temporary one gets a unique name for it, a UUID or a run
 * of eight to thirty-two hexadecimal digits, and a point or a leftover has to
 * be named the same in every run. The names of loose Git objects are longer.
 */
export const uniquePart =
  /(?<![0-9a-z])(?:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|[0-9a-f]{8,32})(?![0-9a-z])/gi;

/**
 * The record of the app that has the project open. It holds the time and an id
 * that differs from run to run, and is no part of a save.
 */
export const ownerRecord = `${gitDirectory}/rapidcmi5-owner`;

/** What a save did to the project's files, as the wrapper logged it. */
export interface StepLog {
  steps: StorageStep[];
  /** Changes the wrapper has no step for, each of which fails the run outside any mark. */
  faults: string[];
}

export interface StepOptions {
  /** The project's folder. */
  root: string;
  injection: Injection | null;
  /** The file outside the project that the log is written to after every step. */
  log: string;
  /** The time the process reads from now on, because commits record it and the contract compares them. */
  time: string;
  /** The `uniquePart` above. */
  unique: RegExp;
  /** The `ownerRecord` above. */
  ignored: string;
}

/**
 * Names each change this process makes to the project's folder through Node's
 * file system, and refuses one or kills the process right after one. The log
 * is written after every step, so it survives the kill. A call that fails on
 * its own changes nothing and is no step. A call that can change the project
 * and has no step here still runs, and is logged as a fault.
 *
 * The body is sent to Electron's main process as source, so it uses nothing
 * from this module. Playwright passes Electron as the first argument.
 */
export function nameStorageSteps(
  _electron: unknown,
  { root, injection, log, time, unique, ignored }: StepOptions,
) {
  const fs = process.getBuiltinModule('fs');
  const path = process.getBuiltinModule('path');
  const { fileURLToPath } = process.getBuiltinModule('url');
  type FileHandle = import('fs').promises.FileHandle;

  Date.now = () => Date.parse(time);
  const { existsSync, writeFileSync } = fs;
  const { O_CREAT, O_EXCL, O_TRUNC } = fs.constants;
  const kept: StepLog = { steps: [], faults: [] };
  const save = () => writeFileSync(log, JSON.stringify(kept));
  save();

  /** The path of an argument inside the project, or null for anything else. */
  const inside = (target: unknown) => {
    const text =
      target instanceof URL
        ? fileURLToPath(target)
        : Buffer.isBuffer(target)
          ? target.toString()
          : target;
    if (typeof text !== 'string') return null;
    const relative = path.relative(root, path.resolve(text));
    const outside =
      relative === '..' ||
      relative.startsWith(`..${path.sep}`) ||
      path.isAbsolute(relative);
    const record = path.parse(path.normalize(ignored));
    const { dir, base } = path.parse(relative);
    const isIgnored =
      dir === record.dir &&
      (base === record.base || base.startsWith(`.rc5-tmp-${record.base}-`));
    return outside || isIgnored ? null : path.resolve(text);
  };
  const relative = (file: string) =>
    (path.relative(root, file) || '.')
      .split(path.sep)
      .join('/')
      .replace(unique, '*');
  const named = ({ action, path, from }: StorageStep) =>
    from === undefined ? `${action} ${path}` : `${action} ${from} to ${path}`;

  const takeStep = async <T>(
    action: StorageStep['action'],
    file: string,
    run: () => Promise<T>,
    from?: string,
  ) => {
    const taken: StorageStep = { action, path: relative(file) };
    if (from !== undefined) taken.from = relative(from);
    const name = named(taken);
    const occurrence =
      kept.steps.filter((earlier) => named(earlier) === name).length + 1;
    const hit = (how: Injection['how']) =>
      injection?.how === how &&
      injection.step === name &&
      injection.occurrence === occurrence;
    if (hit('refuse')) {
      kept.steps.push({ ...taken, refused: true });
      save();
      throw Object.assign(new Error(`EIO: i/o error, ${action} '${file}'`), {
        code: 'EIO',
      });
    }
    const result = await run();
    kept.steps.push(taken);
    save();
    // The process is killed in the same turn, so no other call of the save
    // runs after the step.
    if (hit('kill')) process.kill(process.pid, 'SIGKILL');
    return result;
  };

  let lastStep: Promise<unknown> = Promise.resolve();
  /**
   * Takes a step once the one before it has ended. Git stores several files at
   * the same time, and a kill must find no other change half made.
   */
  const step: typeof takeStep = (...args) => {
    const taken = lastStep.then(() => takeStep(...args));
    lastStep = taken.catch(() => undefined);
    return taken;
  };

  /** What a removal that is under way removes, which Node does through calls of its own. */
  const removing = new Set<string>();
  const isRemoved = (file: string) =>
    [...removing].some(
      (removed) => file === removed || file.startsWith(`${removed}${path.sep}`),
    );
  /** Replaces a method where its callers look it up, on the object that holds it. */
  const replace = (holder: object, name: string, value: unknown) =>
    Object.defineProperty(holder, name, {
      value,
      configurable: true,
      writable: true,
    });
  /** Has every function of an object that is not listed logged as a fault when it is called on the project. */
  const faultOthers = (
    holder: object,
    names: string[],
    listed: string[],
    label: string,
    changed: (args: unknown[]) => string | null | undefined,
  ) => {
    for (const name of names) {
      const original: unknown = Reflect.get(holder, name);
      // Names that begin with a capital are classes.
      if (typeof original !== 'function' || /^[A-Z_]/.test(name)) continue;
      if (listed.includes(name)) continue;
      replace(holder, name, function (this: unknown, ...args: unknown[]) {
        const file = changed(args);
        if (file && !isRemoved(file)) {
          kept.faults.push(`${label}${name} changed ${relative(file)}`);
          save();
        }
        return original.apply(this, args);
      });
    }
  };

  const promises = fs.promises;
  const original = { ...promises };
  /** The open files of the project by number, for calls that name a file by it. */
  const numbers = new Map<number, string>();
  const handles = new Map<unknown, FileHandle>();

  /** Names what a file opened in the project does through its handle. */
  const watch = (handle: FileHandle, file: string) => {
    const { fd } = handle;
    numbers.set(fd, file);
    handles.set(handle, handle);
    const close = handle.close.bind(handle);
    replace(handle, 'close', () => {
      numbers.delete(fd);
      handles.delete(handle);
      return close();
    });
    const actions: Record<string, StorageStep['action']> = {
      write: 'write',
      writev: 'write',
      writeFile: 'write',
      appendFile: 'write',
      truncate: 'truncate',
      sync: 'sync',
      datasync: 'sync',
      chmod: 'metadata',
    };
    for (const [name, action] of Object.entries(actions)) {
      const call: (...args: unknown[]) => Promise<unknown> = Reflect.get(
        handle,
        name,
      ).bind(handle);
      replace(handle, name, (...args: unknown[]) =>
        step(action, file, () => call(...args)),
      );
    }
    faultOthers(
      handle,
      Object.getOwnPropertyNames(Object.getPrototypeOf(handle)),
      [
        ...Object.keys(actions),
        'constructor',
        'close',
        'getAsyncId',
        'read',
        'readv',
        'readFile',
        'readLines',
        'readableWebStream',
        'createReadStream',
        'stat',
      ],
      'the handle method ',
      () => file,
    );
    return handle;
  };

  // Opening a file is a step when it leaves an empty one, by creating it or by
  // cutting it short, so that a refusal or a kill can fall between that and
  // the write of its bytes, as a full disk or a crash does.
  const open = async (
    target: Parameters<typeof promises.open>[0],
    flags: string | number = 'r',
    mode?: Parameters<typeof promises.open>[2],
  ) => {
    const run = () => original.open(target, flags, mode);
    const file = inside(target);
    if (!file) return run();
    const asks = (letters: RegExp, bit: number) =>
      typeof flags === 'number' ? (flags & bit) !== 0 : letters.test(flags);
    const empties = existsSync(file)
      ? asks(/w/, O_TRUNC) && !asks(/x/, O_EXCL)
      : asks(/[wa]/, O_CREAT) && existsSync(path.dirname(file));
    return watch(
      empties ? await step('truncate', file, run) : await run(),
      file,
    );
  };
  replace(promises, 'open', open);

  /** Writes a whole file as Node does: opens it, writes it, syncs it when asked to and closes it. */
  const writeWhole =
    (name: 'writeFile' | 'appendFile', flag: string) =>
    async (
      target: Parameters<typeof promises.writeFile>[0],
      data: Parameters<FileHandle['writeFile']>[0],
      options?: Parameters<typeof promises.writeFile>[2],
    ) => {
      // A file that is already open is written through its own handle.
      const opened = handles.get(target);
      if (opened) return opened.writeFile(data, options);
      const file = inside(target);
      if (!file) return original[name](target, data, options);
      const chosen =
        typeof options === 'object' && options ? options : undefined;
      const handle = await open(file, chosen?.flag ?? flag, chosen?.mode);
      try {
        await handle.writeFile(data, options);
        if (chosen?.flush) await handle.sync();
      } finally {
        await handle.close();
      }
    };
  replace(promises, 'writeFile', writeWhole('writeFile', 'w'));
  replace(promises, 'appendFile', writeWhole('appendFile', 'a'));

  // Creating a folder lists it in its parent, so the first folder that is
  // missing names the step.
  replace(
    promises,
    'mkdir',
    async (
      folder: Parameters<typeof promises.mkdir>[0],
      options?: import('fs').MakeDirectoryOptions,
    ) => {
      const run = () => original.mkdir(folder, options);
      const place = inside(folder);
      if (!place || existsSync(place)) return run();
      let missing = place;
      while (!existsSync(path.dirname(missing)))
        missing = path.dirname(missing);
      return missing !== place && !options?.recursive
        ? run()
        : step('listing', missing, run);
    },
  );

  for (const name of ['rename', 'link'] as const)
    replace(
      promises,
      name,
      async (
        source: Parameters<typeof promises.rename>[0],
        target: Parameters<typeof promises.rename>[1],
      ) => {
        const run = () => original[name](source, target);
        const from = inside(source);
        const to = inside(target);
        if (!from && !to) return run();
        if (!from || !to) {
          kept.faults.push(
            `${name} crossed the project's edge at ${relative(from ?? to ?? root)}`,
          );
          save();
          return run();
        }
        const possible =
          existsSync(from) &&
          existsSync(path.dirname(to)) &&
          (name === 'rename' || !existsSync(to));
        return possible ? step(name, to, run, from) : run();
      },
    );

  for (const name of ['rm', 'unlink', 'rmdir'] as const) {
    const call: (
      target: Parameters<typeof promises.rm>[0],
      options?: object,
    ) => Promise<void> = original[name];
    replace(
      promises,
      name,
      async (target: Parameters<typeof call>[0], options?: object) => {
        const file = inside(target);
        if (!file || !existsSync(file)) return call(target, options);
        return step('delete', file, async () => {
          removing.add(file);
          try {
            await call(target, options);
          } finally {
            removing.delete(file);
          }
        });
      },
    );
  }

  const reads = [
    'access',
    'close',
    'createReadStream',
    'exists',
    'fstat',
    'glob',
    'lstat',
    'openAsBlob',
    'opendir',
    'read',
    'readFile',
    'readdir',
    'readlink',
    'readv',
    'realpath',
    'stat',
    'statfs',
    'unwatchFile',
    'watch',
    'watchFile',
  ].flatMap((name) => [name, `${name}Sync`]);
  const steps = ['open', 'writeFile', 'appendFile', 'mkdir', 'rename', 'link'];
  // The file or folder a call changes is its first or its second argument,
  // and an open file can be named by its number.
  const changed = (args: unknown[]) =>
    args
      .slice(0, 2)
      .map((arg) => (typeof arg === 'number' ? numbers.get(arg) : inside(arg)))
      .find((file) => file);
  faultOthers(
    promises,
    Object.keys(promises),
    [...reads, ...steps, 'rm', 'unlink', 'rmdir'],
    'fs.promises.',
    changed,
  );
  faultOthers(fs, Object.keys(fs), reads, 'fs.', changed);
}

/** The log of a process that has ended, whether it was killed or not. */
export function readStepLog(log: string): StepLog {
  return JSON.parse(fs.readFileSync(log, 'utf8'));
}

const inflate = (bytes: Uint8Array) => new Uint8Array(zlib.inflateSync(bytes));

/** Reads every folder and file under the project root from the disk, with the names the steps use. */
export function readProject(root: string) {
  const files: ProjectFiles = {};
  for (const entry of fs.readdirSync(root, {
    recursive: true,
    withFileTypes: true,
  })) {
    const full = path.join(entry.parentPath, entry.name);
    const name = path
      .relative(root, full)
      .split(path.sep)
      .join('/')
      .replace(uniquePart, '*');
    if (name === ownerRecord) continue;
    if (name in files)
      throw new Error(`The project holds more than one file named ${name}.`);
    files[name] = entry.isDirectory()
      ? null
      : new Uint8Array(fs.readFileSync(full));
  }
  return snapshotProject(files, gitDirectory, inflate);
}

/**
 * The changes a save left on the disk that none of its steps names, which are
 * faults too. They show a change that reached the disk by another way than
 * the calls the wrapper sees. `left` is the project as the save's process left
 * it, before anything opened it again.
 */
export function unnamedChanges(
  before: ProjectSnapshot,
  left: ProjectSnapshot,
  steps: StorageStep[],
) {
  const index = `${gitDirectory}/index`;
  const contents = ({
    entries,
    index: staged,
    indexDamage,
  }: ProjectSnapshot): ProjectSnapshot['entries'] => ({
    ...entries,
    [index]: indexDamage ?? JSON.stringify(Object.entries(staged).sort()),
  });
  const [old, now] = [contents(before), contents(left)];
  const isNamed = (changed: string) =>
    steps.some(({ action, path, from, refused }) => {
      if (refused) return false;
      if (path === changed || from === changed) return true;
      // A folder is made with the folders in it, and removed or moved with
      // everything in it.
      const within = (folder?: string) =>
        folder !== undefined && changed.startsWith(`${folder}/`);
      return action === 'listing'
        ? now[changed] === null && within(path)
        : (action === 'delete' || action === 'rename') &&
            (within(path) || within(from));
    });
  return [...new Set([...Object.keys(old), ...Object.keys(now)])]
    .sort()
    .filter((changed) => old[changed] !== now[changed] && !isNamed(changed))
    .map((changed) => `${changed} changed without a step`);
}

/** The files that a save replaces through Git's own lock files. */
const lockedFiles = [
  `${gitDirectory}/index`,
  `${gitDirectory}/HEAD`,
  `${gitDirectory}/refs/heads/main`,
];

/**
 * The Git locks that opening the project changed, which are faults. `left` is
 * the project as the save's process left it, before anything opened it again.
 */
export function changedLocks(
  left: ProjectSnapshot,
  reopened: ProjectSnapshot[],
) {
  return reopened.flatMap(({ entries }) =>
    lockedFiles
      .map((file) => `${file}.lock`)
      .filter((lock) => entries[lock] !== left.entries[lock])
      .map((lock) => `Opening changed ${lock}.`),
  );
}

/**
 * The revisions that a killed save is held to when nothing else may change or
 * appear. Git locks survive a kill, so each revision also gets the locks that
 * the save still held. The one on HEAD is held until the branch is stored. Each
 * reopen must keep exactly the bytes of the unfinished write, and every other
 * entry is checked as usual.
 */
export function allowKeptLocks(
  { reopened, steps }: ContractRun,
  revisions: Revisions,
): Revisions {
  const kept: ProjectSnapshot['entries'] = {};
  for (const file of lockedFiles) {
    const lock = `${file}.lock`;
    const held = steps.some(
      ({ action, path }) => action === 'truncate' && path === lock,
    );
    const moved = steps.some(
      ({ action, from }) => action === 'rename' && from === lock,
    );
    const released = steps.some(
      ({ action, path }) => action === 'delete' && path === lock,
    );
    if (!held || moved || released) continue;
    const wrote = steps.some(
      ({ action, path }) => action === 'write' && path === lock,
    );
    if (wrote && file === `${gitDirectory}/index`) {
      // The timestamps and inode numbers differ from the control.
      const bytes = reopened[0].entries[lock];
      if (typeof bytes !== 'string')
        throw new Error('The index lock is missing.');
      const index = readGitIndex(Buffer.from(bytes, 'base64'));
      const whole = { entries: revisions.after.index, damage: null };
      if (!isDeepStrictEqual(index, whole))
        throw new Error(
          `The index lock holds ${JSON.stringify(index)} instead of ${JSON.stringify(whole)}.`,
        );
      kept[lock] = bytes;
    } else kept[lock] = wrote ? revisions.after.entries[file] : '';
  }
  const withKept = (revision: ProjectSnapshot) => ({
    ...revision,
    entries: { ...revision.entries, ...kept },
  });
  return {
    before: withKept(revisions.before),
    after: withKept(revisions.after),
  };
}
