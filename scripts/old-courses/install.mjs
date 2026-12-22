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
  lstat,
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

/**
 * Whether a path lies under the root of a set: v<host>/projects/ or
 * v<host>/packages/ of a known host, or broken/, followed by a name.
 */
const inSetRoot = (path, hosts) =>
  [
    'broken/',
    ...hosts.flatMap((host) => [`v${host}/projects/`, `v${host}/packages/`]),
  ].some(
    (root) =>
      path.startsWith(root) &&
      path.length > root.length &&
      path[root.length] !== '/',
  );

/**
 * Says why a folder may not be replaced, or nothing when it may. It may be
 * replaced when it is missing or empty, or when its manifest is one that the
 * generator writes: sets of known hosts, files under the roots of a set with
 * their hashes, and no file that the manifest does not list.
 */
export async function refusal(folder, knownHosts) {
  // A link would be moved itself, not the set it points to.
  const link = await lstat(folder).catch((error) => {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  });
  if (link?.isSymbolicLink()) {
    return `"${folder}" is a link. Name the folder it points to instead.`;
  }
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
  const files = Object.entries(manifest.files ?? {});
  if (!files.length) return `${notOurs}: its manifest lists no files.`;
  for (const [path, entry] of files) {
    if (!inSetRoot(path, knownHosts) || path.split('/').includes('..')) {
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

const inside = (path, parent) =>
  path === parent || path.startsWith(parent + sep);

/**
 * Whether a folder is in a Git checkout: it or a folder above it holds `.git`,
 * as a folder or as the file that points to one.
 */
function inCheckout(folder) {
  for (let at = folder; ; at = dirname(at)) {
    if (existsSync(join(at, '.git'))) return true;
    if (at === dirname(at)) return false;
  }
}

/**
 * Moves a folder into a new folder for the old set, outside the repository and
 * any other checkout, so that Git never picks it up. That goes in the system
 * temporary folder, or, when that is in a checkout or on another disk, beside
 * the repository, or beside the folder when it is outside the repository.
 * When none of these is outside every checkout, nothing is moved.
 */
async function moveAside(folder, repo) {
  const [physical, physicalRepo, temporary] = await Promise.all([
    physicalPath(folder),
    physicalPath(repo),
    physicalPath(tmpdir()),
  ]);
  const nearby = dirname(
    inside(physical, physicalRepo) ? physicalRepo : physical,
  );
  const bases = [...new Set([temporary, nearby])].filter(
    (base) => !inside(base, physicalRepo) && !inCheckout(base),
  );
  for (const base of bases) {
    const kept = await keepIn(base);
    try {
      await rename(folder, join(kept, basename(folder)));
      return join(kept, basename(folder));
    } catch (error) {
      // The empty folder made above is the only thing this removes.
      await rmdir(kept);
      if (error.code !== 'EXDEV') throw error;
    }
  }
  throw new Error(
    `There is no folder outside every Git checkout on the disk of "${folder}" for the old set, so it was left in place. Set TMPDIR to a folder on that disk that is outside any checkout, and run again.`,
  );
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
