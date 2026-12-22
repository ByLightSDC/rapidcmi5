/**
 * Decides whether a folder may be replaced by a new set, and replaces it.
 * A folder is only replaced when it is missing, empty or a set that the
 * generator wrote. The old set is never removed: it is moved to a new folder
 * outside the repository, which the person running the generator removes.
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rename,
  rmdir,
  stat,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve, sep } from 'node:path';

const sha256 = (data) => createHash('sha256').update(data).digest('hex');

/**
 * The path with every link resolved. For a path that does not exist yet, the
 * closest folder above it that exists is resolved and the rest is added.
 */
export async function physicalPath(path) {
  const absolute = resolve(path);
  const rest = [];
  let at = absolute;
  for (;;) {
    try {
      return join(await realpath(at), ...rest);
    } catch (error) {
      if (error.code !== 'ENOENT' || at === dirname(at)) throw error;
      rest.unshift(basename(at));
      at = dirname(at);
    }
  }
}

/** Whether two folders are the same or one is inside the other on disk. */
export async function overlap(first, second) {
  const [a, b] = await Promise.all([physicalPath(first), physicalPath(second)]);
  const inside = (folder, parent) =>
    folder === parent || folder.startsWith(parent + sep);
  return inside(a, b) || inside(b, a);
}

const setRoot = (hosts) =>
  new RegExp(
    `^(?:(?:${hosts.map((host) => `v${host}`.replace(/\./g, '\\.')).join('|')})/(?:projects|packages)|broken)/[^/]`,
  );

/**
 * Says why a folder may not be replaced, or nothing when it may. It may be
 * replaced when it is missing or empty, or when its manifest is one that the
 * generator writes: sets of known hosts, files under the roots of a set with
 * their hashes, and no file that the manifest does not list.
 */
export async function refusal(folder, knownHosts) {
  const found = await stat(folder).catch((error) => {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  });
  if (!found) return undefined;
  if (!found.isDirectory()) return `"${folder}" is not a folder.`;
  const entries = await readdir(folder, {
    recursive: true,
    withFileTypes: true,
  });
  if (!entries.length) return undefined;
  const notOurs = `"${folder}" is not empty and is not a set that this script wrote`;
  let manifest;
  try {
    manifest = JSON.parse(
      await readFile(join(folder, 'manifest.json'), 'utf8'),
    );
  } catch {
    return `${notOurs}: it has no readable manifest.`;
  }
  const sets = Object.keys(manifest?.sets ?? {});
  const hostSets = new Set(knownHosts.map((host) => `v${host}`));
  if (
    !sets.some((set) => hostSets.has(set)) ||
    sets.some((set) => set !== 'broken' && !hostSets.has(set))
  ) {
    return `${notOurs}: its manifest names no known set or an unknown one.`;
  }
  const root = setRoot(knownHosts);
  const files = Object.entries(manifest.files ?? {});
  if (!files.length) return `${notOurs}: its manifest lists no files.`;
  for (const [path, entry] of files) {
    if (!root.test(path) || path.split('/').includes('..')) {
      return `${notOurs}: its manifest lists ${path}, outside a set.`;
    }
    if (!/^[0-9a-f]{64}$/.test(entry?.sha256 ?? '')) {
      return `${notOurs}: its manifest has no hash for ${path}.`;
    }
  }
  const listed = new Map([
    ...files.map(([path, entry]) => [path, entry.sha256]),
    ['manifest.json', undefined],
    ['README.md', undefined],
  ]);
  const folders = new Set(
    [...listed.keys()].flatMap((path) =>
      path
        .split('/')
        .slice(0, -1)
        .map((_, index, parts) => parts.slice(0, index + 1).join('/')),
    ),
  );
  for (const entry of entries) {
    const full = join(entry.parentPath, entry.name);
    const path = full
      .slice(folder.length + 1)
      .split(sep)
      .join('/');
    const owned = entry.isFile()
      ? listed.has(path)
      : entry.isDirectory() && folders.has(path);
    if (!owned) {
      return `"${folder}" holds ${path}, which its manifest does not list. Move it away first.`;
    }
    const hash = entry.isFile() && listed.get(path);
    if (hash && sha256(await readFile(full)) !== hash) {
      return `"${folder}" holds ${path}, which differs from its manifest. Move the set away first.`;
    }
  }
  return undefined;
}

/**
 * Gives the new set its README: the one the old set has, so that an edit to
 * it is kept, or the one of the repository for a new set.
 */
export async function copyReadme(output, repoReadme, staging) {
  const old = join(output, 'README.md');
  await copyFile(
    existsSync(old) ? old : repoReadme,
    join(staging, 'README.md'),
  );
}

/** A new folder for the old set, named with the time of the run. */
const keepIn = (base) =>
  mkdtemp(
    join(
      base,
      `old-courses-replaced-${new Date().toISOString().replace(/[:.]/g, '-')}-`,
    ),
  );

/**
 * Moves a folder into a new folder for the old set. That goes in the system
 * temporary folder, or, when that is on another disk, beside the repository,
 * or beside the folder when it is outside the repository.
 */
async function moveAside(folder, repo) {
  const kept = await keepIn(tmpdir());
  try {
    await rename(folder, join(kept, basename(folder)));
    return join(kept, basename(folder));
  } catch (error) {
    if (error.code !== 'EXDEV') throw error;
  }
  // The empty folder made above is the only thing this removes.
  await rmdir(kept);
  const [physical, physicalRepo] = await Promise.all([
    physicalPath(folder),
    physicalPath(repo),
  ]);
  const inRepo =
    physical === physicalRepo || physical.startsWith(physicalRepo + sep);
  const nearby = await keepIn(dirname(inRepo ? physicalRepo : physical));
  await rename(folder, join(nearby, basename(folder)));
  return join(nearby, basename(folder));
}

/**
 * Puts the new set in place of the old one. The old one is moved aside first
 * and put back when the new one cannot be put in place. Nothing is removed:
 * the path of the old set is returned, so that it can be shown.
 */
export async function replaceFolder(staging, output, repo) {
  if (!existsSync(output)) {
    await mkdir(dirname(output), { recursive: true });
    await rename(staging, output);
    return undefined;
  }
  const old = await moveAside(output, repo);
  try {
    await rename(staging, output);
  } catch (error) {
    await rename(old, output);
    // The folder made for the old set is empty again, and only it is removed.
    await rmdir(dirname(old));
    throw error;
  }
  return old;
}
