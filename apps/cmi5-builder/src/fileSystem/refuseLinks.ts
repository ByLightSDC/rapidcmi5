import fs from 'fs/promises';
import path from 'path';

/**
 * Throws when a folder holds a link, at any depth. The build copies the course
 * and then writes beside the lessons, so a link could send those files outside
 * the output. The entries are read without following a link.
 */
export async function refuseLinks(folder: string, parent = ''): Promise<void> {
  const entries = await fs.readdir(path.join(folder, parent), {
    withFileTypes: true,
  });
  for (const entry of entries) {
    const entryPath = path.posix.join(parent, entry.name);
    if (entry.isSymbolicLink()) {
      throw new Error(
        `The course contains a link, "${entryPath}", and the build could write through it. ` +
          'Replace the link with the file or folder that it points to.',
      );
    }
    if (entry.isDirectory()) await refuseLinks(folder, entryPath);
  }
}
