import fs from 'fs/promises';
import path from 'path';

export function contains(folder: string, entry: string): boolean {
  const relative = path.relative(folder, entry);
  return relative.split(path.sep)[0] !== '..' && !path.isAbsolute(relative);
}

/** Resolves the links of a path of which the last parts may not exist yet. */
export async function resolveLinks(entryPath: string): Promise<string> {
  try {
    return await fs.realpath(entryPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    const parent = await resolveLinks(path.dirname(entryPath));
    return path.join(parent, path.basename(entryPath));
  }
}

/**
 * Returns a check for the entries of a course. It throws for a link to a folder
 * around the output, which would be copied into itself, and for a link into the
 * output, which is removed before the course is copied.
 */
export async function createOutputLinkCheck(
  outputPath: string,
  inputPath: string,
) {
  const root = await fs.realpath(inputPath);
  const compiledCourse = path.join(outputPath, 'compiled_course');
  const output = path.join(await resolveLinks(compiledCourse), 'blocks');

  return async (entryPath: string): Promise<boolean> => {
    const parts = path.relative(inputPath, entryPath).split(path.sep);
    const asset = parts.includes('Assets');
    if (asset && parts.some((part) => part.startsWith('.'))) return false;
    if (!(await fs.lstat(entryPath)).isSymbolicLink()) return true;
    if (!asset) await fs.stat(entryPath);

    const target = await fs.realpath(entryPath);
    if (
      asset &&
      (!contains(root, target) ||
        path
          .relative(root, target)
          .split(path.sep)
          .some((part) => part.startsWith('.')))
    )
      return false;
    if (contains(target, output) || contains(output, target)) {
      throw new Error(
        `The link "${entryPath}" leads to the output of the build, which cannot be copied into itself. ` +
          'Remove the link or choose another output folder.',
      );
    }
    return true;
  };
}
