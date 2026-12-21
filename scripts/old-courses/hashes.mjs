import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * Hashes every file of a folder. Folders are skipped, and anything else that
 * cannot be read stops the run, so that a comparison is never incomplete.
 */
export async function hashes(folder) {
  const result = {};
  const entries = await readdir(folder, {
    recursive: true,
    withFileTypes: true,
  });
  for (const entry of entries) {
    if (entry.isDirectory()) continue;
    const path = join(entry.parentPath, entry.name);
    const data = await readFile(path);
    result[path.slice(folder.length + 1)] = createHash('sha256')
      .update(data)
      .digest('hex');
  }
  return Object.fromEntries(Object.entries(result).sort());
}
