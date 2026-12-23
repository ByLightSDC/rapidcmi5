import fs from 'fs/promises';
import path from 'path';

function contains(folder: string, entry: string): boolean {
  const relative = path.relative(folder, entry);
  return relative.split(path.sep)[0] !== '..' && !path.isAbsolute(relative);
}

/** Resolves the links of a path of which the last parts may not exist yet. */
async function resolveLinks(entryPath: string): Promise<string> {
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
export async function createOutputLinkCheck(outputPath: string) {
  const compiledCourse = path.join(outputPath, 'compiled_course');
  const output = path.join(await resolveLinks(compiledCourse), 'blocks');

  return async (entryPath: string): Promise<void> => {
    if (!(await fs.lstat(entryPath)).isSymbolicLink()) return;

    const target = await fs.realpath(entryPath);
    if (contains(target, output) || contains(output, target)) {
      throw new Error(
        `The link "${entryPath}" leads to the output of the build, which cannot be copied into itself. ` +
          'Remove the link or choose another output folder.',
      );
    }
  };
}
